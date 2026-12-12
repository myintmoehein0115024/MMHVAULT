-- M004 R8: STAGING-ONLY rollback rehearsal candidate. DO NOT EXECUTE WITHOUT APPROVAL.
-- No production migration, no APP import, no public RPC, no live member reads.
-- This script uses the reviewed Auth-Staging function fingerprints as a hard precondition.
-- It changes existing staging trigger definitions only inside a transaction and rolls back.
-- Actual data-flow, role/ACL, account cascade and concurrency tests still required.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $check$
BEGIN
 IF current_user <> 'postgres' THEN RAISE EXCEPTION 'M004 R8 requires reviewed staging administrator'; END IF;
 IF to_regnamespace('mmh_m004_r8_delete_private') IS NOT NULL THEN
  RAISE EXCEPTION 'M004 R8 schema already exists';
 END IF;
 IF md5(pg_get_functiondef(to_regprocedure('public.m004_config_guard()'))) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587'
 OR md5(pg_get_functiondef(to_regprocedure('public.m004_native_entry_guard()'))) IS DISTINCT FROM '5e93c2b16a57edb74d06c52e030a51e5'
 OR md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r3_security.session_access_ok()'))) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 THEN RAISE EXCEPTION 'M004 R8 baseline mismatch'; END IF;
 IF (SELECT count(*) FROM pg_catalog.pg_trigger
     WHERE NOT tgisinternal AND tgenabled='O' AND
     (tgrelid,tgname,tgfoid) IN (
       ('public.personal_configuration'::regclass,'m004_config_guard',to_regprocedure('public.m004_config_guard()')),
       ('public.transactions'::regclass,'m004_native_entry_guard',to_regprocedure('public.m004_native_entry_guard()')),
       ('public.budgets'::regclass,'m002_m004_child_budget_guard',to_regprocedure('m003_budget_guard_private.m004_child_guard()'))
     ))<>3 THEN RAISE EXCEPTION 'M004 R8 trigger baseline mismatch'; END IF;
END $check$;

CREATE SCHEMA mmh_m004_r8_delete_private;
REVOKE ALL ON SCHEMA mmh_m004_r8_delete_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE mmh_m004_r8_delete_private.node_usage (
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 root_ids jsonb NOT NULL CHECK (jsonb_typeof(root_ids)='object'),
 node_id text NOT NULL CHECK (node_id ~ '^[A-Za-z0-9_-]{1,128}$'),
 ever_used boolean NOT NULL DEFAULT false,
 retired boolean NOT NULL DEFAULT false,
 PRIMARY KEY (owner_id,root_ids,node_id),
 CHECK (NOT (ever_used AND retired))
);
ALTER TABLE mmh_m004_r8_delete_private.node_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE mmh_m004_r8_delete_private.node_usage FROM PUBLIC,anon,authenticated,service_role;

-- No backfill: existing nodes with no registry row are UNKNOWN, not unused.
-- The original BEFORE guard continues to validate identity, shape, root and
-- revisions. This AFTER guard checks deletions before the same transaction commits.
-- The existing transaction and budget BEFORE guards lock the configuration FOR SHARE.
-- Configuration UPDATE holds a conflicting row lock. Permanent usage updates
-- and tombstones therefore remain in the same transaction as the related write.
CREATE FUNCTION mmh_m004_r8_delete_private.config_usage_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE oldv jsonb; v jsonb; oldroot jsonb; newroot jsonb; oldnode jsonb; newnode jsonb;
        rid jsonb; nid text; used boolean; was_retired boolean;
BEGIN
 IF TG_OP='UPDATE' THEN oldv:=OLD.subcategories_m004; END IF;
 v:=NEW.subcategories_m004;
 IF v IS NOT DISTINCT FROM oldv THEN RETURN NEW; END IF;
 IF auth.uid() IS DISTINCT FROM NEW.user_id OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
 OR NOT mmh_m004_r3_security.session_access_ok() THEN
  RAISE EXCEPTION 'M004 R8 owner/session required' USING ERRCODE='42501';
 END IF;
 IF v IS NULL THEN RAISE EXCEPTION 'M004 R8 reset denied' USING ERRCODE='23514'; END IF;
 -- Do not mark a prepopulated INSERT as known-unused. It is an unknown baseline.
 IF TG_OP='INSERT' THEN RETURN NEW; END IF;
 FOR oldroot IN SELECT x FROM pg_catalog.jsonb_array_elements(oldv->'roots') j(x) LOOP
  rid:=oldroot->'ids';
  SELECT x INTO newroot FROM pg_catalog.jsonb_array_elements(v->'roots') j(x) WHERE x->'ids'=rid;
  IF NOT FOUND THEN RAISE EXCEPTION 'M004 R8 root removal denied' USING ERRCODE='23514'; END IF;
  FOR oldnode IN SELECT x FROM pg_catalog.jsonb_array_elements(oldroot#>'{tree,nodes}') j(x) LOOP
   nid:=oldnode->>'id';
   IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(newroot#>'{tree,nodes}') j(x) WHERE x->>'id'=nid) THEN CONTINUE; END IF;
   -- Do not allow a stale repeatable-read snapshot to establish reference absence.
   IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'M004 R8 deletion isolation unavailable' USING ERRCODE='40001';
   END IF;
   IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(oldroot#>'{tree,nodes}') j(x) WHERE x->>'parent'=nid) THEN
    RAISE EXCEPTION 'M004 R8 child exists' USING ERRCODE='23514';
   END IF;
   SELECT u.ever_used,u.retired INTO used,was_retired
   FROM mmh_m004_r8_delete_private.node_usage u
   WHERE u.owner_id=NEW.user_id AND u.root_ids=rid AND u.node_id=nid FOR UPDATE;
   IF NOT FOUND OR used OR was_retired THEN
    RAISE EXCEPTION 'M004 R8 historical use or unknown baseline' USING ERRCODE='23514';
   END IF;
   -- Independent owner-scoped checks in a private trigger, NOT client RLS results.
   IF EXISTS(SELECT 1 FROM public.transactions t WHERE t.user_id=NEW.user_id
      AND t.m004_entry->'ids'=rid
      AND t.m004_entry->'path' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id',nid)))
   THEN RAISE EXCEPTION 'M004 R8 transaction reference' USING ERRCODE='23514'; END IF;
   IF EXISTS(SELECT 1 FROM public.budgets b
      CROSS JOIN LATERAL pg_catalog.jsonb_object_keys(b.m004_child_budget->'allocations') k(key)
      WHERE b.user_id=NEW.user_id AND k.key::jsonb=pg_catalog.jsonb_build_array(rid->>'type',rid->>'transaction',rid->>'category',nid))
   THEN RAISE EXCEPTION 'M004 R8 budget reference' USING ERRCODE='23514'; END IF;
   UPDATE mmh_m004_r8_delete_private.node_usage u SET retired=true
   WHERE u.owner_id=NEW.user_id AND u.root_ids=rid AND u.node_id=nid AND NOT u.ever_used AND NOT u.retired;
   IF NOT FOUND THEN RAISE EXCEPTION 'M004 R8 usage changed' USING ERRCODE='40001'; END IF;
  END LOOP;
 END LOOP;
 -- New nodes only. A retained tombstone makes reuse of a retired ID fail.
 FOR newroot IN SELECT x FROM pg_catalog.jsonb_array_elements(v->'roots') j(x) LOOP
  rid:=newroot->'ids';
  SELECT x INTO oldroot FROM pg_catalog.jsonb_array_elements(oldv->'roots') j(x) WHERE x->'ids'=rid;
  FOR newnode IN SELECT x FROM pg_catalog.jsonb_array_elements(newroot#>'{tree,nodes}') j(x) LOOP
   nid:=newnode->>'id';
   IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(oldroot#>'{tree,nodes}') j(x) WHERE x->>'id'=nid) THEN CONTINUE; END IF;
   -- Defense against preexisting current references. Do not register a false unused marker.
   IF EXISTS(SELECT 1 FROM public.transactions t WHERE t.user_id=NEW.user_id
      AND t.m004_entry->'ids'=rid
      AND t.m004_entry->'path' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id',nid)))
   OR EXISTS(SELECT 1 FROM public.budgets b
      CROSS JOIN LATERAL pg_catalog.jsonb_object_keys(b.m004_child_budget->'allocations') k(key)
      WHERE b.user_id=NEW.user_id AND k.key::jsonb=pg_catalog.jsonb_build_array(rid->>'type',rid->>'transaction',rid->>'category',nid))
   THEN RAISE EXCEPTION 'M004 R8 preexisting reference' USING ERRCODE='23514'; END IF;
   INSERT INTO mmh_m004_r8_delete_private.node_usage(owner_id,root_ids,node_id)
   VALUES(NEW.user_id,rid,nid);
  END LOOP;
 END LOOP;
 RETURN NEW;
END $fn$;

CREATE FUNCTION mmh_m004_r8_delete_private.mark_transaction_use()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p jsonb; rid jsonb; nid text;
BEGIN
 IF NEW.m004_entry IS NULL THEN RETURN NEW; END IF;
 -- The existing BEFORE guard verifies the path and acquires FOR SHARE.
 IF auth.uid() IS DISTINCT FROM NEW.user_id OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
 OR NOT mmh_m004_r3_security.session_access_ok() THEN
  RAISE EXCEPTION 'M004 R8 owner/session required' USING ERRCODE='42501';
 END IF;
 rid:=NEW.m004_entry->'ids';
 FOR p IN SELECT x FROM pg_catalog.jsonb_array_elements(NEW.m004_entry->'path') j(x) ORDER BY x->>'id' LOOP
  nid:=p->>'id';
  IF EXISTS(SELECT 1 FROM mmh_m004_r8_delete_private.node_usage u
    WHERE u.owner_id=NEW.user_id AND u.root_ids=rid AND u.node_id=nid AND u.retired)
  THEN RAISE EXCEPTION 'M004 R8 retired node' USING ERRCODE='23514'; END IF;
  UPDATE mmh_m004_r8_delete_private.node_usage u SET ever_used=true
   WHERE u.owner_id=NEW.user_id AND u.root_ids=rid AND u.node_id=nid AND NOT u.ever_used AND NOT u.retired;
 END LOOP;
 RETURN NEW;
END $fn$;

CREATE FUNCTION mmh_m004_r8_delete_private.mark_budget_use()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE k jsonb; rid jsonb; nid text;
BEGIN
 IF NEW.m004_child_budget IS NULL OR NEW.m004_child_budget IS NOT DISTINCT FROM OLD.m004_child_budget THEN RETURN NEW; END IF;
 -- Existing BEFORE budget guard verifies owner/AAL2, key shape and takes FOR SHARE.
 IF auth.uid() IS DISTINCT FROM NEW.user_id OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
 OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
  RAISE EXCEPTION 'M004 R8 budget owner/session required' USING ERRCODE='42501';
 END IF;
 FOR k IN SELECT key::jsonb FROM pg_catalog.jsonb_object_keys(NEW.m004_child_budget->'allocations') j(key)
  ORDER BY pg_catalog.jsonb_build_object('type',key::jsonb->>0,'transaction',key::jsonb->>1,'category',key::jsonb->>2),key::jsonb->>3 LOOP
  IF pg_catalog.jsonb_typeof(k) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(k)<>4 THEN
   RAISE EXCEPTION 'M004 R8 invalid allocation key' USING ERRCODE='23514';
  END IF;
  rid:=pg_catalog.jsonb_build_object('type',k->>0,'transaction',k->>1,'category',k->>2);nid:=k->>3;
  IF EXISTS(SELECT 1 FROM mmh_m004_r8_delete_private.node_usage u
    WHERE u.owner_id=NEW.user_id AND u.root_ids=rid AND u.node_id=nid AND u.retired)
  THEN RAISE EXCEPTION 'M004 R8 retired allocation' USING ERRCODE='23514'; END IF;
  UPDATE mmh_m004_r8_delete_private.node_usage u SET ever_used=true
   WHERE u.owner_id=NEW.user_id AND u.root_ids=rid AND u.node_id=nid AND NOT u.ever_used AND NOT u.retired;
 END LOOP;
 RETURN NEW;
END $fn$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_m004_r8_delete_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER m004_r8_config_usage AFTER INSERT OR UPDATE OF subcategories_m004 ON public.personal_configuration
 FOR EACH ROW EXECUTE FUNCTION mmh_m004_r8_delete_private.config_usage_guard();
CREATE TRIGGER m004_r8_transaction_usage AFTER INSERT ON public.transactions
 FOR EACH ROW EXECUTE FUNCTION mmh_m004_r8_delete_private.mark_transaction_use();
CREATE TRIGGER m004_r8_budget_usage AFTER UPDATE OF m004_child_budget ON public.budgets
 FOR EACH ROW EXECUTE FUNCTION mmh_m004_r8_delete_private.mark_budget_use();

-- Replace only the exact existing identity-preservation clause. Keep reparenting
-- forbidden. Missing IDs are now rejected by the AFTER guard unless proven unused.
DO $patch$
DECLARE def text; old_clause text; new_clause text; patched text;
BEGIN
 def:=pg_get_functiondef(to_regprocedure('public.m004_config_guard()'));
 old_clause:=$old$IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(root#>'{tree,nodes}') j(x)
     WHERE x->'id'=oldnode->'id' AND x->'parent'=oldnode->'parent')
    THEN RAISE EXCEPTION 'M004 historical node removed or moved' USING ERRCODE='23514'; END IF;$old$;
 new_clause:=$new$IF EXISTS(SELECT 1 FROM jsonb_array_elements(root#>'{tree,nodes}') j(x)
     WHERE x->'id'=oldnode->'id' AND x->'parent' IS DISTINCT FROM oldnode->'parent')
    THEN RAISE EXCEPTION 'M004 historical node moved' USING ERRCODE='23514'; END IF;$new$;
 IF (length(def)-length(replace(def,old_clause,'')))<>length(old_clause) THEN
  RAISE EXCEPTION 'M004 R8 exact guard patch mismatch';
 END IF;
 patched:=replace(def,old_clause,new_clause);
 EXECUTE patched;
END $patch$;

-- Read-only UI eligibility hint. This is NOT a deletion authorization.
-- The RPC is SECURITY INVOKER and stays entirely closed in this rehearsal.
-- A future approved activation must grant only schema USAGE, registry SELECT,
-- and EXECUTE on this single RPC, after RLS/conditional MFA testing.
CREATE POLICY m004_r8_usage_read_owner ON mmh_m004_r8_delete_private.node_usage
 FOR SELECT TO authenticated
 USING (owner_id=(SELECT auth.uid()) AND (SELECT mmh_m004_r3_security.session_access_ok()));
CREATE FUNCTION public.m004_r8_delete_eligible(p_revision bigint,p_root_ids jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $elig$
DECLARE uid uuid; nested jsonb; part jsonb; eligible jsonb;
BEGIN
 uid:=auth.uid();
 IF uid IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
 OR NOT mmh_m004_r3_security.session_access_ok()
 THEN RAISE EXCEPTION 'M004 R8 owner/session required' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
 OR (pg_catalog.jsonb_typeof(p_root_ids)='object' AND p_root_ids ?& ARRAY['type','transaction','category']
 AND (p_root_ids-ARRAY['type','transaction','category'])='{}'::jsonb) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'M004 R8 invalid eligibility request' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_each(p_root_ids) j(k,val)
  WHERE pg_catalog.jsonb_typeof(val)<>'string' OR length(val#>>'{}') NOT BETWEEN 1 AND 180)
 THEN RAISE EXCEPTION 'M004 R8 invalid root' USING ERRCODE='22023'; END IF;
 -- Existing configuration RLS still decides whether this row is visible.
 SELECT pc.subcategories_m004 INTO nested FROM public.personal_configuration pc WHERE pc.user_id=uid;
 IF NOT FOUND OR nested IS NULL OR nested->>'owner' IS DISTINCT FROM uid::text
 OR nested->'revision' IS DISTINCT FROM pg_catalog.to_jsonb(p_revision)
 THEN RETURN pg_catalog.jsonb_build_object('status','configuration-changed'); END IF;
 SELECT x INTO part FROM pg_catalog.jsonb_array_elements(nested->'roots') j(x) WHERE x->'ids'=p_root_ids;
 IF NOT FOUND THEN RETURN pg_catalog.jsonb_build_object('status','configuration-changed'); END IF;
 -- One bounded query for this root, not one request per row. No transaction
 -- amounts, budgets, names, references or other users' data are returned.
 SELECT coalesce(pg_catalog.jsonb_agg(n->>'id' ORDER BY n->>'id'),'[]'::jsonb)
 INTO eligible
 FROM pg_catalog.jsonb_array_elements(part#>'{tree,nodes}') j(n)
 JOIN mmh_m004_r8_delete_private.node_usage u
 ON u.owner_id=uid AND u.root_ids=p_root_ids AND u.node_id=n->>'id'
 WHERE NOT u.ever_used AND NOT u.retired AND NOT EXISTS(
  SELECT 1 FROM pg_catalog.jsonb_array_elements(part#>'{tree,nodes}') c(x) WHERE x->>'parent'=n->>'id');
 RETURN pg_catalog.jsonb_build_object('status','ready','owner',uid::text,'revision',p_revision,'ids',p_root_ids,'eligible',eligible);
END $elig$;
REVOKE ALL ON FUNCTION public.m004_r8_delete_eligible(bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- A caller cannot use the hint as a write permit. The existing candidate
-- config_usage_guard must independently recheck eligibility in the UPDATE.

-- Installation shape assertions only. No test or member data read or mutation.
DO $assert$
BEGIN
 IF (SELECT count(*) FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid
     JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='mmh_m004_r8_delete_private' AND t.tgenabled='O' AND NOT t.tgisinternal)<>3
 THEN RAISE EXCEPTION 'M004 R8 trigger install mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
     CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name)
     WHERE n.nspname='mmh_m004_r8_delete_private' AND
       (NOT p.prosecdef OR has_function_privilege(r.role_name,p.oid,'EXECUTE')))
 THEN RAISE EXCEPTION 'M004 R8 function ACL mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name)
     WHERE has_schema_privilege(r.role_name,'mmh_m004_r8_delete_private','USAGE')
        OR has_table_privilege(r.role_name,'mmh_m004_r8_delete_private.node_usage','SELECT,INSERT,UPDATE,DELETE'))
 THEN RAISE EXCEPTION 'M004 R8 registry ACL mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('public.m004_r8_delete_eligible(bigint,jsonb)') AND NOT p.prosecdef)
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name)
    WHERE has_function_privilege(r.role_name,'public.m004_r8_delete_eligible(bigint,jsonb)','EXECUTE'))
 THEN RAISE EXCEPTION 'M004 R8 eligibility RPC not closed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid='mmh_m004_r8_delete_private.node_usage'::regclass
    AND p.polname='m004_r8_usage_read_owner' AND p.polcmd='r')
 THEN RAISE EXCEPTION 'M004 R8 eligibility policy missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='mmh_m004_r8_delete_private' AND c.relname='node_usage' AND c.relrowsecurity)
 THEN RAISE EXCEPTION 'M004 R8 registry RLS mismatch'; END IF;
END $assert$;
ROLLBACK;
-- No COMMIT. Follow-up: independent isolated synthetic write tests, real
-- concurrent insert/delete tests, account cascade, privileges, legacy behavior,
-- then separately approved staging activation and APP integration.
