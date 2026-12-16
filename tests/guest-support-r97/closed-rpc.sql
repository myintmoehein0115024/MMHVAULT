-- R97 candidate: install closed, initially only Auth-Staging. No live key or client grant.
-- Later activation must use a random 256-bit server-only capability, SHA-256 digest
-- stored here, finite expiry, and reviewed redaction/rotation. Never use service_role.
begin;
create role mmh_guest_r97_rpc_owner nologin noinherit nocreatedb nocreaterole nobypassrls;
create schema mmh_guest_r97_rpc;
revoke all on schema mmh_guest_r97_rpc from public,anon,authenticated,service_role;
create table mmh_guest_r97_rpc.gate(
 singleton boolean primary key default true check(singleton),
 key_digest text not null check(key_digest ~ '^[0-9a-f]{64}$'),
 enabled boolean not null default false,
 expires_at timestamptz not null
);
alter table mmh_guest_r97_rpc.gate enable row level security;
revoke all on mmh_guest_r97_rpc.gate from public,anon,authenticated,service_role;
grant usage,create on schema mmh_guest_r97_rpc to mmh_guest_r97_rpc_owner;
grant select on mmh_guest_r97_rpc.gate to mmh_guest_r97_rpc_owner;
create policy r97_gate_read on mmh_guest_r97_rpc.gate for select to mmh_guest_r97_rpc_owner using(singleton);
grant usage on schema mmh_guest_support_r4 to mmh_guest_r97_rpc_owner;
grant execute on function mmh_guest_support_r4.active_guest(text),
 mmh_guest_support_r4.claim_challenge(text),mmh_guest_support_r4.history(text),
 mmh_guest_support_r4.read_photo(text,uuid),mmh_guest_support_r4.resume_guest(text),
 mmh_guest_support_r4.revoke_guest(text),mmh_guest_support_r4.send_guest(text,text,text,text,text[],bytea[]),
 mmh_guest_support_r4.start_guest(text,text,text),mmh_guest_support_r4.take_rate(text,text)
 to mmh_guest_r97_rpc_owner;
grant mmh_guest_r97_rpc_owner to postgres with inherit false,set true granted by postgres;
set local role mmh_guest_r97_rpc_owner;
create function mmh_guest_r97_rpc.dispatch(p_op text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare secret text; h text; argc int; result jsonb; mimes text[]; imgs bytea[]; n int;
begin
 secret:=coalesce(nullif(current_setting('request.headers',true),'')::jsonb->>'x-mmh-guest-capability','');
 if secret !~ '^[0-9a-f]{64}$' then raise insufficient_privilege;end if;
 if not exists(select 1 from mmh_guest_r97_rpc.gate where singleton and enabled
  and expires_at>clock_timestamp() and key_digest=encode(sha256(convert_to(secret,'UTF8')),'hex')) then raise insufficient_privilege;end if;
 if jsonb_typeof(p_args) is distinct from 'array' or octet_length(p_args::text)>5400000 then raise exception 'invalid_request' using errcode='22023';end if;
 argc:=case p_op when 'active_guest' then 1 when 'claim_challenge' then 1 when 'history' then 1 when 'read_photo' then 2 when 'resume_guest' then 1 when 'revoke_guest' then 1 when 'send_guest' then 6 when 'start_guest' then 3 when 'take_rate' then 2 else -1 end;
 if jsonb_array_length(p_args)<>argc then raise exception 'invalid_request' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_args) with ordinality a(v,i) where
   case when p_op='send_guest' and i in (5,6) then jsonb_typeof(v) is distinct from 'array' else jsonb_typeof(v) is distinct from 'string' end)
 then raise exception 'invalid_request' using errcode='22023';end if;
 h:=p_args->>0;
 if p_op='take_rate' then
  if h<>'verify' or (p_args->>1) !~ '^[0-9a-f]{64}$' then raise exception 'invalid_request' using errcode='22023';end if;
  return jsonb_build_array(jsonb_build_object('ok',mmh_guest_support_r4.take_rate(h,p_args->>1)));
 end if;
 if h !~ '^[0-9a-f]{64}$' then raise exception 'invalid_request' using errcode='22023';end if;
 case p_op
 when 'active_guest' then return jsonb_build_array(jsonb_build_object('id',mmh_guest_support_r4.active_guest(h)));
 when 'claim_challenge' then return jsonb_build_array(jsonb_build_object('ok',mmh_guest_support_r4.claim_challenge(h)));
 when 'resume_guest' then return jsonb_build_array(jsonb_build_object('id',mmh_guest_support_r4.resume_guest(h)));
 when 'start_guest' then return jsonb_build_array(jsonb_build_object('id',mmh_guest_support_r4.start_guest(h,p_args->>1,p_args->>2)));
 when 'history' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.message_id),'[]'::jsonb) into result from mmh_guest_support_r4.history(h) x;
  return result;
 when 'read_photo' then
  select coalesce(jsonb_agg(jsonb_build_object('mime',x.mime,'data',replace(encode(x.data,'base64'),chr(10),''))),'[]'::jsonb) into result from mmh_guest_support_r4.read_photo(h,(p_args->>1)::uuid) x;
  return result;
 when 'revoke_guest' then perform mmh_guest_support_r4.revoke_guest(h);return '[]'::jsonb;
 when 'send_guest' then
  n:=jsonb_array_length(p_args->4);
  if n>3 or jsonb_array_length(p_args->5)<>n then raise exception 'invalid_image';end if;
  if exists(select 1 from jsonb_array_elements(p_args->4) x(v) where jsonb_typeof(v)<>'string' or v#>>'{}' not in ('image/jpeg','image/png','image/webp')) or exists(select 1 from jsonb_array_elements(p_args->5) x(v) where jsonb_typeof(v)<>'string' or length(v#>>'{}')>4194304 or v#>>'{}' !~ '^[A-Za-z0-9+/]+={0,2}$') then raise exception 'invalid_image';end if;
  select coalesce(array_agg(v order by i),array[]::text[]) into mimes from jsonb_array_elements_text(p_args->4) with ordinality x(v,i);
  select coalesce(array_agg(decode(v,'base64') order by i),array[]::bytea[]) into imgs from jsonb_array_elements_text(p_args->5) with ordinality x(v,i);
  if exists(select 1 from unnest(imgs) x(v) where octet_length(v) not between 1 and 3145728) or (select coalesce(sum(octet_length(v)),0) from unnest(imgs) x(v))>3900000 then raise exception 'invalid_image';end if;
  return jsonb_build_array(jsonb_build_object('id',mmh_guest_support_r4.send_guest(h,p_args->>1,p_args->>2,p_args->>3,mimes,imgs)));
 else raise exception 'invalid_request' using errcode='22023';
 end case;
end $fn$;
revoke all on function mmh_guest_r97_rpc.dispatch(text,jsonb) from public,anon,authenticated,service_role;
reset role;
revoke create on schema mmh_guest_r97_rpc from mmh_guest_r97_rpc_owner;
revoke mmh_guest_r97_rpc_owner from postgres granted by postgres;
create function public.mmh_guest_gateway_r97(p_op text,p_args jsonb)
returns jsonb language sql security invoker set search_path='' as $fn$
 select mmh_guest_r97_rpc.dispatch(p_op,p_args)
$fn$;
revoke all on function public.mmh_guest_gateway_r97(text,jsonb) from public,anon,authenticated,service_role;
do $qa$ begin
 if exists(select 1 from mmh_guest_r97_rpc.gate)
 or pg_has_role(current_user,'mmh_guest_r97_rpc_owner','SET')
 or has_schema_privilege('mmh_guest_r97_rpc_owner','mmh_guest_r97_rpc','CREATE')
 or exists(select 1 from pg_roles where rolname='mmh_guest_r97_rpc_owner' and (rolcanlogin or rolbypassrls or rolcreaterole or rolcreatedb or rolsuper or rolinherit or rolreplication))
 or (select count(*) from pg_proc p where p.pronamespace='mmh_guest_support_r4'::regnamespace and has_function_privilege('mmh_guest_r97_rpc_owner',p.oid,'EXECUTE'))<>9
 or exists(select 1 from pg_proc p where p.oid in ('mmh_guest_r97_rpc.dispatch(text,jsonb)'::regprocedure,'public.mmh_guest_gateway_r97(text,jsonb)'::regprocedure) and
 (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE') or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE')))
 or exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('mmh_guest_support_r4','public','auth','storage','mmh_admin') and c.relkind in ('r','p','v','m','f') and (has_table_privilege('mmh_guest_r97_rpc_owner',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege('mmh_guest_r97_rpc_owner',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
 then raise exception 'R97 closed ACL check failed';end if;
end $qa$;
commit;
