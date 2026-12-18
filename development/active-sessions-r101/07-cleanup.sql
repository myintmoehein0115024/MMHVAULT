-- R101 QA ONLY. Existing isolated Auth-Staging; NEVER PRODUCTION. See README.md.
begin;
drop function if exists public.mmh_r101_qa_list();
drop function if exists public.mmh_r101_qa_revoke(uuid);
drop function if exists public.mmh_r101_qa_alive();
drop policy if exists mmh_r101_qa_session_only on public.transactions;
delete from public.transactions where user_id in ('10100000-0000-4000-8000-0000000000a1','10100000-0000-4000-8000-0000000000b1') and id in (-10100000000001,-10100000000002,-10100000000003);
delete from auth.users where (id='10100000-0000-4000-8000-0000000000a1' and email='r101-qa-a@example.invalid') or (id='10100000-0000-4000-8000-0000000000b1' and email='r101-qa-b@example.invalid');
delete from auth.refresh_tokens where user_id in ('10100000-0000-4000-8000-0000000000a1','10100000-0000-4000-8000-0000000000b1');
drop schema if exists mmh_r101_qa_devices cascade;
drop schema if exists mmh_r101_qa_gate cascade;
drop schema if exists mmh_r101_qa_fixture cascade;
notify pgrst,'reload schema';
notify pgrst,'reload config';
commit;
