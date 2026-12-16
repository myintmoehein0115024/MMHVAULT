-- R95 expiry worker candidate. Run only on the approved Auth-Staging project.
-- Use as the exact command of a later approved job named mmh_guest_r95_expire.
-- Schedule and populate the gate atomically before ANY temporary client grants.
-- No job or grant is activated by committing this file.
-- One gate, one synthetic guest. Never use the global purge function here.
do $r93$
declare g mmh_guest_r91_qa.gate%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('mmh_guest_r91_qa:singleton',0));
 select * into g from mmh_guest_r91_qa.gate where singleton for update;
 if found and not g.finished and g.expires_at>clock_timestamp() then return;end if;
 -- Block new calls before removing the fixture.
 revoke all on function public.mmh_guest_r91_guest_qa(text,text),public.mmh_guest_r91_admin_qa(text,text) from public,anon,authenticated,service_role;
 revoke all on schema mmh_guest_r91_qa from public,anon,authenticated,service_role;
 if pg_has_role(current_user,'mmh_guest_r91_qa_owner','SET') or
 not exists(select 1 from pg_auth_members where roleid='mmh_guest_r91_qa_owner'::regrole and member='postgres'::regrole and grantor='supabase_admin'::regrole and admin_option and not set_option and not inherit_option)
 then raise exception 'R93 unexpected owner baseline';end if;
 grant mmh_guest_r91_qa_owner to postgres with inherit false,set true granted by postgres;
 set local role mmh_guest_r91_qa_owner;
 revoke all on function mmh_guest_r91_qa.guest_op(text,text),mmh_guest_r91_qa.admin_target(text) from public,anon,authenticated,service_role;
 reset role;
 revoke mmh_guest_r91_qa_owner from postgres granted by postgres;
 -- R95 separate staff owner; preserve platform-managed ADMIN-only membership.
 if pg_has_role(current_user,'mmh_guest_r95_staff_qa_owner','SET') or
 not exists(select 1 from pg_auth_members where roleid='mmh_guest_r95_staff_qa_owner'::regrole and member='postgres'::regrole and grantor='supabase_admin'::regrole and admin_option and not set_option and not inherit_option)
 then raise exception 'R95 unexpected staff owner baseline';end if;
 grant mmh_guest_r95_staff_qa_owner to postgres with inherit false,set true granted by postgres;
 set local role mmh_guest_r95_staff_qa_owner;
 revoke all on function mmh_guest_r91_qa.r95_staff_op(text,text) from public,anon,authenticated,service_role;
 reset role;
 revoke mmh_guest_r95_staff_qa_owner from postgres granted by postgres;
 revoke all on function mmh_guest_r91_qa.r95_staff_target(text) from public,anon,authenticated,service_role;
 if pg_has_role(current_user,'mmh_guest_r95_staff_qa_owner','SET') or
 (select count(*) from pg_auth_members where roleid='mmh_guest_r95_staff_qa_owner'::regrole)<>1 or
 exists(select 1 from pg_proc p where p.pronamespace='mmh_guest_r91_qa'::regnamespace and
 (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE')))
 then raise exception 'R95 staff ACL restoration failed';end if;
 if pg_has_role(current_user,'mmh_guest_r91_qa_owner','SET') or
 (select count(*) from pg_auth_members where roleid='mmh_guest_r91_qa_owner'::regrole)<>1
 or exists(select 1 from pg_proc p where p.oid in ('mmh_guest_r91_qa.guest_op(text,text)'::regprocedure,'mmh_guest_r91_qa.admin_target(text)'::regprocedure,'public.mmh_guest_r91_guest_qa(text,text)'::regprocedure,'public.mmh_guest_r91_admin_qa(text,text)'::regprocedure) and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE') or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE')))
 then raise exception 'R93 closure check failed';end if;
 if g.guest_id is not null then
  if exists(select 1 from mmh_guest_support_r4.guests where id=g.guest_id and (email is distinct from 'r91-guest@example.invalid' or name is distinct from 'R91 synthetic guest'))
  then raise exception 'R93 fixture identity mismatch';end if;
  delete from mmh_guest_support_r4.guests where id=g.guest_id and email='r91-guest@example.invalid' and name='R91 synthetic guest';
 end if;
 delete from mmh_guest_r91_qa.gate where singleton;
 -- Do not delete or change any auth.users, sessions, factors, or general admin allowlist.
 -- This candidate never grants broad admin membership. Identity retirement is a separate supported Auth operation.
 if exists(select 1 from cron.job where jobname='mmh_guest_r95_expire' and username=current_user) then
  if not cron.unschedule('mmh_guest_r95_expire') then raise exception 'R93 unschedule failed';end if;
 end if;
end $r93$;
