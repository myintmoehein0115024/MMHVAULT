-- B29 R25: metadata-only production compatibility preflight.
-- No application rows, authentication records, saved rates or RPC calls.
-- A single SELECT provides a compact report without executing any candidate DDL.
WITH writer AS (
 SELECT oid,rolcanlogin,rolinherit,rolbypassrls,rolsuper,rolcreaterole,rolcreatedb
 FROM pg_roles WHERE rolname='mmh_budget_b27_writer'
), required_relations(name) AS (
 VALUES ('public.budgets'),('public.personal_configuration'),('public.manual_fx_pairs'),('public.exchange_rates'),
 ('mmh_budget_b27_private.operation_receipts'),('mmh_budget_b27_private.review_receipts'),('mmh_budget_b27_private.recovery_snapshots')
), required_functions(name) AS (
 VALUES ('mmh_budget_b27_private.session_owner()'),('mmh_budget_b27_private.locked_catalog(uuid,jsonb,jsonb)'),
 ('mmh_budget_b27_private.check_totals(jsonb,jsonb,jsonb,jsonb,numeric)'),
 ('mmh_budget_b27_private.validate_write(jsonb,jsonb,text)'),
 ('m003_budget_guard_private.m004_child_guard()'),('m003_budget_guard_private.guard()'),
 ('mmh_m004_r3_security.session_access_ok()'),('mmh_n10_security.mfa_access_ok()'),
 ('public.b28_prepare_review(jsonb)'),('public.b28_commit_once(jsonb,uuid)'),('public.b28_read_receipt(uuid)')
), needed_columns(rel,col,privilege) AS (
 VALUES ('public.budgets','user_id','SELECT'),('public.budgets','budget_month','SELECT'),
 ('public.budgets','currency','SELECT'),('public.budgets','created_at','SELECT'),('public.budgets','updated_at','SELECT'),
 ('public.budgets','monthly_amount','SELECT,INSERT,UPDATE'),('public.budgets','category_budgets','SELECT,INSERT,UPDATE'),
 ('public.budgets','personal_category_budgets','SELECT,INSERT,UPDATE'),('public.budgets','budget_write_token','SELECT,INSERT,UPDATE'),
 ('public.budgets','budget_expected_token','SELECT,INSERT,UPDATE'),('public.budgets','m004_child_budget','SELECT,INSERT,UPDATE'),
 ('public.budgets','budget_rollup_mode','SELECT,INSERT,UPDATE'),('public.budgets','user_id','INSERT'),
 ('public.budgets','budget_month','INSERT'),('public.budgets','currency','INSERT'),
 ('public.personal_configuration','user_id','SELECT'),('public.personal_configuration','config','SELECT'),
 ('public.personal_configuration','subcategories_m004','SELECT')
), missing_permissions AS (
 SELECT rel,col,p AS privilege FROM needed_columns n CROSS JOIN LATERAL unnest(string_to_array(n.privilege,',')) p
 WHERE NOT coalesce((SELECT has_column_privilege(w.oid,to_regclass(n.rel),a.attnum,p)
  FROM writer w JOIN pg_attribute a ON a.attrelid=to_regclass(n.rel) AND a.attname=n.col AND a.attnum>0 AND NOT a.attisdropped),false)
), fx_columns(rel,cols) AS (
 VALUES ('public.manual_fx_pairs',ARRAY['user_id','base_code','quote_code','rate','source','version','updated_at']),
 ('public.exchange_rates',ARRAY['user_id','usd_thb','usd_mmk','usd_cny','updated_at'])
), guard AS (
 SELECT pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()')) AS definition
 WHERE to_regprocedure('m003_budget_guard_private.m004_child_guard()') IS NOT NULL
), budget_triggers AS (
 SELECT tgname,tgenabled,tgtype,tgfoid::regprocedure::text AS fn
 FROM pg_trigger WHERE tgrelid=to_regclass('public.budgets') AND NOT tgisinternal
)
SELECT jsonb_build_object(
 'suite','B29 R25',
 'missing_relations',(SELECT coalesce(jsonb_agg(name),'[]') FROM required_relations WHERE to_regclass(name) IS NULL),
 'missing_functions',(SELECT coalesce(jsonb_agg(name),'[]') FROM required_functions WHERE to_regprocedure(name) IS NULL),
 'budget_columns',(SELECT coalesce(jsonb_agg(attname ORDER BY attnum),'[]') FROM pg_attribute WHERE attrelid=to_regclass('public.budgets') AND attnum>0 AND NOT attisdropped),
 'missing_writer_permissions',(SELECT coalesce(jsonb_agg(jsonb_build_array(rel,col,privilege)),'[]') FROM missing_permissions),
 'writer_flags_ok',coalesce((SELECT NOT (rolcanlogin OR rolinherit OR rolbypassrls OR rolsuper OR rolcreaterole OR rolcreatedb) FROM writer),false),
 'writer_public_create',coalesce((SELECT has_schema_privilege(oid,'public','CREATE') FROM writer),true),
 'writer_membership_count',(SELECT count(*) FROM pg_auth_members m JOIN writer w ON w.oid IN (m.roleid,m.member)),
 'writer_private_function_access',(SELECT coalesce(jsonb_agg(jsonb_build_array(name,coalesce((SELECT has_function_privilege(w.oid,to_regprocedure(name),'EXECUTE') FROM writer w),false))),'[]') FROM required_functions WHERE name LIKE 'mmh_budget_b27_private.%'),
 'b28_guard_marker_count',(SELECT (length(definition)-length(replace(definition,E'\nBEGIN\n -- B27 dispatch: never trust a client-supplied mode as authorization.','')))/length(E'\nBEGIN\n -- B27 dispatch: never trust a client-supplied mode as authorization.') FROM guard),
 'guard_fingerprints',(SELECT coalesce(jsonb_object_agg(p.proname,md5(pg_get_functiondef(p.oid))),'{}') FROM pg_proc p WHERE p.oid IN (to_regprocedure('m003_budget_guard_private.guard()'),to_regprocedure('m003_budget_guard_private.m004_child_guard()'),to_regprocedure('public.m004_config_guard()'),to_regprocedure('mmh_m004_r3_security.session_access_ok()'),to_regprocedure('mmh_n10_security.mfa_access_ok()'))),
 'trigger_order',(SELECT coalesce(jsonb_agg(jsonb_build_array(tgname,tgenabled,tgtype,fn) ORDER BY tgname),'[]') FROM budget_triggers),
 'guard_precedes_token_guard',coalesce((SELECT min(tgname::text) FILTER(WHERE fn LIKE '%m004_child_guard()%') < min(tgname::text) FILTER(WHERE fn LIKE '%m003_budget_guard_private.guard()%') FROM budget_triggers),false),
 'budget_owner_month_unique',(SELECT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass('public.budgets') AND c.contype IN ('p','u') AND c.convalidated AND (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(attnum,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum)=ARRAY['user_id','budget_month'])),
 'fx_missing_columns',(SELECT coalesce(jsonb_agg(jsonb_build_array(x.rel,k)),'[]') FROM fx_columns x CROSS JOIN LATERAL unnest(x.cols) k WHERE NOT EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=to_regclass(x.rel) AND a.attname=k AND a.attnum>0 AND NOT a.attisdropped)),
 'rls',(SELECT coalesce(jsonb_agg(jsonb_build_array(r.name,c.relrowsecurity,c.relforcerowsecurity) ORDER BY r.name),'[]') FROM required_relations r JOIN pg_class c ON c.oid=to_regclass(r.name)),
 'fx_restrictive_policy_count',(SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('exchange_rates','manual_fx_pairs') AND permissive='RESTRICTIVE'),
 'budget_rollup_constraint',(SELECT jsonb_build_array(convalidated,pg_get_constraintdef(oid)) FROM pg_constraint WHERE conrelid=to_regclass('public.budgets') AND conname='b28_rollup_modes'),
 'b28_receipt_full_row_binding',(SELECT position('to_jsonb(' IN lower(prosrc))>0 FROM pg_proc WHERE oid=to_regprocedure('mmh_budget_b27_private.read_candidate_receipt(uuid)')),
 'b29_schema_exists',to_regnamespace('mmh_budget_b29_private') IS NOT NULL,
 'b29_public_rpc_count',(SELECT count(*) FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx')),
 'market_cache_candidates',(SELECT coalesce(jsonb_agg(n.nspname||'.'||c.relname ORDER BY n.nspname,c.relname),'[]') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p','m') AND n.nspname NOT IN ('pg_catalog','information_schema','auth','storage','realtime','vault','extensions') AND n.nspname NOT LIKE 'pg_%' AND c.relname~*'(market|quote|rate_snapshot|fx_cache)' )
) AS b29_r25_preflight;
