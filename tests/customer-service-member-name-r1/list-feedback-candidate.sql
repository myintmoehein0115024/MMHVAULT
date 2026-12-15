-- REVIEW CANDIDATE ONLY. DO NOT EXECUTE without separate exact approval.
-- No new function or grant. Existing admin authorization remains unchanged.
-- Source definition MD5: e4bcca5e2279e06cdfa53952d460fe47
BEGIN;
DO $guard$
BEGIN
  IF md5(pg_get_functiondef('mmh_admin.list_feedback(boolean,text,integer)'::regprocedure)) IS DISTINCT FROM 'e4bcca5e2279e06cdfa53952d460fe47' THEN
    RAISE EXCEPTION 'Original function definition has changed; stop';
  END IF;
END
$guard$;
CREATE OR REPLACE FUNCTION mmh_admin.list_feedback(p_admin boolean DEFAULT false, p_status text DEFAULT ''::text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null or not exists(select 1 from auth.users where id=uid) then
    raise insufficient_privilege using message='Sign in required';
  end if;
  if p_admin is null or (p_admin and not mmh_admin.is_admin()) then
    raise insufficient_privilege using message='Administrator access required';
  end if;
  if p_offset is null or p_offset<0 or p_offset>1000000
     or p_status is null or p_status not in ('','new','working','resolved') then
    raise exception 'Invalid filter';
  end if;

  select jsonb_build_object(
    'total',
      (
        select count(*)
        from mmh_admin.feedback f
        where (p_admin or f.user_id=uid)
          and (p_status='' or f.status=p_status)
          and (
            left(f.title,9) <> '[SUPPORT]'
            or f.created_at >= now() - case when p_admin then interval '72 hours' else interval '24 hours' end
          )
      ),
    'counts',
      (
        select jsonb_build_object(
          'new',count(*) filter(where f.status='new'),
          'working',count(*) filter(where f.status='working'),
          'resolved',count(*) filter(where f.status='resolved')
        )
        from mmh_admin.feedback f
        where (p_admin or f.user_id=uid)
          and (
            left(f.title,9) <> '[SUPPORT]'
            or f.created_at >= now() - case when p_admin then interval '72 hours' else interval '24 hours' end
          )
      ),
    'items',
      coalesce(
        (
          select jsonb_agg(case when p_admin and left(q.title,9) = '[SUPPORT]'
                              then to_jsonb(q) else to_jsonb(q) - 'display_name' end)
          from (
            select
              f.id,
              f.category,
              f.title,
              f.body,
              f.status,
              f.reply,
              f.created_at,
              f.updated_at,
              f.revision,
              f.rating,
              f.photos,
              case when p_admin then u.email else null end as email,
              case when p_admin then f.user_id else null end as user_id,
              case when p_admin then cp.customer_no else null end as customer_no,
              case when p_admin and left(f.title,9) = '[SUPPORT]'
                     and jsonb_typeof(u.raw_user_meta_data->'full_name') = 'string'
                   then left(nullif(btrim(u.raw_user_meta_data->>'full_name'),''),40)
                   else null end as display_name
            from mmh_admin.feedback f
            join auth.users u on u.id=f.user_id
            left join public.customer_profiles cp on cp.user_id=f.user_id
            where (p_admin or f.user_id=uid)
              and (p_status='' or f.status=p_status)
              and (
                left(f.title,9) <> '[SUPPORT]'
                or f.created_at >= now() - case when p_admin then interval '72 hours' else interval '24 hours' end
              )
            order by f.created_at desc,f.id
            limit 20 offset p_offset
          ) q
        ),
        '[]'::jsonb
      )
  )
  into result;

  return result;
end
$function$;
COMMIT;
