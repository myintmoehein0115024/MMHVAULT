-- M004 S2B native transaction compatibility prerequisite, REVIEW ONLY.
-- Exact Auth-Staging only after separate authorization; metadata, not data.
-- No function definitions, trigger bodies, defaults, policy predicates,
-- credential material, user/session/financial records, or business invocation.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout='5s';
WITH target AS (
 SELECT c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('transactions','personal_configuration') AND c.relkind IN ('r','p')
), cols AS (
 SELECT t.relname,a.attname,pg_catalog.format_type(a.atttypid,a.atttypmod) AS data_type,
 a.attnotnull,a.attidentity,a.attgenerated,a.atthasdef
 FROM target t JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid
 WHERE a.attnum>0 AND NOT a.attisdropped
), keys AS (
 SELECT t.relname,k.conname,k.contype,k.convalidated,k.confdeltype,k.confupdtype,
 ARRAY(SELECT a.attname FROM unnest(k.conkey) WITH ORDINALITY z(num,ord)
 JOIN pg_catalog.pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=z.num ORDER BY z.ord) AS local_columns,
 CASE WHEN k.contype='f' THEN rn.nspname||'.'||rc.relname ELSE NULL END AS referenced_relation,
 CASE WHEN k.contype='f' THEN ARRAY(SELECT a.attname FROM unnest(k.confkey) WITH ORDINALITY z(num,ord)
 JOIN pg_catalog.pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=z.num ORDER BY z.ord) ELSE NULL END AS referenced_columns
 FROM target t JOIN pg_catalog.pg_constraint k ON k.conrelid=t.oid
 LEFT JOIN pg_catalog.pg_class rc ON rc.oid=k.confrelid LEFT JOIN pg_catalog.pg_namespace rn ON rn.oid=rc.relnamespace
 WHERE k.contype IN ('p','u','f','c')
), inbound AS (
 SELECT t.relname AS target_table,n.nspname AS source_schema,c.relname AS source_relation,k.conname,k.confdeltype,k.convalidated
 FROM target t JOIN pg_catalog.pg_constraint k ON k.confrelid=t.oid AND k.contype='f'
 JOIN pg_catalog.pg_class c ON c.oid=k.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
), triggers AS (
 SELECT t.relname,g.tgname,g.tgenabled,(g.tgtype::integer & 1)<>0 AS row_trigger,
 (g.tgtype::integer & 2)<>0 AS before_trigger,(g.tgtype::integer & 4)<>0 AS on_insert,
 (g.tgtype::integer & 8)<>0 AS on_delete,(g.tgtype::integer & 16)<>0 AS on_update,
 pn.nspname AS function_schema,p.proname AS function_name,p.prosecdef,p.provolatile
 FROM target t JOIN pg_catalog.pg_trigger g ON g.tgrelid=t.oid
 JOIN pg_catalog.pg_proc p ON p.oid=g.tgfoid JOIN pg_catalog.pg_namespace pn ON pn.oid=p.pronamespace
 WHERE NOT g.tgisinternal
), policies AS (
 SELECT tablename,cmd,permissive,roles,count(*) AS policy_count
 FROM pg_catalog.pg_policies WHERE schemaname='public' AND tablename IN ('transactions','personal_configuration')
 GROUP BY tablename,cmd,permissive,roles
)
SELECT jsonb_build_object(
 'relations',coalesce((SELECT jsonb_agg(jsonb_build_object('name',relname,'rls',relrowsecurity,'force_rls',relforcerowsecurity)) FROM target),'[]'::jsonb),
 'columns',coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM cols c),'[]'::jsonb),
 'constraints',coalesce((SELECT jsonb_agg(to_jsonb(k)) FROM keys k),'[]'::jsonb),
 'incoming_foreign_keys',coalesce((SELECT jsonb_agg(to_jsonb(i)) FROM inbound i),'[]'::jsonb),
 'triggers',coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM triggers g),'[]'::jsonb),
 'policy_inventory',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM policies p),'[]'::jsonb),
 'm004_closed_check_count',(SELECT count(*) FROM pg_catalog.pg_constraint k JOIN target t ON t.oid=k.conrelid WHERE t.relname='personal_configuration' AND k.contype='c' AND regexp_replace(pg_catalog.pg_get_expr(k.conbin,k.conrelid),'[()[:space:]]','','g')='subcategories_m004ISNULL')
) AS m004_native_lifecycle_metadata;
ROLLBACK;
