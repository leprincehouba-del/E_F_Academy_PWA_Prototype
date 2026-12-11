CREATE OR REPLACE FUNCTION public.academy_chat_inbox_identity()
RETURNS TABLE (
  parent_id uuid,parent_name text,last_sent_at timestamptz,last_kind text,last_body text,
  phone_ending text,students jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT i.parent_id,nullif(btrim(i.parent_name),''),i.last_sent_at,i.last_kind,i.last_body,
    CASE WHEN length(phone.digits)>=4 THEN right(phone.digits,4) END,
    coalesce(children.students,'[]'::jsonb)
  FROM public.academy_chat_inbox() i
  JOIN public.user_profiles p ON p.id=i.parent_id
  CROSS JOIN LATERAL (
    SELECT regexp_replace(coalesce(p.phone,''),'[^0-9]','','g') AS digits
  ) phone
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('name',s.full_name,'group',g.name) ORDER BY s.full_name,s.id) AS students
    FROM public.students s LEFT JOIN public.groups g ON g.id=s.group_id
    WHERE s.is_active AND phone.digits<>''
      AND regexp_replace(coalesce(s.parent_phone,''),'[^0-9]','','g')=phone.digits
  ) children ON true
  ORDER BY i.last_sent_at DESC,i.parent_id;
$$;

REVOKE ALL ON FUNCTION public.academy_chat_inbox_identity() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.academy_chat_inbox_identity() TO authenticated;
