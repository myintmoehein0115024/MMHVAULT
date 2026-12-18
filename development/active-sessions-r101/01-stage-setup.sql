-- R101 QA ONLY. Existing isolated Auth-Staging; NEVER PRODUCTION. See README.md.
begin;
-- R101 QA test resources only, all guarded by exact synthetic-owner IDs.
create schema mmh_r101_qa_fixture;
revoke all on schema mmh_r101_qa_fixture from public,anon,authenticated,service_role;
create table mmh_r101_qa_fixture.credentials(owner_id uuid primary key,email text not null,password text not null);
alter table mmh_r101_qa_fixture.credentials enable row level security;
revoke all on mmh_r101_qa_fixture.credentials from public,anon,authenticated,service_role;
insert into mmh_r101_qa_fixture.credentials values
('10100000-0000-4000-8000-0000000000a1','r101-qa-a@example.invalid','R101!'||encode(extensions.gen_random_bytes(24),'hex')),
('10100000-0000-4000-8000-0000000000b1','r101-qa-b@example.invalid','R101!'||encode(extensions.gen_random_bytes(24),'hex'));
insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change,reauthentication_token,email_change_token_current)
select '00000000-0000-0000-0000-000000000000',owner_id,'authenticated','authenticated',email,extensions.crypt(password,extensions.gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}'::jsonb,'{"qa_fixture":"R101"}'::jsonb,now(),now(),'','','','','',''
from mmh_r101_qa_fixture.credentials;
insert into auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at)
select owner_id::text,owner_id,jsonb_build_object('sub',owner_id::text,'email',email,'email_verified',true),'email',now(),now()
from mmh_r101_qa_fixture.credentials;
insert into public.transactions(id,user_id,tx_date,type,category) overriding system value values
(-10100000000001,'10100000-0000-4000-8000-0000000000a1',current_date,'Expense','R101 HTTPS synthetic A'),(-10100000000002,'10100000-0000-4000-8000-0000000000b1',current_date,'Expense','R101 HTTPS synthetic B');

-- R99 isolated design candidate, not a production migration.
-- Do not install until stale-token access is denied on every protected path.
create schema mmh_r101_qa_devices;
revoke all on schema mmh_r101_qa_devices from public, anon, authenticated;
grant usage on schema mmh_r101_qa_devices to authenticated;

create function mmh_r101_qa_devices.terminate_other_session(p_target uuid)
returns boolean language plpgsql volatile security definer
set search_path = ''
as $fn$
declare
  v_owner uuid := auth.uid();
  v_caller text := auth.jwt()->>'session_id';
begin
  if not coalesce(auth.uid() in ('10100000-0000-4000-8000-0000000000a1'::uuid,'10100000-0000-4000-8000-0000000000b1'::uuid),false) or not coalesce(mmh_m004_r3_security.session_access_ok(),false) then
    raise exception 'session_not_authorized' using errcode='42501';
  end if;
  if p_target is null or p_target::text = v_caller then
    return false;
  end if;
  -- Serialize this operation per user, not other accounts.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mmh-r101-qa:'||v_owner::text,0));
  -- Re-check the caller, including its actual session row, after locking.
  perform 1 from auth.sessions s
    where s.user_id=v_owner and s.id::text=v_caller
      and (s.not_after is null or s.not_after>pg_catalog.clock_timestamp())
    for update;
  if not found or not coalesce(mmh_m004_r3_security.session_access_ok(),false) then
    raise exception 'session_not_authorized' using errcode='42501';
  end if;
  -- Never act on a different user or the invoking session; no global sign-out.
  -- On staging, the auth.refresh_tokens FK cascades from session_id.
  delete from auth.sessions s
    where s.id=p_target and s.user_id=v_owner and s.id::text<>v_caller
      and (s.not_after is null or s.not_after>pg_catalog.clock_timestamp());
  return found;
end
$fn$;
revoke all on function mmh_r101_qa_devices.terminate_other_session(uuid) from public, anon, authenticated;
grant execute on function mmh_r101_qa_devices.terminate_other_session(uuid) to authenticated;

-- The selector has no authority by itself and is only returned to its owner.
-- Keep the R55 fields and filtering, adding the server-owned stable identifier.
create function mmh_r101_qa_devices.list_own_sessions()
returns table(session_id uuid,current_device boolean,device_os text,browser text,signed_in_at timestamptz,last_refresh_at timestamptz,session_ip text)
language plpgsql stable security definer set search_path=''
as $fn$
begin
  if not coalesce(auth.uid() in ('10100000-0000-4000-8000-0000000000a1'::uuid,'10100000-0000-4000-8000-0000000000b1'::uuid),false) or not coalesce(mmh_m004_r3_security.session_access_ok(),false) then
    raise exception 'session_not_authorized' using errcode='42501';
  end if;
  return query
  select s.id,s.id::text=auth.jwt()->>'session_id',
    case when s.user_agent ilike '%iphone%' then 'iPhone'
      when s.user_agent ilike '%ipad%' then 'iPad'
      when s.user_agent ilike '%android%' then 'Android'
      when s.user_agent ilike '%windows%' then 'Windows'
      when s.user_agent ilike '%macintosh%' or s.user_agent ilike '%mac os%' then 'macOS'
      when s.user_agent ilike '%linux%' then 'Linux' else 'Unknown' end,
    case when s.user_agent ilike '%edg/%' or s.user_agent ilike '%edga/%' or s.user_agent ilike '%edgios/%' then 'Edge'
      when s.user_agent ilike '%opr/%' or s.user_agent ilike '%opera%' then 'Opera'
      when s.user_agent ilike '%samsungbrowser/%' then 'Samsung Internet'
      when s.user_agent ilike '%firefox/%' or s.user_agent ilike '%fxios/%' then 'Firefox'
      when s.user_agent ilike '%chrome/%' or s.user_agent ilike '%crios/%' then 'Chrome'
      when s.user_agent ilike '%safari/%' then 'Safari' else 'Unknown' end,
    s.created_at,s.refreshed_at at time zone 'UTC',pg_catalog.host(s.ip)
  from auth.sessions s
  where s.user_id=auth.uid() and (s.not_after is null or s.not_after>pg_catalog.now())
  order by (s.id::text=auth.jwt()->>'session_id') desc,
    coalesce(s.refreshed_at at time zone 'UTC',s.created_at) desc,s.id;
end
$fn$;
revoke all on function mmh_r101_qa_devices.list_own_sessions() from public, anon, authenticated;
grant execute on function mmh_r101_qa_devices.list_own_sessions() to authenticated;
-- No public RPC wrappers or production rollout in R99.


create schema mmh_r101_qa_gate;
revoke all on schema mmh_r101_qa_gate from public,anon,authenticated;
grant usage on schema mmh_r101_qa_gate to authenticated;
create function mmh_r101_qa_gate.session_present()
returns boolean language sql stable security definer set search_path=''
as $fn$
 select coalesce(auth.uid() in ('10100000-0000-4000-8000-0000000000a1'::uuid,'10100000-0000-4000-8000-0000000000b1'::uuid) and auth.jwt()->>'role'='authenticated' and
 exists(select 1 from auth.sessions s where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id'
   and (s.not_after is null or s.not_after>pg_catalog.now())),false)
$fn$;
revoke all on function mmh_r101_qa_gate.session_present() from public,anon,authenticated;
grant execute on function mmh_r101_qa_gate.session_present() to authenticated;
-- Fixture-only restriction, existing users are not affected. Do not set a global PostgREST hook.
create policy mmh_r101_qa_session_only on public.transactions as restrictive for all to authenticated
using (case when (select auth.uid() in ('10100000-0000-4000-8000-0000000000a1'::uuid,'10100000-0000-4000-8000-0000000000b1'::uuid)) then (select mmh_r101_qa_gate.session_present()) else true end)
with check (case when (select auth.uid() in ('10100000-0000-4000-8000-0000000000a1'::uuid,'10100000-0000-4000-8000-0000000000b1'::uuid)) then (select mmh_r101_qa_gate.session_present()) else true end);
create function public.mmh_r101_qa_list()
returns table(session_id uuid,current_device boolean,device_os text,browser text,signed_in_at timestamptz,last_refresh_at timestamptz,session_ip text)
language sql stable security invoker set search_path=''
as $fn$ select * from mmh_r101_qa_devices.list_own_sessions() $fn$;
create function public.mmh_r101_qa_revoke(p_target uuid)
returns boolean language sql volatile security invoker set search_path=''
as $fn$ select mmh_r101_qa_devices.terminate_other_session(p_target) $fn$;
create function public.mmh_r101_qa_alive()
returns boolean language plpgsql stable security invoker set search_path=''
as $fn$
begin
  if not coalesce(auth.uid() in ('10100000-0000-4000-8000-0000000000a1'::uuid,'10100000-0000-4000-8000-0000000000b1'::uuid),false) then raise exception 'qa_fixture_only' using errcode='42501';end if;
  if not mmh_r101_qa_gate.session_present() then raise exception using errcode='PT401',message='MMH_SESSION_REVOKED';end if;
  return true;
end
$fn$;
revoke all on function public.mmh_r101_qa_list(),public.mmh_r101_qa_revoke(uuid),public.mmh_r101_qa_alive() from public,anon,authenticated;
grant execute on function public.mmh_r101_qa_list(),public.mmh_r101_qa_revoke(uuid),public.mmh_r101_qa_alive() to authenticated;
notify pgrst,'reload schema';
select 'R101 fixture-only setup prepared' as result;
commit;
