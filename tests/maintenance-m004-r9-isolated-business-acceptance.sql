-- M004 R9 isolated business acceptance candidate derived from b1ad51ebacea4078c6cea2416e9a196d3cb9e1fe.
-- Single transaction, synthetic rows and synthetic request identity only.
-- No real member DML, Auth changes, grants, production or concurrent sessions.
-- Execute only after separate approval. Tests throw on any mismatch.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
SET LOCAL transaction_isolation='read committed';
DO $baseline$ BEGIN
 IF current_user<>'postgres' OR to_regnamespace('mmh_m004_r9_business_test') IS NOT NULL THEN RAISE EXCEPTION 'R9 isolated test precondition'; END IF;
END $baseline$;
CREATE SCHEMA mmh_m004_r9_business_test;
REVOKE ALL ON SCHEMA mmh_m004_r9_business_test FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE mmh_m004_r9_business_test.personal_configuration(user_id uuid PRIMARY KEY,config jsonb NOT NULL,subcategories_m004 jsonb,updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE mmh_m004_r9_business_test.transactions(id bigint PRIMARY KEY,user_id uuid NOT NULL,type text NOT NULL,category text NOT NULL,m004_entry jsonb,note text);
CREATE TABLE mmh_m004_r9_business_test.budgets(id bigint PRIMARY KEY,user_id uuid NOT NULL,m004_child_budget jsonb);
ALTER TABLE mmh_m004_r9_business_test.personal_configuration ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_m004_r9_business_test.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_m004_r9_business_test.budgets ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION mmh_m004_r9_business_test.test_uid() RETURNS uuid LANGUAGE sql STABLE SET search_path='' AS $$ SELECT nullif(current_setting('mmh_r9.owner',true),'')::uuid $$;
CREATE FUNCTION mmh_m004_r9_business_test.test_jwt() RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$ SELECT jsonb_build_object('role',current_setting('mmh_r9.role',true)) $$;
CREATE FUNCTION mmh_m004_r9_business_test.test_session() RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$ SELECT current_setting('mmh_r9.session',true) IS NOT DISTINCT FROM 'valid' $$;
DO $clone$
DECLARE d text; a text:='IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(root#>''{tree,nodes}'') j(x)
     WHERE x->''id''=oldnode->''id'' AND x->''parent''=oldnode->''parent'')
    THEN RAISE EXCEPTION ''M004 historical node removed or moved'' USING ERRCODE=''23514''; END IF;'; b text:='IF EXISTS(SELECT 1 FROM jsonb_array_elements(root#>''{tree,nodes}'') j(x)
     WHERE x->''id''=oldnode->''id'' AND x->''parent'' IS DISTINCT FROM oldnode->''parent'')
    THEN RAISE EXCEPTION ''M004 historical node moved'' USING ERRCODE=''23514''; END IF;';
BEGIN
 d:=pg_get_functiondef(to_regprocedure('public.m004_config_guard()'));
 IF md5(d) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587' OR (length(d)-length(replace(d,a,'')))<>length(a) THEN RAISE EXCEPTION 'R9 test baseline changed'; END IF;
 d:=replace(d,a,b);
 d:=replace(d,'public.m004_config_guard()', 'mmh_m004_r9_business_test.m004_config_guard()');
 d:=replace(d,'public.personal_configuration','mmh_m004_r9_business_test.personal_configuration');
 d:=replace(d,'auth.uid()','mmh_m004_r9_business_test.test_uid()');
 d:=replace(d,'auth.jwt()','mmh_m004_r9_business_test.test_jwt()');
 d:=replace(d,'mmh_m004_r3_security.session_access_ok()','mmh_m004_r9_business_test.test_session()');
 EXECUTE d;
END $clone$;
DO $clone$
DECLARE d text; a text:='IF TG_OP=''UPDATE'' THEN
  IF NEW.m004_entry IS DISTINCT FROM OLD.m004_entry OR
    (OLD.m004_entry IS NOT NULL AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id))
  THEN RAISE EXCEPTION ''M004 historical entry immutable'' USING ERRCODE=''23514''; END IF;
  RETURN NEW;
 END IF;'; b text:='IF TG_OP=''UPDATE'' THEN
  IF OLD.m004_entry IS NULL THEN
   IF NEW.m004_entry IS NOT NULL THEN RAISE EXCEPTION ''M004 legacy association requires separate review'' USING ERRCODE=''23514''; END IF;
   RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id
   OR NEW.type IS DISTINCT FROM OLD.type OR NEW.category IS DISTINCT FROM OLD.category
   OR NEW.m004_entry IS NULL OR NEW.m004_entry->''operationId'' IS DISTINCT FROM OLD.m004_entry->''operationId''
   OR NEW.m004_entry->''ids'' IS DISTINCT FROM OLD.m004_entry->''ids''
   OR NEW.m004_entry->''canonical'' IS DISTINCT FROM OLD.m004_entry->''canonical''
   OR NEW.m004_entry->''owner'' IS DISTINCT FROM OLD.m004_entry->''owner''
  THEN RAISE EXCEPTION ''M004 R9 historical identity immutable'' USING ERRCODE=''23514''; END IF;
  IF NEW.m004_entry IS NOT DISTINCT FROM OLD.m004_entry THEN RETURN NEW; END IF;
  IF (NEW.m004_entry-''revision''-''path'') IS DISTINCT FROM (OLD.m004_entry-''revision''-''path'')
   OR NEW.m004_entry->''path'' IS NOT DISTINCT FROM OLD.m004_entry->''path''
  THEN RAISE EXCEPTION ''M004 R9 explicit path edit required'' USING ERRCODE=''23514''; END IF;
  -- Fall through to existing validated path, owner, conditional MFA and FOR SHARE checks.
 END IF;';
BEGIN
 d:=pg_get_functiondef(to_regprocedure('public.m004_native_entry_guard()'));
 IF md5(d) IS DISTINCT FROM '5e93c2b16a57edb74d06c52e030a51e5' OR (length(d)-length(replace(d,a,'')))<>length(a) THEN RAISE EXCEPTION 'R9 test baseline changed'; END IF;
 d:=replace(d,a,b);
 d:=replace(d,'public.m004_native_entry_guard()', 'mmh_m004_r9_business_test.m004_native_entry_guard()');
 d:=replace(d,'public.personal_configuration','mmh_m004_r9_business_test.personal_configuration');
 d:=replace(d,'auth.uid()','mmh_m004_r9_business_test.test_uid()');
 d:=replace(d,'auth.jwt()','mmh_m004_r9_business_test.test_jwt()');
 d:=replace(d,'mmh_m004_r3_security.session_access_ok()','mmh_m004_r9_business_test.test_session()');
 EXECUTE d;
END $clone$;
CREATE FUNCTION mmh_m004_r9_business_test.current_reference_guard()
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
   IF removed<>1 OR NEW.user_id IS DISTINCT FROM OLD.user_id OR mmh_m004_r9_business_test.test_uid() IS DISTINCT FROM NEW.user_id
    OR mmh_m004_r9_business_test.test_jwt()->>'role' IS DISTINCT FROM 'authenticated' OR mmh_m004_r9_business_test.test_session() IS DISTINCT FROM true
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
   IF EXISTS(SELECT 1 FROM mmh_m004_r9_business_test.transactions t WHERE t.user_id=NEW.user_id
    AND t.m004_entry->'ids'=rid
    AND t.m004_entry->'path' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id',nid)))
   THEN RAISE EXCEPTION 'M004 R9 transaction reference' USING ERRCODE='23514'; END IF;
   -- Existing child budget allocations across every month also block deletion.
   -- Invalid budget metadata fails closed through jsonb parsing.
   IF EXISTS(SELECT 1 FROM mmh_m004_r9_business_test.budgets b
    CROSS JOIN LATERAL pg_catalog.jsonb_object_keys(b.m004_child_budget->'allocations') j(k)
    WHERE b.user_id=NEW.user_id AND j.k::jsonb=pg_catalog.jsonb_build_array(rid->>'type',rid->>'transaction',rid->>'category',nid))
   THEN RAISE EXCEPTION 'M004 R9 budget reference' USING ERRCODE='23514'; END IF;
  END LOOP;
 END LOOP;
 RETURN NEW;
END $guard$;
CREATE FUNCTION mmh_m004_r9_business_test.m004_r9_delete_eligible(p_revision bigint,p_root_ids jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $elig$
DECLARE uid uuid; nested jsonb; part jsonb; eligible jsonb;
BEGIN
 uid:=mmh_m004_r9_business_test.test_uid();
 IF uid IS NULL OR mmh_m004_r9_business_test.test_jwt()->>'role' IS DISTINCT FROM 'authenticated'
 OR mmh_m004_r9_business_test.test_session() IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'M004 R9 owner/session required' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
 OR (pg_catalog.jsonb_typeof(p_root_ids)='object' AND p_root_ids ?& ARRAY['type','transaction','category']
 AND (p_root_ids-ARRAY['type','transaction','category'])='{}'::jsonb) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'M004 R9 invalid eligibility request' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.jsonb_each(p_root_ids) j(k,val)
  WHERE pg_catalog.jsonb_typeof(val)<>'string' OR length(val#>>'{}') NOT BETWEEN 1 AND 180
  OR btrim(val#>>'{}') IS DISTINCT FROM val#>>'{}')
 THEN RAISE EXCEPTION 'M004 R9 invalid root' USING ERRCODE='22023'; END IF;
 SELECT pc.subcategories_m004 INTO nested FROM mmh_m004_r9_business_test.personal_configuration pc WHERE pc.user_id=uid;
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
 AND NOT EXISTS(SELECT 1 FROM mmh_m004_r9_business_test.transactions t WHERE t.user_id=uid AND t.m004_entry->'ids'=p_root_ids
  AND t.m004_entry->'path' @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id',n->>'id')))
 AND NOT EXISTS(SELECT 1 FROM mmh_m004_r9_business_test.budgets b
  CROSS JOIN LATERAL pg_catalog.jsonb_object_keys(b.m004_child_budget->'allocations') j(k)
  WHERE b.user_id=uid AND j.k::jsonb=pg_catalog.jsonb_build_array(p_root_ids->>'type',p_root_ids->>'transaction',p_root_ids->>'category',n->>'id'));
 RETURN pg_catalog.jsonb_build_object('status','ready','owner',uid::text,'revision',p_revision,'ids',p_root_ids,'eligible',eligible);
END $elig$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_m004_r9_business_test FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER config_guard BEFORE INSERT OR UPDATE OR DELETE ON mmh_m004_r9_business_test.personal_configuration FOR EACH ROW EXECUTE FUNCTION mmh_m004_r9_business_test.m004_config_guard();
CREATE TRIGGER current_reference AFTER UPDATE OF subcategories_m004 ON mmh_m004_r9_business_test.personal_configuration FOR EACH ROW EXECUTE FUNCTION mmh_m004_r9_business_test.current_reference_guard();
CREATE TRIGGER entry_guard BEFORE INSERT OR UPDATE ON mmh_m004_r9_business_test.transactions FOR EACH ROW EXECUTE FUNCTION mmh_m004_r9_business_test.m004_native_entry_guard();

CREATE FUNCTION mmh_m004_r9_business_test.check_ok(condition boolean, label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF condition IS DISTINCT FROM true THEN RAISE EXCEPTION 'R9 FAIL: %',label; END IF; RAISE NOTICE 'R9 PASS: %',label; END $$;
CREATE FUNCTION mmh_m004_r9_business_test.expect_fail(cmd text, code text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN EXECUTE cmd; EXCEPTION WHEN OTHERS THEN
 IF SQLSTATE=code THEN RAISE NOTICE 'R9 PASS: %',label; RETURN; END IF; RAISE; END;
 RAISE EXCEPTION 'R9 FAIL (unexpected success): %',label;
END $$;
CREATE FUNCTION mmh_m004_r9_business_test.seed(u uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE g jsonb; nodes jsonb; ids jsonb:='{"type":"t","transaction":"q","category":"c"}';
BEGIN
 PERFORM set_config('mmh_r9.owner',u::text,true);
 g:=jsonb_build_object('txHierarchyV11',jsonb_build_object('version',1,'ownerId',u::text,
 'types','[{"id":"t","ledgerType":"Expense","archived":false}]'::jsonb,
 'transactions','[{"id":"q","parentId":"t","kindId":"Expense|Expense","archived":false}]'::jsonb,
 'categories','[{"id":"c","parentId":"q","ledgerGroup":"Expense","label":"Dining","archived":false}]'::jsonb));
 SELECT jsonb_agg(jsonb_build_object('owner',u::text,'id',n,'parent',CASE WHEN n='child' THEN 'parent' ELSE NULL END,
 'root','{"type":"Expense","transaction":"Nested","category":"Root"}'::jsonb,'name',n,'archived',n='archived','order',ord-1) ORDER BY ord)
 INTO nodes FROM unnest(ARRAY['unused','used','parent','child','budget','editA','editB','archived','other']) WITH ORDINALITY x(n,ord);
 INSERT INTO mmh_m004_r9_business_test.personal_configuration(user_id,config,subcategories_m004) VALUES(u,g,
 jsonb_build_object('version',1,'owner',u::text,'revision',1,'links','[]'::jsonb,'roots',jsonb_build_array(jsonb_build_object('ids',ids,'tree',jsonb_build_object('owner',u::text,'nodes',nodes)))));
END $$;
CREATE FUNCTION mmh_m004_r9_business_test.remove_node(u uuid,n text) RETURNS void LANGUAGE sql AS $$
 UPDATE mmh_m004_r9_business_test.personal_configuration p SET updated_at=p.updated_at+interval '1 second',subcategories_m004=jsonb_set(
 jsonb_set(p.subcategories_m004,'{roots,0,tree,nodes}',(SELECT coalesce(jsonb_agg(x ORDER BY ord),'[]'::jsonb) FROM jsonb_array_elements(p.subcategories_m004#>'{roots,0,tree,nodes}') WITH ORDINALITY j(x,ord) WHERE x->>'id'<>n)),
 '{revision}',to_jsonb((p.subcategories_m004->>'revision')::bigint+1)) WHERE p.user_id=u;
$$;
CREATE FUNCTION mmh_m004_r9_business_test.entry(u uuid, n text, op uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('version',1,'owner',u::text,'operationId',op::text,'revision',p.subcategories_m004->'revision',
 'ids','{"type":"t","transaction":"q","category":"c"}'::jsonb,'canonical','{"type":"Expense","group":"Expense","category":"Dining"}'::jsonb,
 'path',jsonb_build_array(jsonb_build_object('id',n,'name',n))) FROM mmh_m004_r9_business_test.personal_configuration p WHERE p.user_id=u;
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_m004_r9_business_test FROM PUBLIC,anon,authenticated,service_role;
DO $tests$
DECLARE a uuid:='00000000-0000-4000-8000-0000000000a1'; b uuid:='00000000-0000-4000-8000-0000000000b2';
 op uuid:='00000000-0000-4000-8000-0000000000f1'; op2 uuid:='00000000-0000-4000-8000-0000000000f2';
 ids jsonb:='{"type":"t","transaction":"q","category":"c"}'; olde jsonb; newe jsonb; hint jsonb; rev bigint; count_changed integer;
BEGIN
 PERFORM set_config('mmh_r9.role','authenticated',true);
 PERFORM set_config('mmh_r9.session','valid',true);
 PERFORM mmh_m004_r9_business_test.seed(a);
 PERFORM mmh_m004_r9_business_test.seed(b);
 INSERT INTO mmh_m004_r9_business_test.transactions VALUES(2,b,'Expense','Dining',mmh_m004_r9_business_test.entry(b,'other',op2),NULL);
 PERFORM set_config('mmh_r9.owner',a::text,true);
 INSERT INTO mmh_m004_r9_business_test.transactions VALUES(1,a,'Expense','Dining',mmh_m004_r9_business_test.entry(a,'used',op),NULL);
 INSERT INTO mmh_m004_r9_business_test.budgets VALUES(1,a,jsonb_build_object('allocations',jsonb_build_object('["t", "q", "c", "budget"]',100)));
 hint:=mmh_m004_r9_business_test.m004_r9_delete_eligible(1,ids);
 PERFORM mmh_m004_r9_business_test.check_ok(hint->>'status'='ready' AND hint->>'owner'=a::text AND hint->'eligible' ? 'unused' AND NOT(hint->'eligible' ?| ARRAY['used','budget','parent']),'D01 eligibility hides references and parent');
 PERFORM mmh_m004_r9_business_test.remove_node(a,'unused');
 PERFORM mmh_m004_r9_business_test.check_ok(NOT EXISTS(SELECT 1 FROM mmh_m004_r9_business_test.personal_configuration p CROSS JOIN LATERAL jsonb_array_elements(p.subcategories_m004#>'{roots,0,tree,nodes}') j(x) WHERE p.user_id=a AND x->>'id'='unused'),'D02 never-used deletion');
 PERFORM mmh_m004_r9_business_test.expect_fail(format('INSERT INTO mmh_m004_r9_business_test.transactions VALUES(3,%L,''Expense'',''Dining'',mmh_m004_r9_business_test.entry(%L,''unused'',%L),NULL)',a,a,op),'23514','D03 deleted path cannot be used');
 PERFORM mmh_m004_r9_business_test.expect_fail(format('SELECT mmh_m004_r9_business_test.remove_node(%L,''used'')',a),'23514','D04 existing transaction blocks delete');
 DELETE FROM mmh_m004_r9_business_test.transactions WHERE id=1;
 PERFORM mmh_m004_r9_business_test.remove_node(a,'used');
 PERFORM mmh_m004_r9_business_test.check_ok(NOT EXISTS(SELECT 1 FROM mmh_m004_r9_business_test.personal_configuration p CROSS JOIN LATERAL jsonb_array_elements(p.subcategories_m004#>'{roots,0,tree,nodes}') j(x) WHERE p.user_id=a AND x->>'id'='used'),'D05 deleted transaction releases leaf');
 PERFORM mmh_m004_r9_business_test.expect_fail(format('SELECT mmh_m004_r9_business_test.remove_node(%L,''parent'')',a),'23514','D06 child blocks parent removal');
 PERFORM mmh_m004_r9_business_test.expect_fail(format('SELECT mmh_m004_r9_business_test.remove_node(%L,''budget'')',a),'23514','D07 existing budget blocks delete');
 DELETE FROM mmh_m004_r9_business_test.budgets WHERE id=1;
 PERFORM mmh_m004_r9_business_test.remove_node(a,'budget');
 PERFORM mmh_m004_r9_business_test.check_ok(NOT EXISTS(SELECT 1 FROM mmh_m004_r9_business_test.personal_configuration p CROSS JOIN LATERAL jsonb_array_elements(p.subcategories_m004#>'{roots,0,tree,nodes}') j(x) WHERE p.user_id=a AND x->>'id'='budget'),'D08 removed budget releases leaf');
 PERFORM mmh_m004_r9_business_test.remove_node(a,'other');
 PERFORM mmh_m004_r9_business_test.check_ok(EXISTS(SELECT 1 FROM mmh_m004_r9_business_test.transactions WHERE id=2 AND user_id=b),'D09 other owner reference unaffected');
 PERFORM mmh_m004_r9_business_test.expect_fail(format('SELECT mmh_m004_r9_business_test.remove_node(%L,''unused'')',b),'42501','D10 foreign owner refused');
 PERFORM set_config('mmh_r9.session','invalid',true);
 PERFORM mmh_m004_r9_business_test.expect_fail(format('SELECT mmh_m004_r9_business_test.remove_node(%L,''child'')',a),'42501','D11 invalid simulated session refused');
 PERFORM mmh_m004_r9_business_test.expect_fail(format('SELECT mmh_m004_r9_business_test.m004_r9_delete_eligible(1,%L::jsonb)',ids),'42501','D12 invalid simulated eligibility session');
 PERFORM set_config('mmh_r9.session','valid',true);
 PERFORM mmh_m004_r9_business_test.check_ok(mmh_m004_r9_business_test.m004_r9_delete_eligible(1,ids)->>'status'='configuration-changed','D13 stale eligibility revision');
 INSERT INTO mmh_m004_r9_business_test.transactions VALUES(4,a,'Expense','Dining',mmh_m004_r9_business_test.entry(a,'editA',op),NULL);
 SELECT m004_entry INTO olde FROM mmh_m004_r9_business_test.transactions WHERE id=4;
 newe:=mmh_m004_r9_business_test.entry(a,'editB',op);
 UPDATE mmh_m004_r9_business_test.transactions SET m004_entry=newe WHERE id=4 AND user_id=a AND m004_entry=olde;
 GET DIAGNOSTICS count_changed=ROW_COUNT;
 PERFORM mmh_m004_r9_business_test.check_ok(count_changed=1 AND (SELECT m004_entry=newe FROM mmh_m004_r9_business_test.transactions WHERE id=4),'E01 same-root CAS edit and readback');
 PERFORM mmh_m004_r9_business_test.check_ok((SELECT m004_entry->>'operationId'=op::text AND m004_entry->'canonical'=olde->'canonical' AND m004_entry->'ids'=olde->'ids' FROM mmh_m004_r9_business_test.transactions WHERE id=4),'E02 identity preserved');
 UPDATE mmh_m004_r9_business_test.transactions SET note='ordinary edit' WHERE id=4;
 PERFORM mmh_m004_r9_business_test.check_ok((SELECT m004_entry=newe AND note='ordinary edit' FROM mmh_m004_r9_business_test.transactions WHERE id=4),'E03 ordinary edit preserves path');
 UPDATE mmh_m004_r9_business_test.transactions SET m004_entry=olde WHERE id=4 AND user_id=a AND m004_entry=olde;
 GET DIAGNOSTICS count_changed=ROW_COUNT;
 PERFORM mmh_m004_r9_business_test.check_ok(count_changed=0,'E04 stale old-entry CAS cannot overwrite');
 PERFORM mmh_m004_r9_business_test.expect_fail(format('UPDATE mmh_m004_r9_business_test.transactions SET m004_entry=mmh_m004_r9_business_test.entry(%L,''archived'',%L) WHERE id=4',a,op),'23514','E05 archived destination refused');
 PERFORM mmh_m004_r9_business_test.expect_fail(format('UPDATE mmh_m004_r9_business_test.transactions SET m004_entry=jsonb_set(%L::jsonb,''{revision}'',''1'') WHERE id=4',olde),'23514','E06 stale destination revision refused');
 PERFORM mmh_m004_r9_business_test.expect_fail(format('UPDATE mmh_m004_r9_business_test.transactions SET m004_entry=jsonb_set(%L::jsonb,''{operationId}'',to_jsonb(%L::text)) WHERE id=4',olde,op2),'23514','E07 operation ID replacement refused');
 PERFORM mmh_m004_r9_business_test.expect_fail('UPDATE mmh_m004_r9_business_test.transactions SET category=''Other'' WHERE id=4','23514','E08 canonical category change refused');
 INSERT INTO mmh_m004_r9_business_test.transactions VALUES(5,a,'Expense','Dining',NULL,NULL);
 PERFORM mmh_m004_r9_business_test.expect_fail(format('UPDATE mmh_m004_r9_business_test.transactions SET m004_entry=%L::jsonb WHERE id=5',newe),'23514','E09 legacy conversion refused');
 PERFORM mmh_m004_r9_business_test.remove_node(a,'editA');
 PERFORM mmh_m004_r9_business_test.expect_fail(format('SELECT mmh_m004_r9_business_test.remove_node(%L,''editB'')',a),'23514','E10 current destination blocks removal, previous path released');
 PERFORM mmh_m004_r9_business_test.check_ok((SELECT m004_entry=newe FROM mmh_m004_r9_business_test.transactions WHERE id=4),'E11 failed actions leave confirmed path intact');
END $tests$;
SELECT '24 synthetic business assertions passed; rollback follows' AS result;
ROLLBACK;
-- Limits: synthetic session substitute; no real RLS roles, actual Budget guard
-- write, REST CAS, browser, performance or real two-session lock verification.
