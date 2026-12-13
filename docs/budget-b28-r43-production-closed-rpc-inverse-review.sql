-- R43 standalone rollback of closed RPC installation only. Not activation rollback.
-- Exact R42-tested teardown; retains R37 role, permissions and legacy constraint.
-- Refuse if any callable route, stored evidence, ownership or definition changed.
BEGIN;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='2s';
DO $r43_production$
BEGIN
 IF current_user<>'postgres'
 OR md5(pg_get_functiondef('mmh_n10_security.mfa_access_ok()'::regprocedure)) IS DISTINCT FROM '28c9cb5db4aa8b7e605e322cacb34695'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>17
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal)<>5
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration') AND policyname='mmh_n10_mfa_required' AND permissive='RESTRICTIVE' AND roles=ARRAY['authenticated'::name])<>2
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 OR mmh_budget_b27_private.session_owner() IS NOT NULL
 OR mmh_budget_b27_private.commit_candidate(NULL,NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.prepare_review_candidate(NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.read_candidate_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prune_unused_reviews(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts)
 THEN RAISE EXCEPTION 'R43 production closed baseline mismatch'; END IF;
END $r43_production$;
DO $r43_exact_rpc$
BEGIN
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt'))<>3
 OR NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.oid='public.b28_prepare_review(jsonb)'::regprocedure AND n.nspname='public' AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r43body$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_prepare_review(p_request);
END $r43body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.oid='public.b28_commit_once(jsonb,uuid)'::regprocedure AND n.nspname='public' AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r43body$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_commit_once(p_request,p_review);
END $r43body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.oid='public.b28_read_receipt(uuid)'::regprocedure AND n.nspname='public' AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r43body$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_read_receipt(p_operation);
END $r43body$)
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND a.grantee<>p.proowner)
 THEN RAISE EXCEPTION 'R43 refuses rollback after RPC definition or privilege drift'; END IF;
END $r43_exact_rpc$;
-- R39 teardown of three newly created closed RPCs only.
-- Preserve the distinct bootstrap grant; create a non-admin, non-inheriting self-grant.
DO $r41_before$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND grantor<>'postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 original bootstrap grant mismatch'; END IF;
END $r41_before$;
CREATE TEMP TABLE r41_membership_baseline ON COMMIT DROP AS
 SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members
 WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole;
GRANT mmh_budget_b27_writer TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY postgres;
DO $r41_temporary$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>2
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole AND NOT admin_option AND NOT inherit_option AND set_option)
 OR EXISTS(SELECT * FROM pg_temp.r41_membership_baseline EXCEPT SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members)
 OR NOT pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 temporary SET grant mismatch'; END IF;
END $r41_temporary$;
SET LOCAL ROLE mmh_budget_b27_writer;
DROP FUNCTION public.b28_prepare_review(jsonb),public.b28_commit_once(jsonb,uuid),public.b28_read_receipt(uuid) RESTRICT;
RESET ROLE;
-- Revoke only postgres's separate self-grant, never the bootstrap ADMIN grant.
REVOKE mmh_budget_b27_writer FROM postgres GRANTED BY postgres RESTRICT;
DO $r41_after$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR EXISTS(SELECT * FROM pg_temp.r41_membership_baseline EXCEPT SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members)
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 exact original membership not restored'; END IF;
END $r41_after$;
DROP TABLE pg_temp.r41_membership_baseline;
DO $r39_inverse$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt'))
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE')
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)<>1
 THEN RAISE EXCEPTION 'R39 RPC teardown mismatch'; END IF;
END $r39_inverse$;
DO $r43_post$
BEGIN
 IF current_user<>'postgres'
 OR md5(pg_get_functiondef('mmh_n10_security.mfa_access_ok()'::regprocedure)) IS DISTINCT FROM '28c9cb5db4aa8b7e605e322cacb34695'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>17
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal)<>5
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration') AND policyname='mmh_n10_mfa_required' AND permissive='RESTRICTIVE' AND roles=ARRAY['authenticated'::name])<>2
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 OR mmh_budget_b27_private.session_owner() IS NOT NULL
 OR mmh_budget_b27_private.commit_candidate(NULL,NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.prepare_review_candidate(NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.read_candidate_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prune_unused_reviews(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts)
 THEN RAISE EXCEPTION 'R43 production closed baseline mismatch'; END IF;
END $r43_post$;
SELECT 'R43 closed RPC inverse verified' AS result;
ROLLBACK;
