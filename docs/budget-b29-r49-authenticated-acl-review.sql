-- B29 R49 production ACL review only, explicit approval required.
-- R44 forwarding functions already installed. No function definition, data, schema or RLS change.
-- Temporary writer SET path only; application grants rollback; no RPC calls or financial row reads.
BEGIN;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='3s';
DO $pre$
DECLARE f record; r text; w oid:='mmh_budget_b27_writer'::regrole;
BEGIN
 IF current_user<>'postgres' OR pg_has_role('postgres',w,'SET') OR has_schema_privilege(w,'public','CREATE')
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE oid=w AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit AND NOT rolcreaterole AND NOT rolcreatedb)
 OR md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))) IS DISTINCT FROM '3d8c1c3a8978e9e4878f2bd6696b39ff'
 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=to_regnamespace('public') AND proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx'))<>4
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid=w OR member=w)<>1
 THEN RAISE EXCEPTION 'R49 closed production baseline'; END IF;
 FOR f IN SELECT * FROM (VALUES ('public.b29_commit_once(jsonb)','SELECT mmh_budget_b29_private.commit_independent(req)'),
('public.b29_read_receipt(uuid)','SELECT mmh_budget_b29_private.read_independent_receipt(operation)'),
('public.b29_read_budget(date)','SELECT mmh_budget_b29_private.read_budget(p_month)'),
('public.b29_read_saved_fx(date,text,text[])','SELECT mmh_budget_b29_private.quote_saved_fx(p_month,p_currency,p_codes)')) v(sig,body) LOOP
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(f.sig) AND p.proowner=w AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'] AND p.prorettype='jsonb'::regtype AND btrim(p.prosrc,E' \t\r\n')=f.body) THEN RAISE EXCEPTION 'R49 exact wrapper baseline'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=to_regprocedure(f.sig) AND (a.grantee<>w OR a.grantor<>w OR a.privilege_type<>'EXECUTE')) THEN RAISE EXCEPTION 'R49 closed ACL'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
 IF has_function_privilege(r,to_regprocedure(f.sig),'EXECUTE') OR has_schema_privilege(r,'mmh_budget_b29_private','USAGE') OR pg_has_role(r,w,'MEMBER') THEN RAISE EXCEPTION 'R49 private boundary'; END IF;
 END LOOP;
 END LOOP;
END $pre$;
CREATE TEMP TABLE r49_members_before ON COMMIT DROP AS SELECT * FROM pg_auth_members;
CREATE TEMP TABLE r49_schema_before ON COMMIT DROP AS SELECT nspacl FROM pg_namespace WHERE nspname='public';
CREATE TEMP TABLE r49_wrapper_before ON COMMIT DROP AS SELECT p.oid,to_jsonb(p)-'proacl' AS metadata FROM pg_proc p WHERE p.oid IN ('public.b29_commit_once(jsonb)'::regprocedure,'public.b29_read_receipt(uuid)'::regprocedure,'public.b29_read_budget(date)'::regprocedure,'public.b29_read_saved_fx(date,text,text[])'::regprocedure);
DO $setpath$
DECLARE w oid:='mmh_budget_b27_writer'::regrole; admin_oid oid:='postgres'::regrole; m record;
BEGIN
 SELECT * INTO STRICT m FROM pg_auth_members WHERE roleid=w AND member=admin_oid;
 IF NOT m.admin_option OR m.inherit_option OR m.set_option THEN RAISE EXCEPTION 'R49 admin-only baseline'; END IF;
 IF m.grantor=admin_oid THEN
  EXECUTE 'GRANT mmh_budget_b27_writer TO postgres WITH SET TRUE GRANTED BY postgres';
 ELSE
  EXECUTE 'GRANT mmh_budget_b27_writer TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY postgres';
 END IF;
 IF NOT pg_has_role('postgres',w,'SET') OR pg_has_role('postgres',w,'USAGE') THEN RAISE EXCEPTION 'R49 temporary SET path'; END IF;
END $setpath$;
SET LOCAL ROLE mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION public.b29_commit_once(jsonb),public.b29_read_receipt(uuid),public.b29_read_budget(date),public.b29_read_saved_fx(date,text,text[]) TO authenticated;
RESET ROLE;
DO $restore$
DECLARE w oid:='mmh_budget_b27_writer'::regrole; admin_oid oid:='postgres'::regrole; m record; f record; r text;
BEGIN
 SELECT * INTO STRICT m FROM pg_temp.r49_members_before WHERE roleid=w AND member=admin_oid;
 IF m.grantor=admin_oid THEN
  EXECUTE 'REVOKE SET OPTION FOR mmh_budget_b27_writer FROM postgres GRANTED BY postgres RESTRICT';
 ELSE
  EXECUTE 'REVOKE mmh_budget_b27_writer FROM postgres GRANTED BY postgres RESTRICT';
 END IF;
 IF EXISTS(SELECT * FROM pg_temp.r49_members_before EXCEPT SELECT * FROM pg_auth_members)
 OR EXISTS(SELECT * FROM pg_auth_members EXCEPT SELECT * FROM pg_temp.r49_members_before)
 OR (SELECT nspacl FROM pg_temp.r49_schema_before) IS DISTINCT FROM (SELECT nspacl FROM pg_namespace WHERE nspname='public')
 OR pg_has_role('postgres',w,'SET') OR has_schema_privilege(w,'public','CREATE')
 OR EXISTS(SELECT 1 FROM pg_temp.r49_wrapper_before b LEFT JOIN pg_proc p ON p.oid=b.oid WHERE b.metadata IS DISTINCT FROM to_jsonb(p)-'proacl')
 THEN RAISE EXCEPTION 'R49 exact restoration or wrapper metadata'; END IF;
 FOR f IN SELECT p.* FROM pg_proc p JOIN pg_temp.r49_wrapper_before b ON b.oid=p.oid LOOP
 IF NOT has_function_privilege('authenticated',f.oid,'EXECUTE') OR (SELECT count(*) FROM aclexplode(f.proacl) a WHERE a.grantee='authenticated'::regrole AND a.grantor=w AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)<>1
 OR EXISTS(SELECT 1 FROM aclexplode(f.proacl) a WHERE a.grantee NOT IN (w,'authenticated'::regrole) OR a.grantor<>w OR a.privilege_type<>'EXECUTE' OR (a.grantee='authenticated'::regrole AND a.is_grantable))
 THEN RAISE EXCEPTION 'R49 exact active ACL'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','service_role','authenticator'] LOOP
 IF has_function_privilege(r,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'R49 unauthorized role'; END IF;
 END LOOP;
 IF has_function_privilege('postgres',f.oid,'EXECUTE') IS DISTINCT FROM pg_has_role('postgres','authenticated','USAGE') THEN RAISE EXCEPTION 'R49 inherited admin privilege'; END IF;
 END LOOP;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
 IF has_schema_privilege(r,'mmh_budget_b29_private','USAGE') OR pg_has_role(r,w,'MEMBER') OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b29_private') AND has_function_privilege(r,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'R49 direct private access'; END IF;
 END LOOP;
END $restore$;
SELECT jsonb_build_object('suite','B29 R49','status','acl-review-passed','authenticated_grants',4,'unauthorized_role_grants',0,'role_restored',true,'schema_restored',true,'rpc_calls',0) AS r49_result;
ROLLBACK;
