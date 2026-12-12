-- MMHVAULT Maintenance M004 R9 production catalog preflight candidate.
-- Read-only. Requires explicit authorization for the production project.
-- No business rows, auth.users, auth.sessions, secrets, writes or migrations.
-- Staging hashes are comparison evidence ONLY, never assumed to be production.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
WITH expected(name,staging_md5) AS (VALUES
 ('public.m004_config_guard()','a27f4cf5c9b324b60a0fad445727c587'),
 ('public.m004_native_entry_guard()','5e93c2b16a57edb74d06c52e030a51e5'),
 ('m003_budget_guard_private.m004_child_guard()','b86383d425575c3df878229e392b822f'),
 ('mmh_m004_r3_security.session_access_ok()','9432b9395413d091c6d6a2e0a21fe759')
), guards AS (
 SELECT e.name,e.staging_md5,p.oid IS NOT NULL AS present,
 CASE WHEN p.oid IS NOT NULL THEN md5(pg_get_functiondef(p.oid)) END AS actual_md5,
 p.prosecdef AS security_definer,pg_get_userbyid(p.proowner) AS owner,
 p.proconfig AS function_settings,
 CASE WHEN p.oid IS NOT NULL THEN strpos(pg_get_functiondef(p.oid),'FOR SHARE')>0 END AS has_shared_config_lock
 FROM expected e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.name)
), targets AS (
 SELECT c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) AS owner
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('personal_configuration','transactions','budgets')
)
SELECT jsonb_build_object(
 'server_version',current_setting('server_version_num'),
 'operator_is_postgres',current_user='postgres',
 'guards',(SELECT jsonb_agg(to_jsonb(g)||jsonb_build_object('matches_staging',g.actual_md5 IS NOT DISTINCT FROM g.staging_md5) ORDER BY g.name) FROM guards g),
 'tables',(SELECT jsonb_agg(to_jsonb(t)-'oid' ORDER BY t.relname) FROM targets t),
 'required_columns',(SELECT jsonb_agg(jsonb_build_object('table',t.relname,'column',a.attname,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull) ORDER BY t.relname,a.attname) FROM targets t JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped WHERE a.attname IN ('id','user_id','config','updated_at','subcategories_m004','m004_entry','m004_child_budget','type','category')),
 'triggers',(SELECT jsonb_agg(jsonb_build_object('table',t.relname,'name',g.tgname,'enabled',g.tgenabled,'function',g.tgfoid::regprocedure::text,'definition',pg_get_triggerdef(g.oid,true)) ORDER BY t.relname,g.tgname) FROM targets t JOIN pg_trigger g ON g.tgrelid=t.oid AND NOT g.tgisinternal),
 'policies',(SELECT jsonb_agg(jsonb_build_object('table',p.tablename,'name',p.policyname,'roles',p.roles,'cmd',p.cmd,'permissive',p.permissive,'using_md5',md5(p.qual),'check_md5',md5(p.with_check),'references_session_guard',coalesce(p.qual,'') LIKE '%session_access_ok%' OR coalesce(p.with_check,'') LIKE '%session_access_ok%','contains_test_scope',p.policyname LIKE 'm004_test%') ORDER BY p.tablename,p.policyname) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename IN ('personal_configuration','transactions','budgets')),
 'role_flags',(SELECT jsonb_agg(jsonb_build_object('role',r.rolname,'login',r.rolcanlogin,'superuser',r.rolsuper,'bypassrls',r.rolbypassrls,'create_role',r.rolcreaterole) ORDER BY r.rolname) FROM pg_roles r WHERE r.rolname IN ('postgres','anon','authenticated','service_role')),
 'r9_absent',to_regnamespace('mmh_m004_r9_private') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_m004_r9_reference_reader') AND to_regprocedure('public.m004_r9_delete_eligible(bigint,jsonb)') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='m004_r9_current_reference') AND NOT EXISTS(SELECT 1 FROM pg_policies WHERE policyname='m004_r9_reference_reader')
 ) AS catalog_preflight;
ROLLBACK;
-- Stop on missing objects, unexpected RLS, policy differences requiring review,
-- mismatched guard hashes, missing shared configuration locks, or existing R9 objects.
-- No activation or automatic retry. Obtain separately approved exact production
-- migration and rollback before changes. Keep Budget/Auth and ordinary role policies.
