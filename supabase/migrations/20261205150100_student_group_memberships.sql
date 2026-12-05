ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS one_off_date date,
  ADD COLUMN IF NOT EXISTS one_off_billing text
    CHECK (one_off_billing IN ('free', 'separate', 'package'));
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS school_grade text;

CREATE TABLE IF NOT EXISTS public.student_group_memberships (
  student_id uuid NOT NULL REFERENCES public.students(id),
  group_id uuid NOT NULL REFERENCES public.groups(id),
  starts_on date NOT NULL,
  ends_on date CHECK (ends_on >= starts_on),
  PRIMARY KEY (student_id, group_id, starts_on)
);
CREATE INDEX IF NOT EXISTS student_group_memberships_group_dates
  ON public.student_group_memberships(group_id, starts_on, ends_on);
ALTER TABLE public.student_group_memberships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_group_memberships FROM anon, authenticated;
GRANT SELECT ON public.student_group_memberships TO authenticated;
DROP POLICY IF EXISTS staff_read_student_memberships ON public.student_group_memberships;
CREATE POLICY staff_read_student_memberships ON public.student_group_memberships
FOR SELECT TO authenticated USING (
  public.is_owner() OR public.is_screen_board_account()
  OR public.has_any_permission(ARRAY['students_view','attendance_view','attendance_edit','points_view','points_edit'])
);

CREATE OR REPLACE FUNCTION public.student_is_in_group(p_student uuid, p_group uuid, p_date date, p_start time DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.students st
    JOIN public.groups g ON g.id = p_group
    WHERE st.id = p_student AND st.is_active
      AND (g.one_off_date IS NULL OR g.one_off_date = p_date)
      AND (p_start IS NULL OR st.created_at IS NULL OR st.created_at <= (p_date + p_start) AT TIME ZONE 'Africa/Cairo')
      AND (st.group_id = p_group OR EXISTS (
        SELECT 1 FROM public.student_group_memberships m
        WHERE m.student_id = st.id AND m.group_id = p_group
          AND m.starts_on <= p_date AND (m.ends_on IS NULL OR p_date < m.ends_on)
      ))
  );
$$;
REVOKE ALL ON FUNCTION public.student_is_in_group(uuid, uuid, date, time) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_student_group_profile(
  p_student uuid, p_name text, p_school text, p_phone text, p_primary_group uuid,
  p_school_grade text, p_additional_groups uuid[]
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'OWNER_PERMISSION_REQUIRED' USING ERRCODE='42501'; END IF;
  IF nullif(trim(p_name), '') IS NULL
    OR (p_school_grade IS NOT NULL AND p_school_grade !~ '^(kg|primary_[1-6]|prep_[1-3]|secondary_[1-3])$')
    OR NOT EXISTS (SELECT 1 FROM public.groups WHERE id=p_primary_group AND is_active AND one_off_date IS NULL)
    OR EXISTS (
      SELECT 1 FROM unnest(p_additional_groups) AS picked(id)
      WHERE NOT EXISTS (SELECT 1 FROM public.groups g WHERE g.id=picked.id AND g.is_active AND g.one_off_date IS NULL)
    ) THEN RAISE EXCEPTION 'INVALID_STUDENT_GROUP_PROFILE'; END IF;
  UPDATE public.students SET full_name=trim(p_name), school_name=p_school,
    parent_phone=p_phone, group_id=p_primary_group, school_grade=p_school_grade WHERE id=p_student AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'STUDENT_NOT_FOUND'; END IF;
  UPDATE public.student_group_memberships m SET ends_on=v_today
  FROM public.groups g WHERE g.id=m.group_id AND g.one_off_date IS NULL
    AND m.student_id=p_student AND m.ends_on IS NULL
    AND (m.group_id=p_primary_group OR NOT (m.group_id=ANY(coalesce(p_additional_groups, ARRAY[]::uuid[]))));
  INSERT INTO public.student_group_memberships(student_id, group_id, starts_on)
  SELECT DISTINCT p_student, picked.id, v_today FROM unnest(p_additional_groups) AS picked(id)
  WHERE picked.id<>p_primary_group AND NOT EXISTS (
    SELECT 1 FROM public.student_group_memberships m WHERE m.student_id=p_student AND m.group_id=picked.id AND m.ends_on IS NULL
  )
  ON CONFLICT (student_id,group_id,starts_on) DO UPDATE SET ends_on=NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.save_student_group_profile(uuid,text,text,text,uuid,text,uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_student_group_profile(uuid,text,text,text,uuid,text,uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_one_off_class(
  p_id uuid, p_name text, p_date date, p_time time, p_billing text, p_price numeric, p_students uuid[]
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_roster uuid[];
  v_group public.groups%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN RAISE EXCEPTION 'OWNER_PERMISSION_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_id IS NULL OR nullif(trim(p_name),'') IS NULL OR length(trim(p_name))>120
    OR p_date IS NULL OR p_date<(now() AT TIME ZONE 'Africa/Cairo')::date OR p_time IS NULL
    OR p_billing IS NULL OR p_billing NOT IN ('free','separate','package')
    OR (p_billing='separate' AND coalesce(p_price,0)<=0)
    OR coalesce(p_price,0)>10000 THEN RAISE EXCEPTION 'INVALID_ONE_OFF_CLASS'; END IF;
  SELECT array_agg(DISTINCT id ORDER BY id) INTO v_roster FROM unnest(p_students) AS picked(id) WHERE id IS NOT NULL;
  IF coalesce(cardinality(v_roster),0)=0 OR EXISTS (
    SELECT 1 FROM unnest(v_roster) AS picked(id)
    WHERE NOT EXISTS (SELECT 1 FROM public.students st WHERE st.id=picked.id AND st.is_active
      AND (st.created_at IS NULL OR st.created_at <= (p_date+p_time) AT TIME ZONE 'Africa/Cairo'))
  ) THEN RAISE EXCEPTION 'INVALID_ONE_OFF_ROSTER'; END IF;
  SELECT g.* INTO v_group FROM public.students st JOIN public.groups g ON g.id=st.group_id WHERE st.id=v_roster[1];
  INSERT INTO public.groups(id, code, name, stage, grade, start_time, session_price, one_off_date, one_off_billing)
  VALUES(p_id,'extra_'||p_id::text,trim(p_name),v_group.stage,v_group.grade,p_time,
    CASE WHEN p_billing='separate' THEN p_price ELSE 0 END,p_date,p_billing)
  ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.groups g WHERE g.id=p_id AND g.one_off_date=p_date AND g.one_off_billing=p_billing
      AND g.name=trim(p_name) AND g.start_time=p_time AND g.session_price=CASE WHEN p_billing='separate' THEN p_price ELSE 0 END)
      AND v_roster=(SELECT array_agg(m.student_id ORDER BY m.student_id) FROM public.student_group_memberships m WHERE m.group_id=p_id)
    THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'ONE_OFF_CLASS_CONFLICT';
  END IF;
  INSERT INTO public.group_schedules(group_id,day_name,start_time)
  VALUES(p_id,(ARRAY['الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت','الأحد'])[EXTRACT(ISODOW FROM p_date)::integer],p_time);
  INSERT INTO public.student_group_memberships(student_id,group_id,starts_on,ends_on)
  SELECT id,p_id,p_date,p_date+1 FROM unnest(v_roster) AS picked(id);
  RETURN p_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_one_off_class(uuid,text,date,time,text,numeric,uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_one_off_class(uuid,text,date,time,text,numeric,uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_board_group_students(p_group_id uuid, p_session_date date)
RETURNS TABLE (id uuid, full_name text, due_sessions_count smallint, points_balance numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.is_screen_board_account() AND NOT public.is_owner() THEN
    RAISE EXCEPTION 'TEACHER_BOARD_ACCOUNT_REQUIRED' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT s.id,s.full_name,s.due_sessions_count,s.points_balance FROM public.students s
  WHERE public.student_is_in_group(s.id,p_group_id,p_session_date)
  ORDER BY s.points_balance DESC,s.full_name,s.id;
END;
$$;
REVOKE ALL ON FUNCTION public.get_board_group_students(uuid,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_board_group_students(uuid,date) TO authenticated;

-- Keep the existing atomic save, payment, role checks and legacy client signatures.
-- Abort deployment if a required change no longer matches the deployed function.
DO $migration$
DECLARE
  def text;
  changed text;
BEGIN
  def:=pg_get_functiondef('public.session_accepts_student(uuid,uuid)'::regprocedure);
  changed:=replace(def,'st.group_id = se.group_id','public.student_is_in_group(st.id,se.group_id,se.session_date)');
  IF def=changed AND position('public.student_is_in_group' in def)=0 THEN RAISE EXCEPTION 'session eligibility definition changed'; END IF;
  EXECUTE changed;

  def:=pg_get_functiondef('public.save_attendance_batch_atomic(uuid,jsonb)'::regprocedure);
  changed:=replace(def,'st.group_id = v_session.group_id',
    'public.student_is_in_group(st.id,v_session.group_id,v_session.session_date,coalesce(v_session.start_time,time ''00:00''))');
  changed:=replace(changed,'IF v_status IN (''absent'', ''excused'') THEN v_payment := ''free''; END IF;',
    'IF v_status IN (''absent'', ''excused'') OR EXISTS (SELECT 1 FROM public.groups g WHERE g.id=v_session.group_id AND g.one_off_billing=''free'') THEN v_payment := ''free''; END IF;');
  IF def=changed AND position('public.student_is_in_group' in def)=0 THEN RAISE EXCEPTION 'atomic attendance definition changed'; END IF;
  EXECUTE changed;

  def:=pg_get_functiondef('public.save_package_attendance_if_available(uuid,uuid,text,text,integer,jsonb,text)'::regprocedure);
  IF position('one_off_billing' in def)=0 THEN
    changed:=replace(def,'  SELECT p.* INTO v_package FROM public.student_session_packages p',
      '  IF EXISTS (SELECT 1 FROM public.groups g WHERE g.id=v_session_group_id AND g.one_off_billing IN (''free'',''separate'')) THEN RETURN jsonb_build_object(''handled'',false,''used_package'',false); END IF;
  SELECT p.* INTO v_package FROM public.student_session_packages p');
    changed:=replace(changed,'  IF NOT FOUND THEN RETURN jsonb_build_object(''handled'',false,''used_package'',false,''remaining_sessions'',0); END IF;',
      '  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.groups g WHERE g.id=v_session_group_id AND g.one_off_billing=''package'') THEN RAISE EXCEPTION ''NO_PACKAGE_FOR_EXTRA_CLASS''; END IF;
    RETURN jsonb_build_object(''handled'',false,''used_package'',false,''remaining_sessions'',0);
  END IF;');
    IF position('NO_PACKAGE_FOR_EXTRA_CLASS' in changed)=0 OR position('one_off_billing IN' in changed)=0
    THEN RAISE EXCEPTION 'package attendance definition changed'; END IF;
    EXECUTE changed;
  END IF;
END;
$migration$;

CREATE OR REPLACE FUNCTION public.verify_one_off_session_date()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.groups g WHERE g.id=NEW.group_id AND g.one_off_date IS NOT NULL
    AND (g.one_off_date<>NEW.session_date OR g.start_time<>NEW.start_time OR g.session_price<>NEW.price)) THEN
    RAISE EXCEPTION 'SESSION_NOT_ON_SCHEDULE' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.verify_one_off_session_date() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_verify_one_off_session_date ON public.sessions;
CREATE TRIGGER trg_verify_one_off_session_date
BEFORE INSERT OR UPDATE OF group_id, session_date, start_time, price ON public.sessions
FOR EACH ROW EXECUTE FUNCTION public.verify_one_off_session_date();

-- New group-aware overloads preserve legacy clients that only know the primary group.
DO $points$
DECLARE
  def text;
  changed text;
BEGIN
  def:=replace(pg_get_functiondef('public.queue_screen_teacher_board_point_with_reason(uuid,numeric,text,date,text)'::regprocedure),chr(13),'');
  changed:=replace(def,'p_reason_key text)', 'p_reason_key text, p_group_id uuid)');
  changed:=replace(changed,'WHERE s.id = p_student_id AND coalesce(s.is_active, true) = true;',
    'WHERE s.id = p_student_id AND coalesce(s.is_active, true) = true;
  IF p_group_id IS NOT NULL THEN
    v_group_id := CASE WHEN public.student_is_in_group(p_student_id,p_group_id,p_session_date) THEN p_group_id END;
  END IF;');
  IF position('public.student_is_in_group' in changed)=0 OR position('p_group_id uuid' in changed)=0
  THEN RAISE EXCEPTION 'board points definition changed'; END IF;
  EXECUTE changed;

  def:=replace(pg_get_functiondef('public.queue_manager_points(uuid,numeric,text,text,text,date)'::regprocedure),chr(13),'');
  changed:=replace(def,'p_session_date date)', 'p_session_date date, p_group_id uuid)');
  changed:=replace(changed,'where s.id = p_student_id;',
    'where s.id = p_student_id;
  IF p_group_id IS NOT NULL AND p_group_id IS DISTINCT FROM v_group_id THEN
    v_group_id := CASE WHEN public.student_is_in_group(p_student_id,p_group_id,p_session_date) THEN p_group_id END;
    p_reason_key := ''group:'' || p_group_id::text || '':'' || p_reason_key;
  END IF;');
  IF position('public.student_is_in_group' in changed)=0 OR position('p_group_id uuid' in changed)=0
  THEN RAISE EXCEPTION 'manager points definition changed'; END IF;
  EXECUTE changed;

  def:=replace(pg_get_functiondef('public.queue_manager_points_authorized(uuid,numeric,text,text,text,date)'::regprocedure),chr(13),'');
  changed:=replace(def,'p_session_date date)', 'p_session_date date, p_group_id uuid)');
  changed:=replace(changed,'and s.is_active = true;',
    'and s.is_active = true;
  IF p_group_id IS NOT NULL THEN
    v_group_id := CASE WHEN public.student_is_in_group(p_student_id,p_group_id,p_session_date) THEN p_group_id END;
  END IF;');
  changed:=replace(changed, E'    p_session_date\n  );', E'    p_session_date,\n    v_group_id\n  );');
  IF position('public.student_is_in_group' in changed)=0 OR position('p_group_id uuid' in changed)=0
    OR position(E'p_session_date,\n    v_group_id' in changed)=0
  THEN RAISE EXCEPTION 'manager points permission definition changed'; END IF;
  EXECUTE changed;
END;
$points$;
REVOKE ALL ON FUNCTION public.queue_manager_points(uuid,numeric,text,text,text,date,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.queue_manager_points_authorized(uuid,numeric,text,text,text,date,uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.queue_screen_teacher_board_point_with_reason(uuid,numeric,text,date,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.queue_manager_points_authorized(uuid,numeric,text,text,text,date,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.queue_screen_teacher_board_point_with_reason(uuid,numeric,text,date,text,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_parent_child_schedule(p_child_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_primary uuid;
  v_name text;
  v_today date:=(now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  SELECT s.group_id,g.name INTO v_primary,v_name
  FROM public.students s JOIN public.groups g ON g.id=s.group_id
  JOIN public.user_profiles u ON u.id=auth.uid() AND u.role='parent' AND u.is_active
  WHERE s.id=p_child_id AND s.is_active AND nullif(regexp_replace(u.phone,'[^0-9]','','g'),'') IS NOT NULL
    AND regexp_replace(s.parent_phone,'[^0-9]','','g')=regexp_replace(u.phone,'[^0-9]','','g');
  IF NOT FOUND THEN RAISE EXCEPTION 'Not authorized for this child' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('child_id',p_child_id,'group_id',v_primary,'group_name',v_name,'schedules',coalesce((
    SELECT jsonb_agg(jsonb_build_object('id',slot.id,'day_name',slot.day_name,
      'start_time',slot.start_time,'group_name',g.name,'session_date',g.one_off_date)
      ORDER BY g.one_off_date NULLS FIRST,slot.day_name,slot.start_time)
    FROM public.group_schedules slot JOIN public.groups g ON g.id=slot.group_id
    WHERE slot.is_active AND g.is_active AND (
      (g.one_off_date IS NULL AND g.id=v_primary) OR EXISTS (
        SELECT 1 FROM public.student_group_memberships m
        WHERE m.student_id=p_child_id AND m.group_id=g.id AND
          ((g.one_off_date IS NULL AND m.starts_on<=v_today AND (m.ends_on IS NULL OR v_today<m.ends_on))
          OR (g.one_off_date>=v_today AND m.starts_on=g.one_off_date))
      )
    )
  ),'[]'::jsonb));
END;
$$;

DO $parent$
DECLARE
  def text:=replace(pg_get_functiondef('public.get_parent_dashboard()'::regprocedure),chr(13),'');
  changed text;
BEGIN
  IF position('group_for_session' in def)>0 THEN RETURN; END IF;
  changed:=replace(def, '''group_name'', child_data.group_name,', '''group_name'', child_data.group_name, ''group_id'', child_data.group_id,');
  changed:=replace(changed, '      academy_group.grade,', '      coalesce(student.school_grade,academy_group.grade) as grade,');
  changed:=replace(changed, 'coalesce(other_group.grade, other_group.stage) =', 'coalesce(other_student.school_grade,other_group.grade,other_group.stage) =');
  changed:=replace(changed, 'coalesce(academy_group.grade, academy_group.stage)', 'coalesce(student.school_grade,academy_group.grade,academy_group.stage)');
  changed:=replace(changed, '''start_time'', academy_session.start_time,', '''start_time'', academy_session.start_time,
              ''group_id'', academy_session.group_id,
              ''group_name'', group_for_session.name,');
  changed:=replace(changed,'        where attendance_row.student_id = student.id',
    '        JOIN public.groups group_for_session ON group_for_session.id=academy_session.group_id
        where attendance_row.student_id = student.id');
  IF position('group_for_session.name' in changed)=0 OR position('JOIN public.groups group_for_session' in changed)=0
    THEN RAISE EXCEPTION 'parent dashboard definition changed'; END IF;
  EXECUTE changed;
END;
$parent$;

CREATE OR REPLACE FUNCTION public.verify_one_off_attendance_billing()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_billing text;
BEGIN
  SELECT g.one_off_billing INTO v_billing
  FROM public.sessions se JOIN public.groups g ON g.id=se.group_id WHERE se.id=NEW.session_id;
  IF v_billing IS NULL THEN RETURN NEW; END IF;
  IF (v_billing='free' AND (coalesce(NEW.charge_amount,0)<>0 OR coalesce(NEW.paid_amount,0)<>0))
    OR (v_billing IN ('free','separate') AND coalesce(NEW.package_consumed,false))
    OR (v_billing='package' AND NEW.attendance_status IN ('present','late') AND NOT coalesce(NEW.package_consumed,false))
  THEN RAISE EXCEPTION 'ONE_OFF_BILLING_MISMATCH' USING ERRCODE='23514'; END IF;
  IF v_billing='free' THEN NEW.payment_status:='free'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.verify_one_off_attendance_billing() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_verify_one_off_attendance_billing ON public.attendance;
CREATE TRIGGER trg_verify_one_off_attendance_billing
BEFORE INSERT OR UPDATE OF session_id,attendance_status,payment_status,charge_amount,paid_amount,package_consumed ON public.attendance
FOR EACH ROW EXECUTE FUNCTION public.verify_one_off_attendance_billing();

DO $lesson$
DECLARE
  def text:=replace(pg_get_functiondef('public.get_parent_lesson_contents(uuid)'::regprocedure),chr(13),'');
  changed text;
BEGIN
  IF position('public.student_is_in_group' in def)>0 THEN RETURN; END IF;
  changed:=replace(def, '      lc.lesson_date,', '      lc.lesson_date,
      lc.group_id,');
  changed:=replace(changed, 'WHERE lc.group_id = v_group_id',
    'WHERE (lc.group_id = v_group_id OR public.student_is_in_group(p_student_id,lc.group_id,lc.lesson_date))');
  IF position('public.student_is_in_group' in changed)=0 OR position('      lc.group_id,' in changed)=0
  THEN RAISE EXCEPTION 'parent lesson definition changed'; END IF;
  EXECUTE changed;
END;
$lesson$;
