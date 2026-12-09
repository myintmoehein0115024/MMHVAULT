-- M004 Phase A: private Manage-only storage review, rollback fixture.
-- NOT a migration. No real Auth identity, financial tables, external API or grants.
-- Execute only in an explicitly approved isolated test environment.
BEGIN;
CREATE SCHEMA m004_manage_a_qa;
REVOKE ALL ON SCHEMA m004_manage_a_qa FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE m004_manage_a_qa.state (
 owner text PRIMARY KEY CHECK(owner ~ '^synthetic-[A-Za-z0-9_-]{1,100}$'),
 revision bigint NOT NULL CHECK(revision BETWEEN 0 AND 9007199254740991),
 source_revision bigint NOT NULL CHECK(source_revision BETWEEN 0 AND 9007199254740991),
 graph jsonb NOT NULL,
 config jsonb NOT NULL,
 CHECK((jsonb_typeof(graph)='object' AND graph->>'ownerId'=owner AND graph->'version'='1'::jsonb) IS TRUE),
 CHECK((jsonb_typeof(config)='object' AND config->>'owner'=owner AND config->'version'='1'::jsonb
   AND config->'revision'=to_jsonb(revision) AND jsonb_typeof(config->'roots')='array'
   AND config->'links'='[]'::jsonb) IS TRUE),
 CHECK(octet_length(graph::text)<=5000000 AND octet_length(config::text)<=5000000)
);
CREATE TABLE m004_manage_a_qa.receipts(
 owner text NOT NULL REFERENCES m004_manage_a_qa.state(owner),
 operation_id uuid NOT NULL,
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND octet_length(payload::text)<=32768),
 revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 PRIMARY KEY(owner,operation_id), UNIQUE(owner,revision)
);
ALTER TABLE m004_manage_a_qa.state ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_manage_a_qa.state FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_manage_a_qa.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_manage_a_qa.receipts FORCE ROW LEVEL SECURITY;
-- No policies or application grants: only the approved rollback test owner can run fixtures.
REVOKE ALL ON ALL TABLES IN SCHEMA m004_manage_a_qa FROM PUBLIC,anon,authenticated,service_role;

-- Reuse reviewed category validator from blob 3e3aa83bbed05e3e62236cb115ebc1d02b0c822a; schema name only changed.
CREATE FUNCTION m004_manage_a_qa.js_text_valid(s text, max_units integer)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $text$
 SELECT length(s)>0 AND
 (length(s)+(SELECT count(*) FROM regexp_split_to_table(s,'') c WHERE octet_length(c)=4))<=max_units
 AND btrim(s,chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))=s
 AND s COLLATE "C" !~ '[[:cntrl:]]'
$text$;
REVOKE ALL ON FUNCTION m004_manage_a_qa.js_text_valid(text,integer) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION m004_manage_a_qa.apply_category_action(cfg jsonb, graph jsonb, ids jsonb, act jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE w text:=cfg->>'owner'; kind text:=act->>'kind'; nid text:=act->>'id'; par text:=act->>'parent'; nm text; idx int; ni int; nodes jsonb; node jsonb; parent_node jsonb; cur text; depth int; pos bigint; sibling_ids text[]; requested text[]; k text; required text[]; cnt int; roots jsonb:=cfg->'roots';
BEGIN
 IF jsonb_typeof(ids) IS DISTINCT FROM 'object' OR jsonb_typeof(act) IS DISTINCT FROM 'object' OR jsonb_typeof(roots) IS DISTINCT FROM 'array' OR cfg->'links' IS DISTINCT FROM '[]'::jsonb OR cfg->'version' IS DISTINCT FROM '1'::jsonb OR graph->>'ownerId' IS DISTINCT FROM w OR graph->'version' IS DISTINCT FROM '1'::jsonb THEN RETURN NULL;END IF;
 IF (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(ids) key) IS DISTINCT FROM ARRAY['category','transaction','type'] THEN RETURN NULL;END IF;
 FOREACH k IN ARRAY ARRAY['type','transaction','category'] LOOP
 IF jsonb_typeof(ids->k) IS DISTINCT FROM 'string' OR m004_manage_a_qa.js_text_valid(ids->>k,180) IS NOT TRUE THEN RETURN NULL;END IF;
 END LOOP;
 -- Graph is server-owned; verify active parent chain and canonical ledger mapping.
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(graph->'types') a
 JOIN jsonb_array_elements(graph->'transactions') b ON b->>'parentId'=a->>'id'
 JOIN jsonb_array_elements(graph->'categories') c ON c->>'parentId'=b->>'id'
 WHERE a->>'id'=ids->>'type' AND b->>'id'=ids->>'transaction' AND c->>'id'=ids->>'category'
 AND a->'archived'='false'::jsonb AND b->'archived'='false'::jsonb AND c->'archived'='false'::jsonb
 AND (a->>'ledgerType',b->>'kindId',c->>'ledgerGroup') IN (('Income','Income|Income','Income'),('Expense','Expense|Expense','Expense'),('Expense','Expense|Personal','Personal'),('Income','Income|Loans','LoanIncome'),('Expense','Expense|Loans','LoanExpense'),('Transfer','Transfer|Transfer','Transfer'),('Income','Income|Data Adjustment','Data Adjustment'),('Expense','Expense|Data Adjustment','Data Adjustment'))) THEN RETURN NULL;END IF;
 required:=CASE kind WHEN 'add' THEN ARRAY['id','kind','name','parent'] WHEN 'rename' THEN ARRAY['id','kind','name'] WHEN 'archive' THEN ARRAY['id','kind'] WHEN 'restore' THEN ARRAY['id','kind'] WHEN 'reorder' THEN ARRAY['ids','kind','parent'] ELSE NULL END;
 IF required IS NULL OR (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(act) key) IS DISTINCT FROM required THEN RETURN NULL;END IF;
 IF kind<>'reorder' AND (jsonb_typeof(act->'id') IS DISTINCT FROM 'string' OR nid !~ '^[A-Za-z0-9_-]{1,128}$') THEN RETURN NULL;END IF;
 IF kind IN ('add','reorder') AND (jsonb_typeof(act->'parent') NOT IN ('null','string') OR (par IS NOT NULL AND par !~ '^[A-Za-z0-9_-]{1,128}$')) THEN RETURN NULL;END IF;
 IF kind IN ('add','rename') THEN
  IF jsonb_typeof(act->'name') IS DISTINCT FROM 'string' THEN RETURN NULL;END IF;
  nm:=normalize(act->>'name',NFC);
  IF m004_manage_a_qa.js_text_valid(act->>'name',100) IS NOT TRUE OR m004_manage_a_qa.js_text_valid(nm,100) IS NOT TRUE THEN RETURN NULL;END IF;
 END IF;
 SELECT ordinality::int-1 INTO idx FROM jsonb_array_elements(roots) WITH ORDINALITY AS r(value,ordinality) WHERE r.value->'ids'=ids;
 IF NOT FOUND THEN
  IF kind<>'add' OR jsonb_array_length(roots)>=1024 THEN RETURN NULL;END IF;
  idx:=jsonb_array_length(roots);roots:=roots||jsonb_build_array(jsonb_build_object('ids',ids,'tree',jsonb_build_object('owner',w,'nodes','[]'::jsonb)));
 END IF;
 nodes:=roots->idx->'tree'->'nodes';
 IF jsonb_typeof(nodes) IS DISTINCT FROM 'array' OR roots->idx->'tree'->>'owner' IS DISTINCT FROM w THEN RETURN NULL;END IF;
 SELECT ordinality::int-1,value INTO ni,node FROM jsonb_array_elements(nodes) WITH ORDINALITY AS x(value,ordinality) WHERE x.value->>'id'=nid;
 IF kind='add' THEN
  IF ni IS NOT NULL OR (SELECT coalesce(sum(jsonb_array_length(r->'tree'->'nodes')),0) FROM jsonb_array_elements(roots) r)>=2000 THEN RETURN NULL;END IF;
 ELSIF kind<>'reorder' AND ni IS NULL THEN RETURN NULL;
 END IF;
 -- Walk the existing ancestor chain, no moving or deleting existing nodes.
 IF kind IN ('add','rename','restore','reorder') THEN
  cur:=CASE WHEN kind IN ('add','reorder') THEN par WHEN kind='rename' THEN nid ELSE node->>'parent' END;
  depth:=0;
  WHILE cur IS NOT NULL LOOP
   depth:=depth+1;
   IF depth>64 OR (kind='add' AND depth>=64) THEN RETURN NULL;END IF;
   SELECT value INTO parent_node FROM jsonb_array_elements(nodes) x(value) WHERE value->>'id'=cur;
   IF NOT FOUND OR (kind<>'reorder' AND parent_node->'archived' IS DISTINCT FROM 'false'::jsonb) THEN RETURN NULL;END IF;
   cur:=parent_node->>'parent';
  END LOOP;
 END IF;
 IF kind='rename' THEN par:=node->>'parent';END IF;
 IF kind IN ('add','rename') AND EXISTS(SELECT 1 FROM jsonb_array_elements(nodes) n WHERE n->>'id'<>nid AND (n->>'parent') IS NOT DISTINCT FROM par AND lower(normalize(n->>'name',NFC))=lower(nm)) THEN RETURN NULL;END IF;
 IF kind='add' THEN
  SELECT coalesce(max((n->>'order')::bigint),-1)+1 INTO pos FROM jsonb_array_elements(nodes) n WHERE (n->>'parent') IS NOT DISTINCT FROM par;
  IF pos>9007199254740991 THEN RETURN NULL;END IF;
  nodes:=nodes||jsonb_build_array(jsonb_build_object('owner',w,'id',nid,'parent',par,'root',jsonb_build_object('type','Expense','transaction','Nested','category','Root'),'name',nm,'archived',false,'order',pos));
 ELSIF kind='rename' THEN nodes:=jsonb_set(nodes,ARRAY[ni::text,'name'],to_jsonb(nm));
 ELSIF kind IN ('archive','restore') THEN nodes:=jsonb_set(nodes,ARRAY[ni::text,'archived'],to_jsonb(kind='archive'));
 ELSE
  IF jsonb_typeof(act->'ids') IS DISTINCT FROM 'array' OR jsonb_array_length(act->'ids')>2000 OR EXISTS(SELECT 1 FROM jsonb_array_elements(act->'ids') x WHERE jsonb_typeof(x)<>'string' OR x#>>'{}' !~ '^[A-Za-z0-9_-]{1,128}$') THEN RETURN NULL;END IF;
  SELECT coalesce(array_agg(n->>'id' ORDER BY n->>'id'),ARRAY[]::text[]) INTO sibling_ids FROM jsonb_array_elements(nodes) n WHERE (n->>'parent') IS NOT DISTINCT FROM par;
  SELECT coalesce(array_agg(x ORDER BY x),ARRAY[]::text[]) INTO requested FROM jsonb_array_elements_text(act->'ids') x;
  IF requested IS DISTINCT FROM sibling_ids THEN RETURN NULL;END IF;
  SELECT coalesce(jsonb_agg(CASE WHEN (x.value->>'parent') IS NOT DISTINCT FROM par THEN jsonb_set(x.value,'{order}',to_jsonb((SELECT y.ordinality-1 FROM jsonb_array_elements_text(act->'ids') WITH ORDINALITY y(value,ordinality) WHERE y.value=x.value->>'id'))) ELSE x.value END ORDER BY x.ordinality),'[]'::jsonb) INTO nodes FROM jsonb_array_elements(nodes) WITH ORDINALITY x(value,ordinality);
 END IF;
 roots:=jsonb_set(roots,ARRAY[idx::text,'tree','nodes'],nodes);
 RETURN jsonb_set(jsonb_set(cfg,'{roots}',roots),'{revision}',to_jsonb((cfg->>'revision')::bigint+1));
END $fn$;
REVOKE ALL ON FUNCTION m004_manage_a_qa.apply_category_action(jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Private fixture command. Caller owner is a synthetic test parameter, not an Auth proof.
-- Do not publish or grant EXECUTE to app roles. Real source locks and identity remain separate.
CREATE FUNCTION m004_manage_a_qa.apply_manage(
 p_owner text,p_operation uuid,p_revision bigint,p_source_revision bigint,p_ids jsonb,p_action jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE s m004_manage_a_qa.state%ROWTYPE; previous m004_manage_a_qa.receipts%ROWTYPE;
 payload jsonb; next_cfg jsonb;
BEGIN
 IF p_owner IS NULL OR p_owner !~ '^synthetic-[A-Za-z0-9_-]{1,100}$' OR p_operation IS NULL
 OR p_revision IS NULL OR p_revision NOT BETWEEN 0 AND 9007199254740990
 OR p_source_revision IS NULL OR p_source_revision NOT BETWEEN 0 AND 9007199254740991
 OR jsonb_typeof(p_ids) IS DISTINCT FROM 'object' OR jsonb_typeof(p_action) IS DISTINCT FROM 'object'
 OR coalesce(p_action->>'kind','') NOT IN ('add','rename','archive','restore')
 OR octet_length(p_ids::text)+octet_length(p_action::text)>30000
 THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT * INTO s FROM m004_manage_a_qa.state WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"status":"not-found"}'; END IF;
 payload:=jsonb_build_object('revision',p_revision,'sourceRevision',p_source_revision,'ids',p_ids,'action',p_action);
 SELECT * INTO previous FROM m004_manage_a_qa.receipts WHERE owner=p_owner AND operation_id=p_operation;
 IF FOUND THEN
  IF previous.payload IS DISTINCT FROM payload THEN RETURN '{"status":"operation-conflict"}'; END IF;
  RETURN jsonb_build_object('status','committed','operationId',p_operation,'revision',previous.revision::text,'replayed',true);
 END IF;
 IF s.source_revision<>p_source_revision THEN RETURN '{"status":"source-conflict"}'; END IF;
 IF s.revision<>p_revision THEN RETURN '{"status":"revision-conflict"}'; END IF;
 IF (SELECT count(*) FROM m004_manage_a_qa.receipts WHERE owner=p_owner)>=200 THEN RETURN '{"status":"fixture-limit"}'; END IF;
 next_cfg:=m004_manage_a_qa.apply_category_action(s.config,s.graph,p_ids,p_action);
 IF next_cfg IS NULL OR next_cfg->'links' IS DISTINCT FROM '[]'::jsonb
 OR next_cfg->'revision' IS DISTINCT FROM to_jsonb(p_revision+1)
 OR octet_length(next_cfg::text)>5000000 THEN RETURN '{"status":"invalid"}'; END IF;
 UPDATE m004_manage_a_qa.state SET config=next_cfg,revision=p_revision+1
 WHERE owner=p_owner AND revision=p_revision AND source_revision=p_source_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'Manage fixture changed unexpectedly'; END IF;
 INSERT INTO m004_manage_a_qa.receipts(owner,operation_id,payload,revision)
 VALUES(p_owner,p_operation,payload,p_revision+1);
 RETURN jsonb_build_object('status','committed','operationId',p_operation,'revision',(p_revision+1)::text,'replayed',false);
END $fn$;
REVOKE ALL ON FUNCTION m004_manage_a_qa.apply_manage(text,uuid,bigint,bigint,jsonb,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
-- No exposure, no grants, no live source sync. Fixture shape only.
-- Assertions: execute only as part of approved rollback fixture; no real identities.
DO $qa$
DECLARE
 a text:='synthetic-alpha'; b text:='synthetic-beta';
 ids jsonb:='{"type":"type-1","transaction":"tx-1","category":"cat-1"}';
 g jsonb:='{"version":1,"types":[{"id":"type-1","ledgerType":"Expense","archived":false}],"transactions":[{"id":"tx-1","parentId":"type-1","kindId":"Expense|Expense","archived":false}],"categories":[{"id":"cat-1","parentId":"tx-1","ledgerGroup":"Expense","archived":false}]}';
 add1 jsonb:='{"kind":"add","id":"food","parent":null,"name":"Food"}';
 add2 jsonb:='{"kind":"add","id":"tea","parent":"food","name":"Tea"}';
 op1 uuid:='00000000-0000-4000-8000-000000000001';
 op2 uuid:='00000000-0000-4000-8000-000000000002';
 op3 uuid:='00000000-0000-4000-8000-000000000003';
 op4 uuid:='00000000-0000-4000-8000-000000000004';
 op5 uuid:='00000000-0000-4000-8000-000000000005';
 op6 uuid:='00000000-0000-4000-8000-000000000006';
 r jsonb; row_before jsonb; row_after jsonb;
BEGIN
 INSERT INTO m004_manage_a_qa.state(owner,revision,source_revision,graph,config)
 SELECT o,0,10,g||jsonb_build_object('ownerId',o),
 jsonb_build_object('owner',o,'version',1,'revision',0,'roots','[]'::jsonb,'links','[]'::jsonb)
 FROM unnest(ARRAY[a,b]) o;
 r:=m004_manage_a_qa.apply_manage(a,op1,0,10,ids,add1);
 IF r->>'status' IS DISTINCT FROM 'committed' OR r->>'revision' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'QA01 create'; END IF;
 r:=m004_manage_a_qa.apply_manage(a,op1,0,10,ids,add1);
 IF r->'replayed' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'QA02 replay'; END IF;
 r:=m004_manage_a_qa.apply_manage(a,op1,0,10,ids,add2);
 IF r->>'status' IS DISTINCT FROM 'operation-conflict' THEN RAISE EXCEPTION 'QA03 operation conflict'; END IF;
 r:=m004_manage_a_qa.apply_manage(a,op2,0,10,ids,add2);
 IF r->>'status' IS DISTINCT FROM 'revision-conflict' THEN RAISE EXCEPTION 'QA04 revision conflict'; END IF;
 r:=m004_manage_a_qa.apply_manage(a,op2,1,9,ids,add2);
 IF r->>'status' IS DISTINCT FROM 'source-conflict' THEN RAISE EXCEPTION 'QA05 source conflict'; END IF;
 r:=m004_manage_a_qa.apply_manage(a,op2,1,10,ids,add2);
 IF r->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'QA06 nested add'; END IF;
 r:=m004_manage_a_qa.apply_manage(a,op3,2,10,ids,'{"kind":"archive","id":"food"}');
 IF r->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'QA07 archive'; END IF;
 r:=m004_manage_a_qa.apply_manage(a,op4,3,10,ids,'{"kind":"rename","id":"tea","name":"Coffee"}');
 IF r->>'status' IS DISTINCT FROM 'invalid' THEN RAISE EXCEPTION 'QA08 archived ancestor'; END IF;
 r:=m004_manage_a_qa.apply_manage(a,op4,3,10,ids,'{"kind":"restore","id":"food"}');
 IF r->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'QA09 restore'; END IF;
 r:=m004_manage_a_qa.apply_manage(a,op5,4,10,ids,'{"kind":"delete","id":"food"}');
 IF r->>'status' IS DISTINCT FROM 'invalid' THEN RAISE EXCEPTION 'QA10 delete blocked'; END IF;
 r:=m004_manage_a_qa.apply_manage(a,op5,4,10,ids,'{"kind":"add","id":"other","parent":null,"name":"food"}');
 IF r->>'status' IS DISTINCT FROM 'invalid' THEN RAISE EXCEPTION 'QA11 duplicate sibling'; END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_manage_a_qa.state WHERE owner=b AND revision=0 AND config->'roots'='[]'::jsonb)
 OR EXISTS(SELECT 1 FROM m004_manage_a_qa.receipts WHERE owner=b) THEN RAISE EXCEPTION 'QA12 fixture isolation'; END IF;
 SELECT config INTO row_before FROM m004_manage_a_qa.state WHERE owner=a;
 BEGIN
  r:=m004_manage_a_qa.apply_manage(a,op6,4,10,ids,'{"kind":"rename","id":"tea","name":"Coffee"}');
  IF r->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'QA13 rollback preparation'; END IF;
  RAISE EXCEPTION USING ERRCODE='P0041',MESSAGE='intentional rollback';
 EXCEPTION WHEN SQLSTATE 'P0041' THEN NULL;
 END;
 SELECT config INTO row_after FROM m004_manage_a_qa.state WHERE owner=a;
 IF row_before IS DISTINCT FROM row_after OR EXISTS(SELECT 1 FROM m004_manage_a_qa.receipts WHERE owner=a AND operation_id=op6) THEN RAISE EXCEPTION 'QA13 atomic rollback'; END IF;
 IF EXISTS(SELECT 1 FROM m004_manage_a_qa.state WHERE config->'links' IS DISTINCT FROM '[]'::jsonb) THEN RAISE EXCEPTION 'QA14 no ledger links'; END IF;
 IF has_schema_privilege('authenticated','m004_manage_a_qa','USAGE')
 OR has_table_privilege('authenticated','m004_manage_a_qa.state','SELECT')
 OR has_function_privilege('authenticated','m004_manage_a_qa.apply_manage(text,uuid,bigint,bigint,jsonb,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'QA15 application access closed'; END IF;
 RAISE NOTICE '15 fixture assertion groups passed; rollback follows';
END $qa$;
ROLLBACK;
