-- B29 R32: closed RPC interface installation REVIEW ONLY.
-- Existing R31 private structure is not installed again.
-- Literal closed SQL bodies, SECURITY INVOKER, owner postgres. No data access.
-- Writer ownership conversion and activation are explicitly separate gates.
-- No role membership, schema ACL, application grants or private-function changes.
BEGIN;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='3s';
DO $baseline$
DECLARE f record; r text;
BEGIN
 IF current_user<>'postgres'
 OR md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))) IS DISTINCT FROM '3d8c1c3a8978e9e4878f2bd6696b39ff'
 OR (SELECT count(*) FROM pg_class WHERE relnamespace=to_regnamespace('mmh_budget_b29_private') AND relkind='r' AND relrowsecurity)<>3
 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_budget_b29_private'))<>9
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b29_private')<>8
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND policyname IN ('b29_saved_manual_read','b29_saved_legacy_read'))<>2
 OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=to_regnamespace('public') AND proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx'))
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE')
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 THEN RAISE EXCEPTION 'R32 installed baseline mismatch'; END IF;
 FOR f IN SELECT * FROM (VALUES
 ('mmh_budget_b29_private.build_patch(jsonb,jsonb,jsonb,jsonb,text[],jsonb)','8aa90ccc32ba23f951c0708168d46ada'),
 ('mmh_budget_b29_private.commit_independent(jsonb)','3d2e0c46878a4ef62de5eec449c64df2'),
 ('mmh_budget_b29_private.consume_exact_permit(jsonb,jsonb)','75a53643576dc38c7e36d0c177fd69ef'),
 ('mmh_budget_b29_private.project_originals(jsonb,jsonb,jsonb,jsonb,text[],jsonb,uuid)','2874d8cc037344ea46e4b0c6c0e83054'),
 ('mmh_budget_b29_private.quote_saved_fx(date,text,text[])','b078e4e49a83afb63c0e2010ed58d96d'),
 ('mmh_budget_b29_private.read_budget(date)','7f3d5ddaa399438ab9f44d58193eef36'),
 ('mmh_budget_b29_private.read_independent_receipt(uuid)','7ede6e942c145afd301fd8a049dc5501'),
 ('mmh_budget_b29_private.read_saved_fx(text[])','bdc162cdd59a755452b076f38456d0b6'),
 ('mmh_budget_b29_private.resolve_saved_fx(uuid,text[],jsonb,jsonb)','832f190bb2a5793ca8702ad653b710b3')
 ) AS expected(sig,hash) LOOP
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(f.sig) AND NOT p.prosecdef AND p.proowner='postgres'::regrole AND p.proconfig @> ARRAY['search_path=""'] AND md5(pg_get_functiondef(p.oid))=f.hash AND has_function_privilege('mmh_budget_b27_writer',p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'R32 private function baseline mismatch: %',f.sig; END IF;
 END LOOP;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
 IF has_schema_privilege(r,'mmh_budget_b29_private','USAGE') OR pg_has_role(r,'mmh_budget_b27_writer','MEMBER') OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b29_private') AND has_function_privilege(r,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'R32 private boundary'; END IF;
 END LOOP;
END $baseline$;
CREATE FUNCTION public.b29_commit_once(req jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $closed$
 SELECT jsonb_build_object('status','closed')
$closed$;
CREATE FUNCTION public.b29_read_receipt(operation uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $closed$
 SELECT jsonb_build_object('status','closed')
$closed$;
CREATE FUNCTION public.b29_read_budget(p_month date) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $closed$
 SELECT jsonb_build_object('status','closed')
$closed$;
CREATE FUNCTION public.b29_read_saved_fx(p_month date,p_currency text,p_codes text[]) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $closed$
 SELECT jsonb_build_object('status','closed')
$closed$;
REVOKE ALL ON FUNCTION public.b29_commit_once(jsonb),public.b29_read_receipt(uuid),public.b29_read_budget(date),public.b29_read_saved_fx(date,text,text[])
 FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
DO $verify$
DECLARE r text; f record;
BEGIN
 IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND btrim(p.prosrc,E' \t\r\n')= 'SELECT jsonb_build_object(''status'',''closed'')')<>4 THEN RAISE EXCEPTION 'R32 closed wrapper inventory'; END IF;
 FOR f IN SELECT p.oid,p.proowner,p.proacl FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx') LOOP
 IF EXISTS(SELECT 1 FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a WHERE a.grantee<>f.proowner OR a.grantor<>f.proowner OR a.privilege_type<>'EXECUTE') THEN RAISE EXCEPTION 'R32 closed ACL'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','mmh_budget_b27_writer'] LOOP
 IF has_function_privilege(r,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'R32 closed access'; END IF;
 END LOOP;
 END LOOP;
 IF has_schema_privilege('mmh_budget_b27_writer','public','CREATE') OR pg_has_role('postgres','mmh_budget_b27_writer','SET') THEN RAISE EXCEPTION 'R32 writer boundary'; END IF;
END $verify$;
SELECT jsonb_build_object('suite','B29 R32','status','closed-review-passed','closed_wrappers',4,'enabled_wrappers',0) AS r32_result;
ROLLBACK;
