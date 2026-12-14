-- B29 R41: rollback-only writer ownership and closed forwarding review.
-- R40 installed four literal-closed signatures. R31 private kernels are unchanged.
-- The application ACL remains closed. No RPC invocations or member data access.
-- Temporary admin SET path and schema CREATE must be restored before final marker.
-- Separate approval required for execution and any eventual activation.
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
 OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND btrim(p.prosrc,E' \t\r\n')='SELECT jsonb_build_object(''status'',''closed'')')<>4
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
DO $closed_baseline$
DECLARE f record; r text;
BEGIN
 FOR f IN SELECT p.oid,p.proowner,p.proacl FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx') LOOP
 IF EXISTS(SELECT 1 FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a WHERE a.grantee<>f.proowner OR a.grantor<>f.proowner OR a.privilege_type<>'EXECUTE') THEN RAISE EXCEPTION 'R41 existing RPC ACL mismatch'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','mmh_budget_b27_writer'] LOOP
 IF has_function_privilege(r,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'R41 existing RPC access mismatch'; END IF;
 END LOOP;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit AND NOT rolcreaterole AND NOT rolcreatedb) THEN RAISE EXCEPTION 'R41 writer flags mismatch'; END IF;
END $closed_baseline$;

-- Exact R22 forwarding bodies; existing private entry points independently
-- verify current_user, session_owner() and owner scope. Application ACL stays closed.
CREATE OR REPLACE FUNCTION public.b29_commit_once(req jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $rpc$
 SELECT mmh_budget_b29_private.commit_independent(req)
$rpc$;
CREATE OR REPLACE FUNCTION public.b29_read_receipt(operation uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $rpc$
 SELECT mmh_budget_b29_private.read_independent_receipt(operation)
$rpc$;
CREATE OR REPLACE FUNCTION public.b29_read_budget(p_month date) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $rpc$
 SELECT mmh_budget_b29_private.read_budget(p_month)
$rpc$;
CREATE OR REPLACE FUNCTION public.b29_read_saved_fx(p_month date,p_currency text,p_codes text[]) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $rpc$
 SELECT mmh_budget_b29_private.quote_saved_fx(p_month,p_currency,p_codes)
$rpc$;
REVOKE ALL ON FUNCTION public.b29_commit_once(jsonb),
 public.b29_read_receipt(uuid),
 public.b29_read_budget(date),
 public.b29_read_saved_fx(date,text,text[])
 FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;

DO $transfer$
DECLARE
 w oid:='mmh_budget_b27_writer'::regrole; admin_oid oid:='postgres'::regrole;
 old_members jsonb; new_members jsonb; old_public_acl aclitem[]; original_grantor oid;
 original_membership record; f record; r text;
BEGIN
 SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY roleid,member,grantor),'[]') INTO old_members FROM pg_auth_members m;
 SELECT nspacl INTO old_public_acl FROM pg_namespace WHERE nspname='public';
 SELECT m.* INTO STRICT original_membership FROM pg_auth_members m WHERE m.roleid=w AND m.member=admin_oid;
 original_grantor:=original_membership.grantor;
 IF NOT original_membership.admin_option OR original_membership.inherit_option OR original_membership.set_option
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE') OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 expected admin-only existing membership missing'; END IF;
 -- PostgreSQL 16+ grantor-scoped membership. Update only our grant if present;
 -- otherwise create a separate, explicitly non-inheriting/non-admin grant.
 IF original_grantor=admin_oid THEN
  EXECUTE 'GRANT mmh_budget_b27_writer TO postgres WITH SET TRUE GRANTED BY postgres';
 ELSE
  EXECUTE 'GRANT mmh_budget_b27_writer TO postgres WITH INHERIT FALSE GRANTED BY postgres';
  EXECUTE 'GRANT mmh_budget_b27_writer TO postgres WITH SET TRUE GRANTED BY postgres';
 END IF;
 IF NOT pg_has_role('postgres','mmh_budget_b27_writer','SET')
 OR pg_has_role('postgres','mmh_budget_b27_writer','USAGE')
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=w AND m.member=admin_oid AND m.grantor=admin_oid AND m.set_option AND NOT m.inherit_option AND m.admin_option=(original_grantor=admin_oid))
 THEN RAISE EXCEPTION 'R41 temporary SET path mismatch'; END IF;
 EXECUTE 'GRANT CREATE ON SCHEMA public TO mmh_budget_b27_writer';
 IF NOT has_schema_privilege('mmh_budget_b27_writer','public','CREATE') THEN RAISE EXCEPTION 'R41 temporary CREATE missing'; END IF;
 EXECUTE 'ALTER FUNCTION public.b29_commit_once(jsonb) OWNER TO mmh_budget_b27_writer';
 EXECUTE 'ALTER FUNCTION public.b29_read_receipt(uuid) OWNER TO mmh_budget_b27_writer';
 EXECUTE 'ALTER FUNCTION public.b29_read_budget(date) OWNER TO mmh_budget_b27_writer';
 EXECUTE 'ALTER FUNCTION public.b29_read_saved_fx(date,text,text[]) OWNER TO mmh_budget_b27_writer';
 EXECUTE 'REVOKE CREATE ON SCHEMA public FROM mmh_budget_b27_writer RESTRICT';
 IF original_grantor=admin_oid THEN
  EXECUTE 'REVOKE SET OPTION FOR mmh_budget_b27_writer FROM postgres GRANTED BY postgres RESTRICT';
 ELSE
  EXECUTE 'REVOKE mmh_budget_b27_writer FROM postgres GRANTED BY postgres RESTRICT';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY roleid,member,grantor),'[]') INTO new_members FROM pg_auth_members m;
 IF old_members IS DISTINCT FROM new_members
 OR old_public_acl IS DISTINCT FROM (SELECT nspacl FROM pg_namespace WHERE nspname='public')
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET') OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE')
 THEN RAISE EXCEPTION 'R41 exact role or schema ACL restoration failed'; END IF;
 -- Exact identities, owner, invoker-to-definer transition and fixed source.
 FOR f IN SELECT * FROM (VALUES
 ('public.b29_commit_once(jsonb)','SELECT mmh_budget_b29_private.commit_independent(req)'),
 ('public.b29_read_receipt(uuid)','SELECT mmh_budget_b29_private.read_independent_receipt(operation)'),
 ('public.b29_read_budget(date)','SELECT mmh_budget_b29_private.read_budget(p_month)'),
 ('public.b29_read_saved_fx(date,text,text[])','SELECT mmh_budget_b29_private.quote_saved_fx(p_month,p_currency,p_codes)')
 ) AS expected(sig,body) LOOP
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(f.sig) AND p.proowner=w AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prorettype='jsonb'::regtype AND btrim(p.prosrc,E' \t\r\n')=f.body) THEN RAISE EXCEPTION 'R41 forwarding definition mismatch: %',f.sig; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=to_regprocedure(f.sig) AND (a.grantee<>w OR a.grantor<>w OR a.privilege_type<>'EXECUTE')) THEN RAISE EXCEPTION 'R41 forwarding ACL mismatch'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
 IF has_function_privilege(r,to_regprocedure(f.sig),'EXECUTE') OR has_schema_privilege(r,'mmh_budget_b29_private','USAGE') OR pg_has_role(r,'mmh_budget_b27_writer','MEMBER') THEN RAISE EXCEPTION 'R41 forwarding boundary mismatch'; END IF;
 END LOOP;
 END LOOP;
END $transfer$;
SELECT jsonb_build_object('suite','B29 R41','status','closed-forwarding-review-passed','writer_owned',4,'application_enabled',0,'role_restore',true,'schema_restore',true) AS r41_result;
ROLLBACK;
