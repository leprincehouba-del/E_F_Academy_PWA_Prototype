CREATE OR REPLACE FUNCTION public.get_attendance_sessions_to_finish()
RETURNS TABLE (group_id uuid,group_name text,session_date date,students_with_points bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  today_cairo date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_owner() OR public.has_any_permission(ARRAY['attendance_edit','attendance_view'])) THEN
    RAISE EXCEPTION 'ATTENDANCE_PERMISSION_DENIED' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT g.id,g.name,p.session_date,count(DISTINCT p.student_id)
  FROM public.pending_session_points p JOIN public.groups g ON g.id=p.group_id AND g.is_active
  WHERE p.session_date BETWEEN today_cairo-14 AND today_cairo-1 AND p.status IN ('pending','approved')
    AND NOT EXISTS (SELECT 1 FROM public.sessions se
      WHERE se.group_id=p.group_id AND se.session_date=p.session_date AND se.status IN ('completed','cancelled'))
  GROUP BY g.id,g.name,p.session_date
  ORDER BY p.session_date DESC,g.name,g.id;
END;
$$;
REVOKE ALL ON FUNCTION public.get_attendance_sessions_to_finish() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_attendance_sessions_to_finish() TO authenticated;

DO $package$
DECLARE
  def text:=pg_get_functiondef('public.get_student_session_package_balances(uuid[])'::regprocedure);
  changed text;
BEGIN
  IF position('has_depleted_package' in def)>0 THEN RETURN; END IF;
  changed:=replace(def,'AS first_purchased_at','AS first_purchased_at,
      coalesce(bool_or(p.status = ''depleted''),false) AS has_depleted_package');
  changed:=replace(changed,'''first_purchased_at'', first_purchased_at',
    '''first_purchased_at'', first_purchased_at,
        ''has_depleted_package'', has_depleted_package');
  IF position('AS has_depleted_package' in changed)=0 OR position('''has_depleted_package'', has_depleted_package' in changed)=0
  THEN RAISE EXCEPTION 'package balance definition changed'; END IF;
  EXECUTE changed;
END;
$package$;
