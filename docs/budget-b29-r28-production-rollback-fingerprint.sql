-- B29 R28: independent before/after rollback fingerprint, metadata only.
-- Pair with EXACT R27 blob e24aca4ffa8514e412daa019c01e436415d894be.
-- Execute this identical SELECT before and after the single approved R27
-- rollback-only review. Never read budgets, FX values, or auth user rows.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
WITH watched AS (
 SELECT c.oid,c.relname,c.relnamespace,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity
 FROM pg_class c WHERE c.relkind IN ('r','p')
 AND (c.oid IN (to_regclass('public.budgets'),to_regclass('public.personal_configuration'),to_regclass('public.exchange_rates'),to_regclass('public.manual_fx_pairs'))
 OR c.relnamespace=to_regnamespace('mmh_budget_b27_private'))
), watched_functions AS (
 SELECT p.oid, n.nspname,p.proname,p.proowner,p.proacl,p.prosecdef,p.proconfig,md5(pg_get_functiondef(p.oid)) AS source_hash
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE p.prokind='f' AND (n.nspname IN ('mmh_budget_b27_private','m003_budget_guard_private','mmh_m004_r3_security','mmh_n10_security')
 OR (n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt','m004_config_guard','set_updated_at_mmhvault')))
), fingerprint AS (
 SELECT jsonb_build_object(
 'relations',(SELECT md5(coalesce(jsonb_agg(to_jsonb(w) ORDER BY oid)::text,'[]')) FROM watched w),
 'columns',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(a.attrelid,a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attacl,a.attgenerated,a.attidentity,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attrelid,a.attnum)::text,'[]')) FROM pg_attribute a JOIN watched w ON w.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(c.conrelid,c.conname,c.convalidated,pg_get_constraintdef(c.oid)) ORDER BY c.conrelid,c.conname)::text,'[]')) FROM pg_constraint c JOIN watched w ON w.oid=c.conrelid),
 'policies',(SELECT md5(coalesce(jsonb_agg(to_jsonb(p) ORDER BY schemaname,tablename,policyname)::text,'[]')) FROM pg_policies p WHERE p.schemaname='mmh_budget_b27_private' OR (p.schemaname='public' AND p.tablename IN ('budgets','personal_configuration','exchange_rates','manual_fx_pairs'))),
 'triggers',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(t.tgrelid,t.tgname,t.tgenabled,t.tgfoid,pg_get_triggerdef(t.oid),md5(pg_get_functiondef(t.tgfoid))) ORDER BY t.tgrelid,t.tgname)::text,'[]')) FROM pg_trigger t JOIN watched w ON w.oid=t.tgrelid WHERE NOT t.tgisinternal),
 'functions',(SELECT md5(coalesce(jsonb_agg(to_jsonb(f) ORDER BY oid)::text,'[]')) FROM watched_functions f),
 'roles',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(r.oid,r.rolname,r.rolsuper,r.rolinherit,r.rolcreaterole,r.rolcreatedb,r.rolcanlogin,r.rolreplication,r.rolbypassrls) ORDER BY oid)::text,'[]')) FROM pg_roles r),
 'memberships',(SELECT md5(coalesce(jsonb_agg(to_jsonb(m) ORDER BY roleid,member,grantor)::text,'[]')) FROM pg_auth_members m),
 'schemas',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(n.oid,n.nspname,n.nspowner,n.nspacl) ORDER BY n.oid)::text,'[]')) FROM pg_namespace n WHERE n.nspname IN ('public','mmh_budget_b27_private','m003_budget_guard_private','mmh_m004_r3_security','mmh_n10_security')),
 'guard_hash',md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))),
 'b29_schema',(SELECT count(*) FROM pg_namespace WHERE nspname='mmh_budget_b29_private'),
 'b29_tables',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mmh_budget_b29_private' AND c.relkind IN ('r','p')),
 'b29_functions',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mmh_budget_b29_private'),
 'b29_policies',(SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b29_private' OR (schemaname='public' AND policyname IN ('b29_saved_manual_read','b29_saved_legacy_read'))),
 'b29_public_rpc',(SELECT count(*) FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx'))
 ) AS value
)
SELECT value AS r28_fingerprint FROM fingerprint;
ROLLBACK;
