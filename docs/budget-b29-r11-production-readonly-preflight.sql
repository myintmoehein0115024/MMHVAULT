-- B29 R11 production metadata-only preflight. NOT an installation.
-- No member rows, FX values, authentication records or RPC calls.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
SELECT jsonb_build_object(
 'budget_and_fx_relations',(
   SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'name',c.relname,
    'kind',c.relkind,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
    'columns',(SELECT jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull)
      ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
    'acl',c.relacl::text)
    ORDER BY n.nspname,c.relname)
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE c.relkind IN ('r','p','v','m')
   AND n.nspname NOT IN ('pg_catalog','information_schema','auth','storage','realtime','vault','extensions')
   AND n.nspname NOT LIKE 'pg_%'
   AND (c.relname IN ('budgets','personal_configuration','exchange_rates','manual_fx_pairs')
    OR n.nspname='mmh_budget_b27_private' OR (n.nspname||'.'||c.relname)~*'(market|exchange|(^|_)fx(_|$)|quote|rate_snapshot)')),
 'budget_security_functions',(
   SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,
    'args',pg_get_function_identity_arguments(p.oid),'owner',pg_get_userbyid(p.proowner),
    'definer',p.prosecdef,'settings',p.proconfig,'acl',p.proacl::text,
    'fingerprint',md5(pg_get_functiondef(p.oid)),
    'full_row_json',position('to_jsonb(' in lower(p.prosrc))>0)
    ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid))
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE p.prokind='f' AND (n.nspname IN ('mmh_budget_b27_private','m003_budget_guard_private')
    OR n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt','m004_config_guard')
    OR n.nspname='mmh_m004_r3_security' AND p.proname='session_access_ok'
    OR n.nspname='mmh_n10_security' AND p.proname='mfa_access_ok')),
 'policies',(
   SELECT jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'name',policyname,
    'roles',roles,'command',cmd,'permissive',permissive,
    'predicate_hash',md5(coalesce(qual,'')||':'||coalesce(with_check,'')))
    ORDER BY schemaname,tablename,policyname)
   FROM pg_policies WHERE (schemaname='public' AND tablename IN ('budgets','personal_configuration','exchange_rates','manual_fx_pairs'))
    OR schemaname='mmh_budget_b27_private'),
 'constraints',(
   SELECT jsonb_agg(jsonb_build_object('table',conrelid::regclass::text,'name',conname,'type',contype,
    'validated',convalidated,'fingerprint',md5(pg_get_constraintdef(oid)))
    ORDER BY conrelid,conname)
   FROM pg_constraint WHERE conrelid IN (to_regclass('public.budgets'),to_regclass('public.personal_configuration'),
    to_regclass('public.exchange_rates'),to_regclass('public.manual_fx_pairs'))
    OR connamespace=to_regnamespace('mmh_budget_b27_private')),
 'triggers',(
   SELECT jsonb_agg(jsonb_build_object('table',tgrelid::regclass::text,'name',tgname,
    'enabled',tgenabled,'function',tgfoid::regprocedure::text,'fingerprint',md5(pg_get_triggerdef(oid)))
    ORDER BY tgrelid,tgname)
   FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN
    (to_regclass('public.budgets'),to_regclass('public.personal_configuration'),to_regclass('public.exchange_rates'),to_regclass('public.manual_fx_pairs'))),
 'writer',(
   SELECT jsonb_build_object('name',rolname,'login',rolcanlogin,'inherit',rolinherit,
    'bypass_rls',rolbypassrls,'superuser',rolsuper,'create_role',rolcreaterole,'create_db',rolcreatedb)
   FROM pg_roles WHERE rolname='mmh_budget_b27_writer'),
 'writer_memberships',(
   SELECT jsonb_agg(jsonb_build_array(roleid::regrole::text,member::regrole::text,grantor::regrole::text,
     admin_option,inherit_option,set_option) ORDER BY roleid,member,grantor)
   FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='mmh_budget_b27_writer')
     OR member=(SELECT oid FROM pg_roles WHERE rolname='mmh_budget_b27_writer'))
) AS b29_catalog;
ROLLBACK;
