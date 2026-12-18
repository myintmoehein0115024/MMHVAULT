begin;
-- R100 Auth-Staging candidate only. This is not an install or production migration.
-- Session existence gate complements existing MFA/ownership policies; it never grants row access.
create schema mmh_r100_session_gate;
revoke all on schema mmh_r100_session_gate from public, anon, authenticated;
grant usage on schema mmh_r100_session_gate to anon, authenticated, service_role;
create function mmh_r100_session_gate.session_present()
returns boolean language sql stable security definer set search_path=''
as $fn$
 select coalesce(auth.uid() is not null
   and auth.jwt()->>'role'='authenticated'
   and exists(select 1 from auth.sessions s
      where s.user_id=auth.uid()
        and s.id::text=auth.jwt()->>'session_id'
        and (s.not_after is null or s.not_after>pg_catalog.now())),false)
$fn$;
revoke all on function mmh_r100_session_gate.session_present() from public, anon, authenticated, service_role;
grant execute on function mmh_r100_session_gate.session_present() to authenticated;

-- Candidate for PostgREST db_pre_request. The configuration itself is NOT activated by this probe.
create function mmh_r100_session_gate.check_request()
returns void language plpgsql stable security invoker set search_path=''
as $fn$
begin
  if current_user='authenticated' and not mmh_r100_session_gate.session_present() then
    raise exception using errcode='PT401',message='MMH_SESSION_REVOKED';
  end if;
end
$fn$;
revoke all on function mmh_r100_session_gate.check_request() from public, anon, authenticated, service_role;
grant execute on function mmh_r100_session_gate.check_request() to anon, authenticated, service_role;

-- Only synthetic rows in the existing staging transactions table. No member records read.
insert into auth.users(id,aud,role,email,email_confirmed_at,is_anonymous,created_at,updated_at) values ('10000000-0000-4000-8000-0000000000a1','authenticated','authenticated','r100-gate-fixture@example.invalid',now(),false,now(),now());
insert into auth.sessions(id,user_id,created_at,updated_at,aal) values
 ('10010000-0000-4000-8000-0000000000a1','10000000-0000-4000-8000-0000000000a1',now(),now(),'aal1'),('10010000-0000-4000-8000-0000000000b1','10000000-0000-4000-8000-0000000000a1',now(),now(),'aal1');
insert into public.transactions(id,user_id,tx_date,type,category) overriding system value values (-10010000000001,'10000000-0000-4000-8000-0000000000a1',current_date,'Expense','R100 synthetic transaction');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1","session_id":"10010000-0000-4000-8000-0000000000b1","is_anonymous":false}',true);
do $p$ begin
 if not mmh_r100_session_gate.session_present() then raise exception 'active session gate denied';end if;
 perform mmh_r100_session_gate.check_request();
 if not exists(select 1 from public.transactions where id=-10010000000001 and user_id='10000000-0000-4000-8000-0000000000a1') then raise exception 'baseline fixture inaccessible';end if;
end $p$;
reset role;
delete from auth.sessions where id='10010000-0000-4000-8000-0000000000b1' and user_id='10000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1","session_id":"10010000-0000-4000-8000-0000000000b1","is_anonymous":false}',true);
do $p$ begin
 if mmh_r100_session_gate.session_present() then raise exception 'removed session accepted';end if;
 -- New evidence: absent additional policy, the existing transaction policy allows stale synthetic claims.
 if not exists(select 1 from public.transactions where id=-10010000000001 and user_id='10000000-0000-4000-8000-0000000000a1') then raise exception 'baseline stale-access assumption not observed';end if;
 begin
   perform mmh_r100_session_gate.check_request();
   raise exception 'stale pre-request accepted';
 exception when sqlstate 'PT401' then if sqlerrm <> 'MMH_SESSION_REVOKED' then raise;end if;end;
end $p$;
reset role;
-- New rows from row-level transports must obey existing RLS AND session existence.
create policy mmh_r100_active_session_required on public.transactions as restrictive for all to authenticated using ((select mmh_r100_session_gate.session_present())) with check ((select mmh_r100_session_gate.session_present()));
create policy mmh_r100_active_session_required on public.investments as restrictive for all to authenticated using ((select mmh_r100_session_gate.session_present())) with check ((select mmh_r100_session_gate.session_present()));
create policy mmh_r100_active_session_required on public.exchange_rates as restrictive for all to authenticated using ((select mmh_r100_session_gate.session_present())) with check ((select mmh_r100_session_gate.session_present()));
create policy mmh_r100_active_session_required on storage.objects as restrictive for all to authenticated using ((select mmh_r100_session_gate.session_present())) with check ((select mmh_r100_session_gate.session_present()));
create policy mmh_r100_active_session_required on storage.buckets as restrictive for all to authenticated using ((select mmh_r100_session_gate.session_present())) with check ((select mmh_r100_session_gate.session_present()));

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1","session_id":"10010000-0000-4000-8000-0000000000b1","is_anonymous":false}',true);
do $p$ begin
 if exists(select 1 from public.transactions where id=-10010000000001 and user_id='10000000-0000-4000-8000-0000000000a1') then raise exception 'stale SELECT still accepted';end if;
 update public.transactions set category='must not update' where id=-10010000000001 and user_id='10000000-0000-4000-8000-0000000000a1';
 if found then raise exception 'stale UPDATE accepted';end if;
 delete from public.transactions where id=-10010000000001 and user_id='10000000-0000-4000-8000-0000000000a1';
 if found then raise exception 'stale DELETE accepted';end if;
 begin
   insert into public.transactions(id,user_id,tx_date,type,category) overriding system value values (-10010000000002,'10000000-0000-4000-8000-0000000000a1',current_date,'Expense','must not insert');
   raise exception 'stale INSERT accepted';
 exception when insufficient_privilege then null;end;
end $p$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1","session_id":"10010000-0000-4000-8000-0000000000a1","is_anonymous":false}',true);
do $p$ begin
 perform mmh_r100_session_gate.check_request();
 if not exists(select 1 from public.transactions where id=-10010000000001 and user_id='10000000-0000-4000-8000-0000000000a1' and category='R100 synthetic transaction') then raise exception 'live same-owner session affected';end if;
 update public.transactions set category='R100 live allowed' where id=-10010000000001 and user_id='10000000-0000-4000-8000-0000000000a1';
 if not found then raise exception 'live UPDATE denied';end if;
end $p$;
reset role;
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
select mmh_r100_session_gate.check_request();
reset role;
select 'R100 PASS: pre-existing stale read reproduced on actual staging transactions; new guard denies stale pre-request + CRUD; live session and anon preserved; five policies compiled' as result;
rollback;