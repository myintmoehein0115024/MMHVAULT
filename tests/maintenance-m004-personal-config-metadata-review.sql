-- Read-only review; no application row reads or function calls.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout='5s';
WITH target AS (
 SELECT c.oid,c.relrowsecurity,c.relforcerowsecurity
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname='personal_configuration' AND c.relkind IN ('r','p')
)
SELECT jsonb_build_object(
 'found',EXISTS(SELECT 1 FROM target),
 'rls',(SELECT relrowsecurity FROM target),
 'force_rls',(SELECT relforcerowsecurity FROM target),
 'columns',coalesce((SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',pg_catalog.format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,'has_default',a.atthasdef) ORDER BY a.attnum) FROM target t JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid WHERE a.attnum>0 AND NOT a.attisdropped),'[]'::jsonb),
 'constraints',coalesce((SELECT jsonb_agg(jsonb_build_object('name',c.conname,'kind',c.contype,'definition',CASE WHEN c.contype IN ('p','u','f') THEN pg_catalog.pg_get_constraintdef(c.oid) ELSE NULL END,'validated',c.convalidated) ORDER BY c.conname) FROM target t JOIN pg_catalog.pg_constraint c ON c.conrelid=t.oid),'[]'::jsonb),
 'policies',coalesce((SELECT jsonb_agg(jsonb_build_object('name',p.policyname,'command',p.cmd,'mode',p.permissive,'roles',p.roles,'using',CASE WHEN p.qual ~* '(secret|password|token|api[_ -]?key)' THEN '[filtered]' ELSE p.qual END,'check',CASE WHEN p.with_check ~* '(secret|password|token|api[_ -]?key)' THEN '[filtered]' ELSE p.with_check END) ORDER BY p.policyname) FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename='personal_configuration'),'[]'::jsonb),
 'grants',coalesce((SELECT jsonb_agg(jsonb_build_object('role',r.name,'select',pg_catalog.has_table_privilege(r.name,t.oid,'SELECT'),'insert',pg_catalog.has_table_privilege(r.name,t.oid,'INSERT'),'update',pg_catalog.has_table_privilege(r.name,t.oid,'UPDATE'),'delete',pg_catalog.has_table_privilege(r.name,t.oid,'DELETE'),'config_update',EXISTS(SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid=t.oid AND a.attname='config' AND NOT a.attisdropped AND pg_catalog.has_column_privilege(r.name,t.oid,a.attnum,'UPDATE'))) ORDER BY r.name) FROM target t CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role')) r(name)),'[]'::jsonb),
 'triggers',coalesce((SELECT jsonb_agg(jsonb_build_object('name',g.tgname,'enabled',g.tgenabled,'function_schema',n.nspname,'function_name',p.proname,'type_flags',g.tgtype) ORDER BY g.tgname) FROM target t JOIN pg_catalog.pg_trigger g ON g.tgrelid=t.oid JOIN pg_catalog.pg_proc p ON p.oid=g.tgfoid JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE NOT g.tgisinternal),'[]'::jsonb),
 'incoming_fk_count',(SELECT count(*) FROM target t JOIN pg_catalog.pg_constraint c ON c.confrelid=t.oid WHERE c.contype='f')
) AS review;
ROLLBACK;
