-- B28 R19 identity and review retention delta — REVIEW ONLY, not a migration.
-- Neither section is authorized for execution. Keep production and staging separate.
-- R19 does not alter the staging allowlist, existing session helper, MFA or RLS.
-- A. Proposed production metadata-only preflight (execute separately with approval).
-- BEGIN READ ONLY;
-- SELECT n.nspname, p.proname, pg_get_userbyid(p.proowner) AS owner,
--        p.prosecdef, p.provolatile, p.proconfig, md5(p.prosrc) AS source_hash,
--        pg_get_function_result(p.oid) AS result_type,
--        has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
--        has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
--        has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute
-- FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
-- WHERE (n.nspname,p.proname) IN
-- (('mmh_m004_r3_security','session_access_ok'),
--  ('m003_budget_guard_private','guard'),
--  ('m003_budget_guard_private','m004_child_guard'))
-- AND p.pronargs=0;
-- SELECT relname,relrowsecurity,relforcerowsecurity
-- FROM pg_class WHERE oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass);
-- SELECT schemaname,tablename,policyname,roles,cmd,qual,with_check FROM pg_policies
-- WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration');
-- ROLLBACK;
--
-- Production identity adapter proposed body, NOT executable here:
-- SELECT CASE WHEN mmh_m004_r3_security.session_access_ok() IS TRUE
--             THEN auth.uid() ELSE NULL::uuid END;
-- Bind only after live metadata/source review verifies current session, confirmed
-- non-anonymous identity, account/session revocation and conditional MFA semantics.
-- Reuse the R16 narrow no-argument identity bridge pattern, fixed empty search_path,
-- explicitly audited owner and execution ACL; never grant auth schema to app roles.
-- Keep staged test identity restrictions. Do not replace the deployed auth helper.
--
-- B. Staging fixture delta; requires separately authorized B27/R18 rollback fixture
-- in the same transaction, before its final ROLLBACK. No independent execution.
DO $pre$
BEGIN
 IF to_regclass('mmh_budget_b27_private.review_receipts') IS NULL
 OR to_regprocedure('mmh_budget_b27_private.session_owner()') IS NULL
 OR to_regprocedure('mmh_budget_b27_private.b28_prepare_review(jsonb)') IS NULL
 THEN RAISE EXCEPTION 'R19 requires B27/R18 staging fixture'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer'
 AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit)
 OR pg_has_role('authenticated','mmh_budget_b27_writer','MEMBER')
 OR pg_has_role('anon','mmh_budget_b27_writer','MEMBER')
 OR pg_has_role('service_role','mmh_budget_b27_writer','MEMBER')
 THEN RAISE EXCEPTION 'R19 unexpected writer role'; END IF;
END $pre$;

CREATE FUNCTION mmh_budget_b27_private.b28_prune_unused_reviews(p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid; cutoff timestamptz; removed integer;
BEGIN
 -- Default closed; no cleanup privilege or public route is granted by R19.
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_limit IS NULL OR p_limit<1 OR p_limit>20 THEN RETURN NULL; END IF;
 cutoff:=clock_timestamp();
 -- Scope to current owner, already expired, unused reviews only.
 -- Lock candidates and recheck eligibility at delete; no blocking on active review.
 WITH eligible AS (
  SELECT r.owner_id,r.review_id FROM mmh_budget_b27_private.review_receipts r
  WHERE r.owner_id=o AND r.consumed_at IS NULL AND r.expires_at<=cutoff
  ORDER BY r.expires_at,r.review_id LIMIT p_limit FOR UPDATE SKIP LOCKED
 )
 DELETE FROM mmh_budget_b27_private.review_receipts r USING eligible e
 WHERE r.owner_id=e.owner_id AND r.review_id=e.review_id AND r.owner_id=o
 AND r.consumed_at IS NULL AND r.expires_at<=cutoff;
 GET DIAGNOSTICS removed=ROW_COUNT;
 RETURN jsonb_build_object('status','pruned','removed',removed);
END $fn$;
REVOKE ALL ON FUNCTION mmh_budget_b27_private.b28_prune_unused_reviews(integer)
FROM PUBLIC,anon,authenticated,service_role,mmh_budget_b27_writer;

-- Proposed future staging-only permission delta, intentionally commented out:
-- GRANT DELETE ON mmh_budget_b27_private.review_receipts TO mmh_budget_b27_writer;
-- CREATE POLICY b28_writer_prune_unused ON mmh_budget_b27_private.review_receipts
-- FOR DELETE TO mmh_budget_b27_writer
-- USING(owner_id=(SELECT mmh_budget_b27_private.session_owner())
--       AND consumed_at IS NULL AND expires_at<=clock_timestamp());
-- GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.b28_prune_unused_reviews(integer)
-- TO mmh_budget_b27_writer;
-- These require explicit approval and actual rollback verification.
-- No DELETE grant/policy on budgets, operation_receipts or recovery_snapshots.
-- Keep existing total 100 receipt hard cap. Pruning frees expired unused entries,
-- not consumed evidence; if retained consumed entries exhaust capacity, fail
-- closed until a separate retention decision. No silent eviction or unbounded growth.
-- Do not introduce a cron job, external worker, paid service, or automatic retry.

DO $verify$
DECLARE f regprocedure:='mmh_budget_b27_private.b28_prune_unused_reviews(integer)'::regprocedure;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=f AND NOT prosecdef
 AND proconfig @> ARRAY['search_path=""']) THEN RAISE EXCEPTION 'R19 function security'; END IF;
 IF has_function_privilege('anon',f,'EXECUTE')
 OR has_function_privilege('authenticated',f,'EXECUTE')
 OR has_function_privilege('service_role',f,'EXECUTE')
 OR has_function_privilege('mmh_budget_b27_writer',f,'EXECUTE')
 OR has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.review_receipts','DELETE')
 THEN RAISE EXCEPTION 'R19 unexpected cleanup permission'; END IF;
 IF mmh_budget_b27_private.b28_prune_unused_reviews(20)
 IS DISTINCT FROM '{"status":"closed"}'::jsonb THEN RAISE EXCEPTION 'R19 gate'; END IF;
END $verify$;
-- Next approved validation: closed metadata, active/expired/consumed/foreign rows,
-- limit 20, invalid limit, stale session, no writes elsewhere, RLS direct delete
-- denial for app roles, rollback, capacity recheck. No production SQL.
