-- R40: isolated Auth-Staging probe ONLY. Never install as a production migration.
-- Database expiry candidate, not a verified native Auth sign-out implementation.
begin;
create schema mmh_r40_revoke;
revoke all on schema mmh_r40_revoke from public, anon, authenticated;
create function mmh_r40_revoke.expire_other_session(p_target uuid)
returns boolean
language plpgsql volatile security definer set search_path=''
as $fn$
declare
  v_owner uuid := auth.uid();
  v_caller text := auth.jwt()->>'session_id';
begin
  if not coalesce(mmh_m004_r3_security.session_access_ok(), false) then
    raise exception 'session_not_authorized' using errcode='42501';
  end if;
  -- Serialize same-account requests. Recheck both the existing guard and wall-clock expiry after waiting.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mmh-r40:'||v_owner::text,0));
  if not coalesce(mmh_m004_r3_security.session_access_ok(), false)
     or not exists(select 1 from auth.sessions s where s.user_id=v_owner and s.id::text=v_caller
       and (s.not_after is null or s.not_after>pg_catalog.clock_timestamp())) then
    raise exception 'session_not_authorized' using errcode='42501';
  end if;
  if p_target is null or p_target::text=v_caller then return false; end if;
  -- Match the existing transaction-time guard; never extend an already expired session.
  update auth.sessions s set not_after=pg_catalog.now()
    where s.id=p_target and s.user_id=v_owner and s.id::text<>v_caller
      and (s.not_after is null or s.not_after>pg_catalog.clock_timestamp());
  return found;
end;
$fn$;
revoke all on function mmh_r40_revoke.expire_other_session(uuid) from public, anon, authenticated;
-- Temporary test grants only.
grant usage on schema mmh_r40_revoke to authenticated;
grant execute on function mmh_r40_revoke.expire_other_session(uuid) to authenticated;
insert into auth.users(id,aud,role,email,email_confirmed_at,is_anonymous,created_at,updated_at)
values ('40aa0000-0000-4000-8000-000000000001','authenticated','authenticated','r40-fixture-a@example.invalid',now(),false,now(),now()),
('40aa0000-0000-4000-8000-000000000002','authenticated','authenticated','r40-fixture-b@example.invalid',now(),false,now(),now());
insert into auth.sessions(id,user_id,created_at,updated_at,not_after)
values ('40bb0000-0000-4000-8000-000000000001','40aa0000-0000-4000-8000-000000000001',now(),now(),null),
('40bb0000-0000-4000-8000-000000000002','40aa0000-0000-4000-8000-000000000001',now(),now(),null),
('40bb0000-0000-4000-8000-000000000003','40aa0000-0000-4000-8000-000000000002',now(),now(),null);
do $t$ begin
 if pg_catalog.has_function_privilege('anon','mmh_r40_revoke.expire_other_session(uuid)','EXECUTE') then raise exception 'anonymous grant unexpected'; end if;
end $t$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"40aa0000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1","session_id":"40bb0000-0000-4000-8000-000000000001","is_anonymous":false}',true);
do $t$ begin
 if mmh_r40_revoke.expire_other_session('40bb0000-0000-4000-8000-000000000001') then raise exception 'current session expired'; end if;
 if mmh_r40_revoke.expire_other_session('40bb0000-0000-4000-8000-000000000003') then raise exception 'foreign session expired'; end if;
 if mmh_r40_revoke.expire_other_session(null) then raise exception 'null target accepted'; end if;
 if not mmh_r40_revoke.expire_other_session('40bb0000-0000-4000-8000-000000000002') then raise exception 'own other session not expired'; end if;
 if mmh_r40_revoke.expire_other_session('40bb0000-0000-4000-8000-000000000002') then raise exception 'duplicate expiry reported success'; end if;
 if not mmh_m004_r3_security.session_access_ok() then raise exception 'current session affected'; end if;
end $t$;
select set_config('request.jwt.claims','{"sub":"40aa0000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1","session_id":"40bb0000-0000-4000-8000-000000000002","is_anonymous":false}',true);
do $t$ begin
 if mmh_m004_r3_security.session_access_ok() then raise exception 'expired initiating session still valid'; end if;
 begin
 perform mmh_r40_revoke.expire_other_session('40bb0000-0000-4000-8000-000000000001');
 raise exception 'expired caller accepted';
 exception when insufficient_privilege then if sqlerrm <> 'session_not_authorized' then raise; end if;
 end;
end $t$;
select set_config('request.jwt.claims','{"sub":"40aa0000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"40bb0000-0000-4000-8000-000000000003","is_anonymous":false}',true);
do $t$ begin
 if not mmh_m004_r3_security.session_access_ok() then raise exception 'unrelated user affected'; end if;
end $t$;
reset role;
select 'R40 synthetic expiration: current and foreign protected, repeat harmless, expired caller denied' as result;
rollback;
