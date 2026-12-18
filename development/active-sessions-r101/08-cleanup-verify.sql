-- R101 QA ONLY. Existing isolated Auth-Staging; NEVER PRODUCTION. See README.md.
select
(select count(*) from auth.users where id in ('10100000-0000-4000-8000-0000000000a1','10100000-0000-4000-8000-0000000000b1')) as qa_users,
(select count(*) from auth.identities where user_id in ('10100000-0000-4000-8000-0000000000a1','10100000-0000-4000-8000-0000000000b1')) as qa_identities,
(select count(*) from auth.sessions where user_id in ('10100000-0000-4000-8000-0000000000a1','10100000-0000-4000-8000-0000000000b1')) as qa_sessions,
(select count(*) from auth.refresh_tokens where user_id in ('10100000-0000-4000-8000-0000000000a1','10100000-0000-4000-8000-0000000000b1')) as qa_refresh_tokens,
(select count(*) from auth.mfa_factors where user_id in ('10100000-0000-4000-8000-0000000000a1','10100000-0000-4000-8000-0000000000b1')) as qa_mfa_factors,
(select count(*) from public.transactions where user_id in ('10100000-0000-4000-8000-0000000000a1','10100000-0000-4000-8000-0000000000b1') and id in (-10100000000001,-10100000000002,-10100000000003)) as qa_transactions,
(select count(*) from pg_namespace where nspname in ('mmh_r101_qa_devices','mmh_r101_qa_gate','mmh_r101_qa_fixture','mmh_r101_http_tmp')) as qa_schemas,
(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('mmh_r101_qa_list','mmh_r101_qa_revoke','mmh_r101_qa_alive')) as qa_wrappers,
(select count(*) from pg_policies where schemaname='public' and tablename='transactions' and policyname='mmh_r101_qa_session_only') as qa_policy,
(select count(*) from pg_db_role_setting s join pg_roles r on r.oid=s.setrole cross join lateral unnest(s.setconfig) c where r.rolname='authenticator' and split_part(c,'=',1)='pgrst.db_pre_request') as pre_request_settings,
(select count(*) from pg_extension where extname='http') as http_extension;
