-- M004 REVIEW ONLY: Auth-Staging metadata feasibility probe.
-- Do not run against production. Separate approval required. SELECT only.
-- Does not inspect user/session/factor contents, credentials, secrets, routine
-- bodies, role passwords, or financial data; does not call any app routine.
-- No role changes, table grants, config updates, or endpoint deployment.
WITH targets AS (
 SELECT c.oid,n.nspname,c.relname,c.relrowsecurity
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE (n.nspname,c.relname) IN (('auth','sessions'),('auth','mfa_factors'))
 AND c.relkind IN ('r','p')
), required(nsp,rel,col) AS (
 VALUES ('auth','sessions','id'),('auth','sessions','user_id'),
 ('auth','sessions','aal'),('auth','sessions','not_after'),('auth','sessions','factor_id'),
 ('auth','mfa_factors','id'),('auth','mfa_factors','user_id'),('auth','mfa_factors','status')
), roles AS (
 SELECT rolname,oid,rolcanlogin,rolinherit,rolbypassrls,rolsuper
 FROM pg_catalog.pg_roles
 WHERE rolname IN (current_user,'anon','authenticated','service_role')
), rights AS (
 SELECT r.rolname,t.relname,
 pg_catalog.has_schema_privilege(r.oid,'auth','USAGE') AS schema_usage,
 pg_catalog.has_table_privilege(r.oid,t.oid,'SELECT') AS table_select,
 (SELECT count(*) FROM pg_catalog.pg_attribute a WHERE a.attrelid=t.oid
 AND a.attnum>0 AND NOT a.attisdropped
 AND pg_catalog.has_column_privilege(r.oid,t.oid,a.attnum,'SELECT')) AS selectable_columns,
 (SELECT count(*) FROM required q JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attname=q.col
 WHERE q.rel=t.relname AND q.nsp=t.nspname AND a.attnum>0 AND NOT a.attisdropped
 AND pg_catalog.has_column_privilege(r.oid,t.oid,a.attnum,'SELECT')) AS required_selectable
 FROM roles r CROSS JOIN targets t
), boundary AS (
 SELECT n.nspname,
 count(*) FILTER(WHERE p.prosecdef) AS definer_count,
 count(*) FILTER(WHERE p.prosecdef AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
 AND pg_catalog.has_schema_privilege('authenticated',n.oid,'USAGE')) AS auth_callable_definers,
 count(*) FILTER(WHERE p.prosecdef AND pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
 AND pg_catalog.has_schema_privilege('anon',n.oid,'USAGE')) AS anon_callable_definers
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','mmh_notification_private','m004_staging_candidate') AND p.prokind IN ('f','p')
 GROUP BY n.nspname
)
SELECT current_database() AS database_name,current_setting('server_version') AS server_version,
 current_user AS executor,
 (SELECT jsonb_agg(jsonb_build_object('role',rolname,'can_login',rolcanlogin,'inherits',rolinherit,'bypass_rls',rolbypassrls,'superuser',rolsuper) ORDER BY rolname) FROM roles) AS role_flags,
 (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.rolname,x.relname) FROM rights x) AS auth_table_privilege_metadata,
 (SELECT count(*) FROM required q JOIN targets t ON t.nspname=q.nsp AND t.relname=q.rel
 JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attname=q.col AND a.attnum>0 AND NOT a.attisdropped) AS required_columns_present,
 (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.nspname) FROM boundary x) AS existing_boundary_counts,
 to_regnamespace('m004_staging_candidate') IS NULL AS fixture_schema_absent,
 NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname IN ('m004_owner_qa','m004_staging_runtime')) AS fixture_roles_absent,
 NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('mmh_m004_preview_read_v1','mmh_m004_preview_save_v1')) AS prior_wrappers_absent;
