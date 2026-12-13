-- B27 R3 isolated lifecycle candidate; never install this as a migration.
-- Reuses the R2-verified arithmetic function. Temporary functions only.
-- No auth calls, real tables, real members, durable receipts or schema changes.
BEGIN;
SET LOCAL statement_timeout = '20s';
CREATE FUNCTION pg_temp.b27_check_totals(
  tree jsonb, amounts jsonb, expense jsonb, personal jsonb, monthly numeric
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $b27$
DECLARE
  r jsonb; n jsonb; a jsonb; k text; parent_key text; item_key text;
  lookup jsonb := '{}'::jsonb; totals jsonb := '{}'::jsonb;
  child_counts jsonb := '{}'::jsonb; child_sums jsonb := '{}'::jsonb;
  root_names jsonb := '{}'::jsonb;
  root_name text; grp text; root_tag text; value_minor numeric; expected_minor numeric;
  expense_total numeric := 0; guard_count integer;
BEGIN
  IF (jsonb_typeof(tree)='array' AND jsonb_array_length(tree)<=2200
      AND jsonb_typeof(amounts)='object' AND jsonb_typeof(expense)='object'
      AND jsonb_typeof(personal)='object' AND monthly>=0
      AND monthly*100=trunc(monthly*100) AND monthly*100<=9007199254740991) IS DISTINCT FROM true THEN RETURN false; END IF;
  -- The final trigger MUST construct tree from the locked, owner-verified server
  -- category graph, not from request JSON. This kernel only checks arithmetic.
  FOR r IN SELECT x FROM jsonb_array_elements(tree) j(x) LOOP
    IF (jsonb_typeof(r)='object' AND r ?& ARRAY['id','parent','group','name','archived']
      AND jsonb_typeof(r->'id')='string' AND length(r->>'id') BETWEEN 1 AND 1024
      AND jsonb_typeof(r->'archived')='boolean'
      AND jsonb_typeof(r->'name')='string' AND length(r->>'name') BETWEEN 1 AND 100
      AND r->>'group' IN ('Expense','Personal')
      AND jsonb_typeof(r->'parent') IN ('null','string')) IS DISTINCT FROM true THEN RETURN false; END IF;
    k:=r->>'id'; IF lookup ? k THEN RETURN false; END IF;
    lookup:=jsonb_set(lookup,ARRAY[k],r,true);
  END LOOP;
  FOR k,r IN SELECT key,value FROM jsonb_each(lookup) LOOP
    parent_key:=r->>'parent';
    IF parent_key IS NOT NULL THEN
      IF NOT (lookup ? parent_key) OR lookup->parent_key->>'group' IS DISTINCT FROM r->>'group' THEN RETURN false; END IF;
      IF (lookup->parent_key->>'archived')::boolean AND NOT (r->>'archived')::boolean THEN RETURN false; END IF;
      item_key:=parent_key; guard_count:=0;
      WHILE item_key IS NOT NULL LOOP
        guard_count:=guard_count+1;
        IF guard_count>64 OR item_key=k OR NOT (lookup ? item_key) THEN RETURN false; END IF;
        item_key:=lookup->item_key->>'parent';
      END LOOP;
      child_counts:=jsonb_set(child_counts,ARRAY[parent_key],to_jsonb(coalesce((child_counts->>parent_key)::numeric,0)+1),true);
    ELSE
      root_tag:=jsonb_build_array(r->>'group',r->>'name')::text;
      IF root_names ? root_tag THEN RETURN false; END IF;
      root_names:=jsonb_set(root_names,ARRAY[root_tag],to_jsonb(k),true);
    END IF;
  END LOOP;
  FOR k,a IN SELECT key,value FROM jsonb_each(amounts) LOOP
    IF NOT (lookup ? k) OR lookup->k->>'parent' IS NULL OR jsonb_typeof(a)<>'number' OR a::text !~ '^[1-9][0-9]{0,15}$' THEN RETURN false; END IF;
    IF (a::text)::numeric>9007199254740991 OR (lookup->k->>'archived')::boolean THEN RETURN false; END IF;
  END LOOP;
  FOR grp IN SELECT x FROM unnest(ARRAY['Expense','Personal']) j(x) LOOP
    FOR root_name,a IN SELECT key,value FROM jsonb_each(CASE grp WHEN 'Expense' THEN expense ELSE personal END) LOOP
      root_tag:=jsonb_build_array(grp,root_name)::text;
      IF NOT(root_names ? root_tag) OR jsonb_typeof(a)<>'number' THEN RETURN false; END IF;
      value_minor:=(a::text)::numeric*100;
      IF value_minor<=0 OR value_minor<>trunc(value_minor) OR value_minor>9007199254740991 OR (lookup->(root_names->>root_tag)->>'archived')::boolean THEN RETURN false; END IF;
      IF grp='Expense' THEN expense_total:=expense_total+value_minor; END IF;
    END LOOP;
  END LOOP;
  IF expense_total<>monthly*100 THEN RETURN false; END IF;
  FOR k,r IN SELECT key,value FROM jsonb_each(lookup) LOOP
    parent_key:=r->>'parent';
    IF parent_key IS NULL THEN
      a:=CASE r->>'group' WHEN 'Expense' THEN expense->(r->>'name') ELSE personal->(r->>'name') END;
      value_minor:=coalesce((a::text)::numeric*100,0);
    ELSE value_minor:=coalesce((amounts->>k)::numeric,0);
    END IF;
    totals:=jsonb_set(totals,ARRAY[k],to_jsonb(value_minor),true);
    IF parent_key IS NOT NULL THEN child_sums:=jsonb_set(child_sums,ARRAY[parent_key],to_jsonb(coalesce((child_sums->>parent_key)::numeric,0)+value_minor),true); END IF;
  END LOOP;
  FOR k,r IN SELECT key,value FROM jsonb_each(lookup) LOOP
    IF (r->>'archived')::boolean AND (totals->>k)::numeric<>0 THEN RETURN false; END IF;
    IF child_counts ? k THEN
      expected_minor:=coalesce((child_sums->>k)::numeric,0);
      IF expected_minor>9007199254740991 OR (totals->>k)::numeric<>expected_minor THEN RETURN false; END IF;
    END IF;
  END LOOP;
  RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $b27$;


CREATE FUNCTION pg_temp.b27_check_transition(
 old_row jsonb, new_row jsonb, tree jsonb, trusted_owner uuid, trusted_revision bigint,
 operation text, reviewed_old jsonb DEFAULT NULL, reviewed_new jsonb DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $r3$
DECLARE
 v jsonb; prior jsonb; node jsonb; k text; grp text; label text;
 old_mode text; new_mode text; old_rev numeric; old_value numeric; new_value numeric;
 leaf_changed boolean := false; is_leaf boolean; archived boolean;
 old_alloc jsonb; new_alloc jsonb; old_map jsonb; new_map jsonb;
 expected_keys text[] := ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'];
BEGIN
 -- trusted_owner and tree represent verified, locked server context in this
 -- isolated contract. They MUST NOT be accepted as authorization from clients.
 IF trusted_owner IS NULL OR trusted_revision IS NULL OR trusted_revision<1 OR trusted_revision>9007199254740991
 OR jsonb_typeof(old_row) IS DISTINCT FROM 'object' OR jsonb_typeof(new_row) IS DISTINCT FROM 'object'
 OR operation IS NULL OR operation NOT IN ('convert','edit') THEN RETURN false; END IF;
 IF (old_row->>'user_id'=trusted_owner::text AND new_row->>'user_id'=trusted_owner::text
 AND new_row->>'budget_month'=old_row->>'budget_month'
 AND old_row->>'budget_month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])-01$'
 AND new_row->>'currency'=old_row->>'currency' AND old_row->>'currency' ~ '^[A-Z]{3}$'
 AND old_row ? 'budget_expected_token' AND old_row->'budget_expected_token'='null'::jsonb
 AND new_row->>'budget_expected_token'=old_row->>'budget_write_token'
 AND (old_row->>'budget_write_token')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
 AND (new_row->>'budget_write_token')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
 AND (new_row->>'budget_write_token')::uuid<>(old_row->>'budget_write_token')::uuid) IS DISTINCT FROM true THEN RETURN false; END IF;
 old_mode:=coalesce(old_row->>'budget_rollup_mode','legacy'); new_mode:=new_row->>'budget_rollup_mode';
 IF new_mode IS DISTINCT FROM 'leaf-rollup-v1' OR (operation='convert' AND old_mode<>'legacy')
 OR (operation='edit' AND old_mode<>'leaf-rollup-v1') THEN RETURN false; END IF;
 IF NOT(old_row ? 'm004_child_budget') OR jsonb_typeof(old_row->'category_budgets') IS DISTINCT FROM 'object'
 OR jsonb_typeof(old_row->'personal_category_budgets') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 prior:=old_row->'m004_child_budget'; v:=new_row->'m004_child_budget';
 IF (jsonb_typeof(v)='object' AND v ?& expected_keys AND v-expected_keys='{}'::jsonb
 AND v->'version'='1'::jsonb AND v->>'owner'=trusted_owner::text
 AND v->>'month'=left(new_row->>'budget_month',7) AND v->>'currency'=new_row->>'currency'
 AND v->>'parentToken'=new_row->>'budget_write_token' AND v->'categoryRevision'=to_jsonb(trusted_revision)
 AND jsonb_typeof(v->'revision')='number' AND v->>'revision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(v->'allocations')='object' AND octet_length(v::text)<=500000) IS DISTINCT FROM true THEN RETURN false; END IF;
 IF prior='null'::jsonb THEN
  IF operation='edit' THEN RETURN false; END IF;
  old_rev:=0; old_alloc:='{}'::jsonb;
 ELSE
  IF (jsonb_typeof(prior)='object' AND prior ?& expected_keys AND prior-expected_keys='{}'::jsonb
  AND prior->'version'='1'::jsonb AND prior->>'owner'=trusted_owner::text
  AND prior->>'month'=left(old_row->>'budget_month',7) AND prior->>'currency'=old_row->>'currency'
  AND prior->>'parentToken'=old_row->>'budget_write_token' AND prior->'categoryRevision'=to_jsonb(trusted_revision)
  AND jsonb_typeof(prior->'revision')='number' AND prior->>'revision'~'^[1-9][0-9]{0,15}$'
  AND jsonb_typeof(prior->'allocations')='object' AND octet_length(prior::text)<=500000) IS DISTINCT FROM true THEN RETURN false; END IF;
  old_rev:=(prior->>'revision')::numeric; old_alloc:=prior->'allocations';
 END IF;
 IF old_rev>=9007199254740991 OR (v->>'revision')::numeric<>old_rev+1 THEN RETURN false; END IF;
 new_alloc:=v->'allocations';
 IF jsonb_typeof(new_row->'monthly_amount') IS DISTINCT FROM 'number'
 OR pg_temp.b27_check_totals(tree,new_alloc,new_row->'category_budgets',new_row->'personal_category_budgets',(new_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(new_alloc))>2000 OR (SELECT count(*) FROM jsonb_object_keys(old_alloc))>2000 THEN RETURN false; END IF;
 IF operation='edit' THEN
  IF jsonb_typeof(old_row->'monthly_amount') IS DISTINCT FROM 'number'
  OR pg_temp.b27_check_totals(tree,old_alloc,old_row->'category_budgets',old_row->'personal_category_budgets',(old_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 ELSE
  -- Exact server-side reviewed snapshot binding. In deployment these values
  -- must come from a one-time locked server receipt, never request JSON.
  IF reviewed_old IS NULL OR reviewed_new IS NULL OR reviewed_old IS DISTINCT FROM old_row
  OR reviewed_new IS DISTINCT FROM new_row THEN RETURN false; END IF;
 END IF;
 -- Do not allow archived or unmapped old allocations to disappear during conversion.
 FOR k IN SELECT x FROM jsonb_object_keys(old_alloc) j(x) LOOP
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(tree) j(x) WHERE x->>'id'=k AND x->>'parent' IS NOT NULL AND x->'archived'='false'::jsonb)
  OR jsonb_typeof(old_alloc->k) IS DISTINCT FROM 'number' OR old_alloc->>k !~ '^[1-9][0-9]{0,15}$'
  OR (old_alloc->>k)::numeric>9007199254740991 THEN RETURN false; END IF;
 END LOOP;
 FOR grp IN SELECT x FROM unnest(ARRAY['Expense','Personal']) j(x) LOOP
  old_map:=CASE grp WHEN 'Expense' THEN old_row->'category_budgets' ELSE old_row->'personal_category_budgets' END;
  FOR label IN SELECT x FROM jsonb_object_keys(old_map) j(x) LOOP
   IF jsonb_typeof(old_map->label) IS DISTINCT FROM 'number' OR (old_map->>label)::numeric<0
   OR (old_map->>label)::numeric*100<>trunc((old_map->>label)::numeric*100)
   OR (old_map->>label)::numeric*100>9007199254740991 THEN RETURN false; END IF;
   IF (old_map->>label)::numeric>0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(tree) j(x)
    WHERE x->>'name'=label AND x->>'group'=grp AND x->>'parent' IS NULL AND x->'archived'='false'::jsonb) THEN RETURN false; END IF;
  END LOOP;
 END LOOP;
 FOR node IN SELECT x FROM jsonb_array_elements(tree) j(x) LOOP
  k:=node->>'id'; archived:=(node->>'archived')::boolean;
  is_leaf:=NOT EXISTS(SELECT 1 FROM jsonb_array_elements(tree) j(x) WHERE x->>'parent'=k);
  IF archived OR NOT is_leaf THEN CONTINUE; END IF;
  IF node->>'parent' IS NULL THEN
   grp:=node->>'group'; label:=node->>'name';
   old_map:=CASE grp WHEN 'Expense' THEN old_row->'category_budgets' ELSE old_row->'personal_category_budgets' END;
   new_map:=CASE grp WHEN 'Expense' THEN new_row->'category_budgets' ELSE new_row->'personal_category_budgets' END;
   old_value:=coalesce((old_map->>label)::numeric,0)*100; new_value:=coalesce((new_map->>label)::numeric,0)*100;
  ELSE old_value:=coalesce((old_alloc->>k)::numeric,0); new_value:=coalesce((new_alloc->>k)::numeric,0); END IF;
  IF old_value IS DISTINCT FROM new_value THEN
   IF operation='convert' THEN RETURN false; END IF;
   leaf_changed:=true;
  END IF;
 END LOOP;
 RETURN operation='convert' OR leaf_changed;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $r3$;

DO $test$
DECLARE
 owner_id uuid:='11111111-1111-4111-8111-111111111111';
 other_id uuid:='99999999-9999-4999-8999-999999999999';
 old_token text:='22222222-2222-4222-8222-222222222222';
 next_token text:='33333333-3333-4333-8333-333333333333';
 tree jsonb:='[{"id":"d","parent":null,"group":"Expense","name":"Dining","archived":false},{"id":"m","parent":"d","group":"Expense","name":"Meals","archived":false},{"id":"b","parent":"m","group":"Expense","name":"Breakfast","archived":false},{"id":"p","parent":null,"group":"Personal","name":"Other","archived":false}]';
 old_row jsonb; new_row jsonb; old_meta jsonb; new_meta jsonb; legacy jsonb; converted jsonb; bad jsonb;
BEGIN
 old_meta:=jsonb_build_object('version',1,'owner',owner_id::text,'month','2026-12','currency','THB','parentToken',old_token,'categoryRevision',2,'revision',1,'allocations','{"m":800,"b":800}'::jsonb);
 new_meta:=old_meta||jsonb_build_object('parentToken',next_token,'revision',2,'allocations','{"m":1000,"b":1000}'::jsonb);
 old_row:=jsonb_build_object('user_id',owner_id::text,'budget_month','2026-12-01','currency','THB','budget_write_token',old_token,'budget_expected_token',NULL,'budget_rollup_mode','leaf-rollup-v1','monthly_amount',8,'category_budgets','{"Dining":8}'::jsonb,'personal_category_budgets','{"Other":2}'::jsonb,'m004_child_budget',old_meta);
 new_row:=old_row||jsonb_build_object('budget_write_token',next_token,'budget_expected_token',old_token,'monthly_amount',10,'category_budgets','{"Dining":10}'::jsonb,'m004_child_budget',new_meta);
 IF pg_temp.b27_check_transition(old_row,new_row,tree,owner_id,2,'edit') IS DISTINCT FROM true THEN RAISE EXCEPTION 'R3 valid edit'; END IF;
 IF pg_temp.b27_check_transition(old_row,new_row,tree,other_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 wrong owner'; END IF;
 IF pg_temp.b27_check_transition(old_row,new_row,tree,owner_id,3,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 stale category'; END IF;
 IF pg_temp.b27_check_transition(old_row,new_row||'{"budget_expected_token":null}',tree,owner_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 missing CAS'; END IF;
 IF pg_temp.b27_check_transition(old_row,new_row||jsonb_build_object('budget_write_token',old_token),tree,owner_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 reused token'; END IF;
 IF pg_temp.b27_check_transition(old_row,new_row||'{"currency":"USD"}',tree,owner_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 currency'; END IF;
 IF pg_temp.b27_check_transition(old_row,new_row||'{"budget_rollup_mode":"legacy"}',tree,owner_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 downgrade'; END IF;
 IF pg_temp.b27_check_transition(old_row,new_row||'{"monthly_amount":12}',tree,owner_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 false total'; END IF;
 IF pg_temp.b27_check_transition(old_row,jsonb_set(new_row,'{m004_child_budget,revision}','1'),tree,owner_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 stale allocation'; END IF;
 IF pg_temp.b27_check_transition(old_row,jsonb_set(new_row,'{m004_child_budget,allocations,m}','900'),tree,owner_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 parent mismatch'; END IF;
 bad:=old_row||jsonb_build_object('budget_write_token',next_token,'budget_expected_token',old_token,'m004_child_budget',old_meta||jsonb_build_object('parentToken',next_token,'revision',2));
 IF pg_temp.b27_check_transition(old_row,bad,tree,owner_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 no leaf change'; END IF;
 legacy:=old_row||'{"budget_rollup_mode":"legacy","monthly_amount":20,"category_budgets":{"Dining":20}}';
 converted:=bad;
 IF pg_temp.b27_check_transition(legacy,converted,tree,owner_id,2,'convert') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 review absent'; END IF;
 IF pg_temp.b27_check_transition(legacy,converted,tree,owner_id,2,'convert',legacy,converted) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R3 valid conversion'; END IF;
 IF pg_temp.b27_check_transition(legacy,new_row,tree,owner_id,2,'convert',legacy,new_row) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 changed leaf during conversion'; END IF;
 IF pg_temp.b27_check_transition(legacy,converted,tree,owner_id,2,'convert',old_row,converted) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 stale review'; END IF;
 IF pg_temp.b27_check_transition(legacy,converted,tree,owner_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 unconverted edit'; END IF;
 bad:=jsonb_set(legacy,'{category_budgets,Unknown}','1',true);
 IF pg_temp.b27_check_transition(bad,converted,tree,owner_id,2,'convert',bad,converted) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 unknown legacy root'; END IF;
 bad:=jsonb_set(legacy,'{m004_child_budget,allocations,unknown}','100',true);
 IF pg_temp.b27_check_transition(bad,converted,tree,owner_id,2,'convert',bad,converted) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 unknown legacy allocation'; END IF;
 bad:=jsonb_set(new_row,'{category_budgets,Dining}','10.001');
 IF pg_temp.b27_check_transition(old_row,bad,tree,owner_id,2,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R3 precision'; END IF;
 bad:=new_row||'{"monthly_amount":0,"category_budgets":{}}'; bad:=jsonb_set(bad,'{m004_child_budget,allocations}','{}');
 IF pg_temp.b27_check_transition(old_row,bad,tree,owner_id,2,'edit') IS DISTINCT FROM true THEN RAISE EXCEPTION 'R3 clear leaf'; END IF;
END $test$;
SELECT 'B27 R3 transition assertions passed; no persistent writes' AS result;
ROLLBACK;
