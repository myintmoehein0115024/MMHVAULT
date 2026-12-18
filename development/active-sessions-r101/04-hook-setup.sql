-- R101 QA ONLY. Existing isolated Auth-Staging; NEVER PRODUCTION. See README.md.
begin;
create function mmh_r101_qa_gate.qa_pre_request()
returns void language plpgsql stable security invoker set search_path=''
as $fn$
begin
 if current_user <> 'authenticated' then return;end if;
 -- QA only: all non-fixture sessions and anonymous/service requests follow existing behavior.
 if not coalesce(auth.uid() in ('10100000-0000-4000-8000-0000000000a1'::uuid,'10100000-0000-4000-8000-0000000000b1'::uuid),false) then return;end if;
 if not mmh_r101_qa_gate.session_present() then
  raise exception using errcode='PT401',message='MMH_SESSION_REVOKED';
 end if;
end
$fn$;
grant usage on schema mmh_r101_qa_gate to anon,service_role,authenticator;
revoke all on function mmh_r101_qa_gate.qa_pre_request() from public,anon,authenticated,service_role,authenticator;
grant execute on function mmh_r101_qa_gate.qa_pre_request() to anon,authenticated,service_role,authenticator;
alter role authenticator set pgrst.db_pre_request='mmh_r101_qa_gate.qa_pre_request';
notify pgrst,'reload config';
notify pgrst,'reload schema';
select 'R101 temporary fixture-only pre-request configured' as result;
commit;
