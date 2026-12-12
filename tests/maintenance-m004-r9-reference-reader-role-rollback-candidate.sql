-- M004 R9: least-privilege reader role rehearsal; approval required.
-- Derived from b1ad51e, which passed the structural rollback exercise.
-- No live trigger, no changes to existing guard functions, no callable public RPC.
-- No business DML, no actual member session, no Auth schema grant.
-- Entire candidate is rolled back. Role-scoped policies are temporary.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $baseline$
BEGIN
 IF current_user<>'postgres' OR to_regnamespace('mmh_m004_r9_role_rehearsal') IS NOT NULL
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
CREATE SCHEMA mmh_m004_r9_role_rehearsal;
REVOKE ALL ON SCHEMA mmh_m004_r9_role_rehearsal FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE,CREATE ON SCHEMA mmh_m004_r9_role_rehearsal TO mmh_m004_r9_reference_reader;
GRANT USAGE ON SCHEMA public TO mmh_m004_r9_reference_reader;

-- Narrow bridge reuses the existing session validation, without giving the
-- reader role Auth schema usage or direct auth.users/sessions/factors access.
CREATE FUNCTION mmh_m004_r9_role_rehearsal.request_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $owner$
 SELECT CASE WHEN mmh_m004_r3_security.session_access_ok() IS TRUE THEN auth.uid() ELSE NULL::uuid END
$owner$;
REVOKE ALL ON FUNCTION mmh_m004_r9_role_rehearsal.request_owner() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION mmh_m004_r9_role_rehearsal.request_owner() TO mmh_m004_r9_reference_reader;

-- Only six columns; no general table SELECT or write privileges.
GRANT SELECT(user_id,subcategories_m004) ON public.personal_configuration TO mmh_m004_r9_reference_reader;
GRANT SELECT(user_id,m004_entry) ON public.transactions TO mmh_m004_r9_reference_reader;
GRANT SELECT(user_id,m004_child_budget) ON public.budgets TO mmh_m004_r9_reference_reader;
CREATE POLICY m004_r9_rehearsal_reader ON public.personal_configuration FOR SELECT TO mmh_m004_r9_reference_reader USING (user_id=(SELECT mmh_m004_r9_role_rehearsal.request_owner()));
CREATE POLICY m004_r9_rehearsal_reader ON public.transactions FOR SELECT TO mmh_m004_r9_reference_reader USING (user_id=(SELECT mmh_m004_r9_role_rehearsal.request_owner()));
CREATE POLICY m004_r9_rehearsal_reader ON public.budgets FOR SELECT TO mmh_m004_r9_reference_reader USING (user_id=(SELECT mmh_m004_r9_role_rehearsal.request_owner()));

CREATE FUNCTION mmh_m004_r9_role_rehearsal.current_reference_guard()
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
   IF removed<>1 OR NEW.user_id IS DISTINCT FROM OLD.user_id OR mmh_m004_r9_role_rehearsal.request_owner() IS DISTINCT FROM NEW.user_id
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
CREATE FUNCTION mmh_m004_r9_role_rehearsal.delete_eligible(p_revision bigint,p_root_ids jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $elig$
DECLARE uid uuid; nested jsonb; part jsonb; eligible jsonb;
BEGIN
 uid:=mmh_m004_r9_role_rehearsal.request_owner();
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
REVOKE ALL ON FUNCTION mmh_m004_r9_role_rehearsal.current_reference_guard() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION mmh_m004_r9_role_rehearsal.delete_eligible(bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION mmh_m004_r9_role_rehearsal.current_reference_guard() OWNER TO mmh_m004_r9_reference_reader;
ALTER FUNCTION mmh_m004_r9_role_rehearsal.delete_eligible(bigint,jsonb) OWNER TO mmh_m004_r9_reference_reader;
REVOKE CREATE ON SCHEMA mmh_m004_r9_role_rehearsal FROM mmh_m004_r9_reference_reader;

DO $assert$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_m004_r9_reference_reader' AND NOT (rolcanlogin OR rolinherit OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
 THEN RAISE EXCEPTION 'R9 reader unsafe role'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) a(r) WHERE pg_has_role(a.r,'mmh_m004_r9_reference_reader','MEMBER') OR has_schema_privilege(a.r,'mmh_m004_r9_role_rehearsal','USAGE')
 OR has_function_privilege(a.r,'mmh_m004_r9_role_rehearsal.request_owner()','EXECUTE') OR has_function_privilege(a.r,'mmh_m004_r9_role_rehearsal.current_reference_guard()','EXECUTE') OR has_function_privilege(a.r,'mmh_m004_r9_role_rehearsal.delete_eligible(bigint,jsonb)','EXECUTE'))
 THEN RAISE EXCEPTION 'R9 reader exposed'; END IF;
 IF has_schema_privilege('mmh_m004_r9_reference_reader','auth','USAGE') OR has_schema_privilege('mmh_m004_r9_reference_reader','mmh_m004_r9_role_rehearsal','CREATE')
 OR NOT has_function_privilege('mmh_m004_r9_reference_reader','mmh_m004_r9_role_rehearsal.request_owner()','EXECUTE')
 THEN RAISE EXCEPTION 'R9 reader schema or identity bridge privilege mismatch'; END IF;
 IF (SELECT count(*) FROM pg_proc p WHERE p.oid IN (to_regprocedure('mmh_m004_r9_role_rehearsal.current_reference_guard()'),to_regprocedure('mmh_m004_r9_role_rehearsal.delete_eligible(bigint,jsonb)')) AND p.prosecdef AND pg_get_userbyid(p.proowner)='mmh_m004_r9_reference_reader')<>2
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_m004_r9_role_rehearsal.request_owner()') AND p.prosecdef AND pg_get_userbyid(p.proowner)='postgres')
 THEN RAISE EXCEPTION 'R9 function ownership mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM (VALUES ('public.personal_configuration'::regclass,'subcategories_m004'),('public.transactions'::regclass,'m004_entry'),('public.budgets'::regclass,'m004_child_budget')) t(tab,allowed)
 WHERE has_table_privilege('mmh_m004_r9_reference_reader',t.tab,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_any_column_privilege('mmh_m004_r9_reference_reader',t.tab,'INSERT,UPDATE,REFERENCES')
 OR NOT has_column_privilege('mmh_m004_r9_reference_reader',t.tab,'user_id','SELECT')
 OR NOT has_column_privilege('mmh_m004_r9_reference_reader',t.tab,t.allowed,'SELECT')
 OR EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=t.tab AND a.attnum>0 AND NOT a.attisdropped AND a.attname NOT IN ('user_id',t.allowed) AND has_column_privilege('mmh_m004_r9_reference_reader',t.tab,a.attnum,'SELECT')))
 THEN RAISE EXCEPTION 'R9 reader column scope mismatch'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('personal_configuration','transactions','budgets') AND policyname='m004_r9_rehearsal_reader' AND roles=ARRAY['mmh_m004_r9_reference_reader']::name[] AND cmd='SELECT')<>3
 THEN RAISE EXCEPTION 'R9 reader RLS scope mismatch'; END IF;
END $assert$;
-- No fake member claim or real member data. Verify missing identity fails closed.
SET LOCAL ROLE mmh_m004_r9_reference_reader;
DO $closed$ BEGIN
 IF mmh_m004_r9_role_rehearsal.request_owner() IS NOT NULL THEN RAISE EXCEPTION 'R9 unexpected request identity'; END IF;
 BEGIN
 PERFORM mmh_m004_r9_role_rehearsal.delete_eligible(1,'{"type":"test","transaction":"test","category":"test"}'::jsonb);
 EXCEPTION WHEN insufficient_privilege THEN RETURN;
 END;
 RAISE EXCEPTION 'R9 missing identity was accepted';
END $closed$;
RESET ROLE;
SELECT 'R9 role ownership, column ACL, private access, RLS and missing-session checks passed' AS result;
ROLLBACK;
-- Future activation is NOT included. Before activation enforce the existing
-- staging two-member allowlist on the eligible-read RPC, verify active member
-- identity and RLS with two distinct test members, separately approve the
-- public SECURITY INVOKER wrapper and exact private helper privileges, and
-- prove concurrent entry/config/Budget writes. No production use from this file.
