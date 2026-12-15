-- R39 Auth-Staging only; transaction rolls back all fixtures and DDL.
begin;
create schema mmh_r39_probe;
revoke all on schema mmh_r39_probe from public, anon, authenticated;
grant usage on schema mmh_r39_probe to authenticated;
-- Independent live-session condition, preserving existing MFA policies.
create function mmh_r39_probe.live_session()
returns boolean language sql stable security definer set search_path=''
as $f$
 select coalesce(auth.uid() is not null
 and auth.jwt()->>'role'='authenticated'
 and auth.jwt()->>'is_anonymous' is distinct from 'true'
 and exists(select 1 from auth.sessions s where s.user_id=auth.uid()
 and s.id::text=auth.jwt()->>'session_id'
 and (s.not_after is null or s.not_after>pg_catalog.now())),false);
$f$;
revoke all on function mmh_r39_probe.live_session() from public, anon, authenticated;
grant execute on function mmh_r39_probe.live_session() to authenticated;
create table mmh_r39_probe.resources(id integer primary key, user_id uuid not null, resource text not null);
alter table mmh_r39_probe.resources enable row level security;
grant select, insert, update, delete on mmh_r39_probe.resources to authenticated;
create policy own_rows on mmh_r39_probe.resources for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy live_session_required on mmh_r39_probe.resources as restrictive for all to authenticated using ((select mmh_r39_probe.live_session())) with check ((select mmh_r39_probe.live_session()));
insert into auth.users(id,aud,role,email,email_confirmed_at,is_anonymous,created_at,updated_at)
values ('39aa0000-0000-4000-8000-000000000001','authenticated','authenticated','r39-fixture-a@example.invalid',now(),false,now(),now()),
('39aa0000-0000-4000-8000-000000000002','authenticated','authenticated','r39-fixture-b@example.invalid',now(),false,now(),now());
insert into auth.sessions(id,user_id,created_at,updated_at,not_after)
values ('39bb0000-0000-4000-8000-000000000001','39aa0000-0000-4000-8000-000000000001',now(),now(),null),
('39bb0000-0000-4000-8000-000000000002','39aa0000-0000-4000-8000-000000000001',now(),now(),null),
('39bb0000-0000-4000-8000-000000000003','39aa0000-0000-4000-8000-000000000002',now(),now(),null);
insert into mmh_r39_probe.resources values
(1,'39aa0000-0000-4000-8000-000000000001','transaction'),
(2,'39aa0000-0000-4000-8000-000000000001','investment'),
(3,'39aa0000-0000-4000-8000-000000000001','budget'),
(4,'39aa0000-0000-4000-8000-000000000001','storage'),
(5,'39aa0000-0000-4000-8000-000000000002','foreign');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"39aa0000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1","session_id":"39bb0000-0000-4000-8000-000000000002","is_anonymous":false}',true);
do $t$ begin
 if (select count(*) from mmh_r39_probe.resources)<>4 then raise exception 'valid session or owner isolation failed'; end if;
 update mmh_r39_probe.resources set resource='transaction_updated' where id=1;
 if not found then raise exception 'valid update failed'; end if;
 insert into mmh_r39_probe.resources values(6,auth.uid(),'valid_insert');
 delete from mmh_r39_probe.resources where id=6;
 if not found then raise exception 'valid delete failed'; end if;
end $t$;
reset role;
update auth.sessions set not_after=now()-interval '1 second' where id='39bb0000-0000-4000-8000-000000000002';
set local role authenticated;
do $t$ begin
 if (select count(*) from mmh_r39_probe.resources)<>0 then raise exception 'expired session read allowed'; end if;
 update mmh_r39_probe.resources set resource='bad' where id=1;
 if found then raise exception 'expired update allowed'; end if;
 delete from mmh_r39_probe.resources where id=1;
 if found then raise exception 'expired delete allowed'; end if;
 begin
 insert into mmh_r39_probe.resources values(7,auth.uid(),'bad');
 raise exception 'expired insert allowed';
 exception when insufficient_privilege then null;
 end;
end $t$;
select set_config('request.jwt.claims','{"sub":"39aa0000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"39bb0000-0000-4000-8000-000000000001","is_anonymous":false}',true);
do $t$ begin
 if (select count(*) from mmh_r39_probe.resources)<>4 then raise exception 'remaining session affected'; end if;
end $t$;
select set_config('request.jwt.claims','{"sub":"39aa0000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"39bb0000-0000-4000-8000-000000000003","is_anonymous":false}',true);
do $t$ begin
 if (select count(*) from mmh_r39_probe.resources)<>0 then raise exception 'foreign session accepted'; end if;
end $t$;
reset role;
select 'R39 restrictive RLS probe: valid CRUD, expired CRUD denied, other session preserved, foreign session denied' as result;
rollback;
