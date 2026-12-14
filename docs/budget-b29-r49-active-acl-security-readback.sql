-- B29 R49 metadata-only independent closed/active RPC ACL readback.
-- Pin R42 verified candidate blob 3398379c2ce3e5e0f5aea752c4cf340623cd3440.
-- R31 installed private structure, B28, MFA and existing role grants preserved.
-- No business rows, calls to application functions, or credential records.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
WITH watched AS (
 SELECT c.oid,c.relname,c.relnamespace,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity
 FROM pg_class c WHERE c.relkind IN ('r','p')
 AND (c.oid IN (to_regclass('public.budgets'),to_regclass('public.personal_configuration'),to_regclass('public.exchange_rates'),to_regclass('public.manual_fx_pairs'))
 OR c.relnamespace=to_regnamespace('mmh_budget_b27_private'))
), watched_functions AS (
 SELECT p.oid, n.nspname,p.proname,p.proowner,p.proacl,p.prosecdef,p.proconfig,CASE WHEN p.oid=to_regprocedure('m003_budget_guard_private.m004_child_guard()') THEN NULL ELSE md5(pg_get_functiondef(p.oid)) END AS source_hash
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE p.prokind='f' AND (n.nspname IN ('mmh_budget_b27_private','m003_budget_guard_private','mmh_m004_r3_security','mmh_n10_security')
 OR (n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt','m004_config_guard','set_updated_at_mmhvault')))
), fingerprint AS (
 SELECT jsonb_build_object(
 'relations',(SELECT md5(coalesce(jsonb_agg(to_jsonb(w) ORDER BY oid)::text,'[]')) FROM watched w),
 'columns',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(a.attrelid,a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,coalesce((SELECT jsonb_agg(jsonb_build_array(x.grantor,x.grantee,x.privilege_type,x.is_grantable) ORDER BY x.grantor,x.grantee,x.privilege_type,x.is_grantable) FROM aclexplode(a.attacl) x WHERE NOT (x.grantee='mmh_budget_b27_writer'::regrole AND x.privilege_type='SELECT' AND NOT x.is_grantable AND ((a.attrelid=to_regclass('public.manual_fx_pairs') AND a.attname IN ('user_id','base_code','quote_code','rate','source','version','updated_at')) OR (a.attrelid=to_regclass('public.exchange_rates') AND a.attname IN ('user_id','usd_thb','usd_mmk','usd_cny','updated_at'))))),'[]'::jsonb),a.attgenerated,a.attidentity,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attrelid,a.attnum)::text,'[]')) FROM pg_attribute a JOIN watched w ON w.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(c.conrelid,c.conname,c.convalidated,pg_get_constraintdef(c.oid)) ORDER BY c.conrelid,c.conname)::text,'[]')) FROM pg_constraint c JOIN watched w ON w.oid=c.conrelid),
 'policies',(SELECT md5(coalesce(jsonb_agg(to_jsonb(p) ORDER BY schemaname,tablename,policyname)::text,'[]')) FROM pg_policies p WHERE (p.schemaname='mmh_budget_b27_private' OR (p.schemaname='public' AND p.tablename IN ('budgets','personal_configuration','exchange_rates','manual_fx_pairs'))) AND NOT (p.schemaname='public' AND ((p.tablename='manual_fx_pairs' AND p.policyname='b29_saved_manual_read') OR (p.tablename='exchange_rates' AND p.policyname='b29_saved_legacy_read')))),
 'triggers',(SELECT md5(coalesce(jsonb_agg(jsonb_build_array(t.tgrelid,t.tgname,t.tgenabled,t.tgfoid,pg_get_triggerdef(t.oid),CASE WHEN t.tgfoid=to_regprocedure('m003_budget_guard_private.m004_child_guard()') THEN NULL ELSE md5(pg_get_functiondef(t.tgfoid)) END) ORDER BY t.tgrelid,t.tgname)::text,'[]')) FROM pg_trigger t JOIN watched w ON w.oid=t.tgrelid WHERE NOT t.tgisinternal),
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
),
private_functions AS (
 SELECT p.oid,p.proname,p.proowner,p.proacl,p.prosecdef,p.proconfig,md5(pg_get_functiondef(p.oid)) AS source_hash
 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b29_private')
), private_tables AS (
 SELECT c.oid,c.relname,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c
 WHERE c.relnamespace=to_regnamespace('mmh_budget_b29_private') AND c.relkind='r'
), fx_grants AS (
 SELECT a.attrelid::regclass::text AS relation,a.attname::text AS col,x.is_grantable,x.grantor::regrole::text AS grantor
 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) x
 WHERE a.attrelid IN (to_regclass('public.manual_fx_pairs'),to_regclass('public.exchange_rates'))
 AND a.attnum>0 AND NOT a.attisdropped AND x.grantee='mmh_budget_b27_writer'::regrole AND x.privilege_type='SELECT'
), boundary AS (
 SELECT r.rolname,coalesce(has_schema_privilege(r.oid,to_regnamespace('mmh_budget_b29_private'),'USAGE'),false) AS schema_access,
 pg_has_role(r.oid,'mmh_budget_b27_writer','MEMBER') AS writer_member,
 EXISTS(SELECT 1 FROM private_functions f WHERE has_function_privilege(r.oid,f.oid,'EXECUTE')) AS function_access,
 EXISTS(SELECT 1 FROM private_tables t WHERE has_table_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_any_column_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,REFERENCES')) AS table_access
 FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role','authenticator')
),
closed_rpc AS (
 SELECT p.oid,p.proname,p.proowner,p.proacl,p.prosecdef,p.proconfig,p.prosrc,
 pg_get_function_identity_arguments(p.oid) AS args,
 pg_get_function_result(p.oid) AS result_type
 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public')
 AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx')
), private_metadata AS (
 SELECT jsonb_build_object(
 'tables',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY oid),'[]') FROM private_tables t),
 'functions',(SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY oid),'[]') FROM private_functions f),
 'columns',(SELECT coalesce(jsonb_agg(jsonb_build_array(a.attrelid,a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attacl,a.attgenerated,a.attidentity,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attrelid,a.attnum),'[]') FROM pg_attribute a JOIN private_tables t ON t.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT coalesce(jsonb_agg(jsonb_build_array(c.conrelid,c.conname,c.convalidated,pg_get_constraintdef(c.oid)) ORDER BY c.conrelid,c.conname),'[]') FROM pg_constraint c JOIN private_tables t ON t.oid=c.conrelid),
 'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY schemaname,tablename,policyname),'[]') FROM pg_policies p WHERE schemaname='mmh_budget_b29_private' OR (schemaname='public' AND policyname IN ('b29_saved_manual_read','b29_saved_legacy_read'))),
 'schema',(SELECT jsonb_build_array(oid,nspowner,nspacl) FROM pg_namespace WHERE nspname='mmh_budget_b29_private'),
 'fx_grants',(SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.relation,g.col,g.grantor),'[]') FROM fx_grants g),
 'boundary',(SELECT jsonb_agg(to_jsonb(b) ORDER BY rolname) FROM boundary b),
 'writer_public_create',has_schema_privilege('mmh_budget_b27_writer','public','CREATE'),
 'postgres_writer_set',pg_has_role('postgres','mmh_budget_b27_writer','SET')
 ) AS value
)
SELECT jsonb_build_object(
 'existing_fingerprint',(SELECT value-'b29_public_rpc' FROM fingerprint),
 'private_fingerprint',(SELECT md5(value::text) FROM private_metadata),
 'rpc_count',(SELECT count(*) FROM closed_rpc),
 'rpc_inventory',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',f.proname,'args',f.args,'result',f.result_type,'owner',f.proowner::regrole::text,'invoker',NOT f.prosecdef,'empty_search_path',coalesce(f.proconfig @> ARRAY['search_path=""'],false),'literal_closed',btrim(f.prosrc,E' \t\r\n')='SELECT jsonb_build_object(''status'',''closed'')','exact_forwarding',coalesce(btrim(f.prosrc,E' \t\r\n')=CASE f.proname WHEN 'b29_commit_once' THEN 'SELECT mmh_budget_b29_private.commit_independent(req)' WHEN 'b29_read_receipt' THEN 'SELECT mmh_budget_b29_private.read_independent_receipt(operation)' WHEN 'b29_read_budget' THEN 'SELECT mmh_budget_b29_private.read_budget(p_month)' WHEN 'b29_read_saved_fx' THEN 'SELECT mmh_budget_b29_private.quote_saved_fx(p_month,p_currency,p_codes)' END,false),'writer_execute',has_function_privilege('mmh_budget_b27_writer',f.oid,'EXECUTE'),'authenticated_execute',has_function_privilege('authenticated',f.oid,'EXECUTE'),'authenticated_exact_acl',(SELECT count(*) FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a WHERE a.grantee='authenticated'::regrole AND a.grantor=f.proowner AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)=1,'active_acl_only',NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a WHERE a.grantee NOT IN (f.proowner,'authenticated'::regrole) OR a.grantor<>f.proowner OR a.privilege_type<>'EXECUTE' OR (a.grantee='authenticated'::regrole AND a.is_grantable)),'unauthorized_denied',(SELECT count(*) FROM pg_roles r WHERE r.rolname IN ('anon','authenticator','service_role') AND NOT has_function_privilege(r.oid,f.oid,'EXECUTE')),'admin_inheritance_matches',has_function_privilege('postgres',f.oid,'EXECUTE')=pg_has_role('postgres','authenticated','USAGE'),'application_denied',(SELECT count(*) FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','authenticator','service_role') AND NOT has_function_privilege(r.oid,f.oid,'EXECUTE')),'owner_only',NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a WHERE a.grantee<>f.proowner OR a.grantor<>f.proowner OR a.privilege_type<>'EXECUTE'),'denied_roles',(SELECT count(*) FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','authenticator','service_role','mmh_budget_b27_writer') AND NOT has_function_privilege(r.oid,f.oid,'EXECUTE'))) ORDER BY f.proname,f.args),'[]') FROM closed_rpc f)
) AS r49_readback;
ROLLBACK;
