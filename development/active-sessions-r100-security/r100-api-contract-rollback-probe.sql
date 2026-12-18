begin;
-- R99 isolated design candidate, not a production migration.
-- Do not install until stale-token access is denied on every protected path.
create schema mmh_r99_devices;
revoke all on schema mmh_r99_devices from public, anon, authenticated;
grant usage on schema mmh_r99_devices to authenticated;

create function mmh_r99_devices.terminate_other_session(p_target uuid)
returns boolean language plpgsql volatile security definer
set search_path = ''
as $fn$
declare
  v_owner uuid := auth.uid();
  v_caller text := auth.jwt()->>'session_id';
begin
  if not coalesce(mmh_m004_r3_security.session_access_ok(),false) then
    raise exception 'session_not_authorized' using errcode='42501';
  end if;
  if p_target is null or p_target::text = v_caller then
    return false;
  end if;
  -- Serialize this operation per user, not other accounts.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mmh-r99:'||v_owner::text,0));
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
revoke all on function mmh_r99_devices.terminate_other_session(uuid) from public, anon, authenticated;
grant execute on function mmh_r99_devices.terminate_other_session(uuid) to authenticated;

-- The selector has no authority by itself and is only returned to its owner.
-- Keep the R55 fields and filtering, adding the server-owned stable identifier.
create function mmh_r99_devices.list_own_sessions()
returns table(session_id uuid,current_device boolean,device_os text,browser text,signed_in_at timestamptz,last_refresh_at timestamptz,session_ip text)
language plpgsql stable security definer set search_path=''
as $fn$
begin
  if not coalesce(mmh_m004_r3_security.session_access_ok(),false) then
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
revoke all on function mmh_r99_devices.list_own_sessions() from public, anon, authenticated;
grant execute on function mmh_r99_devices.list_own_sessions() to authenticated;
-- No public RPC wrappers or production rollout in R99.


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
  if current_user <> 'authenticated' then return; end if;
  if not mmh_r100_session_gate.session_present() then
    raise exception using errcode='PT401',message='MMH_SESSION_REVOKED';
  end if;
end
$fn$;
revoke all on function mmh_r100_session_gate.check_request() from public, anon, authenticated, service_role;
grant execute on function mmh_r100_session_gate.check_request() to anon, authenticated, service_role;

-- R100 API contract candidate. No standalone installation.
create function public.mmh_r99_list_login_devices()
returns table(session_id uuid,current_device boolean,device_os text,browser text,signed_in_at timestamptz,last_refresh_at timestamptz,session_ip text)
language sql stable security invoker set search_path=''
as $fn$ select * from mmh_r99_devices.list_own_sessions() $fn$;
create function public.mmh_r99_terminate_other_session(p_target uuid)
returns boolean language sql volatile security invoker set search_path=''
as $fn$ select mmh_r99_devices.terminate_other_session(p_target) $fn$;
create function public.mmh_r100_session_alive()
returns boolean language plpgsql stable security invoker set search_path=''
as $fn$
begin
 if current_user <> 'authenticated' then raise exception 'session_not_authorized' using errcode='42501';end if;
 perform mmh_r100_session_gate.check_request();
 return true;
end
$fn$;
revoke all on function public.mmh_r99_list_login_devices(),public.mmh_r99_terminate_other_session(uuid),public.mmh_r100_session_alive() from public, anon, authenticated;
grant execute on function public.mmh_r99_list_login_devices(),public.mmh_r99_terminate_other_session(uuid),public.mmh_r100_session_alive() to authenticated;

do $t$ begin
 if pg_catalog.has_function_privilege('anon','public.mmh_r99_list_login_devices()','EXECUTE') or
 pg_catalog.has_function_privilege('anon','public.mmh_r99_terminate_other_session(uuid)','EXECUTE') or
 pg_catalog.has_function_privilege('anon','public.mmh_r100_session_alive()','EXECUTE') then raise exception 'anon RPC access';end if;
end $t$;
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
select mmh_r100_session_gate.check_request();
reset role;
set local role authenticated;
-- No matching user/session exists: no credential or member record is read.
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-0000000000ff","role":"authenticated","session_id":"10010000-0000-4000-8000-0000000000ff","aal":"aal2","is_anonymous":false}',true);
do $t$ begin
 begin
  perform public.mmh_r100_session_alive();
  raise exception 'missing session health incorrectly accepted';
 exception when sqlstate 'PT401' then if sqlerrm<>'MMH_SESSION_REVOKED' then raise;end if;end;
 begin
  perform * from public.mmh_r99_list_login_devices();
  raise exception 'missing session inventory accepted';
 exception when insufficient_privilege then if sqlerrm<>'session_not_authorized' then raise;end if;end;
 begin
  perform public.mmh_r99_terminate_other_session('10010000-0000-4000-8000-0000000000ee');
  raise exception 'missing session revoke accepted';
 exception when insufficient_privilege then if sqlerrm<>'session_not_authorized' then raise;end if;end;
end $t$;
reset role;
select 'R100 API contract PASS: invoker wrappers compiled; anonymous EXECUTE denied; missing session list/revoke denied; exact health error verified' as result;
rollback;