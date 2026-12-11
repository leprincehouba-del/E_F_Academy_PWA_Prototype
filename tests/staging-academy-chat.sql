BEGIN;
DO $test$
DECLARE
  owner_id uuid:='11111111-1111-1111-1111-111111111111';
  employee_id uuid:='22222222-2222-2222-2222-222222222222';
  parent_one uuid:=gen_random_uuid();
  parent_two uuid:=gen_random_uuid();
  board_id uuid:=gen_random_uuid();
  text_id uuid:=gen_random_uuid();
  reply_id uuid:=gen_random_uuid();
  file_id uuid:=gen_random_uuid();
  path text;
  v_group uuid;
BEGIN
  INSERT INTO auth.users(id) VALUES(parent_one),(parent_two),(board_id);
  INSERT INTO public.user_profiles(id,phone,full_name,role) VALUES
    (parent_one,'01000800400','Synthetic first parent','parent'),
    (parent_two,'01000800401','Synthetic second parent','parent'),
    (board_id,'01000800402','Synthetic screen','screen');
  INSERT INTO public.groups(code,name,stage,grade,session_price)
    VALUES('chat-identity-test','رابعة','primary','primary_4',15) RETURNING id INTO v_group;
  INSERT INTO public.students(full_name,group_id,parent_phone)
    VALUES('طالب للمحادثة',v_group,'01000800400'),('طالب لحساب آخر',v_group,'01000800401');
  PERFORM set_config('request.jwt.claim.sub',parent_one::text,true);
  SET LOCAL ROLE authenticated;
  PERFORM public.academy_chat_prepare(parent_one,text_id,'مرحبا','text');
  PERFORM public.academy_chat_prepare(parent_one,text_id,'مرحبا','text');
  IF (SELECT count(*) FROM public.academy_chat_history(parent_one))<>1 THEN RAISE EXCEPTION 'repeat created two messages'; END IF;
  path:=public.academy_chat_prepare(parent_one,file_id,'','pdf','application/pdf','اختبار.pdf',11)->>'path';
  IF NOT public.academy_chat_file_access(path,true) OR public.academy_chat_file_access(path,false) THEN
    RAISE EXCEPTION 'private draft or upload ownership failed';
  END IF;
  BEGIN
    PERFORM public.academy_chat_finish(file_id);
    RAISE EXCEPTION 'message published without upload';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'CHAT_ATTACHMENT_NOT_UPLOADED' THEN RAISE; END IF;
  END;
  INSERT INTO storage.objects(bucket_id,name,metadata)
    VALUES('academy-chat',path,'{"size":11,"mimetype":"application/pdf"}');
  PERFORM public.academy_chat_finish(file_id);
  PERFORM public.academy_chat_finish(file_id);
  IF NOT public.academy_chat_file_access(path,false) OR public.academy_chat_file_access(path,true) THEN
    RAISE EXCEPTION 'finished upload ownership failed';
  END IF;
  IF (SELECT count(*) FROM public.academy_chat_history(parent_one))<>2 THEN RAISE EXCEPTION 'PDF not finalized'; END IF;
  IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='academy-chat' AND name=path) THEN RAISE EXCEPTION 'authorized download blocked'; END IF;
  PERFORM set_config('request.jwt.claim.sub',parent_two::text,true);
  IF EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='academy-chat' AND name=path) THEN RAISE EXCEPTION 'foreign download allowed'; END IF;
  BEGIN
    PERFORM public.academy_chat_history(parent_one);
    RAISE EXCEPTION 'foreign history allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.academy_chat_inbox_identity();
    RAISE EXCEPTION 'parent inbox allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub',employee_id::text,true);
  IF (SELECT count(*) FROM public.academy_chat_inbox() i WHERE i.parent_id=parent_one)<>1 THEN RAISE EXCEPTION 'employee inbox failed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.academy_chat_inbox_identity() i WHERE i.parent_id=parent_one
    AND i.phone_ending='0400' AND jsonb_array_length(i.students)=1 AND i.students->0->>'name'='طالب للمحادثة'
    AND i.students->0->>'group'='رابعة') THEN
    RAISE EXCEPTION 'chat account student identity does not match';
  END IF;
  PERFORM public.academy_chat_prepare(parent_one,reply_id,'أهلا','text');
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  IF (SELECT count(*) FROM public.academy_chat_history(parent_one))<>3
    OR NOT public.academy_chat_file_access(path,false) THEN RAISE EXCEPTION 'owner inbox or reply failed'; END IF;
  PERFORM set_config('request.jwt.claim.sub',board_id::text,true);
  BEGIN
    PERFORM public.academy_chat_history(parent_one);
    RAISE EXCEPTION 'screen history allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
END;
$test$;
ROLLBACK;
