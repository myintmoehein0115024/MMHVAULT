-- R98 candidate; run only after exact R97 closed install. No key or enablement here.
begin;
do $guard$ begin
 if exists(select 1 from mmh_guest_r97_rpc.gate)
 or pg_has_role(current_user,'mmh_guest_r97_rpc_owner','SET')
 or has_function_privilege('anon','public.mmh_guest_gateway_r97(text,jsonb)','EXECUTE')
 or has_function_privilege('anon','mmh_guest_r97_rpc.dispatch(text,jsonb)','EXECUTE')
 then raise exception 'R98 requires closed baseline';end if;
end $guard$;
grant create on schema mmh_guest_r97_rpc to mmh_guest_r97_rpc_owner;
grant mmh_guest_r97_rpc_owner to postgres with inherit false,set true granted by postgres;
set local role mmh_guest_r97_rpc_owner;
create or replace function mmh_guest_r97_rpc.dispatch(p_op text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare secret text; h text; argc int; result jsonb; mimes text[]; imgs bytea[]; n int;
begin
 secret:=coalesce(nullif(current_setting('request.headers',true),'')::jsonb->>'x-mmh-guest-capability','');
 if secret !~ '^[0-9a-f]{64}$' then raise insufficient_privilege;end if;
 -- Shared lock permits concurrent guest requests; rotation/closure takes exclusive lock.
 perform pg_advisory_xact_lock_shared(hashtextextended('mmh_guest_r97_rpc:gate',0));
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
-- Operator-only, digest-only compare-and-swap; no RPC/client permission changes.
-- Initial rollout window limited to 24h; renewal requires explicit operator action.
create function mmh_guest_r97_rpc.rotate_gate(p_expected text,p_next text,p_expires timestamptz)
returns void language plpgsql security invoker set search_path=pg_catalog as $fn$
declare previous text; t timestamptz;
begin
 if current_user<>'postgres' then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended('mmh_guest_r97_rpc:gate',0));
 t:=clock_timestamp();
 if p_next is null or p_next !~ '^[0-9a-f]{64}$' or p_next is not distinct from p_expected or p_expires is null or p_expires<=t or p_expires>t+interval '24 hours' then raise exception 'invalid_gate_window' using errcode='22023';end if;
 select key_digest into previous from mmh_guest_r97_rpc.gate where singleton;
 if previous is distinct from p_expected then raise exception 'gate_revision_conflict' using errcode='40001';end if;
 insert into mmh_guest_r97_rpc.gate(singleton,key_digest,enabled,expires_at) values(true,p_next,true,p_expires)
 on conflict(singleton) do update set key_digest=excluded.key_digest,enabled=true,expires_at=excluded.expires_at;
end $fn$;
create function mmh_guest_r97_rpc.close_gate()
returns void language plpgsql security invoker set search_path=pg_catalog as $fn$
begin
 if current_user<>'postgres' then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended('mmh_guest_r97_rpc:gate',0));
 delete from mmh_guest_r97_rpc.gate where singleton;
end $fn$;
revoke all on function mmh_guest_r97_rpc.rotate_gate(text,text,timestamptz),mmh_guest_r97_rpc.close_gate() from public,anon,authenticated,service_role,mmh_guest_r97_rpc_owner;
do $guard$ begin
 if exists(select 1 from mmh_guest_r97_rpc.gate) or pg_has_role(current_user,'mmh_guest_r97_rpc_owner','SET') or has_schema_privilege('mmh_guest_r97_rpc_owner','mmh_guest_r97_rpc','CREATE')
 or exists(select 1 from pg_proc p where p.pronamespace='mmh_guest_r97_rpc'::regnamespace and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute')))
 or has_function_privilege('mmh_guest_r97_rpc_owner','mmh_guest_r97_rpc.rotate_gate(text,text,timestamptz)','EXECUTE') or has_function_privilege('mmh_guest_r97_rpc_owner','mmh_guest_r97_rpc.close_gate()','EXECUTE')
 then raise exception 'R98 closed ACL check failed';end if;
end $guard$;
commit;
