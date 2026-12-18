-- QA ONLY. Existing Auth-Staging. NEVER production. See README.md.
begin;
drop function if exists public.mmh_r102_qa_revoke(uuid);
drop policy if exists mmh_r102_fixture_session_operations on storage.objects;
delete from auth.users where (id='10200000-0000-4000-8000-0000000000a1' and email='r102-qa-a@example.invalid') or (id='10200000-0000-4000-8000-0000000000b1' and email='r102-qa-b@example.invalid');
delete from auth.refresh_tokens where user_id in ('10200000-0000-4000-8000-0000000000a1','10200000-0000-4000-8000-0000000000b1');
drop schema if exists mmh_r102_qa cascade;
notify pgrst,'reload schema';commit;
