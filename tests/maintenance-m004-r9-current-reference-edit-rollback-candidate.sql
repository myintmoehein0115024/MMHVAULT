-- M004 R9: current-reference deletion + explicit same-root path edit.
-- Auth-Staging rollback rehearsal candidate ONLY. Not a production migration.
-- Supersedes the R8 ever-used registry design: deleted ledger rows do not count.
-- Do not execute without separate approval. No real member DML or new privileges.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $baseline$
BEGIN
 IF current_user<>'postgres' OR to_regnamespace('mmh_m004_r9_private') IS NOT NULL
 OR md5(pg_get_functiondef(to_regprocedure('public.m004_config_guard()'))) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587'
 OR md5(pg_get_functiondef(to_regprocedure('public.m004_native_entry_guard()'))) IS DISTINCT FROM '5e93c2b16a57edb74d06c52e030a51e5'
 OR md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r3_security.session_access_ok()'))) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 THEN RAISE EXCEPTION 'M004 R9 baseline mismatch'; END IF;
 IF (SELECT count(*) FROM pg_catalog.pg_trigger t WHERE NOT t.tgisinternal AND t.tgenabled='O'
 AND (t.tgrelid,t.tgname,t.tgfoid) IN (
 ('public.personal_configuration'::regclass,'m004_config_guard',to_regprocedure('public.m004_config_guard()')),
 ('public.transactions'::regclass,'m004_native_entry_guard',to_regprocedure('public.m004_native_entry_guard()')),
 ('public.budgets'::regclass,'m002_m004_child_budget_guard',to_regprocedure('m003_budget_guard_private.m004_child_guard()'))))<>3
 THEN RAISE EXCEPTION 'M004 R9 trigger baseline mismatch'; END IF;
END $baseline$;

CREATE SCHEMA mmh_m004_r9_private;
REVOKE ALL ON SCHEMA mmh_m004_r9_private FROM PUBLIC,anon,authenticated,service_role;

-- Private trigger: full current references, including rows hidden by client RLS.
-- Configuration UPDATE takes the same row lock that entry/budget validators read
-- FOR SHARE. READ COMMITTED only; real concurrency tests still required.
CREATE FUNCTION mmh_m004_r9_private.current_reference_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $guard$
DECLARE oldroot jsonb; newroot jsonb; oldnode jsonb; rid jsonb; nid text; removed integer:=0;
BEGIN
 IF NEW.subcategories_m004 IS NOT DISTINCT FROM OLD.subcategories_m004 OR OLD.subcategories_m004 IS NULL THEN RETURN NEW; END IF;
 FOR oldroot IN SELECT x FROM pg_catalog.jsonb_array_elements(OLD.subcategories_m004->'roots') j(x) LOOP
  rid:=oldroot->'ids';
  SELECT x INTO newroot FROM pg_catalog.jsonb_array_elements(NEW.subcategories_m004->'roots') j(x) WHERE x->'ids'=rid;
  IF NOT FOUND THEN RAISE EXCEPTION 'M004 R9 root removed' USING ERRCODE='23514'; END IF;
  FOR oldnode IN SELECT x FROM pg_catalog.jsonb_array_elements(oldroot#>'{tree,nodes}') j(x) LOOP
   nid:=oldnode->>'id';
   IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(newroot#>'{tree,nodes}') j(x) WHERE x->>'id'=nid) THEN CONTINUE; END IF;
   removed:=removed+1;
   IF removed<>1 OR NEW.user_id IS DISTINCT FROM OLD.user_id OR auth.uid() IS DISTINCT FROM NEW.user_id
    OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated' OR NOT mmh_m004_r3_security.session_access_ok()
    OR current_setting('transaction_isolation')<>'read committed'
   THEN RAISE EXCEPTION 'M004 R9 deletion scope refused' USING ERRCODE='42501'; END IF;
   IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(oldroot#>'{tree,nodes}') j(x) WHERE x->>'parent'=nid)
   THEN RAISE EXCEPTION 'M004 R9 remove children first' USING ERRCODE='23514'; END IF;
   -- Require the ONLY config change to be removal of this one existing leaf
   -- plus the global revision bump already enforced by the original guard.
   IF NEW.config IS DISTINCT FROM OLD.config OR
    (SELECT pg_catalog.jsonb_agg(CASE WHEN x->'ids'=rid THEN
      pg_catalog.jsonb_set(x,ARRAY['tree','nodes'],coalesce((SELECT pg_catalog.jsonb_agg(y ORDER BY ord)
       FROM pg_catalog.jsonb_array_elements(x#>'{tree,nodes}') WITH ORDINALITY j(y,ord) WHERE y->>'id'<>nid),'[]'::jsonb))
     ELSE x END ORDER BY pos) FROM pg_catalog.jsonb_array_elements(OLD.subcategories_m004->'roots') WITH ORDINALITY p(x,pos))
     IS DISTINCT FROM NEW.subcategories_m004->'roots'
   THEN RAISE EXCEPTION 'M004 R9 mixed delete change refused' USING ERRCODE='23514'; END IF;
   -- All existing transaction paths, including ancestor references. A deleted
   -- transaction no longer appears and does NOT permanently reserve this leaf.
   IF EXISTS(SELECT 1 FROM public.transactions t WHERE t.user_id=NEW.user_id
    AND t.m004_entry->'ids'=rid
    AND t.m004_entry->'path' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id',nid)))
   THEN RAISE EXCEPTION 'M004 R9 transaction reference' USING ERRCODE='23514'; END IF;
   -- Existing child budget allocations across every month also block deletion.
   -- Invalid budget metadata fails closed through jsonb parsing.
   IF EXISTS(SELECT 1 FROM public.budgets b
    CROSS JOIN LATERAL pg_catalog.jsonb_object_keys(b.m004_child_budget->'allocations') j(k)
    WHERE b.user_id=NEW.user_id AND j.k::jsonb=pg_catalog.jsonb_build_array(rid->>'type',rid->>'transaction',rid->>'category',nid))
   THEN RAISE EXCEPTION 'M004 R9 budget reference' USING ERRCODE='23514'; END IF;
  END LOOP;
 END LOOP;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION mmh_m004_r9_private.current_reference_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER m004_r9_current_reference AFTER UPDATE OF subcategories_m004 ON public.personal_configuration
 FOR EACH ROW EXECUTE FUNCTION mmh_m004_r9_private.current_reference_guard();

-- Keep the original configuration validation and all root identities pinned.
DO $patch_config$
DECLARE def text; old_clause text; new_clause text;
BEGIN
 def:=pg_get_functiondef(to_regprocedure('public.m004_config_guard()'));
 old_clause:=$old$IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(root#>'{tree,nodes}') j(x)
     WHERE x->'id'=oldnode->'id' AND x->'parent'=oldnode->'parent')
    THEN RAISE EXCEPTION 'M004 historical node removed or moved' USING ERRCODE='23514'; END IF;$old$;
 new_clause:=$new$IF EXISTS(SELECT 1 FROM jsonb_array_elements(root#>'{tree,nodes}') j(x)
     WHERE x->'id'=oldnode->'id' AND x->'parent' IS DISTINCT FROM oldnode->'parent')
    THEN RAISE EXCEPTION 'M004 historical node moved' USING ERRCODE='23514'; END IF;$new$;
 IF (length(def)-length(replace(def,old_clause,'')))<>length(old_clause) THEN RAISE EXCEPTION 'M004 R9 config patch mismatch'; END IF;
 EXECUTE replace(def,old_clause,new_clause);
END $patch_config$;

-- Explicit path edit for an existing M004 transaction. Preserve operation ID,
-- owner, row ID and canonical root; reuse the entire existing active path and
-- revision validator below the UPDATE block. Old unchanged historical paths
-- remain valid for note/amount edits even if archived. Root-only conversion
-- and changing canonical root are separate follow-up scopes.
DO $patch_entry$
DECLARE def text; old_clause text; new_clause text;
BEGIN
 def:=pg_get_functiondef(to_regprocedure('public.m004_native_entry_guard()'));
 old_clause:=$old$IF TG_OP='UPDATE' THEN
  IF NEW.m004_entry IS DISTINCT FROM OLD.m004_entry OR
    (OLD.m004_entry IS NOT NULL AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id))
  THEN RAISE EXCEPTION 'M004 historical entry immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;$old$;
 new_clause:=$new$IF TG_OP='UPDATE' THEN
  IF OLD.m004_entry IS NULL THEN
   IF NEW.m004_entry IS NOT NULL THEN RAISE EXCEPTION 'M004 legacy association requires separate review' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id
   OR NEW.type IS DISTINCT FROM OLD.type OR NEW.category IS DISTINCT FROM OLD.category
   OR NEW.m004_entry IS NULL OR NEW.m004_entry->'operationId' IS DISTINCT FROM OLD.m004_entry->'operationId'
   OR NEW.m004_entry->'ids' IS DISTINCT FROM OLD.m004_entry->'ids'
   OR NEW.m004_entry->'canonical' IS DISTINCT FROM OLD.m004_entry->'canonical'
   OR NEW.m004_entry->'owner' IS DISTINCT FROM OLD.m004_entry->'owner'
  THEN RAISE EXCEPTION 'M004 R9 historical identity immutable' USING ERRCODE='23514'; END IF;
  IF NEW.m004_entry IS NOT DISTINCT FROM OLD.m004_entry THEN RETURN NEW; END IF;
  IF (NEW.m004_entry-'revision'-'path') IS DISTINCT FROM (OLD.m004_entry-'revision'-'path')
   OR NEW.m004_entry->'path' IS NOT DISTINCT FROM OLD.m004_entry->'path'
  THEN RAISE EXCEPTION 'M004 R9 explicit path edit required' USING ERRCODE='23514'; END IF;
  -- Fall through to existing validated path, owner, conditional MFA and FOR SHARE checks.
 END IF;$new$;
 IF (length(def)-length(replace(def,old_clause,'')))<>length(old_clause) THEN RAISE EXCEPTION 'M004 R9 entry patch mismatch'; END IF;
 EXECUTE replace(def,old_clause,new_clause);
END $patch_entry$;

DO $assert$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid='public.personal_configuration'::regclass
  AND t.tgname='m004_r9_current_reference' AND t.tgfoid=to_regprocedure('mmh_m004_r9_private.current_reference_guard()') AND t.tgenabled='O')
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name)
  WHERE has_schema_privilege(r.role_name,'mmh_m004_r9_private','USAGE')
   OR has_function_privilege(r.role_name,'mmh_m004_r9_private.current_reference_guard()','EXECUTE'))
 THEN RAISE EXCEPTION 'M004 R9 private trigger ACL mismatch'; END IF;
 IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.oid IN
  (to_regprocedure('public.m004_config_guard()'),to_regprocedure('public.m004_native_entry_guard()')) AND NOT p.prosecdef)<>2
 THEN RAISE EXCEPTION 'M004 R9 public guard privileges changed'; END IF;
END $assert$;
ROLLBACK;
-- No COMMIT. No data changes or public callable interface.
-- Next: isolated synthetic acceptance, two-session races, actual edit CAS
-- and readback, safe owner-scoped eligibility response, then separate approvals.
