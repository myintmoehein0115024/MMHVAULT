-- M004 actual runtime authority diagnostic. REVIEW ONLY.
-- Exact existing Auth-Staging only after separate approval.
-- Catalog metadata and effective privilege booleans only; no Auth rows,
-- session records, role passwords, function bodies, role switches or grants.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout='5s';
WITH actors AS (
 SELECT r.oid,r.rolname,r.rolcreaterole,r.rolcreatedb,r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolreplication
 FROM pg_catalog.pg_roles r WHERE r.rolname IN (current_user,session_user,'postgres')
), auth_namespace AS (
 SELECT oid FROM pg_catalog.pg_namespace WHERE nspname='auth'
), auth_relations AS (
 SELECT c.oid,c.relname FROM pg_catalog.pg_class c JOIN auth_namespace n ON n.oid=c.relnamespace
 WHERE c.relname IN ('users','sessions','mfa_factors') AND c.relkind IN ('r','p')
)
SELECT jsonb_build_object(
 'server_version_num',current_setting('server_version_num'),
 'current_actor_is_postgres',current_user='postgres',
 'session_actor_is_current',session_user=current_user,
 'actors',coalesce((SELECT jsonb_agg(jsonb_build_object(
 'actor',CASE WHEN a.rolname='postgres' THEN 'postgres' WHEN a.rolname=current_user THEN 'current' ELSE 'session' END,
 'is_current',a.rolname=current_user,'is_session',a.rolname=session_user,
 'create_role',a.rolcreaterole,'create_database',a.rolcreatedb,'can_login',a.rolcanlogin,
 'superuser',a.rolsuper,'bypass_rls',a.rolbypassrls,'replication',a.rolreplication,
 'auth_usage',has_schema_privilege(a.oid,n.oid,'USAGE'),
 'auth_usage_grantable',has_schema_privilege(a.oid,n.oid,'USAGE WITH GRANT OPTION'),
 'auth_create_grantable',has_schema_privilege(a.oid,n.oid,'CREATE WITH GRANT OPTION')
 )) FROM actors a CROSS JOIN auth_namespace n),'[]'::jsonb),
 'relation_privileges',coalesce((SELECT jsonb_agg(jsonb_build_object(
 'actor',CASE WHEN a.rolname='postgres' THEN 'postgres' WHEN a.rolname=current_user THEN 'current' ELSE 'session' END,
 'relation',t.relname,'select',has_table_privilege(a.oid,t.oid,'SELECT'),
 'select_grantable',has_table_privilege(a.oid,t.oid,'SELECT WITH GRANT OPTION')
 )) FROM actors a CROSS JOIN auth_relations t),'[]'::jsonb),
 'auth_schema_found',(SELECT count(*) FROM auth_namespace)=1,
 'auth_relations_found',(SELECT count(*) FROM auth_relations)
) AS m004_runtime_authority_metadata;
ROLLBACK;
