-- Existing Auth-Staging only; synthetic IDs; rollback required. Not a migration.
-- R103 revision polling proposal. REVIEW ONLY; deliberately rolled back.
-- Requires R100 live-session gate and existing RLS/MFA helpers. No production install.
begin;
set local lock_timeout='2s';
set local statement_timeout='25s';
create schema mmh_r103_qa_gate;
revoke all on schema mmh_r103_qa_gate from public,anon,authenticated;
grant usage on schema mmh_r103_qa_gate to authenticated;
create function mmh_r103_qa_gate.session_present() returns boolean language sql stable security definer set search_path='' as $gate$ select coalesce(auth.uid() in ('10300000-0000-4000-8000-0000000000a1'::uuid,'10300000-0000-4000-8000-0000000000b1'::uuid),false) and exists(select 1 from auth.sessions s where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id' and (s.not_after is null or s.not_after>pg_catalog.statement_timestamp())) $gate$;
revoke all on function mmh_r103_qa_gate.session_present() from public,anon,authenticated;
grant execute on function mmh_r103_qa_gate.session_present() to authenticated;
create schema mmh_r103_sync;
revoke all on schema mmh_r103_sync from public,anon,authenticated,service_role;
grant usage on schema mmh_r103_sync to authenticated;
create table mmh_r103_sync.owner_revision(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 revision bigint not null default 0 check(revision>=0)
);
alter table mmh_r103_sync.owner_revision enable row level security;
revoke all on mmh_r103_sync.owner_revision from public,anon,authenticated,service_role;
-- Trigger has no client EXECUTE privilege. One per-owner counter, no financial contents.
create function mmh_r103_sync.bump() returns trigger language plpgsql security definer set search_path='' as $$
declare old_owner uuid;new_owner uuid;target uuid;
begin
 if TG_OP<>'INSERT' then old_owner:=old.user_id;end if;
 if TG_OP<>'DELETE' then new_owner:=new.user_id;end if;
 -- Sort owners for deterministic order in the rare owner reassignment case.
 for target in select distinct x from pg_catalog.unnest(array[old_owner,new_owner]) x where x is not null order by x loop
  insert into mmh_r103_sync.owner_revision(owner_id,revision)
   select target,1 where exists(select 1 from auth.users u where u.id=target)
   on conflict(owner_id) do update set revision=mmh_r103_sync.owner_revision.revision+1;
 end loop;
 return null;
end $$;
revoke all on function mmh_r103_sync.bump() from public,anon,authenticated,service_role;
create function mmh_r103_sync.read_own() returns text language plpgsql stable security definer set search_path='' as $$
declare owner uuid:=auth.uid();out_revision text;
begin
 if owner is null or auth.jwt()->>'role' is distinct from 'authenticated' then
  raise exception using errcode='42501',message='session_not_authorized';end if;
 if not coalesce(mmh_r103_qa_gate.session_present(),false) then
  raise exception using errcode='PT401',message='MMH_SESSION_REVOKED';end if;
 if not coalesce(mmh_m004_r3_security.session_access_ok(),false) or not coalesce(mmh_n10_qa_security.mfa_ok(),false) then
  raise exception using errcode='42501',message='session_not_authorized';end if;
 select revision::text into out_revision from mmh_r103_sync.owner_revision where owner_id=owner;
 return coalesce(out_revision,'0');
end $$;
revoke all on function mmh_r103_sync.read_own() from public,anon,authenticated,service_role;
grant execute on function mmh_r103_sync.read_own() to authenticated;
create function public.mmh_r103_data_revision() returns text language sql stable security invoker set search_path='' as $$
 select mmh_r103_sync.read_own()
$$;
revoke all on function public.mmh_r103_data_revision() from public,anon,authenticated,service_role;
grant execute on function public.mmh_r103_data_revision() to authenticated;
-- Install on exactly the three existing Realtime publication tables, only after safe staging validation.
create trigger mmh_r103_revision_tx after insert or update or delete on public.transactions for each row execute function mmh_r103_sync.bump();
create trigger mmh_r103_revision_inv after insert or update or delete on public.investments for each row execute function mmh_r103_sync.bump();
create trigger mmh_r103_revision_fx after insert or update or delete on public.exchange_rates for each row execute function mmh_r103_sync.bump();
-- Only after verified client cutover, explicit production approval and compatibility review:
-- alter publication supabase_realtime drop table public.transactions, public.investments, public.exchange_rates;

insert into auth.users(id,aud,role,email,email_confirmed_at,is_anonymous,created_at,updated_at) values ('10300000-0000-4000-8000-0000000000a1','authenticated','authenticated','r103-qa-a@example.invalid',now(),false,now(),now()),('10300000-0000-4000-8000-0000000000b1','authenticated','authenticated','r103-qa-b@example.invalid',now(),false,now(),now());
insert into auth.sessions(id,user_id,created_at,updated_at,aal) values ('10310000-0000-4000-8000-0000000000a1','10300000-0000-4000-8000-0000000000a1',now(),now(),'aal1'),('10310000-0000-4000-8000-0000000000b1','10300000-0000-4000-8000-0000000000b1',now(),now(),'aal1');
create temp table r103_results(check_name text,passed boolean) on commit drop;
grant insert on r103_results to authenticated,anon;
set local role authenticated; select set_config('request.jwt.claims','{"sub":"10300000-0000-4000-8000-0000000000a1","session_id":"10310000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1","is_anonymous":false}',true);
insert into pg_temp.r103_results values('new active owner revision starts at zero',public.mmh_r103_data_revision()='0');
reset role;
insert into public.transactions(id,user_id,tx_date,type,category) overriding system value values (-10300000000001,'10300000-0000-4000-8000-0000000000a1',current_date,'Expense','R103 synthetic transaction');
insert into public.investments(id,user_id,inv_date) overriding system value values (-10300000000002,'10300000-0000-4000-8000-0000000000a1',current_date);
insert into public.exchange_rates(user_id) values ('10300000-0000-4000-8000-0000000000a1');
insert into public.transactions(id,user_id,tx_date,type,category) overriding system value values (-10300000000003,'10300000-0000-4000-8000-0000000000b1',current_date,'Expense','R103 synthetic transaction other owner');
set local role authenticated; select set_config('request.jwt.claims','{"sub":"10300000-0000-4000-8000-0000000000a1","session_id":"10310000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1","is_anonymous":false}',true);
insert into pg_temp.r103_results values('three actual source tables bump owner A only',public.mmh_r103_data_revision()='3');
do $$ begin begin perform count(*) from mmh_r103_sync.owner_revision;insert into pg_temp.r103_results values('direct counter table read denied',false);exception when insufficient_privilege then insert into pg_temp.r103_results values('direct counter table read denied',true);end;end $$;
reset role;
set local role authenticated; select set_config('request.jwt.claims','{"sub":"10300000-0000-4000-8000-0000000000b1","session_id":"10310000-0000-4000-8000-0000000000b1","role":"authenticated","aal":"aal1","is_anonymous":false}',true);
insert into pg_temp.r103_results values('owner B has separate revision',public.mmh_r103_data_revision()='1');
reset role;
update public.transactions set category='R103 QA updated' where id=-10300000000001 and user_id='10300000-0000-4000-8000-0000000000a1';
update public.investments set inv_date=current_date-1 where id=-10300000000002 and user_id='10300000-0000-4000-8000-0000000000a1';
update public.exchange_rates set usd_mmk=4401 where user_id='10300000-0000-4000-8000-0000000000a1';
set local role authenticated; select set_config('request.jwt.claims','{"sub":"10300000-0000-4000-8000-0000000000a1","session_id":"10310000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1","is_anonymous":false}',true);
insert into pg_temp.r103_results values('all three update triggers bump revision',public.mmh_r103_data_revision()='6');
reset role;
delete from public.transactions where id=-10300000000001 and user_id='10300000-0000-4000-8000-0000000000a1';
delete from public.investments where id=-10300000000002 and user_id='10300000-0000-4000-8000-0000000000a1';
delete from public.exchange_rates where user_id='10300000-0000-4000-8000-0000000000a1';
set local role authenticated; select set_config('request.jwt.claims','{"sub":"10300000-0000-4000-8000-0000000000a1","session_id":"10310000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1","is_anonymous":false}',true);
insert into pg_temp.r103_results values('all three delete triggers bump revision',public.mmh_r103_data_revision()='9');
reset role;
set local role authenticated; select set_config('request.jwt.claims','{"sub":"10300000-0000-4000-8000-0000000000b1","session_id":"10310000-0000-4000-8000-0000000000b1","role":"authenticated","aal":"aal1","is_anonymous":false}',true);
insert into pg_temp.r103_results values('A update/delete does not bump B',public.mmh_r103_data_revision()='1');
reset role;
delete from auth.sessions where id='10310000-0000-4000-8000-0000000000a1' and user_id='10300000-0000-4000-8000-0000000000a1';
set local role authenticated; select set_config('request.jwt.claims','{"sub":"10300000-0000-4000-8000-0000000000a1","session_id":"10310000-0000-4000-8000-0000000000a1","role":"authenticated","aal":"aal1","is_anonymous":false}',true);
do $$ begin begin perform public.mmh_r103_data_revision();insert into pg_temp.r103_results values('revoked session exact rejection',false);exception when sqlstate 'PT401' then insert into pg_temp.r103_results values('revoked session exact rejection',sqlerrm='MMH_SESSION_REVOKED');end;end $$;
reset role;
set local role authenticated; select set_config('request.jwt.claims','{"sub":"10300000-0000-4000-8000-0000000000b1","session_id":"10310000-0000-4000-8000-0000000000b1","role":"authenticated","aal":"aal1","is_anonymous":false}',true);
insert into pg_temp.r103_results values('unrelated session remains active',public.mmh_r103_data_revision()='1');
reset role;
set local role anon;
do $$ begin begin perform public.mmh_r103_data_revision();insert into pg_temp.r103_results values('anonymous RPC denied',false);exception when insufficient_privilege then insert into pg_temp.r103_results values('anonymous RPC denied',true);end;end $$;
reset role;
delete from auth.users where id='10300000-0000-4000-8000-0000000000b1' and email='r103-qa-b@example.invalid';
insert into pg_temp.r103_results values('account cascade removes revision without bumping deleted owner',not exists(select 1 from mmh_r103_sync.owner_revision where owner_id='10300000-0000-4000-8000-0000000000b1'));
select check_name,passed from pg_temp.r103_results order by check_name;
rollback;