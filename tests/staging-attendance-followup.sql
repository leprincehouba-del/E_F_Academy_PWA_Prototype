BEGIN;
DO $test$
DECLARE
  v_owner uuid:='11111111-1111-1111-1111-111111111111';
  v_staff uuid:='22222222-2222-2222-2222-222222222222';
  v_group uuid;
  v_student uuid;
  v_date date:=(now() AT TIME ZONE 'Africa/Cairo')::date-1;
  v_balance jsonb;
BEGIN
  INSERT INTO public.groups(code,name,stage,grade,session_price)
    VALUES('followup-test','Followup test','primary','primary_4',15) RETURNING id INTO v_group;
  INSERT INTO public.students(full_name,group_id,parent_phone,created_at)
    VALUES('Followup student',v_group,'01000800560',v_date-20) RETURNING id INTO v_student;
  INSERT INTO public.student_session_packages(student_id,sessions_total,sessions_remaining,unit_price,amount_paid,payment_method,starts_on,purchased_at,purchase_token,status)
    VALUES(v_student,8,0,15,120,'cash',v_date-20,v_date-20,gen_random_uuid(),'depleted');
  INSERT INTO public.pending_session_points(student_id,group_id,session_date,points,reason_key,reason_type,reason_text,status,created_by)
    VALUES(v_student,v_group,v_date,5,'participation','participation','Participation','approved',v_owner),
      (v_student,v_group,v_date+1,2,'participation','participation','Participation','pending',v_owner);
  PERFORM set_config('request.jwt.claim.sub',v_staff::text,true);
  SET LOCAL ROLE authenticated;
  v_balance:=public.get_student_session_package_balances(ARRAY[v_student])->0;
  IF v_balance->>'has_depleted_package' IS DISTINCT FROM 'true'
    OR (v_balance->>'remaining_sessions')::integer<>0 THEN RAISE EXCEPTION 'depleted badge would be missing'; END IF;
  IF (SELECT count(*) FROM public.get_attendance_sessions_to_finish() WHERE group_id=v_group AND students_with_points=1)<>1
    THEN RAISE EXCEPTION 'historical unclosed class missing or current date included'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  INSERT INTO public.sessions(group_id,session_date,start_time,price,status) VALUES(v_group,v_date,'16:00',15,'completed');
  IF EXISTS(SELECT 1 FROM public.get_attendance_sessions_to_finish() WHERE group_id=v_group)
    THEN RAISE EXCEPTION 'closed session remains in followup'; END IF;
END;
$test$;
ROLLBACK;
