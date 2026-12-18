-- R103 revision polling proposal. REVIEW ONLY; deliberately rolled back.
-- Requires R100 live-session gate and existing RLS/MFA helpers. No production install.
begin;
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
 if not coalesce(mmh_r100_session_gate.session_present(),false) then
  raise exception using errcode='PT401',message='MMH_SESSION_REVOKED';end if;
 if not coalesce(mmh_m004_r3_security.session_access_ok(),false) or not coalesce(mmh_n10_security.mfa_access_ok(),false) then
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
rollback;
