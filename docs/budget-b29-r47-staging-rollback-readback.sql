-- R47 independent rollback readback. Auth-Staging only, no raw test rows returned.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
WITH owners AS (
 SELECT unnest(ARRAY['4a4cbd51-4121-433f-8880-d0e1020be389'::uuid,'b254cca5-af95-4a0e-abe2-9e7f1e3899c7'::uuid]) AS id
), rels AS (
 SELECT c.* FROM pg_class c WHERE c.oid IN (to_regclass('public.budgets'),to_regclass('public.personal_configuration'),to_regclass('public.manual_fx_pairs'),to_regclass('public.exchange_rates'),to_regclass('public.transactions'))
 OR c.relnamespace IN (to_regnamespace('mmh_budget_b27_private'),to_regnamespace('mmh_budget_b29_private'))
), functions AS (
 SELECT p.oid,p.proname,p.proowner,p.proacl,p.prosecdef,p.proconfig,md5(pg_get_functiondef(p.oid)) AS hash
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.prokind='f'
 AND (n.nspname IN ('mmh_budget_b27_private','mmh_budget_b29_private','m003_budget_guard_private','mmh_m004_r3_security','mmh_n10_security','mmh_v2_qa_security')
 OR (n.nspname='public' AND p.proname IN ('m004_config_guard','b28_prepare_review','b28_commit_once','b28_read_receipt','b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx')))
)
SELECT jsonb_build_object(
 'roles',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(oid,rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolbypassrls) ORDER BY oid)::text,'[]')) FROM pg_roles),
 'memberships',(SELECT md5(coalesce(jsonb_agg(to_jsonb(m) ORDER BY roleid,member,grantor)::text,'[]')) FROM pg_auth_members m),
 'schemas',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(n.oid,n.nspname,n.nspowner,n.nspacl) ORDER BY n.oid)::text,'[]')) FROM pg_namespace n WHERE n.nspname IN ('public','mmh_budget_b27_private','mmh_budget_b29_private','m003_budget_guard_private','mmh_m004_r3_security','mmh_n10_security','mmh_v2_qa_security')),
 'relations',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(c.oid,c.relname,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity) ORDER BY c.oid)::text,'[]')) FROM rels c),
 'columns',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(a.attrelid,a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attacl,a.attgenerated,a.attidentity,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attrelid,a.attnum)::text,'[]')) FROM pg_attribute a JOIN rels c ON c.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(c.conrelid,c.conname,c.convalidated,pg_get_constraintdef(c.oid)) ORDER BY c.conrelid,c.conname)::text,'[]')) FROM pg_constraint c JOIN rels r ON r.oid=c.conrelid),
 'policies',(SELECT md5(coalesce(jsonb_agg(to_jsonb(p) ORDER BY schemaname,tablename,policyname)::text,'[]')) FROM pg_policies p WHERE schemaname IN ('mmh_budget_b27_private','mmh_budget_b29_private') OR (schemaname='public' AND tablename IN ('budgets','personal_configuration','manual_fx_pairs','exchange_rates','transactions'))),
 'triggers',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(t.tgrelid,t.tgname,t.tgenabled,t.tgfoid,pg_get_triggerdef(t.oid),md5(pg_get_functiondef(t.tgfoid))) ORDER BY t.tgrelid,t.tgname)::text,'[]')) FROM pg_trigger t JOIN rels r ON r.oid=t.tgrelid WHERE NOT t.tgisinternal),
 'functions',(SELECT md5(coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.oid)::text,'[]')) FROM functions f),
 'staging_constraints',(SELECT count(*) FROM pg_constraint WHERE conrelid=to_regclass('public.budgets') AND conname='m004_test_budget_owner'),
 'staging_policies',(SELECT count(*) FROM pg_policies WHERE schemaname='public' AND ((tablename='budgets' AND policyname='m004_test_budget_owner') OR (tablename='personal_configuration' AND policyname='m004_test_config_owner'))),
 'n10_present',to_regprocedure('mmh_n10_security.mfa_access_ok()') IS NOT NULL,
 'guard_hash',md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))),
 'writer_present',EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer'),
 'private_schema_count',(SELECT count(*) FROM pg_namespace WHERE nspname IN ('mmh_budget_b27_private','mmh_budget_b29_private')),
 'rpc_count',(SELECT count(*) FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt','b29_commit_once','b29_read_budget','b29_read_receipt','b29_read_saved_fx')),
 'fixture_budget_count',(SELECT count(*) FROM public.budgets b JOIN owners o ON o.id=b.user_id WHERE b.budget_month IN ('2099-11-01','2099-12-01')),
 'fixture_budgets',(SELECT md5(coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.user_id,b.budget_month)::text,'[]')) FROM public.budgets b JOIN owners o ON o.id=b.user_id WHERE b.budget_month IN ('2099-11-01','2099-12-01')),
 'fixture_config',(SELECT md5(coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.user_id)::text,'[]')) FROM public.personal_configuration p JOIN owners o ON o.id=p.user_id),
 'fixture_fx',(SELECT md5(coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.user_id,f.base_code,f.quote_code)::text,'[]')) FROM public.manual_fx_pairs f JOIN owners o ON o.id=f.user_id),
 'fixture_legacy_fx',(SELECT md5(coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.user_id)::text,'[]')) FROM public.exchange_rates f JOIN owners o ON o.id=f.user_id),
 'fixture_ledger',(SELECT md5(coalesce(string_agg(to_jsonb(t)::text,E'\n' ORDER BY t.id),'')) FROM public.transactions t JOIN owners o ON o.id=t.user_id)
) AS r47_readback;
ROLLBACK;
