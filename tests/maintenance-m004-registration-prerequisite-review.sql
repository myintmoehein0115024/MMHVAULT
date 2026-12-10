-- M004 third-slot registration prerequisite; candidate only, NOT executed.
-- Exact Auth-Staging scope. No account rows, auth tokens, passwords,
-- recovery material, business rows or function execution.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout='5s';
WITH target AS (
 SELECT c.oid,n.nspname AS schema_name,c.relname AS table_name
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE (n.nspname='public' AND c.relname IN
 ('mmh_v2_qa_identities','mmh_v2_qa_session_probe','mmh_v2_qa_member_directory'))
 OR (n.nspname='mmh_v2_qa_security' AND c.relname='service_roles')
), constraints AS (
 SELECT t.schema_name,t.table_name,k.conname,
 pg_catalog.pg_get_constraintdef(k.oid) AS definition
 FROM target t JOIN pg_catalog.pg_constraint k ON k.conrelid=t.oid
 WHERE k.conname IN ('mmh_v2_qa_identities_username_check',
 'mmh_v2_qa_member_directory_slot_check','service_roles_slot_check')
), triggers AS (
 SELECT t.schema_name,t.table_name,g.tgname AS trigger_name,
 g.tgenabled AS enabled_state, pn.nspname AS function_schema,p.proname AS function_name
 FROM target t JOIN pg_catalog.pg_trigger g ON g.tgrelid=t.oid
 JOIN pg_catalog.pg_proc p ON p.oid=g.tgfoid
 JOIN pg_catalog.pg_namespace pn ON pn.oid=p.pronamespace
 WHERE NOT g.tgisinternal
), auth_insert_triggers AS (
 SELECT g.tgname AS trigger_name,g.tgenabled AS enabled_state,
 pn.nspname AS function_schema,p.proname AS function_name
 FROM pg_catalog.pg_trigger g
 JOIN pg_catalog.pg_class c ON c.oid=g.tgrelid
 JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_catalog.pg_proc p ON p.oid=g.tgfoid
 JOIN pg_catalog.pg_namespace pn ON pn.oid=p.pronamespace
 WHERE n.nspname='auth' AND c.relname='users'
 AND NOT g.tgisinternal AND (g.tgtype::integer & 4)<>0
), policies AS (
 SELECT schemaname,tablename,policyname,permissive,roles,cmd,
 qual,with_check FROM pg_catalog.pg_policies
 WHERE (schemaname='public' AND tablename IN
 ('mmh_v2_qa_identities','mmh_v2_qa_session_probe','mmh_v2_qa_member_directory'))
 OR (schemaname='mmh_v2_qa_security' AND tablename='service_roles')
), legacy AS (
 SELECT count(*) AS policy_count,
 count(*) FILTER (WHERE permissive='RESTRICTIVE') AS restrictive_count,
 count(*) FILTER (WHERE position('is_new_qa_identity' in coalesce(qual,''))>0
 AND position('is_new_qa_identity' in coalesce(with_check,''))>0) AS dual_guard_count
 FROM pg_catalog.pg_policies WHERE schemaname='public'
 AND policyname='mmh_v2_qa_legacy_isolation'
)
SELECT jsonb_build_object(
 'slot_constraints',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM constraints x),
 'registration_table_triggers',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM triggers x),
 'auth_user_insert_triggers',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM auth_insert_triggers x),
 'registration_policies',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM policies x),
 'legacy_isolation_summary',(SELECT to_jsonb(x) FROM legacy x)
) AS registration_prerequisites;
ROLLBACK;
