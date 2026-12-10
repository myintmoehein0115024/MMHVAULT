-- M004 S2A invitation isolation prerequisite. Candidate, not executed.
-- Run only on explicitly approved MMHVAULT-Auth-Staging. Metadata only.
-- No user, session, financial rows or function body returned or invoked.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '5s';
WITH targets AS (
 SELECT c.oid,n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
), scoped AS (
 SELECT t.*,has_table_privilege('authenticated',t.oid,'SELECT') AS can_select,
 has_table_privilege('authenticated',t.oid,'INSERT') AS can_insert,
 has_table_privilege('authenticated',t.oid,'UPDATE') AS can_update,
 has_table_privilege('authenticated',t.oid,'DELETE') AS can_delete,
 EXISTS(SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname=t.nspname AND p.tablename=t.relname
 AND p.policyname='mmh_v2_qa_legacy_isolation' AND p.permissive='RESTRICTIVE'
 AND p.cmd='ALL' AND (p.roles @> ARRAY['authenticated']::name[] OR p.roles @> ARRAY['public']::name[])
 AND strpos(coalesce(p.qual,''),'is_new_qa_identity')>0 AND strpos(coalesce(p.with_check,''),'is_new_qa_identity')>0) AS known_guard_reference
 FROM targets t
), auth_insert AS (
 SELECT count(*) FILTER (WHERE g.tgenabled IN ('O','A')) AS ordinarily_enabled,
 count(*) AS total
 FROM pg_catalog.pg_trigger g JOIN pg_catalog.pg_class c ON c.oid=g.tgrelid
 JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='auth' AND c.relname='users' AND NOT g.tgisinternal AND (g.tgtype::integer & 4)<>0
), guards AS (
 SELECT count(*) AS matches,
 count(*) FILTER (WHERE p.prosecdef AND p.provolatile='s' AND p.prorettype='boolean'::regtype) AS stable_boolean_definers,
 count(*) FILTER (WHERE has_function_privilege('authenticated',p.oid,'EXECUTE')) AS authenticated_execute,
 count(*) FILTER (WHERE has_function_privilege('anon',p.oid,'EXECUTE')) AS anon_execute
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='mmh_v2_qa_security' AND p.proname IN ('is_new_qa_identity','session_allowed') AND p.pronargs=0
)
SELECT jsonb_build_object(
 'public_relation_count',(SELECT count(*) FROM scoped),
 'authenticated_table_grant_count',(SELECT count(*) FROM scoped WHERE can_select OR can_insert OR can_update OR can_delete),
 'granted_without_rls_count',(SELECT count(*) FROM scoped WHERE (can_select OR can_insert OR can_update OR can_delete) AND NOT relrowsecurity),
 'granted_without_known_guard_reference_count',(SELECT count(*) FROM scoped WHERE (can_select OR can_insert OR can_update OR can_delete) AND NOT known_guard_reference),
 'core_relations',coalesce((SELECT jsonb_agg(jsonb_build_object('name',relname,'rls',relrowsecurity,'force_rls',relforcerowsecurity,'select',can_select,'insert',can_insert,'update',can_update,'delete',can_delete,'known_guard_reference',known_guard_reference) ORDER BY relname) FROM scoped WHERE relname IN ('personal_configuration','transactions','customer_profiles','budget_settings','mmh_v2_qa_identities','mmh_v2_qa_session_probe','mmh_v2_qa_member_directory')),'[]'::jsonb),
 'auth_insert_trigger_counts',(SELECT to_jsonb(a) FROM auth_insert a),
 'existing_guard_metadata',(SELECT to_jsonb(g) FROM guards g),
 'closed_column_check_count',(SELECT count(*) FROM pg_catalog.pg_constraint c JOIN targets t ON t.oid=c.conrelid WHERE t.relname='personal_configuration' AND c.contype='c' AND regexp_replace(pg_catalog.pg_get_expr(c.conbin,c.conrelid),'[()[:space:]]','','g')='subcategories_m004ISNULL')
) AS m004_invitation_isolation_metadata;
ROLLBACK;
