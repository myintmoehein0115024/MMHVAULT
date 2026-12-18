-- QA ONLY. Existing Auth-Staging. NEVER production. See README.md.
select
(select count(*) from auth.users where id in ('10200000-0000-4000-8000-0000000000a1','10200000-0000-4000-8000-0000000000b1')) qa_users,
(select count(*) from auth.identities where user_id in ('10200000-0000-4000-8000-0000000000a1','10200000-0000-4000-8000-0000000000b1')) qa_identities,
(select count(*) from auth.sessions where user_id in ('10200000-0000-4000-8000-0000000000a1','10200000-0000-4000-8000-0000000000b1')) qa_sessions,
(select count(*) from auth.refresh_tokens where user_id in ('10200000-0000-4000-8000-0000000000a1','10200000-0000-4000-8000-0000000000b1')) qa_tokens,
(select count(*) from storage.objects where bucket_id='mmh-n10-qa-private' and name in ('10200000-0000-4000-8000-0000000000a1/r102-fixture.txt','10200000-0000-4000-8000-0000000000a1/r102-blocked.txt')) qa_objects,
(select count(*) from pg_namespace where nspname in ('mmh_r102_qa','mmh_r102_http_tmp')) qa_schemas,
(select count(*) from pg_policies where schemaname='storage' and policyname='mmh_r102_fixture_session_operations') qa_policy,
(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='mmh_r102_qa_revoke') qa_rpc,
(select count(*) from pg_extension where extname='http') http_extension;
