-- B27 R8: temporary server-side catalog conversion candidate, NOT an installation.
-- Inputs must be derived from a locked personal_configuration row in the final adapter.
-- No actual table access, auth changes or durable objects in this script.
BEGIN;
SET LOCAL statement_timeout='20s';
CREATE FUNCTION pg_temp.b27_catalog(owner_id uuid, cfg jsonb, nested jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $catalog$
DECLARE
 g jsonb; t jsonb; q jsonb; c jsonb; r jsonb; n jsonb; a jsonb; ids jsonb;
 types jsonb:='{}'; txs jsonb:='{}'; cats jsonb:='{}'; parts jsonb:='{}';
 result jsonb:='[]'; nodes jsonb; node_map jsonb; root_id text; node_id text;
 parent_id text; ancestor text; group_id text; name_key text; names jsonb:='{}';
 k text; root_prefix text; root_off boolean; off boolean; depth int; count_nodes int:=0;
BEGIN
 g:=cfg->'txHierarchyV11';
 IF (owner_id IS NOT NULL AND jsonb_typeof(g)='object' AND g->'version'='1'::jsonb
 AND g->>'ownerId'=owner_id::text AND jsonb_typeof(g->'types')='array'
 AND jsonb_typeof(g->'transactions')='array' AND jsonb_typeof(g->'categories')='array'
 AND jsonb_typeof(nested)='object' AND nested->'version'='1'::jsonb
 AND nested->>'owner'=owner_id::text AND nested->'links'='[]'::jsonb
 AND jsonb_typeof(nested->'roots')='array' AND jsonb_typeof(nested->'revision')='number'
 AND nested->>'revision'~'^[1-9][0-9]{0,15}$'
 AND octet_length(g::text)<=5000000 AND octet_length(nested::text)<=5000000) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 IF (nested->>'revision')::numeric>9007199254740991 OR jsonb_array_length(nested->'roots')>1024
 OR jsonb_array_length(g->'types')>2200 OR jsonb_array_length(g->'transactions')>2200 OR jsonb_array_length(g->'categories')>2200 THEN RETURN NULL; END IF;
 FOR t IN SELECT x FROM jsonb_array_elements(g->'types') j(x) LOOP
  k:=t->>'id';
  IF (jsonb_typeof(t->'id')='string' AND length(k) BETWEEN 1 AND 180 AND jsonb_typeof(t->'archived')='boolean' AND jsonb_typeof(t->'ledgerType')='string') IS DISTINCT FROM true OR types ? k THEN RETURN NULL; END IF;
  types:=jsonb_set(types,ARRAY[k],t,true);
 END LOOP;
 FOR q IN SELECT x FROM jsonb_array_elements(g->'transactions') j(x) LOOP
  k:=q->>'id';
  IF (jsonb_typeof(q->'id')='string' AND length(k) BETWEEN 1 AND 180 AND jsonb_typeof(q->'archived')='boolean' AND jsonb_typeof(q->'kindId')='string' AND types ? (q->>'parentId')) IS DISTINCT FROM true OR txs ? k THEN RETURN NULL; END IF;
  txs:=jsonb_set(txs,ARRAY[k],q,true);
 END LOOP;
 FOR c IN SELECT x FROM jsonb_array_elements(g->'categories') j(x) LOOP
  k:=c->>'id';
  IF (jsonb_typeof(c->'id')='string' AND length(k) BETWEEN 1 AND 180 AND jsonb_typeof(c->'archived')='boolean' AND jsonb_typeof(c->'label')='string' AND length(c->>'label') BETWEEN 1 AND 100 AND txs ? (c->>'parentId')) IS DISTINCT FROM true OR cats ? k THEN RETURN NULL; END IF;
  cats:=jsonb_set(cats,ARRAY[k],c,true);
 END LOOP;
 FOR r IN SELECT x FROM jsonb_array_elements(nested->'roots') j(x) LOOP
  ids:=r->'ids'; c:=cats->(ids->>'category'); q:=txs->(ids->>'transaction'); t:=types->(ids->>'type');
  IF (jsonb_typeof(ids)='object' AND ids ?& ARRAY['type','transaction','category'] AND c IS NOT NULL AND q IS NOT NULL AND t IS NOT NULL
  AND c->>'parentId'=q->>'id' AND q->>'parentId'=t->>'id' AND r#>>'{tree,owner}'=owner_id::text AND jsonb_typeof(r#>'{tree,nodes}')='array') IS DISTINCT FROM true THEN RETURN NULL; END IF;
  k:=c->>'id'; IF parts ? k THEN RETURN NULL; END IF;
  parts:=jsonb_set(parts,ARRAY[k],r#>'{tree,nodes}',true);
  count_nodes:=count_nodes+jsonb_array_length(r#>'{tree,nodes}');
  IF count_nodes>2000 THEN RETURN NULL; END IF;
 END LOOP;
 FOR c IN SELECT x FROM jsonb_array_elements(g->'categories') j(x) LOOP
  q:=txs->(c->>'parentId'); t:=types->(q->>'parentId');
  IF q->>'kindId' NOT IN ('Expense|Expense','Expense|Personal') THEN CONTINUE; END IF;
  group_id:=CASE q->>'kindId' WHEN 'Expense|Expense' THEN 'Expense' ELSE 'Personal' END;
  IF (t->>'ledgerType'='Expense' AND c->>'ledgerGroup'=group_id) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  name_key:=jsonb_build_array(group_id,c->>'label')::text;
  IF names ? name_key THEN RETURN NULL; END IF;
  names:=jsonb_set(names,ARRAY[name_key],'true',true);
  -- Exact compact JSON identity, matching JSON.stringify on the APP.
  root_prefix:='['||to_jsonb(t->>'id')::text||','||to_jsonb(q->>'id')::text||','||to_jsonb(c->>'id')::text;
  root_id:=root_prefix||']';
  root_off:=(t->>'archived')::boolean OR (q->>'archived')::boolean OR (c->>'archived')::boolean;
  result:=result||jsonb_build_array(jsonb_build_object('id',root_id,'parent',NULL,'group',group_id,'name',c->>'label','archived',root_off));
  nodes:=coalesce(parts->(c->>'id'),'[]'::jsonb); node_map:='{}';
  FOR n IN SELECT x FROM jsonb_array_elements(nodes) j(x) LOOP
   k:=n->>'id';
   IF (n->>'owner'=owner_id::text AND jsonb_typeof(n->'id')='string' AND k~'^[A-Za-z0-9_-]{1,128}$'
    AND jsonb_typeof(n->'parent') IN ('null','string') AND jsonb_typeof(n->'archived')='boolean'
    AND jsonb_typeof(n->'name')='string' AND length(n->>'name') BETWEEN 1 AND 100) IS DISTINCT FROM true OR node_map ? k THEN RETURN NULL; END IF;
   node_map:=jsonb_set(node_map,ARRAY[k],n,true);
  END LOOP;
  FOR n IN SELECT x FROM jsonb_array_elements(nodes) j(x) LOOP
   k:=n->>'id'; node_id:=root_prefix||','||to_jsonb(k)::text||']';
   ancestor:=n->>'parent'; parent_id:=CASE WHEN ancestor IS NULL THEN root_id ELSE root_prefix||','||to_jsonb(ancestor)::text||']' END;
   off:=root_off OR (n->>'archived')::boolean; depth:=1;
   WHILE ancestor IS NOT NULL LOOP
    depth:=depth+1; IF depth>64 OR ancestor=k OR NOT(node_map ? ancestor) THEN RETURN NULL; END IF;
    a:=node_map->ancestor; off:=off OR (a->>'archived')::boolean; ancestor:=a->>'parent';
   END LOOP;
   result:=result||jsonb_build_array(jsonb_build_object('id',node_id,'parent',parent_id,'group',group_id,'name',n->>'name','archived',off));
  END LOOP;
  IF jsonb_array_length(result)>2200 THEN RETURN NULL; END IF;
 END LOOP;
 RETURN result;
END $catalog$;
DO $test$
DECLARE
 o uuid:='11111111-1111-4111-8111-111111111111'; other uuid:='99999999-9999-4999-8999-999999999999';
 cfg jsonb; nested jsonb; result jsonb; bad jsonb; root jsonb; leaf jsonb;
BEGIN
 cfg:=jsonb_build_object('txHierarchyV11',jsonb_build_object('version',1,'ownerId',o::text,
 'types','[{"id":"e","ledgerType":"Expense","archived":false}]'::jsonb,
 'transactions','[{"id":"x","parentId":"e","kindId":"Expense|Expense","archived":false},{"id":"p","parentId":"e","kindId":"Expense|Personal","archived":false}]'::jsonb,
 'categories','[{"id":"d","parentId":"x","ledgerGroup":"Expense","label":"Dining","archived":false},{"id":"r","parentId":"p","ledgerGroup":"Personal","label":"Other","archived":false},{"id":"s","parentId":"x","ledgerGroup":"Expense","label":"Shopping","archived":false}]'::jsonb));
 root:=jsonb_build_object('owner',o::text,'id','m','parent',NULL,'name','Meals','archived',false);
 leaf:=jsonb_build_object('owner',o::text,'id','b','parent','m','name','Breakfast','archived',false);
 nested:=jsonb_build_object('version',1,'owner',o::text,'revision',2,'links','[]'::jsonb,'roots',jsonb_build_array(jsonb_build_object('ids','{"type":"e","transaction":"x","category":"d"}'::jsonb,'tree',jsonb_build_object('owner',o::text,'nodes',jsonb_build_array(root,leaf)))));
 result:=pg_temp.b27_catalog(o,cfg,nested);
 IF jsonb_array_length(result) IS DISTINCT FROM 5 THEN RAISE EXCEPTION 'R8 full catalog'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result) j(x) WHERE x->>'id'='["e","x","s"]' AND x->'parent'='null'::jsonb) THEN RAISE EXCEPTION 'R8 root without partition'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result) j(x) WHERE x->>'id'='["e","p","r"]' AND x->>'group'='Personal') THEN RAISE EXCEPTION 'R8 personal'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result) j(x) WHERE x->>'id'='["e","x","d","b"]' AND x->>'parent'='["e","x","d","m"]') THEN RAISE EXCEPTION 'R8 compact identity'; END IF;
 IF pg_temp.b27_catalog(other,cfg,nested) IS NOT NULL THEN RAISE EXCEPTION 'R8 owner mismatch'; END IF;
 bad:=jsonb_set(nested,'{roots,0,tree,nodes,0,archived}','true');
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(pg_temp.b27_catalog(o,cfg,bad)) j(x) WHERE x->>'id'='["e","x","d","b"]' AND x->'archived'='true'::jsonb) THEN RAISE EXCEPTION 'R8 ancestor archive'; END IF;
 bad:=jsonb_set(cfg,'{txHierarchyV11,categories,0,archived}','true');
 IF (SELECT count(*) FROM jsonb_array_elements(pg_temp.b27_catalog(o,bad,nested)) j(x) WHERE x->'archived'='true'::jsonb)<>3 THEN RAISE EXCEPTION 'R8 root archive'; END IF;
 bad:=jsonb_set(cfg,'{txHierarchyV11,categories,2,label}','"Dining"');
 IF pg_temp.b27_catalog(o,bad,nested) IS NOT NULL THEN RAISE EXCEPTION 'R8 duplicate group label'; END IF;
 bad:=jsonb_set(nested,'{roots,0,tree,nodes,1,parent}','"unknown"');
 IF pg_temp.b27_catalog(o,cfg,bad) IS NOT NULL THEN RAISE EXCEPTION 'R8 missing ancestor'; END IF;
 bad:=jsonb_set(nested,'{roots,0,tree,nodes,0,parent}','"b"');
 IF pg_temp.b27_catalog(o,cfg,bad) IS NOT NULL THEN RAISE EXCEPTION 'R8 cycle'; END IF;
 bad:=jsonb_set(nested,'{roots,0,ids,category}','"s"'); bad:=jsonb_set(bad,'{roots,0,ids,transaction}','"p"');
 IF pg_temp.b27_catalog(o,cfg,bad) IS NOT NULL THEN RAISE EXCEPTION 'R8 invalid partition'; END IF;
 bad:=jsonb_set(nested,'{roots,0,tree,nodes,1,owner}',to_jsonb(other::text));
 IF pg_temp.b27_catalog(o,cfg,bad) IS NOT NULL THEN RAISE EXCEPTION 'R8 node owner'; END IF;
END $test$;
SELECT 'B27 R8 catalog assertions passed' AS result;
ROLLBACK;
