-- R9 staging-only integrated reference protection and RPC rollback rehearsal.
-- Based on the previously validated reader role and guard-patch sources.
-- __APPROVED_STAGING_MEMBER_UUIDS__ is an intentionally invalid placeholder.
-- An authorized operator must substitute exactly two quoted UUIDs from the
-- existing staging config/entry allowlist, verify they match both policies,
-- and verify the environment identity before executing. Never run on production.
-- No test identity, credential, session token or real data in this repository.
-- No actual member DML, new sessions or API request. All DDL is rolled back.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $baseline$
BEGIN
 IF current_user<>'postgres' OR to_regnamespace('mmh_m004_r9_private') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_m004_r9_reference_reader')
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r3_security.session_access_ok()'))) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR md5(pg_get_functiondef(to_regprocedure('public.m004_config_guard()'))) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587'
 OR md5(pg_get_functiondef(to_regprocedure('public.m004_native_entry_guard()'))) IS DISTINCT FROM '5e93c2b16a57edb74d06c52e030a51e5'
 OR md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR (SELECT count(*) FROM pg_class WHERE oid IN ('public.personal_configuration'::regclass,'public.transactions'::regclass,'public.budgets'::regclass) AND relrowsecurity)<>3
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND NOT(roles=ARRAY['authenticated']::name[]))
 THEN RAISE EXCEPTION 'R9 reader baseline mismatch'; END IF;
END $baseline$;
CREATE ROLE mmh_m004_r9_reference_reader NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT mmh_m004_r9_reference_reader TO postgres WITH INHERIT FALSE, SET TRUE;
CREATE SCHEMA mmh_m004_r9_private;
REVOKE ALL ON SCHEMA mmh_m004_r9_private FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE,CREATE ON SCHEMA mmh_m004_r9_private TO mmh_m004_r9_reference_reader;
GRANT USAGE ON SCHEMA public TO mmh_m004_r9_reference_reader;

-- Narrow bridge reuses the existing session validation, without giving the
-- reader role Auth schema usage or direct auth.users/sessions/factors access.
CREATE FUNCTION mmh_m004_r9_private.request_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $owner$
 SELECT CASE WHEN mmh_m004_r3_security.session_access_ok() IS TRUE AND auth.uid() = ANY (ARRAY[__APPROVED_STAGING_MEMBER_UUIDS__]::uuid[]) THEN auth.uid() ELSE NULL::uuid END
$owner$;
REVOKE ALL ON FUNCTION mmh_m004_r9_private.request_owner() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION mmh_m004_r9_private.request_owner() TO mmh_m004_r9_reference_reader;

-- Only six columns; no general table SELECT or write privileges.
GRANT SELECT(user_id,subcategories_m004) ON public.personal_configuration TO mmh_m004_r9_reference_reader;
GRANT SELECT(user_id,m004_entry) ON public.transactions TO mmh_m004_r9_reference_reader;
GRANT SELECT(user_id,m004_child_budget) ON public.budgets TO mmh_m004_r9_reference_reader;
CREATE POLICY m004_r9_reference_reader ON public.personal_configuration FOR SELECT TO mmh_m004_r9_reference_reader USING (user_id=(SELECT mmh_m004_r9_private.request_owner()));
CREATE POLICY m004_r9_reference_reader ON public.transactions FOR SELECT TO mmh_m004_r9_reference_reader USING (user_id=(SELECT mmh_m004_r9_private.request_owner()));
CREATE POLICY m004_r9_reference_reader ON public.budgets FOR SELECT TO mmh_m004_r9_reference_reader USING (user_id=(SELECT mmh_m004_r9_private.request_owner()));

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
   IF removed<>1 OR NEW.user_id IS DISTINCT FROM OLD.user_id OR mmh_m004_r9_private.request_owner() IS DISTINCT FROM NEW.user_id
    OR current_setting('transaction_isolation')<>'read committed'
   THEN RAISE EXCEPTION 'M004 R9 deletion scope refused' USING ERRCODE='42501'; END IF;
   IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(oldroot#>'{tree,nodes}') j(x) WHERE x->>'parent'=nid)
   THEN RAISE EXCEPTION 'M004 R9 remove children first' USING ERRCODE='23514'; END IF;
   -- Require the ONLY config change to be removal of this one existing leaf
   -- plus the global revision bump already enforced by the original guard.
   IF NEW.config IS DISTINCT FROM OLD.config OR
    OLD.subcategories_m004->'links' IS DISTINCT FROM '[]'::jsonb OR
    NEW.subcategories_m004->'links' IS DISTINCT FROM '[]'::jsonb OR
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
CREATE FUNCTION mmh_m004_r9_private.delete_eligible(p_revision bigint,p_root_ids jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $elig$
DECLARE uid uuid; nested jsonb; part jsonb; eligible jsonb;
BEGIN
 uid:=mmh_m004_r9_private.request_owner();
 IF uid IS NULL
 THEN RAISE EXCEPTION 'M004 R9 owner/session required' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
 OR (pg_catalog.jsonb_typeof(p_root_ids)='object' AND p_root_ids ?& ARRAY['type','transaction','category']
 AND (p_root_ids-ARRAY['type','transaction','category'])='{}'::jsonb) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'M004 R9 invalid eligibility request' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_each(p_root_ids) j(k,val)
  WHERE pg_catalog.jsonb_typeof(val)<>'string' OR length(val#>>'{}') NOT BETWEEN 1 AND 180
  OR btrim(val#>>'{}') IS DISTINCT FROM val#>>'{}')
 THEN RAISE EXCEPTION 'M004 R9 invalid root' USING ERRCODE='22023'; END IF;
 SELECT pc.subcategories_m004 INTO nested FROM public.personal_configuration pc WHERE pc.user_id=uid;
 IF NOT FOUND OR nested IS NULL OR nested->>'owner' IS DISTINCT FROM uid::text
 OR nested->'revision' IS DISTINCT FROM pg_catalog.to_jsonb(p_revision)
 OR nested->'links' IS DISTINCT FROM '[]'::jsonb
 THEN RETURN pg_catalog.jsonb_build_object('status','configuration-changed'); END IF;
 SELECT x INTO part FROM pg_catalog.jsonb_array_elements(nested->'roots') j(x) WHERE x->'ids'=p_root_ids;
 IF NOT FOUND THEN RETURN pg_catalog.jsonb_build_object('status','configuration-changed'); END IF;
 IF pg_catalog.jsonb_typeof(part#>'{tree,nodes}') IS DISTINCT FROM 'array'
 OR pg_catalog.jsonb_array_length(part#>'{tree,nodes}')>2000
 THEN RETURN pg_catalog.jsonb_build_object('status','unavailable'); END IF;
 SELECT coalesce(pg_catalog.jsonb_agg(n->>'id' ORDER BY n->>'id'),'[]'::jsonb) INTO eligible
 FROM pg_catalog.jsonb_array_elements(part#>'{tree,nodes}') j(n)
 WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.jsonb_array_elements(part#>'{tree,nodes}') c(x)
  WHERE x->>'parent'=n->>'id')
 AND NOT EXISTS(SELECT 1 FROM public.transactions t WHERE t.user_id=uid AND t.m004_entry->'ids'=p_root_ids
  AND t.m004_entry->'path' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id',n->>'id')))
 AND NOT EXISTS(SELECT 1 FROM public.budgets b
  CROSS JOIN LATERAL pg_catalog.jsonb_object_keys(b.m004_child_budget->'allocations') j(k)
  WHERE b.user_id=uid AND j.k::jsonb=pg_catalog.jsonb_build_array(p_root_ids->>'type',p_root_ids->>'transaction',p_root_ids->>'category',n->>'id'));
 RETURN pg_catalog.jsonb_build_object('status','ready','owner',uid::text,'revision',p_revision,'ids',p_root_ids,'eligible',eligible);
END $elig$;
REVOKE ALL ON FUNCTION mmh_m004_r9_private.current_reference_guard() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION mmh_m004_r9_private.delete_eligible(bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- Install while postgres still owns the closed function. PostgreSQL checks
-- EXECUTE privilege at trigger creation; the final trigger executes with
-- the restricted reader's privileges after ownership transfer. No grant to
-- authenticated, anon, service_role or postgres is added for this repair.
CREATE TRIGGER m004_r9_current_reference AFTER UPDATE OF subcategories_m004 ON public.personal_configuration
 FOR EACH ROW EXECUTE FUNCTION mmh_m004_r9_private.current_reference_guard();
ALTER FUNCTION mmh_m004_r9_private.current_reference_guard() OWNER TO mmh_m004_r9_reference_reader;
ALTER FUNCTION mmh_m004_r9_private.delete_eligible(bigint,jsonb) OWNER TO mmh_m004_r9_reference_reader;
REVOKE CREATE ON SCHEMA mmh_m004_r9_private FROM mmh_m004_r9_reference_reader;

DO $assert$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_m004_r9_reference_reader' AND NOT (rolcanlogin OR rolinherit OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
 THEN RAISE EXCEPTION 'R9 reader unsafe role'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) a(r) WHERE pg_has_role(a.r,'mmh_m004_r9_reference_reader','MEMBER') OR has_schema_privilege(a.r,'mmh_m004_r9_private','USAGE')
 OR has_function_privilege(a.r,'mmh_m004_r9_private.request_owner()','EXECUTE') OR has_function_privilege(a.r,'mmh_m004_r9_private.current_reference_guard()','EXECUTE') OR has_function_privilege(a.r,'mmh_m004_r9_private.delete_eligible(bigint,jsonb)','EXECUTE'))
 THEN RAISE EXCEPTION 'R9 reader exposed'; END IF;
 IF has_schema_privilege('mmh_m004_r9_reference_reader','auth','USAGE') OR has_schema_privilege('mmh_m004_r9_reference_reader','mmh_m004_r9_private','CREATE')
 OR NOT has_function_privilege('mmh_m004_r9_reference_reader','mmh_m004_r9_private.request_owner()','EXECUTE')
 THEN RAISE EXCEPTION 'R9 reader schema or identity bridge privilege mismatch'; END IF;
 IF (SELECT count(*) FROM pg_proc p WHERE p.oid IN (to_regprocedure('mmh_m004_r9_private.current_reference_guard()'),to_regprocedure('mmh_m004_r9_private.delete_eligible(bigint,jsonb)')) AND p.prosecdef AND pg_get_userbyid(p.proowner)='mmh_m004_r9_reference_reader')<>2
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_m004_r9_private.request_owner()') AND p.prosecdef AND pg_get_userbyid(p.proowner)='postgres')
 THEN RAISE EXCEPTION 'R9 function ownership mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM (VALUES ('public.personal_configuration'::regclass,'subcategories_m004'),('public.transactions'::regclass,'m004_entry'),('public.budgets'::regclass,'m004_child_budget')) t(tab,allowed)
 WHERE has_table_privilege('mmh_m004_r9_reference_reader',t.tab,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_any_column_privilege('mmh_m004_r9_reference_reader',t.tab,'INSERT,UPDATE,REFERENCES')
 OR NOT has_column_privilege('mmh_m004_r9_reference_reader',t.tab,'user_id','SELECT')
 OR NOT has_column_privilege('mmh_m004_r9_reference_reader',t.tab,t.allowed,'SELECT')
 OR EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=t.tab AND a.attnum>0 AND NOT a.attisdropped AND a.attname NOT IN ('user_id',t.allowed) AND has_column_privilege('mmh_m004_r9_reference_reader',t.tab,a.attnum,'SELECT')))
 THEN RAISE EXCEPTION 'R9 reader column scope mismatch'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND policyname='m004_r9_reference_reader' AND roles=ARRAY['mmh_m004_r9_reference_reader']::name[] AND cmd='SELECT')<>3
 THEN RAISE EXCEPTION 'R9 reader RLS scope mismatch'; END IF;
END $assert$;

-- Retain the previous no-session check before opening any wrapper permissions.
SET LOCAL ROLE mmh_m004_r9_reference_reader;
DO $closed$ BEGIN
 IF mmh_m004_r9_private.request_owner() IS NOT NULL THEN RAISE EXCEPTION 'R9 unexpected request identity'; END IF;
 BEGIN
  PERFORM mmh_m004_r9_private.delete_eligible(1,'{"type":"test","transaction":"test","category":"test"}'::jsonb);
 EXCEPTION WHEN insufficient_privilege THEN RETURN;
 END;
 RAISE EXCEPTION 'R9 missing identity was accepted';
END $closed$;
RESET ROLE;

-- Private trigger already installed before ownership transfer; historical guard may now be patched.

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



-- REST-facing invoker wrapper, private helper restricted to current session
-- and the exact staging allowlist (even if invoked directly by SQL).
-- Deliberately keep the wrapper and helper closed during this rehearsal.
CREATE FUNCTION public.m004_r9_delete_eligible(p_revision bigint,p_root_ids jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $wrapper$
 SELECT mmh_m004_r9_private.delete_eligible(p_revision,p_root_ids)
$wrapper$;
REVOKE ALL ON FUNCTION public.m004_r9_delete_eligible(bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;

DO $integrated_assert$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid='public.personal_configuration'::regclass AND t.tgname='m004_r9_current_reference' AND t.tgfoid=to_regprocedure('mmh_m004_r9_private.current_reference_guard()') AND t.tgenabled='O')
 THEN RAISE EXCEPTION 'R9 integrated trigger missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_m004_r9_private.current_reference_guard()') AND p.prosecdef AND pg_get_userbyid(p.proowner)='mmh_m004_r9_reference_reader')
 THEN RAISE EXCEPTION 'R9 final trigger function owner mismatch'; END IF;
 IF (SELECT count(*) FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.m004_config_guard()'),to_regprocedure('public.m004_native_entry_guard()'),to_regprocedure('public.m004_r9_delete_eligible(bigint,jsonb)')) AND NOT p.prosecdef)<>3
 THEN RAISE EXCEPTION 'R9 invoker function mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) a(r) WHERE has_function_privilege(a.r,'public.m004_r9_delete_eligible(bigint,jsonb)','EXECUTE') OR has_schema_privilege(a.r,'mmh_m004_r9_private','USAGE') OR has_function_privilege(a.r,'mmh_m004_r9_private.delete_eligible(bigint,jsonb)','EXECUTE') OR has_function_privilege(a.r,'mmh_m004_r9_private.current_reference_guard()','EXECUTE'))
 THEN RAISE EXCEPTION 'R9 integrated rehearsal must stay closed'; END IF;
 IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND policyname='m004_r9_reference_reader' AND (cmd<>'SELECT' OR roles<>ARRAY['mmh_m004_r9_reference_reader']::name[]))
 THEN RAISE EXCEPTION 'R9 reader policy mismatch'; END IF;
 IF md5(pg_get_functiondef(to_regprocedure('m003_budget_guard_private.m004_child_guard()'))) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef(to_regprocedure('mmh_m004_r3_security.session_access_ok()'))) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 THEN RAISE EXCEPTION 'R9 Budget/Auth baseline changed'; END IF;
END $integrated_assert$;
-- Targeted R9 authenticated invocation rehearsal. The preceding closed
-- integration was already accepted on Auth-Staging; reuse it, not new guards.
-- R01-R04 passed with eight committed reciprocal-PID receipts in 93c4f84.
-- SQL-only role/claims simulation against an existing approved TEST session.
-- This does NOT issue a JWT, login, alter Auth records, or test the REST gateway.
-- No user/session identifiers or configuration contents may leave the transaction.
-- The approved allowlist placeholder is replaced only for the staging execution.
GRANT USAGE ON SCHEMA mmh_m004_r9_private TO authenticated;
SET LOCAL ROLE mmh_m004_r9_reference_reader;
GRANT EXECUTE ON FUNCTION mmh_m004_r9_private.delete_eligible(bigint,jsonb) TO authenticated;
RESET ROLE;
GRANT EXECUTE ON FUNCTION public.m004_r9_delete_eligible(bigint,jsonb) TO authenticated;

DO $invocation_acl$
BEGIN
 IF NOT has_schema_privilege('authenticated','mmh_m004_r9_private','USAGE')
 OR has_schema_privilege('authenticated','mmh_m004_r9_private','CREATE')
 OR NOT has_function_privilege('authenticated','public.m004_r9_delete_eligible(bigint,jsonb)','EXECUTE')
 OR NOT has_function_privilege('authenticated','mmh_m004_r9_private.delete_eligible(bigint,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','mmh_m004_r9_private.request_owner()','EXECUTE')
 OR has_function_privilege('authenticated','mmh_m004_r9_private.current_reference_guard()','EXECUTE')
 OR pg_has_role('authenticated','mmh_m004_r9_reference_reader','MEMBER')
 THEN RAISE EXCEPTION 'R9 authenticated invocation ACL mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','service_role']) a(r)
 WHERE has_schema_privilege(a.r,'mmh_m004_r9_private','USAGE')
 OR has_function_privilege(a.r,'public.m004_r9_delete_eligible(bigint,jsonb)','EXECUTE')
 OR has_function_privilege(a.r,'mmh_m004_r9_private.delete_eligible(bigint,jsonb)','EXECUTE')
 OR has_function_privilege(a.r,'mmh_m004_r9_private.current_reference_guard()','EXECUTE')
 OR has_function_privilege(a.r,'mmh_m004_r9_private.request_owner()','EXECUTE'))
 THEN RAISE EXCEPTION 'R9 nonmember invocation exposed'; END IF;
END $invocation_acl$;

DO $test_invocation$
DECLARE allowed uuid[]:=ARRAY[__APPROVED_STAGING_MEMBER_UUIDS__]::uuid[];
 uid uuid; sid uuid; other_uid uuid; aal text; rev bigint; root_ids jsonb;
 claims jsonb; bad jsonb; result jsonb; direct_result jsonb; n integer:=0;
BEGIN
 -- Only already-approved test accounts; require a configured root and a
 -- nonexpired existing test session. Never create or renew a session in SQL.
 IF cardinality(allowed)<>2 OR allowed[1]=allowed[2]
 THEN RAISE EXCEPTION 'R9 invalid approved test scope'; END IF;
 SELECT u.id,s.id,CASE WHEN EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=u.id AND f.status::text='verified') THEN 'aal2' ELSE 'aal1' END,
 (pc.subcategories_m004->>'revision')::bigint,root.x->'ids'
 INTO uid,sid,aal,rev,root_ids
 FROM auth.users u JOIN auth.sessions s ON s.user_id=u.id
 JOIN public.personal_configuration pc ON pc.user_id=u.id
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(pc.subcategories_m004->'roots')='array' THEN pc.subcategories_m004->'roots' ELSE '[]'::jsonb END) root(x)
 WHERE u.id=ANY(allowed) AND u.is_anonymous IS FALSE AND u.email_confirmed_at IS NOT NULL
 AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now())
 AND (s.not_after IS NULL OR s.not_after>now())
 AND pc.subcategories_m004->>'owner'=u.id::text
 AND pc.subcategories_m004->'links'='[]'::jsonb
 ORDER BY u.id,s.id LIMIT 1;
 IF NOT FOUND OR rev NOT BETWEEN 1 AND 9007199254740991 OR root_ids IS NULL
 THEN RAISE EXCEPTION 'R9 configured test member must log in first'; END IF;
 SELECT x INTO other_uid FROM unnest(allowed) x WHERE x<>uid;
 claims:=jsonb_build_object('sub',uid::text,'session_id',sid::text,'role','authenticated','is_anonymous',false,'aal',aal);
 -- Deliberately simulated request claims, confined to this rollback transaction.
 PERFORM set_config('request.jwt.claims',claims::text,true);
 PERFORM set_config('request.jwt.claim',claims::text,true);
 PERFORM set_config('request.jwt.claim.sub',uid::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 result:=public.m004_r9_delete_eligible(rev,root_ids);
 IF result->>'status' IS DISTINCT FROM 'ready' OR result->>'owner' IS DISTINCT FROM uid::text
 OR result->'revision' IS DISTINCT FROM to_jsonb(rev) OR result->'ids' IS DISTINCT FROM root_ids
 OR jsonb_typeof(result->'eligible') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'R9 positive member invocation mismatch'; END IF;
 direct_result:=mmh_m004_r9_private.delete_eligible(rev,root_ids);
 IF direct_result IS DISTINCT FROM result THEN RAISE EXCEPTION 'R9 wrapper/direct helper mismatch'; END IF;
 result:=public.m004_r9_delete_eligible(CASE WHEN rev=1 THEN 2 ELSE rev-1 END,root_ids);
 IF result->>'status' IS DISTINCT FROM 'configuration-changed' THEN RAISE EXCEPTION 'R9 stale revision not rejected'; END IF;
 BEGIN
  PERFORM public.m004_r9_delete_eligible(rev,'{}'::jsonb);
  RAISE EXCEPTION 'R9 invalid root accepted';
 EXCEPTION WHEN invalid_parameter_value THEN
  IF SQLERRM IS DISTINCT FROM 'M004 R9 invalid eligibility request' THEN RAISE; END IF;
 END;
 EXECUTE 'RESET ROLE';
 EXECUTE 'SET LOCAL ROLE mmh_m004_r9_reference_reader';
 IF mmh_m004_r9_private.request_owner() IS DISTINCT FROM uid
 OR (SELECT count(*) FROM public.personal_configuration WHERE user_id=uid)<>1
 OR EXISTS(SELECT 1 FROM public.personal_configuration WHERE user_id IS DISTINCT FROM uid)
 OR EXISTS(SELECT 1 FROM public.transactions WHERE user_id IS DISTINCT FROM uid)
 OR EXISTS(SELECT 1 FROM public.budgets WHERE user_id IS DISTINCT FROM uid)
 THEN RAISE EXCEPTION 'R9 reader member RLS mismatch'; END IF;
 EXECUTE 'RESET ROLE';

 -- Four negative SQL role simulations: no session, wrong AAL, another test
 -- owner bound to the first test session, and anonymous identity. No JWT issued.
 FOREACH bad IN ARRAY ARRAY[claims-'session_id',jsonb_set(claims,'{aal}',to_jsonb(CASE WHEN aal='aal1' THEN 'aal2'::text ELSE 'aal1'::text END)),jsonb_set(claims,'{sub}',to_jsonb(other_uid::text)),jsonb_set(claims,'{is_anonymous}','true'::jsonb)] LOOP
  PERFORM set_config('request.jwt.claims',bad::text,true);
  PERFORM set_config('request.jwt.claim',bad::text,true);
  PERFORM set_config('request.jwt.claim.sub',bad->>'sub',true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
   PERFORM public.m004_r9_delete_eligible(rev,root_ids);
   RAISE EXCEPTION 'R9 invalid request accepted by wrapper';
  EXCEPTION WHEN insufficient_privilege THEN
   IF SQLERRM IS DISTINCT FROM 'M004 R9 owner/session required' THEN RAISE; END IF;
  END;
  BEGIN
   PERFORM mmh_m004_r9_private.delete_eligible(rev,root_ids);
   RAISE EXCEPTION 'R9 invalid request accepted by direct helper';
  EXCEPTION WHEN insufficient_privilege THEN
   IF SQLERRM IS DISTINCT FROM 'M004 R9 owner/session required' THEN RAISE; END IF;
  END;
  EXECUTE 'RESET ROLE';
  n:=n+1;
 END LOOP;
 IF n<>4 THEN RAISE EXCEPTION 'R9 negative coverage incomplete'; END IF;
 PERFORM set_config('request.jwt.claims','{}',true);
 PERFORM set_config('request.jwt.claim','{}',true);
 PERFORM set_config('request.jwt.claim.sub','',true);
END $test_invocation$;
SELECT 'R9 authenticated SQL invocation and scoped reader verified; REST not tested; rollback follows' AS result;
ROLLBACK;
