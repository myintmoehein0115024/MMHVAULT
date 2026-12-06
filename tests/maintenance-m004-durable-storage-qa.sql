-- Approved Auth-Staging isolated fixture; NOT a production migration.
DO $qa$
DECLARE a uuid:='00000000-0000-4000-8000-0000000005a1'; b uuid:='00000000-0000-4000-8000-0000000005b1';
 op uuid:='00000000-0000-4000-8000-000000005001'; op2 uuid:='00000000-0000-4000-8000-000000005002';
 stamp timestamptz:='2026-12-07T01:00:00.123456Z'; stamp2 timestamptz:='2026-12-07T01:00:00.123457Z';
 checks text[]:='{}'; passed boolean:=false; tbl text; role_name text; priv text; ret jsonb; first_ret jsonb; second_ret jsonb; id1 bigint; id2 bigint; old_graph jsonb;
 req jsonb:='{"root":"dining","ids":["a","b","c"],"amount":"10.250000"}';
 root_graph jsonb:='{"roots":{"dining":{"type":"Expense","group":"Expense","category":"Dining","archived":false}},"links":{},"accounts":["Wallet"]}';
BEGIN
 IF current_user<>'postgres' OR current_setting('server_version_num')::int/10000<>17 OR to_regnamespace('m004_durable_qa') IS NOT NULL OR to_regnamespace('m004_nested_private') IS NOT NULL OR to_regnamespace('m004_balance_qa') IS NOT NULL OR to_regnamespace('m004_atomic_qa') IS NOT NULL OR to_regnamespace('m004_numeric_qa') IS NOT NULL OR to_regnamespace('m004_nested_qa') IS NOT NULL THEN RAISE EXCEPTION 'unexpected environment or collision';END IF;
 PERFORM set_config('lock_timeout','2s',true);
 BEGIN
 CREATE SCHEMA m004_durable_qa;
REVOKE ALL ON SCHEMA m004_durable_qa FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE m004_durable_qa.owner_fixture(
 owner_id uuid PRIMARY KEY
);
CREATE TABLE m004_durable_qa.legacy_config_fixture(
 owner_id uuid PRIMARY KEY REFERENCES m004_durable_qa.owner_fixture ON DELETE CASCADE,
 updated_at timestamptz NOT NULL,
 graph jsonb NOT NULL CHECK(jsonb_typeof(graph)='object')
);
CREATE TABLE m004_durable_qa.tree_state(
 owner_id uuid PRIMARY KEY REFERENCES m004_durable_qa.owner_fixture ON DELETE CASCADE,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 legacy_stamp timestamptz NOT NULL,
 tree jsonb NOT NULL CHECK(jsonb_typeof(tree)='object' AND octet_length(tree::text)<=5000000),
 root_protection jsonb NOT NULL CHECK(jsonb_typeof(root_protection)='object' AND octet_length(root_protection::text)<=5000000)
);
CREATE TABLE m004_durable_qa.ledger_fixture(
 id bigint GENERATED ALWAYS AS IDENTITY (START WITH 9007199254740993) PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES m004_durable_qa.owner_fixture ON DELETE CASCADE,
 category text NOT NULL,
 amount numeric(20,6) NOT NULL,
 UNIQUE(owner_id,id)
);
CREATE TABLE m004_durable_qa.operations(
 owner_id uuid NOT NULL REFERENCES m004_durable_qa.owner_fixture ON DELETE CASCADE,
 operation_id uuid NOT NULL,
 expected_revision bigint NOT NULL CHECK(expected_revision>=0),
 expected_legacy_stamp timestamptz NOT NULL,
 request jsonb NOT NULL CHECK(jsonb_typeof(request)='object' AND octet_length(request::text)<=32768),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','committed')),
 record_id bigint,
 result jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,operation_id),
 UNIQUE(owner_id,record_id),
 FOREIGN KEY(owner_id,record_id) REFERENCES m004_durable_qa.ledger_fixture(owner_id,id),
 CHECK((status='pending' AND record_id IS NULL AND result IS NULL) OR
       (status='committed' AND record_id IS NOT NULL AND result IS NOT NULL
        AND jsonb_typeof(result)='object' AND jsonb_typeof(result->'recordId')='string'
        AND result->>'recordId'=record_id::text))
);
CREATE UNIQUE INDEX m004_one_pending_per_owner ON m004_durable_qa.operations(owner_id) WHERE status='pending';
CREATE TABLE m004_durable_qa.historical_paths(
 owner_id uuid NOT NULL,
 record_id bigint NOT NULL,
 operation_id uuid NOT NULL,
 root_ids jsonb NOT NULL CHECK(jsonb_typeof(root_ids)='object'),
 canonical jsonb NOT NULL CHECK(jsonb_typeof(canonical)='object'),
 path jsonb NOT NULL CHECK(jsonb_typeof(path)='array' AND jsonb_array_length(path) BETWEEN 1 AND 64),
 PRIMARY KEY(owner_id,record_id),
 UNIQUE(owner_id,operation_id),
 FOREIGN KEY(owner_id,record_id) REFERENCES m004_durable_qa.ledger_fixture(owner_id,id),
 FOREIGN KEY(owner_id,operation_id) REFERENCES m004_durable_qa.operations(owner_id,operation_id)
);
-- Default closed. Explicit owner-scoped, MFA-checked read policies and narrow
-- command entry points must be designed and tested separately. No direct writes
-- or live API access. No application code may activate this shape yet.
ALTER TABLE m004_durable_qa.owner_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_durable_qa.legacy_config_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_durable_qa.tree_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_durable_qa.ledger_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_durable_qa.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_durable_qa.historical_paths ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA m004_durable_qa FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA m004_durable_qa FROM PUBLIC,anon,authenticated,service_role;
-- Full test must add isolated owner fixtures and assertions inside this transaction.
-- Structure-only draft deliberately provides no RPC or grant.

 ALTER TABLE m004_durable_qa.operations ADD CONSTRAINT operation_exact_binding UNIQUE(owner_id,operation_id,record_id);
 ALTER TABLE m004_durable_qa.historical_paths ADD CONSTRAINT path_exact_binding FOREIGN KEY(owner_id,operation_id,record_id) REFERENCES m004_durable_qa.operations(owner_id,operation_id,record_id);
 ALTER TABLE m004_durable_qa.operations ADD CONSTRAINT receipt_exact_id CHECK(status<>'committed' OR (jsonb_typeof(result->'recordId') IS NOT DISTINCT FROM 'string' AND (result->>'recordId') IS NOT DISTINCT FROM record_id::text));
 ALTER TABLE m004_durable_qa.ledger_fixture ADD CHECK(amount>0);
 CREATE FUNCTION m004_durable_qa.aal_ok() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $aal$ SELECT coalesce(auth.jwt()->>'aal'='aal2',false) $aal$;
 CREATE FUNCTION m004_durable_qa.immutable_operation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $immut$
 BEGIN
 IF OLD.status<>'pending' OR NEW.status<>'committed' OR (to_jsonb(OLD)-ARRAY['status','record_id','result'])<>(to_jsonb(NEW)-ARRAY['status','record_id','result']) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='immutable operation';END IF;
 RETURN NEW;
 END $immut$;
 CREATE TRIGGER immutable_operation BEFORE UPDATE ON m004_durable_qa.operations FOR EACH ROW EXECUTE FUNCTION m004_durable_qa.immutable_operation();
 CREATE FUNCTION m004_durable_qa.immutable_path() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $immut$ BEGIN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='immutable path'; END $immut$;
 CREATE TRIGGER immutable_path BEFORE UPDATE ON m004_durable_qa.historical_paths FOR EACH ROW EXECUTE FUNCTION m004_durable_qa.immutable_path();
 -- Fixture commands use simplified stable root and node IDs, not live V11 graph.
 CREATE FUNCTION m004_durable_qa.command(v_kind text,v_op uuid,v_rev bigint,v_stamp timestamptz,v_req jsonb,v_fault boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $cmd$
 DECLARE who uuid:=auth.uid(); cfg m004_durable_qa.legacy_config_fixture%ROWTYPE; st m004_durable_qa.tree_state%ROWTYPE; pending m004_durable_qa.operations%ROWTYPE; root text; nid text; parent text; node jsonb; snap jsonb:='[]'; ancestor text:=NULL; next_tree jsonb; rid bigint; v_result jsonb; binding jsonb; amt numeric; root_def jsonb; new_stamp timestamptz;
 BEGIN
 IF who IS NULL OR NOT m004_durable_qa.aal_ok() THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='MFA required';END IF;
 IF v_kind NOT IN ('add','rename','archive','prepare','commit') OR v_rev IS NULL OR v_rev<0 OR v_stamp IS NULL OR v_req IS NULL OR jsonb_typeof(v_req)<>'object' OR octet_length(v_req::text)>32768 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid command';END IF;
 SELECT * INTO cfg FROM m004_durable_qa.legacy_config_fixture WHERE owner_id=who FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner absent';END IF;
 SELECT * INTO st FROM m004_durable_qa.tree_state WHERE owner_id=who FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='state absent';END IF;
 IF v_kind IN ('prepare','commit') THEN
  IF v_op IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='operation ID required';END IF;
  SELECT * INTO pending FROM m004_durable_qa.operations WHERE owner_id=who AND operation_id=v_op FOR UPDATE;
  IF FOUND THEN
   IF pending.expected_revision<>v_rev OR pending.expected_legacy_stamp<>v_stamp OR pending.request->'command'<>v_req THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='operation collision';END IF;
   IF pending.status='committed' THEN RETURN pending.result;END IF;
   IF v_kind='prepare' THEN RETURN jsonb_build_object('status','pending','operationId',v_op);END IF;
  ELSIF v_kind='commit' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='prepare first';END IF;
 END IF;
 IF cfg.updated_at<>v_stamp OR st.revision<>v_rev THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='version conflict';END IF;
 IF NOT cfg.graph @> st.root_protection THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='legacy protected graph conflict';END IF;
 root:=v_req->>'root';root_def:=cfg.graph->'roots'->root;
 IF root_def IS NULL OR root_def->>'archived'<>'false' THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='root unavailable';END IF;
 IF v_kind IN ('add','rename','archive') THEN
  IF EXISTS(SELECT 1 FROM m004_durable_qa.operations WHERE owner_id=who AND status='pending') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='resolve pending';END IF;
  nid:=v_req->>'id';parent:=v_req->>'parent';node:=st.tree->nid;
  IF nid IS NULL OR nid !~ '^[A-Za-z0-9_-]{1,128}$' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid node';END IF;
  IF v_kind='add' THEN
   IF node IS NOT NULL OR (parent IS NOT NULL AND (st.tree->parent IS NULL OR st.tree->parent->>'root'<>root OR st.tree->parent->>'archived'<>'false')) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='invalid parent or duplicate ID';END IF;
   node:=jsonb_build_object('root',root,'parent',parent,'name',v_req->>'name','archived',false);
  ELSE
   IF node IS NULL OR node->>'root'<>root THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='invalid node';END IF;
   IF v_kind='rename' THEN node:=jsonb_set(node,'{name}',to_jsonb(v_req->>'name')); ELSE node:=jsonb_set(node,'{archived}','true');END IF;
  END IF;
  IF node->>'name' IS NULL OR length(btrim(node->>'name')) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid name';END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each(st.tree) z WHERE z.key<>nid AND z.value->>'root'=root AND (z.value->>'parent') IS NOT DISTINCT FROM (node->>'parent') AND lower(z.value->>'name')=lower(node->>'name')) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='duplicate sibling';END IF;
  UPDATE m004_durable_qa.tree_state SET tree=jsonb_set(st.tree,ARRAY[nid],node,true),revision=revision+1,legacy_stamp=cfg.updated_at,root_protection=jsonb_set(st.root_protection,ARRAY['roots',root],root_def,true) WHERE owner_id=who;
  RETURN jsonb_build_object('revision',v_rev+1);
 END IF;
 IF jsonb_typeof(v_req->'ids') IS DISTINCT FROM 'array' OR jsonb_array_length(v_req->'ids') NOT BETWEEN 1 AND 64 OR jsonb_typeof(v_req->'amount') IS DISTINCT FROM 'string' OR (v_req->>'amount') !~ '^(0|[1-9][0-9]{0,13})(\.[0-9]{1,6})?$' OR EXISTS(SELECT 1 FROM jsonb_object_keys(v_req) k WHERE k NOT IN ('root','ids','amount')) THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid request';END IF;
 amt:=(v_req->>'amount')::numeric(20,6);IF amt<=0 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='positive amount';END IF;
 FOR nid IN SELECT jsonb_array_elements_text(v_req->'ids') LOOP
  node:=st.tree->nid;
  IF node IS NULL OR node->>'root'<>root OR node->>'archived'<>'false' OR (node->>'parent') IS DISTINCT FROM ancestor THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='invalid active path';END IF;
  snap:=snap||jsonb_build_array(jsonb_build_object('id',nid,'name',node->>'name'));ancestor:=nid;
 END LOOP;
 IF v_kind='prepare' THEN
  INSERT INTO m004_durable_qa.operations(owner_id,operation_id,expected_revision,expected_legacy_stamp,request) VALUES(who,v_op,v_rev,v_stamp,jsonb_build_object('command',v_req,'snapshot',snap,'canonical',root_def));
  RETURN jsonb_build_object('status','pending','operationId',v_op);
 END IF;
 IF pending.request->'snapshot'<>snap OR pending.request->'canonical'<>root_def THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='intent changed';END IF;
 INSERT INTO m004_durable_qa.ledger_fixture(owner_id,category,amount) VALUES(who,root_def->>'category',amt) RETURNING id INTO rid;
 v_result:=jsonb_build_object('status','committed','owner',who,'operationId',v_op,'recordId',rid::text,'amount',amt::text,'path',snap,'revision',v_rev+1);
 UPDATE m004_durable_qa.operations SET status='committed',record_id=rid,result=v_result WHERE owner_id=who AND operation_id=v_op;
 INSERT INTO m004_durable_qa.historical_paths VALUES(who,rid,v_op,jsonb_build_object('root',root),root_def,snap);
 binding:=jsonb_build_object('root',root,'category',root_def->>'category');
 new_stamp:=cfg.updated_at+interval '1 microsecond';
 UPDATE m004_durable_qa.legacy_config_fixture SET graph=jsonb_set(cfg.graph,ARRAY['links',rid::text],binding,true),updated_at=new_stamp WHERE owner_id=who;
 UPDATE m004_durable_qa.tree_state SET revision=revision+1,legacy_stamp=new_stamp,root_protection=jsonb_set(st.root_protection,ARRAY['links',rid::text],binding,true) WHERE owner_id=who;
 IF v_fault THEN RAISE EXCEPTION USING ERRCODE='ZX101',MESSAGE='fixture rollback';END IF;
 RETURN v_result;
 END $cmd$;
 REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_durable_qa FROM PUBLIC,anon,authenticated,service_role;
 GRANT USAGE ON SCHEMA m004_durable_qa TO authenticated;
 GRANT EXECUTE ON FUNCTION m004_durable_qa.aal_ok(),m004_durable_qa.command(text,uuid,bigint,timestamptz,jsonb,boolean) TO authenticated;
 FOREACH tbl IN ARRAY ARRAY['tree_state','operations','historical_paths','ledger_fixture'] LOOP
  EXECUTE format('GRANT SELECT ON m004_durable_qa.%I TO authenticated',tbl);
  EXECUTE format('CREATE POLICY owner_read ON m004_durable_qa.%I FOR SELECT TO authenticated USING (owner_id=(SELECT auth.uid()))',tbl);
  EXECUTE format('CREATE POLICY mfa_read ON m004_durable_qa.%I AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT m004_durable_qa.aal_ok()))',tbl);
 END LOOP;
 INSERT INTO m004_durable_qa.owner_fixture VALUES(a),(b);
 INSERT INTO m004_durable_qa.legacy_config_fixture VALUES(a,stamp,root_graph),(b,stamp,root_graph);
 INSERT INTO m004_durable_qa.tree_state(owner_id,legacy_stamp,tree,root_protection) VALUES(a,stamp,'{}','{"roots":{},"links":{}}'),(b,stamp,'{}','{"roots":{},"links":{}}');
 FOREACH tbl IN ARRAY ARRAY['owner_fixture','legacy_config_fixture','tree_state','ledger_fixture','operations','historical_paths'] LOOP
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=format('m004_durable_qa.%I',tbl)::regclass) THEN RAISE EXCEPTION 'RLS missing';END IF;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
    IF has_table_privilege(role_name,format('m004_durable_qa.%I',tbl),priv) IS DISTINCT FROM (role_name='authenticated' AND priv='SELECT' AND tbl IN ('tree_state','operations','historical_paths','ledger_fixture')) THEN RAISE EXCEPTION 'ACL mismatch % % %',tbl,role_name,priv;END IF;
   END LOOP;
  END LOOP;
 END LOOP;
 IF has_schema_privilege('anon','m004_durable_qa','USAGE') OR has_schema_privilege('service_role','m004_durable_qa','USAGE') OR has_function_privilege('anon','m004_durable_qa.command(text,uuid,bigint,timestamptz,jsonb,boolean)','EXECUTE') OR has_function_privilege('service_role','m004_durable_qa.command(text,uuid,bigint,timestamptz,jsonb,boolean)','EXECUTE') OR has_sequence_privilege('authenticated','m004_durable_qa.ledger_fixture_id_seq','USAGE') THEN RAISE EXCEPTION 'private ACL';END IF;
 checks:=array_append(checks,'default closed schema, RLS and all eight table privileges');
 PERFORM set_config('request.jwt.claim.sub',a::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal1')::text,true);
 SET LOCAL ROLE authenticated;
 IF EXISTS(SELECT 1 FROM m004_durable_qa.tree_state) THEN RAISE EXCEPTION 'AAL1 leak';END IF;
 BEGIN PERFORM m004_durable_qa.command('add',NULL,0,stamp,'{"root":"dining","id":"a","name":"Breakfast"}');RAISE EXCEPTION 'AAL1 allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 checks:=array_append(checks,'simulated MFA denial');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal2')::text,true);
 IF (SELECT count(*) FROM m004_durable_qa.tree_state)<>1 OR EXISTS(SELECT 1 FROM m004_durable_qa.tree_state WHERE owner_id=b) THEN RAISE EXCEPTION 'owner scope';END IF;
 BEGIN UPDATE m004_durable_qa.tree_state SET revision=10;RAISE EXCEPTION 'direct mutation';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN TRUNCATE m004_durable_qa.operations;RAISE EXCEPTION 'direct truncate';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 checks:=array_append(checks,'owner isolation and direct write denial');
 PERFORM m004_durable_qa.command('add',NULL,0,stamp,'{"root":"dining","id":"a","name":"Breakfast"}');
 PERFORM m004_durable_qa.command('add',NULL,1,stamp,'{"root":"dining","id":"b","parent":"a","name":"Drinks"}');
 PERFORM m004_durable_qa.command('add',NULL,2,stamp,'{"root":"dining","id":"c","parent":"b","name":"Coffee"}');
 IF (SELECT tree->'c'->>'name' FROM m004_durable_qa.tree_state)<>'Coffee' OR (SELECT revision FROM m004_durable_qa.tree_state)<>3 THEN RAISE EXCEPTION 'tree readback';END IF;
 checks:=array_append(checks,'three-level independent tree save and readback');
 BEGIN PERFORM m004_durable_qa.command('add',NULL,2,stamp,'{"root":"dining","id":"d","name":"Dinner"}');RAISE EXCEPTION 'stale revision accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 checks:=array_append(checks,'stale device revision rejected');
 BEGIN PERFORM m004_durable_qa.command('add',NULL,3,stamp,'{"root":"dining","id":"d","name":"breakfast"}');RAISE EXCEPTION 'duplicate sibling';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN PERFORM m004_durable_qa.command('add',NULL,3,stamp,'{"root":"dining","id":"d","parent":"missing","name":"Dinner"}');RAISE EXCEPTION 'missing parent';EXCEPTION WHEN check_violation THEN NULL;END;
 checks:=array_append(checks,'duplicate sibling and orphan denied');
 RESET ROLE;
 UPDATE m004_durable_qa.legacy_config_fixture SET updated_at=stamp2,graph=jsonb_set(graph,'{accounts}','["Wallet","Bank"]') WHERE owner_id=a;
 SET LOCAL ROLE authenticated;
 BEGIN PERFORM m004_durable_qa.command('prepare',op,3,stamp,req);RAISE EXCEPTION 'microsecond CAS allowed';EXCEPTION WHEN serialization_failure THEN NULL;END;
 checks:=array_append(checks,'exact microsecond legacy version conflict');
 ret:=m004_durable_qa.command('prepare',op,3,stamp2,req);
 IF ret->>'status'<>'pending' OR (SELECT request->'snapshot'->2->>'name' FROM m004_durable_qa.operations WHERE operation_id=op)<>'Coffee' OR EXISTS(SELECT 1 FROM m004_durable_qa.ledger_fixture) THEN RAISE EXCEPTION 'pending readback';END IF;
 checks:=array_append(checks,'persist pending intent before ledger insert');
 IF m004_durable_qa.command('prepare',op,3,stamp2,req)<>ret THEN RAISE EXCEPTION 'prepare replay';END IF;
 BEGIN PERFORM m004_durable_qa.command('prepare',op2,3,stamp2,req);RAISE EXCEPTION 'second pending';EXCEPTION WHEN unique_violation THEN NULL;END;
 BEGIN PERFORM m004_durable_qa.command('prepare',op,3,stamp2,req||'{"amount":"11"}');RAISE EXCEPTION 'collision';EXCEPTION WHEN check_violation THEN NULL;END;
 checks:=array_append(checks,'one unresolved operation, replay and payload conflict');
 BEGIN PERFORM m004_durable_qa.command('rename',NULL,3,stamp2,'{"root":"dining","id":"c","name":"Tea"}');RAISE EXCEPTION 'changed while pending';EXCEPTION WHEN check_violation THEN NULL;END;
 checks:=array_append(checks,'pending blocks Manage mutation');
 BEGIN PERFORM m004_durable_qa.command('commit',op,3,stamp2,req,true);RAISE EXCEPTION 'missing injected fault';EXCEPTION WHEN SQLSTATE 'ZX101' THEN NULL;END;
 IF EXISTS(SELECT 1 FROM m004_durable_qa.ledger_fixture) OR EXISTS(SELECT 1 FROM m004_durable_qa.historical_paths) OR (SELECT status FROM m004_durable_qa.operations WHERE operation_id=op)<>'pending' OR (SELECT revision FROM m004_durable_qa.tree_state)<>3 THEN RAISE EXCEPTION 'partial write';END IF;
 checks:=array_append(checks,'failed commit leaves durable pending, no ledger/path/revision change');
 RESET ROLE;
 IF (SELECT updated_at FROM m004_durable_qa.legacy_config_fixture WHERE owner_id=a)<>stamp2 OR (SELECT graph->'links' FROM m004_durable_qa.legacy_config_fixture WHERE owner_id=a)<>'{}'::jsonb THEN RAISE EXCEPTION 'legacy write leaked';END IF;
 SET LOCAL ROLE authenticated;
 first_ret:=m004_durable_qa.command('commit',op,3,stamp2,req);id1:=(first_ret->>'recordId')::bigint;
 IF id1<=9007199254740992 OR jsonb_typeof(first_ret->'recordId')<>'string' OR (SELECT path->2->>'name' FROM m004_durable_qa.historical_paths WHERE record_id=id1)<>'Coffee' OR (SELECT amount FROM m004_durable_qa.ledger_fixture WHERE id=id1)<>10.25 THEN RAISE EXCEPTION 'commit readback';END IF;
 checks:=array_append(checks,'atomic commit exact bigint, amount, path and receipt');
 IF m004_durable_qa.command('commit',op,3,stamp2,req)<>first_ret OR (SELECT count(*) FROM m004_durable_qa.ledger_fixture)<>1 THEN RAISE EXCEPTION 'duplicate insert';END IF;
 IF (SELECT result FROM m004_durable_qa.operations WHERE operation_id=op AND status='committed')<>first_ret THEN RAISE EXCEPTION 'receipt read';END IF;
 checks:=array_append(checks,'receipt-only readback and idempotent commit replay');
 PERFORM m004_durable_qa.command('rename',NULL,4,stamp2+interval '1 microsecond','{"root":"dining","id":"c","name":"Tea"}');
 PERFORM m004_durable_qa.command('archive',NULL,5,stamp2+interval '1 microsecond','{"root":"dining","id":"b"}');
 IF (SELECT path->2->>'name' FROM m004_durable_qa.historical_paths WHERE record_id=id1)<>'Coffee' THEN RAISE EXCEPTION 'history renamed';END IF;
 BEGIN PERFORM m004_durable_qa.command('prepare',op2,6,stamp2+interval '1 microsecond',req);RAISE EXCEPTION 'archived ancestor accepted';EXCEPTION WHEN check_violation THEN NULL;END;
 checks:=array_append(checks,'rename/archive retains historical snapshot and blocks archived path');
 RESET ROLE;
 SELECT graph INTO old_graph FROM m004_durable_qa.legacy_config_fixture WHERE owner_id=a;
 UPDATE m004_durable_qa.legacy_config_fixture SET graph=jsonb_set(graph,'{links}','{}'),updated_at=stamp2+interval '2 microseconds' WHERE owner_id=a;
 SET LOCAL ROLE authenticated;
 BEGIN PERFORM m004_durable_qa.command('prepare',op2,6,stamp2+interval '2 microseconds','{"root":"dining","ids":["a"],"amount":"1"}');RAISE EXCEPTION 'legacy link overwrite allowed';EXCEPTION WHEN check_violation THEN NULL;END;
 IF (SELECT path->2->>'name' FROM m004_durable_qa.historical_paths WHERE record_id=id1)<>'Coffee' THEN RAISE EXCEPTION 'independent history lost';END IF;
 checks:=array_append(checks,'legacy link overwrite detected; independent history retained');
 RESET ROLE;
 UPDATE m004_durable_qa.legacy_config_fixture SET graph=jsonb_set(old_graph,'{roots,dining,category}','"Food"'),updated_at=stamp2+interval '3 microseconds' WHERE owner_id=a;
 SET LOCAL ROLE authenticated;
 BEGIN PERFORM m004_durable_qa.command('prepare',op2,6,stamp2+interval '3 microseconds','{"root":"dining","ids":["a"],"amount":"1"}');RAISE EXCEPTION 'root rename allowed';EXCEPTION WHEN check_violation THEN NULL;END;
 checks:=array_append(checks,'legacy canonical root rename detected');
 RESET ROLE;
 UPDATE m004_durable_qa.legacy_config_fixture SET graph=old_graph,updated_at=stamp2+interval '4 microseconds' WHERE owner_id=a;
 SET LOCAL ROLE authenticated;
 PERFORM m004_durable_qa.command('prepare',op2,6,stamp2+interval '4 microseconds','{"root":"dining","ids":["a"],"amount":"1"}');
 second_ret:=m004_durable_qa.command('commit',op2,6,stamp2+interval '4 microseconds','{"root":"dining","ids":["a"],"amount":"1"}');id2:=(second_ret->>'recordId')::bigint;
 IF id1=id2 OR (SELECT count(*) FROM m004_durable_qa.ledger_fixture)<>2 THEN RAISE EXCEPTION 'distinct ID';END IF;
 checks:=array_append(checks,'restored compatible graph, separate same-category transaction');
 RESET ROLE;
 BEGIN UPDATE m004_durable_qa.operations SET result='{}' WHERE owner_id=a AND operation_id=op;RAISE EXCEPTION 'immutable receipt allowed';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN UPDATE m004_durable_qa.historical_paths SET path='["bad"]' WHERE owner_id=a AND record_id=id1;RAISE EXCEPTION 'immutable path allowed';EXCEPTION WHEN check_violation THEN NULL;END;
 checks:=array_append(checks,'committed receipt and history updates rejected');
 BEGIN
  DELETE FROM m004_durable_qa.historical_paths WHERE owner_id=a AND record_id=id1;
  DELETE FROM m004_durable_qa.historical_paths WHERE owner_id=a AND record_id=id2;
  INSERT INTO m004_durable_qa.historical_paths VALUES(a,id2,op,'{"root":"dining"}','{}','["wrong"]');
  RAISE EXCEPTION 'same-owner wrong operation binding accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL;END;
 checks:=array_append(checks,'exact operation-to-record foreign key blocks same-owner substitution');
 BEGIN DELETE FROM m004_durable_qa.ledger_fixture WHERE owner_id=a AND id=id1;RAISE EXCEPTION 'linked ledger deletion allowed';EXCEPTION WHEN foreign_key_violation THEN NULL;END;
 checks:=array_append(checks,'fixture linked ledger deletion fails closed');
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',b::text,true);PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','aal','aal2')::text,true);
 IF EXISTS(SELECT 1 FROM m004_durable_qa.operations) OR EXISTS(SELECT 1 FROM m004_durable_qa.historical_paths) OR EXISTS(SELECT 1 FROM m004_durable_qa.ledger_fixture) THEN RAISE EXCEPTION 'cross owner history';END IF;
 PERFORM m004_durable_qa.command('add',NULL,0,stamp,'{"root":"dining","id":"a","name":"Other"}');
 PERFORM m004_durable_qa.command('prepare',op,1,stamp,'{"root":"dining","ids":["a"],"amount":"1"}');
 ret:=m004_durable_qa.command('commit',op,1,stamp,'{"root":"dining","ids":["a"],"amount":"1"}');
 IF ret->>'owner'<>b::text OR ret->'path'->0->>'name'<>'Other' THEN RAISE EXCEPTION 'owner independent op';END IF;
 checks:=array_append(checks,'other owner cannot see history; same operation ID independent');
 RESET ROLE;
 IF (SELECT count(*) FROM m004_durable_qa.operations WHERE status='committed')<>3 OR (SELECT count(*) FROM m004_durable_qa.historical_paths)<>3 OR (SELECT count(*) FROM m004_durable_qa.ledger_fixture)<>3 THEN RAISE EXCEPTION 'final cardinality';END IF;
 checks:=array_append(checks,'ledger, path and journal consistency');
 passed:=true;RAISE EXCEPTION USING ERRCODE='ZX999',MESSAGE='intentional full rollback';
 EXCEPTION WHEN SQLSTATE 'ZX999' THEN IF NOT passed THEN RAISE;END IF;
 END;
 IF to_regnamespace('m004_durable_qa') IS NOT NULL THEN RAISE EXCEPTION 'cleanup failed';END IF;
 PERFORM set_config('m004durable.results',jsonb_build_object('passed',cardinality(checks),'checks',checks,'schema_removed',true)::text,true);
END $qa$;
SELECT current_setting('m004durable.results')::jsonb AS result;