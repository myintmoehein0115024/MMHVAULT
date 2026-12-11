-- Catalog-only candidate. Execute only after explicit scope-specific approval.
-- Follow at most two levels of actual catalog dependencies and explicit qualified
-- routine references from the three known public customer-service RPCs.
-- No routine invocation, relation row access, source text or secret values returned.
WITH RECURSIVE root AS (
 SELECT p.oid FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN ('mmh_list_feedback','mmh_update_feedback','mmh_feedback_extras')
), walk(oid,depth,path) AS (
 SELECT oid,0,ARRAY[oid] FROM root
 UNION ALL
 SELECT next.oid,w.depth+1,w.path||next.oid
 FROM walk w JOIN pg_catalog.pg_proc f ON f.oid=w.oid
 CROSS JOIN LATERAL (
 SELECT d.refobjid AS oid FROM pg_catalog.pg_depend d
 WHERE d.classid='pg_catalog.pg_proc'::regclass AND d.objid=f.oid AND d.refclassid='pg_catalog.pg_proc'::regclass
 UNION
 SELECT p.oid FROM regexp_matches(f.prosrc,'([a-zA-Z_][a-zA-Z_0-9]*)\.([a-zA-Z_][a-zA-Z_0-9]*)\s*\(','g') m
 JOIN pg_catalog.pg_namespace n ON n.nspname=lower(m[1])
 JOIN pg_catalog.pg_proc p ON p.pronamespace=n.oid AND p.proname=lower(m[2])
 ) next
 JOIN pg_catalog.pg_proc p ON p.oid=next.oid JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE w.depth<2 AND NOT next.oid=ANY(w.path)
 AND n.nspname NOT IN ('pg_catalog','information_schema','auth','storage','vault','extensions')
 AND n.nspname NOT LIKE 'pg_%'
 AND p.proname ~* '(feedback|support|chat|notice|notification)'
), routines AS MATERIALIZED (
 SELECT p.oid,p.proname,p.prosrc,p.prosecdef,n.nspname,min(w.depth) AS depth
 FROM walk w JOIN pg_catalog.pg_proc p ON p.oid=w.oid JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 GROUP BY p.oid,p.proname,p.prosrc,p.prosecdef,n.nspname
), refs AS (
 SELECT DISTINCT lower(m[1]) AS schema_name,lower(m[2]) AS relation_name FROM routines f
 CROSS JOIN LATERAL regexp_matches(f.prosrc,'(?:\mFROM\M|\mJOIN\M|\mUPDATE\M|\mINTO\M)\s+([a-zA-Z_][a-zA-Z_0-9]*)\.([a-zA-Z_][a-zA-Z_0-9]*)','gi') m
), rels AS (
 SELECT c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity,n.nspname
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE c.relkind IN ('r','p','v') AND n.nspname NOT IN ('pg_catalog','information_schema','auth','storage','vault','extensions') AND n.nspname NOT LIKE 'pg_%'
 AND c.relname ~* '(feedback|support|chat|notice|notification)'
 AND (EXISTS(SELECT 1 FROM refs r WHERE r.schema_name=n.nspname AND r.relation_name=c.relname)
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_depend d JOIN routines f ON f.oid=d.objid WHERE d.classid='pg_catalog.pg_proc'::regclass AND d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=c.oid))
)
SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('schema',nspname,'name',proname,'depth',depth,'args',pg_get_function_identity_arguments(oid),'definer',prosecdef,'anon_execute',has_function_privilege('anon',oid,'EXECUTE'),'authenticated_execute',has_function_privilege('authenticated',oid,'EXECUTE'),'mentions_revision',prosrc ~* '\mrevision\M','mentions_owner',prosrc ~* 'auth\.uid|user_id|owner_id','mentions_conflict',prosrc LIKE '%40001%','mentions_notification',prosrc ~* 'notification|notice')), '[]'::jsonb) FROM routines) AS routine_metadata,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('schema',r.nspname,'name',r.relname,'rls',r.relrowsecurity,'force_rls',r.relforcerowsecurity,
 'columns',(SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull) ORDER BY a.attnum) FROM pg_catalog.pg_attribute a WHERE a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT jsonb_agg(jsonb_build_object('name',k.conname,'type',k.contype,'columns',k.conkey)) FROM pg_catalog.pg_constraint k WHERE k.conrelid=r.oid),
 'policies',(SELECT jsonb_agg(jsonb_build_object('name',p.polname,'command',p.polcmd,'has_using',p.polqual IS NOT NULL,'has_check',p.polwithcheck IS NOT NULL)) FROM pg_catalog.pg_policy p WHERE p.polrelid=r.oid),
 'triggers',(SELECT jsonb_agg(jsonb_build_object('name',t.tgname,'function',t.tgfoid::regprocedure::text,'enabled',t.tgenabled)) FROM pg_catalog.pg_trigger t WHERE t.tgrelid=r.oid AND NOT t.tgisinternal),
 'authenticated_select',has_table_privilege('authenticated',r.oid,'SELECT'),'authenticated_update',has_any_column_privilege('authenticated',r.oid,'UPDATE'),'anon_select',has_table_privilege('anon',r.oid,'SELECT'))),'[]'::jsonb) FROM rels r) AS relation_metadata;
