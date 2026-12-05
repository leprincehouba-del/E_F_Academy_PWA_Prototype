BEGIN;
DO $test$
DECLARE
  owner_id constant uuid:='11111111-1111-1111-1111-111111111111';
  manager_id constant uuid:='22222222-2222-2222-2222-222222222222';
  d date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  weekday text := (ARRAY['الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت','الأحد'])[EXTRACT(ISODOW FROM d)::integer];
  grade_group uuid;
  foundation uuid;
  other_group uuid;
  pupil uuid;
  other_pupil uuid;
  free_group uuid:=gen_random_uuid();
  paid_group uuid:=gen_random_uuid();
  package_group uuid:=gen_random_uuid();
  session_id uuid;
  pkg uuid;
  roster jsonb;
  result jsonb;
  billing text;
  parent_id uuid := gen_random_uuid();
  gid uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.app_settings WHERE academy_name LIKE '%STAGING%') THEN RAISE EXCEPTION 'STAGING_MARKER_REQUIRED'; END IF;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  INSERT INTO public.groups(code,name,stage,grade,session_price) VALUES
    ('synthetic-regular','Regular','primary','primary_3',20) RETURNING id INTO grade_group;
  INSERT INTO public.groups(code,name,stage,grade,session_price) VALUES
    ('synthetic-foundation','Foundation','primary','primary_foundation_a',20) RETURNING id INTO foundation;
  INSERT INTO public.groups(code,name,stage,grade,session_price) VALUES
    ('synthetic-secondary','Secondary','secondary','secondary_1',30) RETURNING id INTO other_group;
  INSERT INTO public.group_schedules(group_id,day_name,start_time) VALUES(grade_group,weekday,'15:00'),(foundation,weekday,'16:00');
  INSERT INTO public.students(full_name, group_id, parent_phone, created_at) VALUES
    ('Synthetic pupil',grade_group,'01000000861',d-4) RETURNING id INTO pupil;
  INSERT INTO public.students(full_name, group_id, parent_phone, created_at) VALUES
    ('Synthetic other pupil',other_group,'01000000862',d-4) RETURNING id INTO other_pupil;
  PERFORM public.save_student_group_profile(pupil,'Synthetic pupil',NULL,'01000000861',grade_group,'primary_3',ARRAY[foundation,foundation]);
  IF NOT public.student_is_in_group(pupil,grade_group,d) OR NOT public.student_is_in_group(pupil,foundation,d)
    OR public.student_is_in_group(pupil,foundation,d-1) OR public.student_is_in_group(other_pupil,foundation,d) THEN
    RAISE EXCEPTION 'recurring membership dates or isolation failed';
  END IF;
  PERFORM public.create_one_off_class(free_group,'Free extra',d,'17:00','free',0,ARRAY[pupil,other_pupil,pupil]);
  PERFORM public.create_one_off_class(free_group,'Free extra',d,'17:00','free',0,ARRAY[pupil,other_pupil]);
  PERFORM public.create_one_off_class(paid_group,'Paid extra',d,'18:00','separate',18,ARRAY[pupil]);
  PERFORM public.create_one_off_class(package_group,'Package extra',d,'19:00','package',0,ARRAY[pupil]);
  IF (SELECT count(*) FROM public.get_board_group_students(free_group,d))<>2
    OR (SELECT count(*) FROM public.get_board_group_students(free_group,d+7))<>0 THEN
    RAISE EXCEPTION 'one-off roster date or dedup failed';
  END IF;
  UPDATE public.manager_permissions SET permissions='{"attendance_edit":true,"points_edit":true}' WHERE user_id=manager_id;
  PERFORM public.set_manager_points_session_access_for_attendance_editor(foundation,d,true);
  PERFORM public.set_manager_points_session_access_for_attendance_editor(grade_group,d,true);
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  SET LOCAL ROLE authenticated;
  result:=public.queue_manager_points_authorized(pupil,1,'participation','participation','Participation',d,foundation);
  IF result->>'queued' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'foundation point not queued: %',result; END IF;
  result:=public.queue_manager_points_authorized(pupil,2,'participation','participation','Participation',d,grade_group);
  IF result->>'queued' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'primary point not queued: %',result; END IF;
  BEGIN
    PERFORM public.queue_manager_points_authorized(other_pupil,1,'homework','homework','Homework',d,foundation);
    RAISE EXCEPTION 'non-member point accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'الطالب غير موجود' THEN RAISE; END IF;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  result:=public.queue_screen_teacher_board_point_with_reason(pupil,1,'teacher_board_testmulti00000001',d,'participation',free_group);
  IF result->>'success' IS DISTINCT FROM 'true' OR
    (SELECT count(DISTINCT group_id) FROM public.pending_session_points WHERE student_id=pupil AND session_date=d)<>3 THEN
    RAISE EXCEPTION 'points crossed groups: %',result;
  END IF;
  BEGIN
    INSERT INTO public.sessions(group_id,session_date,start_time,price) VALUES(free_group,d+7,'17:00',0);
    RAISE EXCEPTION 'extra class repeated a week later';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM<>'SESSION_NOT_ON_SCHEDULE' THEN RAISE; END IF;
  END;

  INSERT INTO public.student_session_packages(student_id,sessions_total,sessions_remaining,unit_price,amount_paid,payment_method,starts_on,purchased_at,purchase_token)
    VALUES(pupil,2,2,20,40,'cash',d-2,d-2,gen_random_uuid()) RETURNING id INTO pkg;
  PERFORM set_config('request.jwt.claim.sub',manager_id::text,true);
  SET LOCAL ROLE authenticated;
  FOR gid,billing IN SELECT id,one_off_billing FROM public.groups WHERE id=ANY(ARRAY[free_group,paid_group,package_group])
      ORDER BY start_time LOOP
    INSERT INTO public.sessions(group_id,session_date,start_time,price)
      SELECT id,one_off_date,start_time,session_price FROM public.groups WHERE id=gid RETURNING id INTO session_id;
    SELECT jsonb_agg(jsonb_build_object('student_id',m.student_id,'attendance_status','present','payment_status','paid',
      'points_change',0,'points_details','[]'::jsonb)) INTO roster FROM public.student_group_memberships m WHERE m.group_id=gid;
    result:=public.save_attendance_batch_atomic(session_id,roster);
    IF result->>'completed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'extra class close failed %: %',billing,result; END IF;
    IF public.save_attendance_batch_atomic(session_id,roster)->>'same_payload' IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION 'extra class retry not idempotent %',billing;
    END IF;
  END LOOP;
  RESET ROLE;
  INSERT INTO auth.users VALUES(parent_id);
  INSERT INTO public.user_profiles(id,phone,full_name,role) VALUES(parent_id,'01000000861','Synthetic linked parent','parent');
  PERFORM set_config('request.jwt.claim.sub',parent_id::text,true);
  SET LOCAL ROLE authenticated;
  IF (SELECT count(*) FROM jsonb_array_elements(public.get_parent_child_schedule(pupil)->'schedules'))<>5
    OR (SELECT count(*) FROM jsonb_array_elements(public.get_parent_dashboard()->'children'->0->'sessions') AS item
        WHERE item->>'group_name' IN ('Free extra','Paid extra','Package extra'))<>3 THEN
    RAISE EXCEPTION 'parent group schedule or same-day attendance missing';
  END IF;
  BEGIN
    PERFORM public.get_parent_child_schedule(other_pupil);
    RAISE EXCEPTION 'another parent can read the student schedule';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  IF (SELECT sessions_remaining FROM public.student_session_packages WHERE id=pkg)<>1
    OR (SELECT count(*) FROM public.payments WHERE student_id=pupil AND amount=18)<>1
    OR (SELECT count(*) FROM public.attendance WHERE student_id=pupil)<>3
    OR EXISTS (SELECT 1 FROM public.attendance a JOIN public.sessions se ON se.id=a.session_id
      WHERE se.group_id=free_group AND (a.charge_amount<>0 OR a.payment_status<>'free')) THEN
    RAISE EXCEPTION 'free, separate and package billing were not isolated';
  END IF;
END;
$test$;
ROLLBACK;
