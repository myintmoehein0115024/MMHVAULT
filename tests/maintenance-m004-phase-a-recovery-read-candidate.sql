-- M004 Phase A: private Manage-only storage review, rollback fixture.
-- NOT a migration. No real Auth identity, financial tables, external API or grants.
-- Execute only in an explicitly approved isolated test environment.
BEGIN;
CREATE SCHEMA m004_recovery_a_qa;
REVOKE ALL ON SCHEMA m004_recovery_a_qa FROM PUBLIC,anon,authenticated,service_role;
-- Synthetic registry only; never an authentication or deletion authorization mechanism.
CREATE TABLE m004_recovery_a_qa.owner_fixture(
 owner text PRIMARY KEY CHECK(owner ~ '^synthetic-[A-Za-z0-9_-]{1,100}$')
);
ALTER TABLE m004_recovery_a_qa.owner_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_recovery_a_qa.owner_fixture FORCE ROW LEVEL SECURITY;
CREATE TABLE m004_recovery_a_qa.state (
 owner text PRIMARY KEY REFERENCES m004_recovery_a_qa.owner_fixture(owner) ON DELETE CASCADE,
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
CREATE TABLE m004_recovery_a_qa.receipts(
 owner text NOT NULL REFERENCES m004_recovery_a_qa.state(owner) ON DELETE CASCADE,
 operation_id uuid NOT NULL,
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND octet_length(payload::text)<=32768),
 revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
 PRIMARY KEY(owner,operation_id), UNIQUE(owner,revision)
);
ALTER TABLE m004_recovery_a_qa.state ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_recovery_a_qa.state FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_recovery_a_qa.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_recovery_a_qa.receipts FORCE ROW LEVEL SECURITY;
-- No policies or application grants: only the approved rollback test owner can run fixtures.
REVOKE ALL ON ALL TABLES IN SCHEMA m004_recovery_a_qa FROM PUBLIC,anon,authenticated,service_role;

-- Reuse reviewed category validator from blob 3e3aa83bbed05e3e62236cb115ebc1d02b0c822a; schema name only changed.
CREATE FUNCTION m004_recovery_a_qa.js_text_valid(s text, max_units integer)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $text$
 SELECT length(s)>0 AND
 (length(s)+(SELECT count(*) FROM regexp_split_to_table(s,'') c WHERE octet_length(c)=4))<=max_units
 AND btrim(s,chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))=s
 AND s COLLATE "C" !~ '[[:cntrl:]]'
$text$;
REVOKE ALL ON FUNCTION m004_recovery_a_qa.js_text_valid(text,integer) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION m004_recovery_a_qa.apply_category_action(cfg jsonb, graph jsonb, ids jsonb, act jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE w text:=cfg->>'owner'; kind text:=act->>'kind'; nid text:=act->>'id'; par text:=act->>'parent'; nm text; idx int; ni int; nodes jsonb; node jsonb; parent_node jsonb; cur text; depth int; pos bigint; sibling_ids text[]; requested text[]; k text; required text[]; cnt int; roots jsonb:=cfg->'roots';
BEGIN
 IF jsonb_typeof(ids) IS DISTINCT FROM 'object' OR jsonb_typeof(act) IS DISTINCT FROM 'object' OR jsonb_typeof(roots) IS DISTINCT FROM 'array' OR cfg->'links' IS DISTINCT FROM '[]'::jsonb OR cfg->'version' IS DISTINCT FROM '1'::jsonb OR graph->>'ownerId' IS DISTINCT FROM w OR graph->'version' IS DISTINCT FROM '1'::jsonb THEN RETURN NULL;END IF;
 IF (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(ids) key) IS DISTINCT FROM ARRAY['category','transaction','type'] THEN RETURN NULL;END IF;
 FOREACH k IN ARRAY ARRAY['type','transaction','category'] LOOP
 IF jsonb_typeof(ids->k) IS DISTINCT FROM 'string' OR m004_recovery_a_qa.js_text_valid(ids->>k,180) IS NOT TRUE THEN RETURN NULL;END IF;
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
  IF m004_recovery_a_qa.js_text_valid(act->>'name',100) IS NOT TRUE OR m004_recovery_a_qa.js_text_valid(nm,100) IS NOT TRUE THEN RETURN NULL;END IF;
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
REVOKE ALL ON FUNCTION m004_recovery_a_qa.apply_category_action(jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Private fixture command. Caller owner is a synthetic test parameter, not an Auth proof.
-- Do not publish or grant EXECUTE to app roles. Real source locks and identity remain separate.
CREATE FUNCTION m004_recovery_a_qa.apply_manage(
 p_owner text,p_operation uuid,p_revision bigint,p_source_revision bigint,p_ids jsonb,p_action jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE s m004_recovery_a_qa.state%ROWTYPE; previous m004_recovery_a_qa.receipts%ROWTYPE;
 payload jsonb; next_cfg jsonb;
BEGIN
 IF p_owner IS NULL OR p_owner !~ '^synthetic-[A-Za-z0-9_-]{1,100}$' OR p_operation IS NULL
 OR p_revision IS NULL OR p_revision NOT BETWEEN 0 AND 9007199254740990
 OR p_source_revision IS NULL OR p_source_revision NOT BETWEEN 0 AND 9007199254740991
 OR jsonb_typeof(p_ids) IS DISTINCT FROM 'object' OR jsonb_typeof(p_action) IS DISTINCT FROM 'object'
 OR coalesce(p_action->>'kind','') NOT IN ('add','rename','archive','restore')
 OR octet_length(p_ids::text)+octet_length(p_action::text)>30000
 THEN RETURN '{"status":"invalid"}'; END IF;
 SELECT * INTO s FROM m004_recovery_a_qa.state WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"status":"not-found"}'; END IF;
 payload:=jsonb_build_object('revision',p_revision,'sourceRevision',p_source_revision,'ids',p_ids,'action',p_action);
 SELECT * INTO previous FROM m004_recovery_a_qa.receipts WHERE owner=p_owner AND operation_id=p_operation;
 IF FOUND THEN
  IF previous.payload IS DISTINCT FROM payload THEN RETURN '{"status":"operation-conflict"}'; END IF;
  RETURN jsonb_build_object('status','committed','operationId',p_operation,'revision',previous.revision::text,'replayed',true);
 END IF;
 IF s.source_revision<>p_source_revision THEN RETURN '{"status":"source-conflict"}'; END IF;
 IF s.revision<>p_revision THEN RETURN '{"status":"revision-conflict"}'; END IF;
 IF (SELECT count(*) FROM m004_recovery_a_qa.receipts WHERE owner=p_owner)>=200 THEN RETURN '{"status":"fixture-limit"}'; END IF;
 next_cfg:=m004_recovery_a_qa.apply_category_action(s.config,s.graph,p_ids,p_action);
 IF next_cfg IS NULL OR next_cfg->'links' IS DISTINCT FROM '[]'::jsonb
 OR next_cfg->'revision' IS DISTINCT FROM to_jsonb(p_revision+1)
 OR octet_length(next_cfg::text)>5000000 THEN RETURN '{"status":"invalid"}'; END IF;
 UPDATE m004_recovery_a_qa.state SET config=next_cfg,revision=p_revision+1
 WHERE owner=p_owner AND revision=p_revision AND source_revision=p_source_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'Manage fixture changed unexpectedly'; END IF;
 INSERT INTO m004_recovery_a_qa.receipts(owner,operation_id,payload,revision)
 VALUES(p_owner,p_operation,payload,p_revision+1);
 RETURN jsonb_build_object('status','committed','operationId',p_operation,'revision',(p_revision+1)::text,'replayed',false);
END $fn$;
REVOKE ALL ON FUNCTION m004_recovery_a_qa.apply_manage(text,uuid,bigint,bigint,jsonb,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
-- No exposure, no grants, no live source sync. Fixture shape only.

-- Source graph update and Manage command take the SAME owner-row lock.
-- This is a closed synthetic transaction fixture, not a production trigger,
-- an Auth proof, or permission to update any real source table.
CREATE FUNCTION m004_recovery_a_qa.apply_source(
 p_owner text,p_expected_source bigint,p_expected_tree bigint,p_graph jsonb
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $source$
DECLARE s m004_recovery_a_qa.state%ROWTYPE; r jsonb; ids jsonb; g jsonb;
 a jsonb; b jsonb; c jsonb; oa jsonb; ob jsonb; oc jsonb;
 field text; allowed_keys text[]; n jsonb; all_ids text[]:=ARRAY[]::text[];
BEGIN
 IF p_owner IS NULL OR p_owner !~ '^synthetic-[A-Za-z0-9_-]{1,100}$'
 OR p_expected_source IS NULL OR p_expected_source NOT BETWEEN 0 AND 9007199254740990
 OR p_expected_tree IS NULL OR p_expected_tree NOT BETWEEN 0 AND 9007199254740991
 OR jsonb_typeof(p_graph) IS DISTINCT FROM 'object'
 OR octet_length(p_graph::text)>5000000 THEN RETURN 'invalid'; END IF;
 SELECT * INTO s FROM m004_recovery_a_qa.state WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN 'not-found'; END IF;
 IF s.source_revision<>p_expected_source THEN RETURN 'source-conflict'; END IF;
 IF s.revision<>p_expected_tree THEN RETURN 'tree-conflict'; END IF;
 -- Validate a projected, stable-ID graph only. No history, extra properties or
 -- arbitrary client-owned mapping. The real source must be server-derived.
 IF p_graph->>'ownerId' IS DISTINCT FROM p_owner OR p_graph->'version' IS DISTINCT FROM '1'::jsonb
 OR p_graph->'links' IS DISTINCT FROM '{}'::jsonb
 OR (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(p_graph) key)
 IS DISTINCT FROM ARRAY['categories','links','ownerId','transactions','types','version']
 THEN RETURN 'invalid'; END IF;
 FOREACH field IN ARRAY ARRAY['types','transactions','categories'] LOOP
  IF jsonb_typeof(p_graph->field) IS DISTINCT FROM 'array' THEN RETURN 'invalid'; END IF;
  IF jsonb_array_length(p_graph->field)>(CASE field WHEN 'types' THEN 128 WHEN 'transactions' THEN 512 ELSE 1024 END) THEN RETURN 'invalid'; END IF;
  allowed_keys:=CASE field WHEN 'types' THEN ARRAY['archived','id','label','ledgerType']
    WHEN 'transactions' THEN ARRAY['archived','id','kindId','label','parentId']
    ELSE ARRAY['archived','id','label','ledgerGroup','parentId'] END;
  FOR n IN SELECT value FROM jsonb_array_elements(p_graph->field) LOOP
   IF jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN 'invalid'; END IF;
   IF (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(n-'legacy') key) IS DISTINCT FROM allowed_keys
   OR (n ? 'legacy' AND jsonb_typeof(n->'legacy') IS DISTINCT FROM 'boolean')
   OR (n->'legacy'='true'::jsonb AND NOT EXISTS(
     SELECT 1 FROM jsonb_array_elements(s.graph->field) previous_node
     WHERE previous_node->>'id'=n->>'id' AND previous_node->'legacy'='true'::jsonb))
   OR EXISTS(SELECT 1 FROM jsonb_array_elements(s.graph->field) previous_node
     WHERE previous_node->>'id'=n->>'id' AND previous_node->'legacy'='true'::jsonb
       AND n->'legacy' IS DISTINCT FROM 'true'::jsonb)
   OR jsonb_typeof(n->'id') IS DISTINCT FROM 'string'
   OR m004_recovery_a_qa.js_text_valid(n->>'id',180) IS NOT TRUE
   OR (n->>'id')=ANY(all_ids)
   OR jsonb_typeof(n->'label') IS DISTINCT FROM 'string'
   OR m004_recovery_a_qa.js_text_valid(n->>'label',40) IS NOT TRUE
   OR jsonb_typeof(n->'archived') IS DISTINCT FROM 'boolean'
   THEN RETURN 'invalid'; END IF;
   all_ids:=array_append(all_ids,n->>'id');
  END LOOP;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_graph->'types') t
  WHERE jsonb_typeof(t->'ledgerType') IS DISTINCT FROM 'string' OR t->>'ledgerType' NOT IN ('Income','Expense','Transfer'))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_graph->'transactions') x WHERE NOT EXISTS(
 SELECT 1 FROM jsonb_array_elements(p_graph->'types') t WHERE t->>'id'=x->>'parentId'
 AND (t->>'ledgerType',x->>'kindId') IN (('Income','Income|Income'),('Expense','Expense|Expense'),('Expense','Expense|Personal'),('Income','Income|Loans'),('Expense','Expense|Loans'),('Transfer','Transfer|Transfer'),('Income','Income|Data Adjustment'),('Expense','Expense|Data Adjustment'))))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_graph->'categories') z WHERE NOT EXISTS(
 SELECT 1 FROM jsonb_array_elements(p_graph->'transactions') x WHERE x->>'id'=z->>'parentId'
 AND (x->>'kindId',z->>'ledgerGroup') IN (('Income|Income','Income'),('Expense|Expense','Expense'),('Expense|Personal','Personal'),('Income|Loans','LoanIncome'),('Expense|Loans','LoanExpense'),('Transfer|Transfer','Transfer'),('Income|Data Adjustment','Data Adjustment'),('Expense|Data Adjustment','Data Adjustment'))))
 THEN RETURN 'invalid'; END IF;
 -- Match the legacy model's duplicate-name rule for persisted source graphs.
 -- Distinct stable IDs may share a canonical Category label only when both
 -- were already marked legacy. Do not manufacture a new legacy exception.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_graph->'types') a1
   JOIN jsonb_array_elements(p_graph->'types') a2 ON a1->>'id'<>a2->>'id'
   AND lower(a1->>'label')=lower(a2->>'label'))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_graph->'transactions') a1
   JOIN jsonb_array_elements(p_graph->'transactions') a2 ON a1->>'id'<>a2->>'id'
   AND a1->>'parentId'=a2->>'parentId' AND lower(a1->>'label')=lower(a2->>'label'))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_graph->'categories') a1
   JOIN jsonb_array_elements(p_graph->'categories') a2 ON a1->>'id'<>a2->>'id'
   AND a1->>'ledgerGroup'=a2->>'ledgerGroup' AND lower(a1->>'label')=lower(a2->>'label')
   WHERE a1->'legacy' IS DISTINCT FROM 'true'::jsonb OR a2->'legacy' IS DISTINCT FROM 'true'::jsonb)
 THEN RETURN 'invalid'; END IF;
 -- Nonempty partitions, including archived children, retain the same stable
 -- root IDs, parent chain and canonical mapping. No name-based reassociation.
 FOR r IN SELECT value FROM jsonb_array_elements(s.config->'roots') LOOP
  IF jsonb_array_length(r->'tree'->'nodes')=0 THEN CONTINUE; END IF;
  ids:=r->'ids'; g:=s.graph;
  SELECT value INTO oa FROM jsonb_array_elements(g->'types') WHERE value->>'id'=ids->>'type';
  SELECT value INTO ob FROM jsonb_array_elements(g->'transactions') WHERE value->>'id'=ids->>'transaction' AND value->>'parentId'=ids->>'type';
  SELECT value INTO oc FROM jsonb_array_elements(g->'categories') WHERE value->>'id'=ids->>'category' AND value->>'parentId'=ids->>'transaction';
  IF oa IS NULL OR ob IS NULL OR oc IS NULL THEN RETURN 'detached-source'; END IF;
  SELECT value INTO a FROM jsonb_array_elements(p_graph->'types') WHERE value->>'id'=ids->>'type';
  SELECT value INTO b FROM jsonb_array_elements(p_graph->'transactions') WHERE value->>'id'=ids->>'transaction' AND value->>'parentId'=ids->>'type';
  SELECT value INTO c FROM jsonb_array_elements(p_graph->'categories') WHERE value->>'id'=ids->>'category' AND value->>'parentId'=ids->>'transaction';
  IF a IS NULL OR b IS NULL OR c IS NULL THEN RETURN 'protected-root'; END IF;
  IF a->'ledgerType' IS DISTINCT FROM oa->'ledgerType' OR b->'kindId' IS DISTINCT FROM ob->'kindId'
   OR c->'ledgerGroup' IS DISTINCT FROM oc->'ledgerGroup' THEN RETURN 'protected-mapping'; END IF;
 END LOOP;
 IF p_graph=s.graph THEN RETURN 'unchanged'; END IF;
 UPDATE m004_recovery_a_qa.state SET graph=p_graph,source_revision=p_expected_source+1
 WHERE owner=p_owner AND revision=p_expected_tree AND source_revision=p_expected_source;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unexpected source conflict'; END IF;
 RETURN 'committed';
END $source$;
REVOKE ALL ON FUNCTION m004_recovery_a_qa.apply_source(text,bigint,bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;


-- Simulates the existing full-JSON configuration UPDATE and metadata-only
-- UPDATE. This is NOT the existing public.personal_configuration table.
-- No trigger on an existing table and no application role grants.
CREATE TABLE m004_recovery_a_qa.legacy_fixture(
 owner text PRIMARY KEY REFERENCES m004_recovery_a_qa.owner_fixture(owner) ON DELETE CASCADE,
 config jsonb NOT NULL CHECK(jsonb_typeof(config)='object'),
 language text NOT NULL DEFAULT 'en',
 timezone text NOT NULL DEFAULT 'Asia/Bangkok',
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE m004_recovery_a_qa.legacy_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_recovery_a_qa.legacy_fixture FORCE ROW LEVEL SECURITY;
REVOKE ALL ON m004_recovery_a_qa.legacy_fixture FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION m004_recovery_a_qa.guard_legacy_update()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
DECLARE s m004_recovery_a_qa.state%ROWTYPE; g jsonb; projected jsonb; result text;
BEGIN
 IF TG_OP='DELETE' THEN
  IF EXISTS(SELECT 1 FROM m004_recovery_a_qa.owner_fixture WHERE owner=OLD.owner)
  THEN RAISE EXCEPTION USING ERRCODE='P0043',MESSAGE='standalone config deletion rejected'; END IF;
  RETURN OLD;
 END IF;
 IF NEW.owner IS DISTINCT FROM OLD.owner THEN RAISE EXCEPTION USING ERRCODE='P0043',MESSAGE='source owner immutable'; END IF;
 IF NEW.config IS NOT DISTINCT FROM OLD.config THEN RETURN NEW; END IF;
 SELECT * INTO s FROM m004_recovery_a_qa.state WHERE owner=OLD.owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0043',MESSAGE='missing source state'; END IF;
 g:=NEW.config->'txHierarchyV11';
 IF jsonb_typeof(g) IS DISTINCT FROM 'object' OR g->>'ownerId' IS DISTINCT FROM OLD.owner
 OR g->'version' IS DISTINCT FROM '1'::jsonb OR jsonb_typeof(g->'links') IS DISTINCT FROM 'object'
 THEN RAISE EXCEPTION USING ERRCODE='P0043',MESSAGE='verified stable hierarchy required'; END IF;
 -- Strip only transaction links. Do not read their contents, or accept
 -- unrelated financial fields into the independent classification state.
 projected:=jsonb_build_object('version',g->'version','ownerId',g->'ownerId',
 'types',g->'types','transactions',g->'transactions','categories',g->'categories','links','{}'::jsonb);
 result:=m004_recovery_a_qa.apply_source(OLD.owner,s.source_revision,s.revision,projected);
 IF result NOT IN ('committed','unchanged') OR result IS NULL THEN
  RAISE EXCEPTION USING ERRCODE='P0043',MESSAGE='source update rejected: '||coalesce(result,'unknown');
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION m004_recovery_a_qa.guard_legacy_update() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER fixture_legacy_guard BEFORE UPDATE OR DELETE ON m004_recovery_a_qa.legacy_fixture
 FOR EACH ROW EXECUTE FUNCTION m004_recovery_a_qa.guard_legacy_update();




-- Closed fixture-only wire contract. This is NOT a member authorization
-- boundary or deployable RPC. Both functions retain invoker permissions.
CREATE FUNCTION m004_recovery_a_qa.read_snapshot(p_owner text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $snapshot$
 SELECT jsonb_build_object('owner',s.owner,'syntheticOnly',true,
 'revision',s.revision::text,'sourceRevision',s.source_revision::text,
 'graph',s.graph,'config',s.config)
 FROM m004_recovery_a_qa.state s
 WHERE s.owner=p_owner AND p_owner ~ '^synthetic-[A-Za-z0-9_-]{1,100}$'
 AND s.graph->'links'='{}'::jsonb AND s.config->'links'='[]'::jsonb
$snapshot$;
REVOKE ALL ON FUNCTION m004_recovery_a_qa.read_snapshot(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION m004_recovery_a_qa.apply_envelope(
 p_owner text,p_operation uuid,p_revision bigint,p_source_revision bigint,p_ids jsonb,p_action jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $envelope$
DECLARE result jsonb; receipt m004_recovery_a_qa.receipts%ROWTYPE;
BEGIN
 result:=m004_recovery_a_qa.apply_manage(p_owner,p_operation,p_revision,p_source_revision,p_ids,p_action);
 IF result->>'status' IS DISTINCT FROM 'committed' THEN RETURN result; END IF;
 -- The command holds the owner row lock until the transaction ends.
 -- Source revision comes from the stored operation payload, not a client echo.
 SELECT * INTO receipt FROM m004_recovery_a_qa.receipts
 WHERE owner=p_owner AND operation_id=p_operation;
 IF NOT FOUND OR receipt.revision::text IS DISTINCT FROM result->>'revision'
 OR receipt.operation_id::text IS DISTINCT FROM result->>'operationId'
 OR receipt.payload IS DISTINCT FROM jsonb_build_object('revision',p_revision,'sourceRevision',p_source_revision,'ids',p_ids,'action',p_action)
 THEN RAISE EXCEPTION 'Unconfirmed fixture receipt'; END IF;
 RETURN jsonb_build_object('owner',receipt.owner,'syntheticOnly',true,
 'sourceRevision',receipt.payload->>'sourceRevision','result',result);
END $envelope$;
REVOKE ALL ON FUNCTION m004_recovery_a_qa.apply_envelope(text,uuid,bigint,bigint,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Closed synthetic receipt lookup; not a live authentication boundary.
-- Only the stored operation payload is returned; no command is re-executed.
CREATE FUNCTION m004_recovery_a_qa.read_receipt(p_owner text,p_operation uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $receipt$
 SELECT jsonb_build_object(
  'owner',r.owner,'syntheticOnly',true,'sourceRevision',r.payload->>'sourceRevision',
  'request',jsonb_build_object('operationId',r.operation_id::text,
    'expectedRevision',r.payload->>'revision','expectedSourceRevision',r.payload->>'sourceRevision',
    'ids',r.payload->'ids','action',r.payload->'action'),
  'result',jsonb_build_object('status','committed','operationId',r.operation_id::text,
    'revision',r.revision::text,'replayed',false))
 FROM m004_recovery_a_qa.receipts r
 WHERE r.owner=p_owner AND r.operation_id=p_operation
 AND p_owner ~ '^synthetic-[A-Za-z0-9_-]{1,100}$'
 AND jsonb_typeof(r.payload->'revision')='number'
 AND r.payload->'revision'=to_jsonb(r.revision-1)
 AND jsonb_typeof(r.payload->'sourceRevision')='number'
 AND jsonb_typeof(r.payload->'ids')='object'
 AND jsonb_typeof(r.payload->'action')='object'
$receipt$;
REVOKE ALL ON FUNCTION m004_recovery_a_qa.read_receipt(text,uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $qa$
DECLARE a text:='synthetic-alpha'; b text:='synthetic-beta';
 ids jsonb:='{"type":"t","transaction":"x","category":"c"}';
 g jsonb:='{"version":1,"links":{},"types":[{"id":"t","label":"Expense","ledgerType":"Expense","archived":false}],"transactions":[{"id":"x","label":"Expense","parentId":"t","kindId":"Expense|Expense","archived":false}],"categories":[{"id":"c","label":"Dining","parentId":"x","ledgerGroup":"Expense","archived":false}]}';
 op uuid:='00000000-0000-4000-8000-000000000001';
 op2 uuid:='00000000-0000-4000-8000-000000000002';
 cmd jsonb:='{"kind":"add","id":"food","parent":null,"name":"Breakfast"}';
 q jsonb; original jsonb; before_read jsonb; updated jsonb;
BEGIN
 INSERT INTO m004_recovery_a_qa.owner_fixture(owner) VALUES(a),(b);
 INSERT INTO m004_recovery_a_qa.state(owner,revision,source_revision,graph,config)
 SELECT o,0,10,g||jsonb_build_object('ownerId',o),
 jsonb_build_object('owner',o,'version',1,'revision',0,'roots','[]'::jsonb,'links','[]'::jsonb)
 FROM unnest(ARRAY[a,b]) o;
 IF m004_recovery_a_qa.read_receipt(a,op) IS NOT NULL THEN RAISE EXCEPTION 'R01 missing receipt'; END IF;
 q:=m004_recovery_a_qa.apply_envelope(a,op,0,10,ids,cmd);
 IF q->'result'->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R02 setup'; END IF;
 original:=m004_recovery_a_qa.read_receipt(a,op);
 IF original IS DISTINCT FROM jsonb_build_object('owner',a,'syntheticOnly',true,'sourceRevision','10',
 'request',jsonb_build_object('operationId',op::text,'expectedRevision','0','expectedSourceRevision','10','ids',ids,'action',cmd),
 'result',jsonb_build_object('status','committed','operationId',op::text,'revision','1','replayed',false))
 THEN RAISE EXCEPTION 'R02 exact stored request and receipt'; END IF;
 before_read:=m004_recovery_a_qa.read_snapshot(a);
 IF m004_recovery_a_qa.read_receipt(a,op) IS DISTINCT FROM original
 OR m004_recovery_a_qa.read_snapshot(a) IS DISTINCT FROM before_read
 OR (SELECT count(*) FROM m004_recovery_a_qa.receipts WHERE owner=a)<>1
 THEN RAISE EXCEPTION 'R03 read only repeated lookup'; END IF;
 IF m004_recovery_a_qa.read_receipt(b,op) IS NOT NULL
 OR m004_recovery_a_qa.read_receipt('real-owner',op) IS NOT NULL
 OR m004_recovery_a_qa.read_receipt(a,NULL) IS NOT NULL
 THEN RAISE EXCEPTION 'R04 scope and invalid input'; END IF;
 q:=m004_recovery_a_qa.apply_envelope(b,op,0,10,ids,cmd||'{"name":"Dinner"}'::jsonb);
 IF q->'result'->>'status' IS DISTINCT FROM 'committed'
 OR m004_recovery_a_qa.read_receipt(b,op)->'request'->'action'->>'name' IS DISTINCT FROM 'Dinner'
 OR m004_recovery_a_qa.read_receipt(a,op) IS DISTINCT FROM original
 THEN RAISE EXCEPTION 'R05 same operation ID different fixture owner'; END IF;
 updated:=jsonb_set(before_read->'graph','{categories,0,label}','"Meals"'::jsonb);
 IF m004_recovery_a_qa.apply_source(a,10,1,updated) IS DISTINCT FROM 'committed'
 OR m004_recovery_a_qa.read_receipt(a,op) IS DISTINCT FROM original
 OR m004_recovery_a_qa.read_snapshot(a)->>'sourceRevision' IS DISTINCT FROM '11'
 THEN RAISE EXCEPTION 'R06 historical receipt remains original'; END IF;
 before_read:=m004_recovery_a_qa.read_snapshot(a);
 BEGIN
  q:=m004_recovery_a_qa.apply_envelope(a,op2,1,11,ids,'{"kind":"rename","id":"food","name":"Morning"}');
  IF q->'result'->>'status' IS DISTINCT FROM 'committed' OR m004_recovery_a_qa.read_receipt(a,op2) IS NULL
  THEN RAISE EXCEPTION 'R07 setup'; END IF;
  RAISE EXCEPTION USING ERRCODE='P0045',MESSAGE='intentional rollback';
 EXCEPTION WHEN SQLSTATE 'P0045' THEN NULL; END;
 IF m004_recovery_a_qa.read_receipt(a,op2) IS NOT NULL
 OR m004_recovery_a_qa.read_snapshot(a) IS DISTINCT FROM before_read
 THEN RAISE EXCEPTION 'R07 rolled back operation absent'; END IF;
 DELETE FROM m004_recovery_a_qa.owner_fixture WHERE owner=a;
 IF m004_recovery_a_qa.read_receipt(a,op) IS NOT NULL
 OR m004_recovery_a_qa.read_receipt(b,op)->>'owner' IS DISTINCT FROM b
 THEN RAISE EXCEPTION 'R08 owner cleanup'; END IF;
 IF has_schema_privilege('authenticated','m004_recovery_a_qa','USAGE')
 OR has_function_privilege('authenticated','m004_recovery_a_qa.read_receipt(text,uuid)','EXECUTE')
 OR has_function_privilege('anon','m004_recovery_a_qa.read_receipt(text,uuid)','EXECUTE')
 OR has_function_privilege('service_role','m004_recovery_a_qa.read_receipt(text,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'R09 closed privileges'; END IF;
 RAISE NOTICE '9 synthetic recovery receipt assertion groups completed';
END $qa$;
ROLLBACK;
