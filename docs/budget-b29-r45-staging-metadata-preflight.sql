-- B29 R45 staging-only read-only metadata preflight; never run against production.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
SELECT jsonb_build_object(
 'staging_constraints',(SELECT count(*) FROM pg_constraint WHERE conrelid=to_regclass('public.budgets') AND conname='m004_test_budget_owner'),
 'staging_policies',(SELECT count(*) FROM pg_policies WHERE schemaname='public' AND ((tablename='budgets' AND policyname='m004_test_budget_owner') OR (tablename='personal_configuration' AND policyname='m004_test_config_owner'))),
 'n10_present',to_regprocedure('mmh_n10_security.mfa_access_ok()') IS NOT NULL,
 'relations',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',c.relname,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'columns',(SELECT jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull) ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped)) ORDER BY c.relname),'[]') FROM pg_class c WHERE c.relnamespace=to_regnamespace('public') AND c.relkind='r' AND c.relname IN ('budgets','personal_configuration','manual_fx_pairs','exchange_rates')),
 'guard_hash',md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))),
 'triggers',(SELECT coalesce(jsonb_agg(jsonb_build_array(t.tgname,t.tgenabled,pg_get_triggerdef(t.oid)) ORDER BY t.tgrelid,t.tgname),'[]') FROM pg_trigger t WHERE t.tgrelid IN (to_regclass('public.budgets'),to_regclass('public.personal_configuration')) AND NOT t.tgisinternal),
 'writer_present',EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer'),
 'private_schemas',(SELECT coalesce(jsonb_agg(nspname ORDER BY nspname),'[]') FROM pg_namespace WHERE nspname IN ('mmh_budget_b27_private','mmh_budget_b29_private')),
 'budget_rpc_inventory',(SELECT coalesce(jsonb_agg(jsonb_build_array(p.proname,pg_get_function_identity_arguments(p.oid),p.proowner::regrole::text,p.prosecdef) ORDER BY p.proname,pg_get_function_identity_arguments(p.oid)),'[]') FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt','b29_commit_once','b29_read_budget','b29_read_receipt','b29_read_saved_fx'))
) AS r45_staging_preflight;
ROLLBACK;
