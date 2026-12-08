CREATE TABLE IF NOT EXISTS public.academy_chat_threads (
  parent_id uuid PRIMARY KEY REFERENCES public.user_profiles(id)
);

CREATE TABLE IF NOT EXISTS public.academy_chat_messages (
  id uuid PRIMARY KEY,
  parent_id uuid NOT NULL REFERENCES public.academy_chat_threads(parent_id),
  sender_id uuid NOT NULL REFERENCES public.user_profiles(id),
  body text NOT NULL DEFAULT '',
  kind text NOT NULL CHECK (kind IN ('text','image','audio','pdf')),
  mime text,
  file_name text,
  object_path text UNIQUE,
  file_size integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS academy_chat_messages_timeline
  ON public.academy_chat_messages(parent_id,sent_at DESC,id DESC) WHERE sent_at IS NOT NULL;

ALTER TABLE public.academy_chat_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_chat_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.academy_chat_threads,public.academy_chat_messages FROM PUBLIC,anon,authenticated;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('academy-chat','academy-chat',false,15728640,ARRAY[
  'image/jpeg','image/png','image/webp','image/gif','application/pdf',
  'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/aac','audio/wav'
])
ON CONFLICT (id) DO UPDATE SET public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.academy_chat_is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles p WHERE p.id=auth.uid() AND p.is_active
      AND (p.role='owner' OR (p.role='manager' AND public.has_any_permission(ARRAY['attendance_edit','points_edit'])))
  );
$$;

CREATE OR REPLACE FUNCTION public.academy_chat_can_access(p_parent uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_profiles p WHERE p.id=p_parent AND p.role='parent' AND p.is_active
  ) AND (auth.uid()=p_parent OR public.academy_chat_is_staff());
$$;

CREATE OR REPLACE FUNCTION public.academy_chat_file_access(p_path text,p_write boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.academy_chat_messages m WHERE m.object_path=p_path
      AND public.academy_chat_can_access(m.parent_id)
      AND CASE WHEN p_write THEN m.sender_id=auth.uid() AND m.sent_at IS NULL
               ELSE m.sent_at IS NOT NULL END
  );
$$;

CREATE POLICY academy_chat_upload_own_draft ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id='academy-chat' AND public.academy_chat_file_access(name,true));
CREATE POLICY academy_chat_download_visible ON storage.objects FOR SELECT TO authenticated
USING (bucket_id='academy-chat' AND public.academy_chat_file_access(name,false));

CREATE OR REPLACE FUNCTION public.academy_chat_inbox()
RETURNS TABLE (parent_id uuid,parent_name text,last_sent_at timestamptz,last_kind text,last_body text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.academy_chat_is_staff() THEN
    RAISE EXCEPTION 'CHAT_ACCESS_DENIED' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT t.parent_id,p.full_name,m.sent_at,m.kind,m.body
  FROM public.academy_chat_threads t
  JOIN public.user_profiles p ON p.id=t.parent_id AND p.role='parent' AND p.is_active
  CROSS JOIN LATERAL (
    SELECT x.sent_at,x.kind,x.body FROM public.academy_chat_messages x
    WHERE x.parent_id=t.parent_id AND x.sent_at IS NOT NULL
    ORDER BY x.sent_at DESC,x.id DESC LIMIT 1
  ) m
  ORDER BY m.sent_at DESC,t.parent_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.academy_chat_history(
  p_parent uuid,p_before_at timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL
)
RETURNS TABLE (id uuid,body text,kind text,mime text,file_name text,object_path text,
  sent_at timestamptz,mine boolean,sender_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.academy_chat_can_access(p_parent) THEN
    RAISE EXCEPTION 'CHAT_ACCESS_DENIED' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT m.id,m.body,m.kind,m.mime,m.file_name,m.object_path,m.sent_at,m.sender_id=auth.uid(),p.full_name
  FROM public.academy_chat_messages m JOIN public.user_profiles p ON p.id=m.sender_id
  WHERE m.parent_id=p_parent AND m.sent_at IS NOT NULL
    AND (p_before_at IS NULL OR (m.sent_at,m.id)<(p_before_at,p_before_id))
  ORDER BY m.sent_at DESC,m.id DESC LIMIT 40;
END;
$$;

CREATE OR REPLACE FUNCTION public.academy_chat_prepare(
  p_parent uuid,p_id uuid,p_body text,p_kind text,p_mime text DEFAULT NULL,
  p_filename text DEFAULT NULL,p_size integer DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_body text:=trim(coalesce(p_body,''));
  v_path text;
  v_message public.academy_chat_messages%ROWTYPE;
BEGIN
  IF NOT public.academy_chat_can_access(p_parent) THEN
    RAISE EXCEPTION 'CHAT_ACCESS_DENIED' USING ERRCODE='42501';
  END IF;
  IF p_id IS NULL OR length(v_body)>4000 OR p_kind IS NULL OR p_kind NOT IN ('text','image','audio','pdf') THEN
    RAISE EXCEPTION 'CHAT_INVALID_MESSAGE';
  END IF;
  IF p_kind='text' THEN
    IF v_body !~ '[^[:space:]]' OR p_mime IS NOT NULL OR p_filename IS NOT NULL OR p_size IS NOT NULL THEN
      RAISE EXCEPTION 'CHAT_INVALID_MESSAGE';
    END IF;
  ELSE
    IF p_mime IS NULL OR p_size IS NULL OR p_size<1 OR p_size>15728640
      OR p_filename IS NULL OR length(p_filename) NOT BETWEEN 1 AND 180
      OR NOT (
        (p_kind='pdf' AND p_mime='application/pdf') OR
        (p_kind='image' AND p_mime IN ('image/jpeg','image/png','image/webp','image/gif')) OR
        (p_kind='audio' AND p_mime IN ('audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/aac','audio/wav'))
      ) THEN RAISE EXCEPTION 'CHAT_INVALID_ATTACHMENT'; END IF;
    v_path:=p_parent::text||'/'||p_id::text;
  END IF;
  IF auth.uid()=p_parent THEN
    INSERT INTO public.academy_chat_threads(parent_id) VALUES(p_parent) ON CONFLICT DO NOTHING;
  ELSIF NOT EXISTS(SELECT 1 FROM public.academy_chat_messages m WHERE m.parent_id=p_parent AND m.sent_at IS NOT NULL) THEN
    RAISE EXCEPTION 'CHAT_THREAD_NOT_STARTED';
  END IF;
  INSERT INTO public.academy_chat_messages(id,parent_id,sender_id,body,kind,mime,file_name,object_path,file_size,sent_at)
  VALUES(p_id,p_parent,auth.uid(),v_body,p_kind,p_mime,p_filename,v_path,p_size,
    CASE WHEN p_kind='text' THEN clock_timestamp() END)
  ON CONFLICT (id) DO NOTHING;
  SELECT m.* INTO v_message FROM public.academy_chat_messages m WHERE m.id=p_id;
  IF (v_message.parent_id,v_message.sender_id,v_message.body,v_message.kind,v_message.mime,v_message.file_name,v_message.file_size)
    IS DISTINCT FROM (p_parent,auth.uid(),v_body,p_kind,p_mime,p_filename,p_size) THEN
    RAISE EXCEPTION 'CHAT_MESSAGE_CONFLICT';
  END IF;
  RETURN jsonb_build_object('path',v_message.object_path,'sent',v_message.sent_at IS NOT NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.academy_chat_finish(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_message public.academy_chat_messages%ROWTYPE;
BEGIN
  SELECT m.* INTO v_message FROM public.academy_chat_messages m
  WHERE m.id=p_id AND m.sender_id=auth.uid() FOR UPDATE;
  IF NOT FOUND OR NOT public.academy_chat_can_access(v_message.parent_id) THEN
    RAISE EXCEPTION 'CHAT_ACCESS_DENIED' USING ERRCODE='42501';
  END IF;
  IF v_message.sent_at IS NOT NULL THEN RETURN; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id='academy-chat' AND o.name=v_message.object_path
      AND o.metadata->>'size'=v_message.file_size::text
      AND split_part(o.metadata->>'mimetype',';',1)=v_message.mime
  ) THEN RAISE EXCEPTION 'CHAT_ATTACHMENT_NOT_UPLOADED'; END IF;
  UPDATE public.academy_chat_messages SET sent_at=clock_timestamp() WHERE id=p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.academy_chat_is_staff(), public.academy_chat_can_access(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.academy_chat_file_access(text,boolean), public.academy_chat_inbox(),
  public.academy_chat_history(uuid,timestamptz,uuid), public.academy_chat_prepare(uuid,uuid,text,text,text,text,integer),
  public.academy_chat_finish(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.academy_chat_file_access(text,boolean), public.academy_chat_inbox(),
  public.academy_chat_history(uuid,timestamptz,uuid), public.academy_chat_prepare(uuid,uuid,text,text,text,text,integer),
  public.academy_chat_finish(uuid) TO authenticated;
