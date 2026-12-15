-- R92 applied in Auth-Staging; owner-scoped ACL repair. Do not apply to production.
begin;
do $qa$ begin
if not exists(select 1 from pg_auth_members where roleid='mmh_guest_r91_qa_owner'::regrole and member='postgres'::regrole and grantor='supabase_admin'::regrole and admin_option and not set_option and not inherit_option)
or pg_has_role(current_user,'mmh_guest_r91_qa_owner','SET') or exists(select 1 from mmh_guest_r91_qa.gate) then raise exception 'R92 unexpected baseline';end if;end $qa$;
grant mmh_guest_r91_qa_owner to postgres with inherit false, set true granted by postgres;
set local role mmh_guest_r91_qa_owner;
revoke all on function mmh_guest_r91_qa.guest_op(text,text),mmh_guest_r91_qa.admin_target(text) from public,anon,authenticated,service_role;
reset role;
revoke mmh_guest_r91_qa_owner from postgres granted by postgres;
do $qa$ begin
if pg_has_role(current_user,'mmh_guest_r91_qa_owner','SET') or not exists(select 1 from pg_auth_members where roleid='mmh_guest_r91_qa_owner'::regrole and member='postgres'::regrole and grantor='supabase_admin'::regrole and admin_option and not set_option and not inherit_option)
or (select count(*) from pg_auth_members where roleid='mmh_guest_r91_qa_owner'::regrole)<>1
or exists(select 1 from pg_proc p where p.oid in ('mmh_guest_r91_qa.guest_op(text,text)'::regprocedure,'mmh_guest_r91_qa.admin_target(text)'::regprocedure,'public.mmh_guest_r91_guest_qa(text,text)'::regprocedure,'public.mmh_guest_r91_admin_qa(text,text)'::regprocedure) and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE') or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE'))) then raise exception 'R92 ACL or grant restoration failed';end if;
end $qa$;
commit;
