CREATE TABLE IF NOT EXISTS public.session_attendance_exclusions (
  group_id uuid NOT NULL REFERENCES public.groups(id),
  session_date date NOT NULL,
  student_id uuid NOT NULL REFERENCES public.students(id),
  is_excluded boolean NOT NULL DEFAULT true,
  excluded_by uuid REFERENCES auth.users(id),
  excluded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id,session_date,student_id)
);
ALTER TABLE public.session_attendance_exclusions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.session_attendance_exclusions FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lock_attendance_roster(p_group_id uuid,p_date date)
RETURNS void LANGUAGE sql VOLATILE SET search_path='' AS $$
  SELECT pg_advisory_xact_lock(hashtextextended(p_group_id::text || ':' || (p_date - date '2000-01-01')::text, 861554));
$$;
REVOKE ALL ON FUNCTION public.lock_attendance_roster(uuid,date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_session_attendance_exclusions(p_group_id uuid,p_session_date date)
RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_owner() OR public.has_any_permission(ARRAY['attendance_edit','attendance_view'])) THEN
    RAISE EXCEPTION 'ATTENDANCE_PERMISSION_DENIED' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT e.student_id FROM public.session_attendance_exclusions e
  WHERE e.group_id=p_group_id AND e.session_date=p_session_date AND e.is_excluded;
END;
$$;
REVOKE ALL ON FUNCTION public.get_session_attendance_exclusions(uuid,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_session_attendance_exclusions(uuid,date) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_session_attendance_exclusion(
  p_group_id uuid,p_session_date date,p_student_id uuid,p_excluded boolean,p_cancel_pending boolean DEFAULT false
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_owner() OR public.has_permission('attendance_edit')) THEN
    RAISE EXCEPTION 'ATTENDANCE_PERMISSION_DENIED' USING ERRCODE='42501';
  END IF;
  IF p_group_id IS NULL OR p_session_date IS NULL OR p_student_id IS NULL OR p_excluded IS NULL THEN
    RAISE EXCEPTION 'INVALID_ROSTER';
  END IF;
  PERFORM public.lock_attendance_roster(p_group_id,p_session_date);
  IF EXISTS (SELECT 1 FROM public.sessions s WHERE s.group_id=p_group_id AND s.session_date=p_session_date AND
    (s.status IN ('completed','cancelled') OR EXISTS (
      SELECT 1 FROM public.attendance a WHERE a.session_id=s.id AND a.student_id=p_student_id))) THEN
    RAISE EXCEPTION 'ATTENDANCE_ALREADY_SAVED';
  END IF;
  IF NOT public.is_owner() AND NOT EXISTS (
    SELECT 1 FROM public.groups g JOIN public.group_schedules slot ON slot.group_id=g.id
    WHERE g.id=p_group_id AND g.is_active AND slot.is_active
      AND (g.one_off_date IS NULL OR g.one_off_date=p_session_date)
      AND slot.day_name=(ARRAY['الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت','الأحد'])[EXTRACT(ISODOW FROM p_session_date)::integer]
  ) THEN RAISE EXCEPTION 'SESSION_NOT_ON_SCHEDULE'; END IF;
  IF NOT p_excluded THEN
    UPDATE public.session_attendance_exclusions SET is_excluded=false
    WHERE group_id=p_group_id AND session_date=p_session_date AND student_id=p_student_id;
    RETURN;
  END IF;
  IF NOT (public.student_is_in_group(p_student_id,p_group_id,p_session_date) OR EXISTS (
    SELECT 1 FROM public.pending_session_points x WHERE x.student_id=p_student_id AND x.group_id=p_group_id
      AND x.session_date=p_session_date AND x.status IN ('pending','approved')
  )) THEN RAISE EXCEPTION 'STUDENT_NOT_IN_SESSION_GROUP'; END IF;
  IF EXISTS (SELECT 1 FROM public.pending_session_points x WHERE x.student_id=p_student_id
    AND x.group_id=p_group_id AND x.session_date=p_session_date AND x.status IN ('pending','approved')) THEN
    IF NOT coalesce(p_cancel_pending,false) THEN RAISE EXCEPTION 'EXCLUSION_HAS_PENDING_POINTS'; END IF;
    UPDATE public.pending_session_points SET status='cancelled',updated_at=now()
    WHERE student_id=p_student_id AND group_id=p_group_id AND session_date=p_session_date AND status IN ('pending','approved');
  END IF;
  INSERT INTO public.session_attendance_exclusions(group_id,session_date,student_id,excluded_by)
    VALUES(p_group_id,p_session_date,p_student_id,auth.uid())
    ON CONFLICT (group_id,session_date,student_id) DO UPDATE
    SET is_excluded=true,excluded_by=excluded.excluded_by,excluded_at=now()
    WHERE NOT public.session_attendance_exclusions.is_excluded;
END;
$$;
REVOKE ALL ON FUNCTION public.set_session_attendance_exclusion(uuid,date,uuid,boolean,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_session_attendance_exclusion(uuid,date,uuid,boolean,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_excluded_student_registration()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_group uuid;
  v_date date;
BEGIN
  IF TG_TABLE_NAME='attendance' THEN
    SELECT s.group_id,s.session_date INTO v_group,v_date FROM public.sessions s WHERE s.id=NEW.session_id;
  ELSE
    IF NEW.status NOT IN ('pending','approved') THEN RETURN NEW; END IF;
    -- Review already locks the existing row; don't acquire the roster lock after that row lock.
    IF TG_OP='UPDATE' AND OLD.status IN ('pending','approved') AND
       (OLD.student_id,OLD.group_id,OLD.session_date) IS NOT DISTINCT FROM
       (NEW.student_id,NEW.group_id,NEW.session_date) THEN RETURN NEW; END IF;
    v_group:=NEW.group_id;
    v_date:=NEW.session_date;
  END IF;
  PERFORM public.lock_attendance_roster(v_group,v_date);
  IF EXISTS (SELECT 1 FROM public.session_attendance_exclusions e WHERE
    e.group_id=v_group AND e.session_date=v_date AND e.student_id=NEW.student_id AND e.is_excluded) THEN
    RAISE EXCEPTION 'STUDENT_NOT_REQUIRED_FOR_SESSION' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_excluded_student_registration() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER guard_excluded_student_attendance BEFORE INSERT OR UPDATE OF student_id,session_id ON public.attendance
FOR EACH ROW EXECUTE FUNCTION public.guard_excluded_student_registration();
CREATE OR REPLACE TRIGGER guard_excluded_student_points BEFORE INSERT OR UPDATE OF student_id,group_id,session_date,status ON public.pending_session_points
FOR EACH ROW EXECUTE FUNCTION public.guard_excluded_student_registration();

DO $patch$
DECLARE
  def text;
  changed text;
BEGIN
  def:=pg_get_functiondef('public.get_board_group_students(uuid,date)'::regprocedure);
  IF position('session_attendance_exclusions' in def)=0 THEN
    changed:=replace(def,'WHERE public.student_is_in_group(s.id,p_group_id,p_session_date)',
      'WHERE public.student_is_in_group(s.id,p_group_id,p_session_date)
        AND NOT EXISTS (SELECT 1 FROM public.session_attendance_exclusions e
          WHERE e.group_id=p_group_id AND e.session_date=p_session_date AND e.student_id=s.id AND e.is_excluded)');
    IF def=changed THEN RAISE EXCEPTION 'board roster definition changed'; END IF;
    EXECUTE changed;
  END IF;

  def:=replace(pg_get_functiondef('public.save_attendance_batch_atomic(uuid,jsonb)'::regprocedure),chr(13),'');
  IF position('session_attendance_exclusions' in def)=0 THEN
    changed:=replace(def,'  v_already_completed := v_session.status = ''completed'';',
      '  PERFORM public.lock_attendance_roster(v_session.group_id,v_session.session_date);
  v_already_completed := v_session.status = ''completed'';');
    changed:=replace(changed,'    ) ids;',
      '    ) ids
    WHERE NOT EXISTS (SELECT 1 FROM public.session_attendance_exclusions e
      WHERE e.group_id=v_session.group_id AND e.session_date=v_session.session_date AND e.student_id=ids.student_id AND e.is_excluded);');
    IF position('session_attendance_exclusions' in changed)=0 OR position('lock_attendance_roster' in changed)=0
    THEN RAISE EXCEPTION 'atomic roster definition changed'; END IF;
    EXECUTE changed;
  END IF;
END;
$patch$;
