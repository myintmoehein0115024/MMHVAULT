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

-- Execute only in approved Auth-Staging. All fixture DDL/data rolls back.
insert into auth.users(id,aud,role,email,email_confirmed_at,is_anonymous,created_at,updated_at)
values ('99000000-0000-4000-8000-000000000001','authenticated','authenticated','r99-fixture-a@example.invalid',now(),false,now(),now()),
       ('99000000-0000-4000-8000-000000000002','authenticated','authenticated','r99-fixture-b@example.invalid',now(),false,now(),now());
insert into auth.sessions(id,user_id,created_at,updated_at,aal,user_agent)
values ('99010000-0000-4000-8000-000000000001','99000000-0000-4000-8000-000000000001',now(),now(),'aal2','fixture'),
('99010000-0000-4000-8000-000000000002','99000000-0000-4000-8000-000000000001',now(),now(),'aal2','fixture'),
('99010000-0000-4000-8000-000000000003','99000000-0000-4000-8000-000000000001',now(),now(),'aal2','fixture'),
('99010000-0000-4000-8000-000000000004','99000000-0000-4000-8000-000000000002',now(),now(),'aal1','fixture');
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
values ('99020000-0000-4000-8000-000000000001','99000000-0000-4000-8000-000000000001','totp','verified',now(),now());
insert into auth.refresh_tokens(token,user_id,revoked,session_id,created_at,updated_at)
values ('r99-inert-fixture-not-a-real-token-1','99000000-0000-4000-8000-000000000001',false,'99010000-0000-4000-8000-000000000001',now(),now()),
('r99-inert-fixture-not-a-real-token-2','99000000-0000-4000-8000-000000000001',false,'99010000-0000-4000-8000-000000000002',now(),now()),
('r99-inert-fixture-not-a-real-token-3','99000000-0000-4000-8000-000000000001',false,'99010000-0000-4000-8000-000000000003',now(),now()),
('r99-inert-fixture-not-a-real-token-4','99000000-0000-4000-8000-000000000002',false,'99010000-0000-4000-8000-000000000004',now(),now());
do $t$ begin
 if pg_catalog.has_function_privilege('anon','mmh_r99_devices.terminate_other_session(uuid)','EXECUTE')
    or pg_catalog.has_schema_privilege('anon','mmh_r99_devices','USAGE') then raise exception 'anonymous permission'; end if;
end $t$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1","session_id":"99010000-0000-4000-8000-000000000001","is_anonymous":false}',true);
do $t$ begin
 begin
   perform mmh_r99_devices.terminate_other_session('99010000-0000-4000-8000-000000000002');
   raise exception 'AAL1 allowed when MFA exists';
 exception when insufficient_privilege then
   if sqlerrm <> 'session_not_authorized' then raise; end if;
 end;
end $t$;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"99010000-0000-4000-8000-000000000001","is_anonymous":false}',true);
do $t$ begin
 if (select count(*) from mmh_r99_devices.list_own_sessions())<>3 then raise exception 'wrong initial inventory'; end if;
 if not exists(select 1 from mmh_r99_devices.list_own_sessions() where session_id='99010000-0000-4000-8000-000000000001' and current_device) then raise exception 'caller selection misidentified';end if;
 if mmh_r99_devices.terminate_other_session('99010000-0000-4000-8000-000000000001') then raise exception 'caller removed';end if;
 if mmh_r99_devices.terminate_other_session('99010000-0000-4000-8000-000000000004') then raise exception 'foreign removed';end if;
 if mmh_r99_devices.terminate_other_session(null) then raise exception 'null accepted';end if;
 if not mmh_r99_devices.terminate_other_session('99010000-0000-4000-8000-000000000002') then raise exception 'target not removed';end if;
 if mmh_r99_devices.terminate_other_session('99010000-0000-4000-8000-000000000002') then raise exception 'duplicate reported success';end if;
 if (select count(*) from mmh_r99_devices.list_own_sessions())<>2 or exists(select 1 from mmh_r99_devices.list_own_sessions() where session_id='99010000-0000-4000-8000-000000000002') then raise exception 'target still visible';end if;
 if (select count(*) from public.mmh_r55_list_login_devices())<>2 then raise exception 'legacy list not updated';end if;
 if not mmh_m004_r3_security.session_access_ok() then raise exception 'caller lost authorization';end if;
end $t$;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"99010000-0000-4000-8000-000000000002","is_anonymous":false}',true);
do $t$ begin
 if mmh_m004_r3_security.session_access_ok() then raise exception 'deleted session accepted';end if;
 begin
   perform * from mmh_r99_devices.list_own_sessions();
   raise exception 'deleted caller inventory accepted';
 exception when insufficient_privilege then if sqlerrm <> 'session_not_authorized' then raise;end if;end;
 begin
   perform mmh_r99_devices.terminate_other_session('99010000-0000-4000-8000-000000000001');
   raise exception 'deleted caller revoke accepted';
 exception when insufficient_privilege then if sqlerrm <> 'session_not_authorized' then raise;end if;end;
end $t$;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"99010000-0000-4000-8000-000000000003","is_anonymous":false}',true);
do $t$ begin if not mmh_m004_r3_security.session_access_ok() then raise exception 'third device affected';end if;end $t$;
select set_config('request.jwt.claims','{"sub":"99000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"99010000-0000-4000-8000-000000000004","is_anonymous":false}',true);
do $t$ begin if not mmh_m004_r3_security.session_access_ok() then raise exception 'other user affected';end if;end $t$;
reset role;
do $t$ begin
 if exists(select 1 from auth.sessions where id='99010000-0000-4000-8000-000000000002') then raise exception 'target row retained';end if;
 if exists(select 1 from auth.refresh_tokens where session_id='99010000-0000-4000-8000-000000000002') then raise exception 'target refresh token retained';end if;
 if (select count(*) from auth.sessions where id in ('99010000-0000-4000-8000-000000000001','99010000-0000-4000-8000-000000000003','99010000-0000-4000-8000-000000000004'))<>3 then raise exception 'unexpected session deletion';end if;
 if (select count(*) from auth.refresh_tokens where session_id in ('99010000-0000-4000-8000-000000000001','99010000-0000-4000-8000-000000000003','99010000-0000-4000-8000-000000000004'))<>3 then raise exception 'unexpected token deletion';end if;
end $t$;
select 'R99 PASS: MFA, ownership, exact deletion, FK cascade, R55 inventory removal, stale guard, caller/third/foreign retained' as result;

rollback;