-- REVIEW ONLY, rollback fixture. No live deployment.
-- Compose with the corrected structure and RPC read fixture within one rollback.
-- Uses synthetic sessions via rpc_preview_read; never use this helper live.
-- No grants included. Existing configuration must be a validated synthetic fixture.
BEGIN;
CREATE FUNCTION m004_staging_candidate.js_text_valid(s text, max_units integer)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $text$
 SELECT length(s)>0 AND
 (length(s)+(SELECT count(*) FROM regexp_split_to_table(s,'') c WHERE octet_length(c)=4))<=max_units
 AND btrim(s,chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))=s
 AND s COLLATE "C" !~ '[[:cntrl:]]'
$text$;
REVOKE ALL ON FUNCTION m004_staging_candidate.js_text_valid(text,integer) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION m004_staging_candidate.apply_category_action(cfg jsonb, graph jsonb, ids jsonb, act jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE w text:=cfg->>'owner'; kind text:=act->>'kind'; nid text:=act->>'id'; par text:=act->>'parent'; nm text; idx int; ni int; nodes jsonb; node jsonb; parent_node jsonb; cur text; depth int; pos bigint; sibling_ids text[]; requested text[]; k text; required text[]; cnt int; roots jsonb:=cfg->'roots';
BEGIN
 IF jsonb_typeof(ids) IS DISTINCT FROM 'object' OR jsonb_typeof(act) IS DISTINCT FROM 'object' OR jsonb_typeof(roots) IS DISTINCT FROM 'array' OR cfg->'links' IS DISTINCT FROM '[]'::jsonb OR cfg->'version' IS DISTINCT FROM '1'::jsonb OR graph->>'ownerId' IS DISTINCT FROM w OR graph->'version' IS DISTINCT FROM '1'::jsonb THEN RETURN NULL;END IF;
 IF (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(ids) key) IS DISTINCT FROM ARRAY['category','transaction','type'] THEN RETURN NULL;END IF;
 FOREACH k IN ARRAY ARRAY['type','transaction','category'] LOOP
 IF jsonb_typeof(ids->k) IS DISTINCT FROM 'string' OR m004_staging_candidate.js_text_valid(ids->>k,180) IS NOT TRUE THEN RETURN NULL;END IF;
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
  IF m004_staging_candidate.js_text_valid(act->>'name',100) IS NOT TRUE OR m004_staging_candidate.js_text_valid(nm,100) IS NOT TRUE THEN RETURN NULL;END IF;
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
REVOKE ALL ON FUNCTION m004_staging_candidate.apply_category_action(jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION m004_staging_candidate.rpc_preview_save(p_operation uuid,p_revision text,p_ids jsonb,p_action jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE admitted jsonb; who uuid; sid uuid; w text; cfg jsonb; graph jsonb; next_cfg jsonb; payload jsonb; prev m004_staging_candidate.receipts%ROWTYPE; out_value jsonb; rev bigint;
BEGIN
 IF p_operation IS NULL OR p_revision IS NULL OR p_revision !~ '^(0|[1-9][0-9]{0,15})$' OR p_revision::numeric>=9007199254740991 OR p_ids IS NULL OR p_action IS NULL OR octet_length(p_ids::text)+octet_length(p_action::text)>90000 THEN RETURN '{"status":"invalid"}';END IF;
 -- Existing read helper verifies synthetic auth and locks shared gate, charging
 -- exactly one admission. Its snapshot is never returned by this save endpoint.
 admitted:=m004_staging_candidate.rpc_preview_read('snapshot',NULL,NULL,NULL);
 IF admitted->>'status' IS DISTINCT FROM 'ok' THEN RETURN admitted;END IF;
 who:=(admitted->>'subject')::uuid;sid:=(admitted->>'session')::uuid;w:='synthetic-'||who::text;
 payload:=jsonb_build_object('revision',p_revision,'ids',p_ids,'action',p_action);
 SELECT * INTO prev FROM m004_staging_candidate.receipts WHERE workspace=w AND operation_id=p_operation;
 IF FOUND THEN
  IF prev.request=payload::text THEN RETURN jsonb_build_object('status','ok','subject',who,'session',sid,'receipt',prev.result);END IF;
  RETURN '{"status":"operation-conflict"}';
 END IF;
 SELECT a.config,a.graph,a.revision INTO cfg,graph,rev FROM m004_staging_candidate.workspaces a WHERE a.user_id=who AND a.workspace=w AND a.allowed FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"status":"forbidden"}';END IF;
 IF rev::text<>p_revision THEN RETURN jsonb_build_object('status','revision-conflict','revision',rev::text);END IF;
 next_cfg:=m004_staging_candidate.apply_category_action(cfg,graph,p_ids,p_action);
 IF next_cfg IS NULL OR octet_length(next_cfg::text)>5000000 OR next_cfg->'links' IS DISTINCT FROM cfg->'links' THEN RETURN '{"status":"invalid"}';END IF;
 IF (auth.jwt()->>'exp')::bigint<=extract(epoch FROM clock_timestamp()) OR NOT EXISTS(SELECT 1 FROM m004_staging_candidate.rpc_mock_sessions m WHERE m.user_id=who AND m.session_id=sid AND m.aal='aal2' AND m.verified AND m.not_after>clock_timestamp()) THEN RETURN '{"status":"forbidden"}';END IF;
 UPDATE m004_staging_candidate.gate SET mutations=mutations+1 WHERE singleton AND enabled AND expires_at>clock_timestamp() AND mutations<8;
 IF NOT FOUND THEN RETURN '{"status":"mutation-limit"}';END IF;
 UPDATE m004_staging_candidate.workspaces SET config=next_cfg,revision=rev+1 WHERE user_id=who AND workspace=w AND allowed AND revision=rev;
 IF NOT FOUND THEN RAISE EXCEPTION 'M004 revision conflict';END IF;
 out_value:=jsonb_build_object('operationId',p_operation,'revision',(rev+1)::text,'status','committed');
 INSERT INTO m004_staging_candidate.receipts(workspace,operation_id,request,result) VALUES(w,p_operation,payload::text,out_value);
 RETURN jsonb_build_object('status','ok','subject',who,'session',sid,'receipt',out_value);
END $fn$;
REVOKE ALL ON FUNCTION m004_staging_candidate.rpc_preview_save(uuid,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.mmh_m004_preview_save_v1(p_operation uuid,p_revision text,p_ids jsonb,p_action jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT m004_staging_candidate.rpc_preview_save(p_operation,p_revision,p_ids,p_action)
$fn$;
REVOKE ALL ON FUNCTION public.mmh_m004_preview_save_v1(uuid,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
ROLLBACK;
