-- NOT EXECUTABLE: production activation review manifest, not approval to execute.
-- The exact production mmh_n10_mfa_required USING / WITH CHECK expression
-- and referenced function ownership/behavior must be inspected before binding
-- the private request_owner bridge. The prior catalog query returned hashes only.
-- Never simply use staging test member scope or simulated JWT.
-- Preserve all 15 original RLS policies, existing MFA and Budget behavior.
-- After review, use exact previously validated patches below, authenticated-only
-- wrapper grants, no-session denial assertions, and a transactionally guarded
-- reverse patch rollback; do not activate UI until database verification passes.
-- Budget concurrent writes and actual member REST calls were not tested.
-- The closed install must be verified first.
-- Intentional hard stop prevents accidental execution:
DO $blocked$ BEGIN RAISE EXCEPTION 'R9 activation requires reviewed production MFA predicate and explicit approval'; END $blocked$;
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



