-- R36 read-only session inventory candidate. Review and test in Auth-Staging before deployment.
-- Do not expose mmh_r36_devices via PostgREST.
begin;
create schema mmh_r36_devices;
revoke all on schema mmh_r36_devices from public, anon, authenticated;
grant usage on schema mmh_r36_devices to authenticated;
create function mmh_r36_devices.list_own_sessions()
returns table (current_device boolean, device_os text, browser text, signed_in_at timestamptz, last_refresh_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $fn$
begin
  if not coalesce(mmh_m004_r3_security.session_access_ok(),false) then
    raise exception 'session_not_authorized' using errcode='42501';
  end if;
  return query
  select s.id::text = auth.jwt()->>'session_id',
    case
      when s.user_agent ilike '%iphone%' then 'iPhone'
      when s.user_agent ilike '%ipad%' then 'iPad'
      when s.user_agent ilike '%android%' then 'Android'
      when s.user_agent ilike '%windows%' then 'Windows'
      when s.user_agent ilike '%macintosh%' or s.user_agent ilike '%mac os%' then 'macOS'
      when s.user_agent ilike '%linux%' then 'Linux'
      else 'Unknown' end,
    case
      when s.user_agent ilike '%edg/%' or s.user_agent ilike '%edga/%' or s.user_agent ilike '%edgios/%' then 'Edge'
      when s.user_agent ilike '%opr/%' or s.user_agent ilike '%opera%' then 'Opera'
      when s.user_agent ilike '%samsungbrowser/%' then 'Samsung Internet'
      when s.user_agent ilike '%firefox/%' or s.user_agent ilike '%fxios/%' then 'Firefox'
      when s.user_agent ilike '%chrome/%' or s.user_agent ilike '%crios/%' then 'Chrome'
      when s.user_agent ilike '%safari/%' then 'Safari'
      else 'Unknown' end,
    s.created_at, s.refreshed_at at time zone 'UTC'
  from auth.sessions s
  where s.user_id=auth.uid()
    and (s.not_after is null or s.not_after>pg_catalog.now())
  order by (s.id::text=auth.jwt()->>'session_id') desc, coalesce(s.refreshed_at at time zone 'UTC',s.created_at) desc, s.id;
end;
$fn$;
revoke all on function mmh_r36_devices.list_own_sessions() from public, anon, authenticated;
grant execute on function mmh_r36_devices.list_own_sessions() to authenticated;
create function public.mmh_r36_list_login_devices()
returns table (current_device boolean, device_os text, browser text, signed_in_at timestamptz, last_refresh_at timestamptz)
language sql stable security invoker set search_path = ''
as $fn$ select * from mmh_r36_devices.list_own_sessions(); $fn$;
revoke all on function public.mmh_r36_list_login_devices() from public, anon, authenticated;
grant execute on function public.mmh_r36_list_login_devices() to authenticated;
commit;
