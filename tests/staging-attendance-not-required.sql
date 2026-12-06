BEGIN;
DO $test$
DECLARE
  v_owner constant uuid:='11111111-1111-1111-1111-111111111111';
  v_staff constant uuid:='22222222-2222-2222-2222-222222222222';
  v_date date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  v_day text := (ARRAY['الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت','الأحد'])[EXTRACT(ISODOW FROM v_date)::integer];
  v_grade uuid;
  v_foundation uuid;
  v_excluded uuid;
  v_present uuid;
  v_foundation_only uuid;
  v_session uuid;
  v_result jsonb;
  v_rows jsonb;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.app_settings WHERE academy_name LIKE '%STAGING%') THEN
    RAISE EXCEPTION 'STAGING_MARKER_REQUIRED';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  INSERT INTO public.groups(code,name,stage,grade,session_price)
    VALUES('test-exclusion-grade','Grade','primary','primary_5',20) RETURNING id INTO v_grade;
  INSERT INTO public.groups(code,name,stage,grade,session_price)
    VALUES('test-exclusion-foundation','Foundation','primary','primary_foundation_a',15) RETURNING id INTO v_foundation;
  INSERT INTO public.group_schedules(group_id,day_name,start_time)
    VALUES(v_grade,v_day,'14:00'),(v_foundation,v_day,'16:00');
  INSERT INTO public.students(full_name,group_id,parent_phone,created_at)
    VALUES('Test excluded',v_grade,'01000000261',v_date-5) RETURNING id INTO v_excluded;
  INSERT INTO public.students(full_name,group_id,parent_phone,created_at)
    VALUES('Test present',v_grade,'01000000262',v_date-5) RETURNING id INTO v_present;
  INSERT INTO public.students(full_name,group_id,school_grade,parent_phone,created_at)
    VALUES('Test foundation only',v_foundation,'primary_5','01000000263',v_date-5) RETURNING id INTO v_foundation_only;
  PERFORM public.save_student_group_profile(v_excluded,'Test excluded',NULL,'01000000261',v_grade,'primary_5',ARRAY[v_foundation]);
  PERFORM public.queue_screen_teacher_board_point_with_reason(v_excluded,1,'teacher_board_notrequired00001',v_date,'participation',v_grade);
  UPDATE public.manager_permissions SET permissions='{"attendance_edit":true}' WHERE user_id=v_staff;
  PERFORM set_config('request.jwt.claim.sub',v_staff::text,true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.set_session_attendance_exclusion(v_grade,v_date,v_excluded,true);
    RAISE EXCEPTION 'exclusion silently deleted pending points';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'EXCLUSION_HAS_PENDING_POINTS' THEN RAISE; END IF;
  END;
  PERFORM public.set_session_attendance_exclusion(v_grade,v_date,v_excluded,true,true);
  IF NOT EXISTS (SELECT 1 FROM public.get_session_attendance_exclusions(v_grade,v_date) e WHERE e=v_excluded) THEN
    RAISE EXCEPTION 'exclusion not persisted for employee';
  END IF;
  PERFORM public.set_session_attendance_exclusion(v_grade,v_date,v_excluded,false);
  IF EXISTS (SELECT 1 FROM public.get_session_attendance_exclusions(v_grade,v_date) e WHERE e=v_excluded) THEN
    RAISE EXCEPTION 're-inclusion not persisted';
  END IF;
  PERFORM public.set_session_attendance_exclusion(v_grade,v_date,v_excluded,true);
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  IF EXISTS (SELECT 1 FROM public.get_board_group_students(v_grade,v_date) WHERE id IN (v_excluded,v_foundation_only))
    OR NOT EXISTS (SELECT 1 FROM public.get_board_group_students(v_grade,v_date+1) WHERE id=v_excluded)
    OR (SELECT count(*) FROM public.get_board_group_students(v_foundation,v_date) WHERE id IN (v_excluded,v_foundation_only))<>2 THEN
    RAISE EXCEPTION 'board roster exclusion was applied to the wrong group or date';
  END IF;
  BEGIN
    PERFORM public.queue_screen_teacher_board_point_with_reason(v_excluded,1,'teacher_board_notrequired00002',v_date,'participation',v_grade);
    RAISE EXCEPTION 'excluded student accepted points';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM<>'STUDENT_NOT_REQUIRED_FOR_SESSION' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claim.sub',v_staff::text,true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.sessions(group_id,session_date,start_time,price)
    VALUES(v_grade,v_date,'14:00',20) RETURNING id INTO v_session;
  v_rows:=jsonb_build_array(jsonb_build_object('student_id',v_present,'attendance_status','present',
    'payment_status','paid','points_change',0,'points_details','[]'::jsonb));
  v_result:=public.save_attendance_batch_atomic(v_session,v_rows);
  IF v_result->>'completed' IS DISTINCT FROM 'true' OR
    public.save_attendance_batch_atomic(v_session,v_rows)->>'same_payload' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'session did not close/retry safely: %',v_result;
  END IF;
  BEGIN
    PERFORM public.set_session_attendance_exclusion(v_grade,v_date,v_excluded,false);
    RAISE EXCEPTION 'completed exclusion changed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'ATTENDANCE_ALREADY_SAVED' THEN RAISE; END IF;
  END;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM public.attendance WHERE session_id=v_session AND student_id=v_excluded)
    OR EXISTS (SELECT 1 FROM public.payments WHERE student_id=v_excluded)
    OR EXISTS (SELECT 1 FROM public.point_transactions WHERE student_id=v_excluded)
    OR (SELECT count(*) FROM public.attendance WHERE session_id=v_session)<>1 THEN
    RAISE EXCEPTION 'exclusion left attendance, payment or points';
  END IF;
END;
$test$;
ROLLBACK;
