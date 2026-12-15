-- R51 REVIEW CANDIDATE, NOT A MIGRATION. DO NOT INSTALL WITHOUT SEPARATE APPROVAL.
-- Reconstructed from the R50 rollback-tested DDL; client grants removed.
-- Intentionally ends with ROLLBACK. No fixture creation, no credential or role login.
begin;
set local lock_timeout='2s';
set local statement_timeout='25s';
do $pre$ begin
if current_user<>'postgres' or exists(select 1 from pg_roles where rolname like 'mmh_guest_%' and rolcanlogin) or exists(select 1 from pg_roles where rolname='mmh_guest_admin_r50_owner') or exists(select 1 from pg_namespace where nspname='mmh_guest_admin_r50') or exists(select 1 from pg_proc where pronamespace='public'::regnamespace and proname like 'mmh_admin_guest_%') then raise exception 'R51 isolation guard';end if;
if (select md5(coalesce(string_agg(p.oid::text||':'||pg_get_functiondef(p.oid)||':'||coalesce(p.proacl::text,''),',' order by p.oid),'')) from pg_proc p where p.pronamespace='mmh_guest_support_r4'::regnamespace or p.oid='public.mmh_is_admin()'::regprocedure) is distinct from '3c6e992fdec8320b2c8662e689779190' then raise exception 'R51 staging baseline changed';end if;
end $pre$;
create role mmh_guest_admin_r50_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant mmh_guest_admin_r50_owner to postgres with set true;
create schema mmh_guest_admin_r50;
revoke all on schema mmh_guest_admin_r50 from public,anon,authenticated,service_role;
grant usage,create on schema mmh_guest_admin_r50 to mmh_guest_admin_r50_owner;
grant usage on schema mmh_guest_support_r4 to mmh_guest_admin_r50_owner;
grant execute on function mmh_guest_support_r4.staff_guest_list(integer,timestamptz),mmh_guest_support_r4.staff_guest_thread(uuid),mmh_guest_support_r4.staff_guest_photo(uuid,uuid),mmh_guest_support_r4.staff_guest_reply(uuid,text,text,text,text[],bytea[]) to mmh_guest_admin_r50_owner;
create function mmh_guest_admin_r50.authorized() returns boolean language sql stable security definer set search_path='' as $gate$
select coalesce(
 auth.uid() is not null and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false'
 and auth.jwt()->>'aal'='aal2' and public.mmh_is_admin()
 and case when auth.jwt()->>'exp' ~ '^[0-9]{1,12}$' then (auth.jwt()->>'exp')::numeric>extract(epoch from clock_timestamp()) else false end
 and exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id
 where u.id=auth.uid() and not u.is_anonymous and u.deleted_at is null and u.email_confirmed_at is not null
 and (u.banned_until is null or u.banned_until<=clock_timestamp()) and s.id::text=auth.jwt()->>'session_id'
 and s.aal::text='aal2' and (s.not_after is null or s.not_after>clock_timestamp())),false)
$gate$;
revoke all on function mmh_guest_admin_r50.authorized() from public,anon,authenticated,service_role;
grant execute on function mmh_guest_admin_r50.authorized() to mmh_guest_admin_r50_owner;
create function mmh_guest_admin_r50.list_op(p_limit integer) returns jsonb language plpgsql security definer set search_path='' as $op$ begin if mmh_guest_admin_r50.authorized() is distinct from true then raise insufficient_privilege; end if; if p_limit is null or p_limit<1 or p_limit>100 then raise exception 'invalid_request' using errcode='22023';end if;
return (select jsonb_build_object('ok',true,'threads',coalesce(jsonb_agg(jsonb_build_object('kind','Guest','id',g.guest_id,'email',g.email,'closed',g.closed,'lastMessageAt',floor(extract(epoch from g.last_message_at)*1000)::bigint) order by g.last_message_at desc,g.guest_id),'[]'::jsonb)) from mmh_guest_support_r4.staff_guest_list(p_limit,null) g); end $op$;
revoke all on function mmh_guest_admin_r50.list_op(integer) from public,anon,authenticated,service_role;
alter function mmh_guest_admin_r50.list_op(integer) owner to mmh_guest_admin_r50_owner;
create function public.mmh_admin_guest_list_r49(p_limit integer) returns jsonb language sql security invoker set search_path='' as $rpc$ select mmh_guest_admin_r50.list_op(p_limit) $rpc$;
revoke all on function public.mmh_admin_guest_list_r49(integer) from public,anon,authenticated,service_role;
create function mmh_guest_admin_r50.history_op(p_guest uuid) returns jsonb language plpgsql security definer set search_path='' as $op$ begin if mmh_guest_admin_r50.authorized() is distinct from true then raise insufficient_privilege; end if; if p_guest is null then raise exception 'invalid_request' using errcode='22023';end if;
return (select jsonb_build_object('ok',true,'kind','Guest','guestId',p_guest,'messages',coalesce(jsonb_agg(jsonb_build_object('id',m.message_id,'side',m.side,'text',m.body,'createdAt',floor(extract(epoch from m.created_at)*1000)::bigint,'photos',coalesce((select jsonb_agg(jsonb_build_object('id',x.id) order by x.ord) from unnest(m.photo_ids) with ordinality x(id,ord)),'[]'::jsonb)) order by m.created_at,m.message_id),'[]'::jsonb)) from mmh_guest_support_r4.staff_guest_thread(p_guest) m); end $op$;
revoke all on function mmh_guest_admin_r50.history_op(uuid) from public,anon,authenticated,service_role;
alter function mmh_guest_admin_r50.history_op(uuid) owner to mmh_guest_admin_r50_owner;
create function public.mmh_admin_guest_history_r49(p_guest uuid) returns jsonb language sql security invoker set search_path='' as $rpc$ select mmh_guest_admin_r50.history_op(p_guest) $rpc$;
revoke all on function public.mmh_admin_guest_history_r49(uuid) from public,anon,authenticated,service_role;
create function mmh_guest_admin_r50.photo_op(p_guest uuid,p_photo uuid) returns jsonb language plpgsql security definer set search_path='' as $op$ begin if mmh_guest_admin_r50.authorized() is distinct from true then raise insufficient_privilege; end if; if p_guest is null or p_photo is null then raise exception 'invalid_request' using errcode='22023';end if;
return coalesce((select jsonb_build_object('ok',true,'mime',x.mime,'base64',replace(encode(x.data,'base64'),chr(10),'')) from mmh_guest_support_r4.staff_guest_photo(p_guest,p_photo) x where x.mime in ('image/jpeg','image/png','image/webp') and octet_length(x.data) between 1 and 3145728),jsonb_build_object('ok',false,'code','not_found')); end $op$;
revoke all on function mmh_guest_admin_r50.photo_op(uuid,uuid) from public,anon,authenticated,service_role;
alter function mmh_guest_admin_r50.photo_op(uuid,uuid) owner to mmh_guest_admin_r50_owner;
create function public.mmh_admin_guest_photo_r49(p_guest uuid,p_photo uuid) returns jsonb language sql security invoker set search_path='' as $rpc$ select mmh_guest_admin_r50.photo_op(p_guest,p_photo) $rpc$;
revoke all on function public.mmh_admin_guest_photo_r49(uuid,uuid) from public,anon,authenticated,service_role;
create function mmh_guest_admin_r50.reply_op(p_guest uuid,p_request uuid,p_text text) returns jsonb language plpgsql security definer set search_path='' as $op$ begin if mmh_guest_admin_r50.authorized() is distinct from true then raise insufficient_privilege; end if; if p_guest is null or p_request is null or p_text is null or length(p_text)>2000 or btrim(p_text)='' then raise exception 'invalid_request' using errcode='22023';end if;
begin
 return jsonb_build_object('ok',true,'kind','Guest','messageId',mmh_guest_support_r4.staff_guest_reply(p_guest,'staff-r50-'||p_request::text,encode(sha256(convert_to(jsonb_build_array('admin-guest-r50',btrim(p_text))::text,'UTF8')),'hex'),btrim(p_text),array[]::text[],array[]::bytea[]));
exception when raise_exception then
 if sqlerrm='request_conflict' then raise exception 'request_conflict' using errcode='23505';end if;
 raise;
end; end $op$;
revoke all on function mmh_guest_admin_r50.reply_op(uuid,uuid,text) from public,anon,authenticated,service_role;
alter function mmh_guest_admin_r50.reply_op(uuid,uuid,text) owner to mmh_guest_admin_r50_owner;
create function public.mmh_admin_guest_reply_r49(p_guest uuid,p_request uuid,p_text text) returns jsonb language sql security invoker set search_path='' as $rpc$ select mmh_guest_admin_r50.reply_op(p_guest,p_request,p_text) $rpc$;
revoke all on function public.mmh_admin_guest_reply_r49(uuid,uuid,text) from public,anon,authenticated,service_role;
revoke create on schema mmh_guest_admin_r50 from mmh_guest_admin_r50_owner;
do $acl$ begin
if (select count(*) from pg_proc where pronamespace='mmh_guest_support_r4'::regnamespace and has_function_privilege('mmh_guest_admin_r50_owner',oid,'EXECUTE'))<>4 or exists(select 1 from pg_class where relnamespace='mmh_guest_support_r4'::regnamespace and relkind='r' and (has_table_privilege('mmh_guest_admin_r50_owner',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege('mmh_guest_admin_r50_owner',oid,'SELECT,INSERT,UPDATE,REFERENCES'))) or exists(select 1 from pg_proc where pronamespace in ('mmh_guest_support_r4'::regnamespace,'mmh_guest_admin_r50'::regnamespace) and (has_function_privilege('authenticated',oid,'EXECUTE') or has_function_privilege('anon',oid,'EXECUTE'))) or exists(select 1 from pg_proc where pronamespace='public'::regnamespace and proname like 'mmh_admin_guest_%' and (prosecdef or has_function_privilege('anon',oid,'EXECUTE') or has_function_privilege('service_role',oid,'EXECUTE') or has_function_privilege('authenticated',oid,'EXECUTE'))) or has_schema_privilege('authenticated','mmh_guest_admin_r50','USAGE') then raise exception 'R51 ACL boundary';end if; end $acl$;
rollback;
