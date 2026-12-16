-- R98 operator emergency shutdown. Run only in the approved environment.
-- Never expose this script as an RPC. No guest data is deleted.
begin;
select mmh_guest_r97_rpc.close_gate();
revoke all on function public.mmh_guest_gateway_r97(text,jsonb) from public,anon,authenticated,service_role;
do $guard$ begin
 if pg_has_role(current_user,'mmh_guest_r97_rpc_owner','SET')
 or has_schema_privilege('mmh_guest_r97_rpc_owner','mmh_guest_r97_rpc','CREATE')
 then raise exception 'unexpected operator membership';end if;
end $guard$;
grant mmh_guest_r97_rpc_owner to postgres with inherit false,set true granted by postgres;
set local role mmh_guest_r97_rpc_owner;
revoke all on function mmh_guest_r97_rpc.dispatch(text,jsonb) from public,anon,authenticated,service_role;
reset role;
revoke mmh_guest_r97_rpc_owner from postgres granted by postgres;
revoke all on schema mmh_guest_r97_rpc from public,anon,authenticated,service_role;
do $guard$ begin
 if exists(select 1 from mmh_guest_r97_rpc.gate)
 or pg_has_role(current_user,'mmh_guest_r97_rpc_owner','SET')
 or exists(select 1 from pg_proc p where p.oid in ('public.mmh_guest_gateway_r97(text,jsonb)'::regprocedure,'mmh_guest_r97_rpc.dispatch(text,jsonb)'::regprocedure) and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE')))
 or has_schema_privilege('anon','mmh_guest_r97_rpc','USAGE')
 or has_schema_privilege('authenticated','mmh_guest_r97_rpc','USAGE')
 or has_schema_privilege('service_role','mmh_guest_r97_rpc','USAGE')
 then raise exception 'R98 closure verification failed';end if;
end $guard$;
commit;
