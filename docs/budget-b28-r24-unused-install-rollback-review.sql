-- B28 R25 independent rollback CANDIDATE: unused closed installation ONLY.
-- Install review blob: b9d2537e4a60e06973bbfc9e2ab0345675672b01
-- Do not execute without separate approval. Abort if any financial evidence exists,
-- the role gained permissions, the feature was enabled, or objects were changed.
BEGIN;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='2s';
LOCK TABLE public.budgets IN ACCESS EXCLUSIVE MODE;
-- Prevent a concurrent receipt write between evidence verification and removal.
LOCK TABLE mmh_budget_b27_private.review_receipts,mmh_budget_b27_private.recovery_snapshots,mmh_budget_b27_private.operation_receipts IN ACCESS EXCLUSIVE MODE;
DO $pre$
DECLARE s oid:=to_regnamespace('mmh_budget_b27_private'); r text;
BEGIN
 IF current_user<>'postgres' OR s IS NULL OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper)
 THEN RAISE EXCEPTION 'R24 rollback baseline'; END IF;
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=s)<>14
 OR (SELECT count(*) FROM pg_class WHERE relnamespace=s AND relkind='r')<>3
 OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=s AND proname NOT IN ('session_owner','catalog','check_totals','check_transition','route_mode','locked_catalog','commit_candidate','read_candidate_receipt','validate_write','prepare_review_candidate','b28_prepare_review','b28_commit_once','b28_read_receipt','b28_prune_unused_reviews'))
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles wr ON wr.oid IN (m.roleid,m.member)
 WHERE wr.rolname='mmh_budget_b27_writer'
 AND NOT (m.roleid=wr.oid AND m.member='postgres'::regrole AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
 OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid='mmh_budget_b27_writer'::regrole AND m.member='postgres'::regrole AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)<>1
 OR EXISTS(SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=s)
 THEN RAISE EXCEPTION 'R24 rollback object drift'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 OR EXISTS(SELECT 1 FROM public.budgets WHERE budget_rollup_mode IS DISTINCT FROM 'legacy')
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots)
 THEN RAISE EXCEPTION 'R24 rollback refused: active or historical evidence'; END IF;
 IF md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)) IS DISTINCT FROM 'e94abde6a4cdb7f3555c2cdc7556c5c2'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'fb74bd8a5a0cc491dcc7b7ee05e0790c'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 THEN RAISE EXCEPTION 'R24 rollback guard changed'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','mmh_budget_b27_writer'] LOOP
  IF has_schema_privilege(r,s,'USAGE') OR has_schema_privilege(r,s,'CREATE')
  OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=s AND has_function_privilege(r,oid,'EXECUTE'))
  OR EXISTS(SELECT 1 FROM pg_class WHERE relnamespace=s AND relkind='r' AND (has_table_privilege(r,oid,'SELECT') OR has_table_privilege(r,oid,'INSERT') OR has_table_privilege(r,oid,'UPDATE') OR has_table_privilege(r,oid,'DELETE')))
  THEN RAISE EXCEPTION 'R24 rollback permissions changed'; END IF;
 END LOOP;
END $pre$;
-- Only explicitly inventoried functions. RESTRICT refuses external dependencies.
DO $drop$
DECLARE n text; a text; matches integer;
BEGIN
 FOREACH n IN ARRAY ARRAY['b28_prune_unused_reviews','b28_read_receipt','b28_commit_once','b28_prepare_review','prepare_review_candidate','validate_write','read_candidate_receipt','commit_candidate','locked_catalog','route_mode','check_transition','check_totals','catalog','session_owner'] LOOP
  SELECT count(*),min(pg_get_function_identity_arguments(p.oid)) INTO matches,a
  FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='mmh_budget_b27_private' AND p.proname=n;
  IF matches<>1 THEN RAISE EXCEPTION 'R24 rollback function signature drift'; END IF;
  EXECUTE format('DROP FUNCTION mmh_budget_b27_private.%I(%s) RESTRICT',n,a);
 END LOOP;
END $drop$;
DROP TABLE mmh_budget_b27_private.operation_receipts RESTRICT;
DROP TABLE mmh_budget_b27_private.recovery_snapshots RESTRICT;
DROP TABLE mmh_budget_b27_private.review_receipts RESTRICT;
DROP SCHEMA mmh_budget_b27_private RESTRICT;
ALTER TABLE public.budgets DROP CONSTRAINT b27_rollup_closed;
ALTER TABLE public.budgets DROP COLUMN budget_rollup_mode RESTRICT;
DROP ROLE mmh_budget_b27_writer;
DO $verify$
BEGIN
 IF to_regnamespace('mmh_budget_b27_private') IS NOT NULL OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer')
 OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.budgets'::regclass AND attname='budget_rollup_mode' AND NOT attisdropped)
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>12
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal)<>5
 THEN RAISE EXCEPTION 'R24 rollback verification'; END IF;
END $verify$;
-- Separate explicit rollback approval required before replacing this with COMMIT.
ROLLBACK;
