-- Budget B28 R22: production metadata-only preflight candidate.
-- R21 passed 20 new assertion positions in Auth-Staging; 17 rollback
-- baseline fields matched. No R21 temporary objects persisted.
-- DO NOT execute until separately authorized against the identified production project.
-- Read-only: no member rows, budgets, authentication records, keys, or session data.
-- No DDL/DML, no migration, no exposed-schema changes, no installation.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='2s';
WITH target_tables AS (
 SELECT c.oid,n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,
        pg_get_userbyid(c.relowner) AS owner
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('budgets','personal_configuration')
), target_functions AS (
 SELECT p.oid,n.nspname,p.proname,pg_get_userbyid(p.proowner) AS owner,
        p.prosecdef,p.provolatile,p.proconfig,p.proacl,
        pg_get_function_identity_arguments(p.oid) AS args
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE (n.nspname,p.proname) IN
 (('mmh_m004_r3_security','session_access_ok'),
  ('m003_budget_guard_private','guard'),
  ('m003_budget_guard_private','m004_child_guard'),
  ('public','m004_config_guard'))
 AND p.pronargs=0
), role_names AS (
 SELECT oid,rolname,rolcanlogin,rolinherit,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls
 FROM pg_roles WHERE rolname IN ('postgres','authenticated','anon','service_role','authenticator','mmh_budget_b27_writer')
)
SELECT jsonb_build_object(
 'tables',(SELECT coalesce(jsonb_agg(to_jsonb(t)-'oid' ORDER BY t.relname),'[]'::jsonb) FROM target_tables t),
 'columns',(SELECT coalesce(jsonb_agg(jsonb_build_object('table',t.relname,'column',a.attname,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid)) ORDER BY t.relname,a.attnum),'[]'::jsonb)
   FROM target_tables t JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
   LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum),
 'constraints',(SELECT coalesce(jsonb_agg(jsonb_build_object('table',t.relname,'name',c.conname,'definition',pg_get_constraintdef(c.oid),'validated',c.convalidated) ORDER BY t.relname,c.conname),'[]'::jsonb)
   FROM target_tables t JOIN pg_constraint c ON c.conrelid=t.oid),
 'indexes',(SELECT coalesce(jsonb_agg(jsonb_build_object('table',t.relname,'definition',pg_get_indexdef(i.indexrelid),'valid',i.indisvalid,'unique',i.indisunique) ORDER BY t.relname,i.indexrelid),'[]'::jsonb)
   FROM target_tables t JOIN pg_index i ON i.indrelid=t.oid),
 'triggers',(SELECT coalesce(jsonb_agg(jsonb_build_object('table',t.relname,'name',g.tgname,'definition',pg_get_triggerdef(g.oid),'enabled',g.tgenabled) ORDER BY t.relname,g.tgname),'[]'::jsonb)
   FROM target_tables t JOIN pg_trigger g ON g.tgrelid=t.oid WHERE NOT g.tgisinternal),
 'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.tablename,p.policyname),'[]'::jsonb)
   FROM pg_policies p WHERE p.schemaname='public' AND p.tablename IN ('budgets','personal_configuration')),
 'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('schema',f.nspname,'name',f.proname,'args',f.args,'owner',f.owner,'definer',f.prosecdef,'volatility',f.provolatile,'config',f.proconfig,'acl',f.proacl,'hash',md5(pg_get_functiondef(f.oid)),'definition',pg_get_functiondef(f.oid)) ORDER BY f.nspname,f.proname),'[]'::jsonb) FROM target_functions f),
 'function_permissions',(SELECT coalesce(jsonb_agg(jsonb_build_object('role',r.rolname,'schema',f.nspname,'name',f.proname,'execute',has_function_privilege(r.oid,f.oid,'EXECUTE'),'schema_usage',has_schema_privilege(r.oid,f.nspname,'USAGE')) ORDER BY r.rolname,f.nspname,f.proname),'[]'::jsonb) FROM role_names r CROSS JOIN target_functions f),
 'table_permissions',(SELECT coalesce(jsonb_agg(jsonb_build_object('role',r.rolname,'table',t.relname,'select',has_table_privilege(r.oid,t.oid,'SELECT'),'insert',has_table_privilege(r.oid,t.oid,'INSERT'),'update',has_table_privilege(r.oid,t.oid,'UPDATE'),'delete',has_table_privilege(r.oid,t.oid,'DELETE')) ORDER BY r.rolname,t.relname),'[]'::jsonb) FROM role_names r CROSS JOIN target_tables t),
 'roles',(SELECT coalesce(jsonb_agg(to_jsonb(r)-'oid' ORDER BY r.rolname),'[]'::jsonb) FROM role_names r),
 'candidate_schema_present',to_regnamespace('mmh_budget_b27_private') IS NOT NULL,
 'candidate_rpc_names_present',(SELECT coalesce(jsonb_agg(n.nspname||'.'||p.proname ORDER BY n.nspname,p.proname),'[]'::jsonb)
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt','b28_prune_unused_reviews')),
 'server_version',current_setting('server_version_num')
) AS production_metadata;
ROLLBACK;

-- Installation design, NOT executable:
-- 1. Compare production metadata against R21 fixture dependencies; never transplant
--    staging-only allowlisted identity helper or test constraints.
-- 2. Install the private schema, RLS receipt/snapshot tables and NOLOGIN writer
--    with minimal privileges, only after a separate installation approval.
-- 3. Retain legacy-only storage CHECK, all existing guards/policies, and literal
--    closed gates. A compatible production child-guard change must be reviewed
--    against the actual production definition, not the staging replacement.
-- 4. Keep API exposure and APP release separate. No public RPC or new membership
--    grants at closed install. No direct restore, no automatic retries.
-- 5. Pruning currently frees only expired unused reviews. Consumed evidence
--    remains protected; eventual capacity policy requires separate decision.
-- 6. Rollback of an unused closed installation and rollback after actual
--    conversion are distinct. Do not drop financial evidence after enablement.
