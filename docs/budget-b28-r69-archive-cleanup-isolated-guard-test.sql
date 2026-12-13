-- R69 isolation candidate, not a migration. Auth-Staging only after explicit approval.
-- Only pg_temp functions and synthetic JSON values; no member or ledger access.
-- Source: 59eea75 check_totals/check_transition. Actual deployed definition not yet verified.
BEGIN;
SET LOCAL statement_timeout='15s';
CREATE TEMP TABLE mmh_r69_temp_anchor (id integer) ON COMMIT DROP;
CREATE FUNCTION pg_temp.check_totals(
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


CREATE FUNCTION pg_temp.check_transition(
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
 OR pg_temp.check_totals(tree,new_alloc,new_row->'category_budgets',new_row->'personal_category_budgets',(new_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(new_alloc))>2000 OR (SELECT count(*) FROM jsonb_object_keys(old_alloc))>2000 THEN RETURN false; END IF;
 IF operation='edit' THEN
  IF jsonb_typeof(old_row->'monthly_amount') IS DISTINCT FROM 'number'
  OR pg_temp.check_totals(tree,old_alloc,old_row->'category_budgets',old_row->'personal_category_budgets',(old_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 ELSE
  -- Exact server-side reviewed snapshot binding. In deployment these values
  -- must come from a one-time locked server receipt, never request JSON.
  IF reviewed_old IS NULL OR reviewed_new IS NULL OR reviewed_old IS DISTINCT FROM old_row
  OR reviewed_new IS DISTINCT FROM new_row THEN RETURN false; END IF;
 END IF;
 -- Confirmed conversion may drop verified archived plans only; unknown mappings remain blocked.
 FOR k IN SELECT x FROM jsonb_object_keys(old_alloc) j(x) LOOP
  IF (SELECT count(*) FROM jsonb_array_elements(tree) j(x) WHERE x->>'id'=k AND x->>'parent' IS NOT NULL)=0
  OR (SELECT count(*) FROM jsonb_array_elements(tree) j(x) WHERE x->>'id'=k AND x->>'parent' IS NOT NULL AND (x->'archived'='false'::jsonb OR (operation='convert' AND x->'archived'='true'::jsonb)))<>1
  OR jsonb_typeof(old_alloc->k) IS DISTINCT FROM 'number' OR old_alloc->>k !~ '^[1-9][0-9]{0,15}$'
  OR (old_alloc->>k)::numeric>9007199254740991 THEN RETURN false; END IF;
 END LOOP;
 FOR grp IN SELECT x FROM unnest(ARRAY['Expense','Personal']) j(x) LOOP
  old_map:=CASE grp WHEN 'Expense' THEN old_row->'category_budgets' ELSE old_row->'personal_category_budgets' END;
  FOR label IN SELECT x FROM jsonb_object_keys(old_map) j(x) LOOP
   IF jsonb_typeof(old_map->label) IS DISTINCT FROM 'number' OR (old_map->>label)::numeric<0
   OR (old_map->>label)::numeric*100<>trunc((old_map->>label)::numeric*100)
   OR (old_map->>label)::numeric*100>9007199254740991 THEN RETURN false; END IF;
   IF (old_map->>label)::numeric>0 AND (
    (SELECT count(*) FROM jsonb_array_elements(tree) j(x) WHERE x->>'name'=label AND x->>'group'=grp AND x->>'parent' IS NULL)<>1
    OR (SELECT count(*) FROM jsonb_array_elements(tree) j(x) WHERE x->>'name'=label AND x->>'group'=grp AND x->>'parent' IS NULL AND (x->'archived'='false'::jsonb OR (operation='convert' AND x->'archived'='true'::jsonb)))<>1
   ) THEN RETURN false; END IF;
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

DO $r69$
DECLARE
 o uuid:='11111111-1111-4111-8111-111111111111';
 t uuid:='22222222-2222-4222-8222-222222222222';
 n uuid:='33333333-3333-4333-8333-333333333333';
 tree jsonb:='[{"id":"d","parent":null,"group":"Expense","name":"Dining","archived":false},{"id":"s","parent":null,"group":"Expense","name":"Snacks","archived":true},{"id":"p","parent":null,"group":"Personal","name":"Other","archived":false}]';
 oldrow jsonb; newrow jsonb; x jsonb; nested_tree jsonb; nested_old jsonb; nested_new jsonb;
 passed integer:=0;
BEGIN
 oldrow:=jsonb_build_object('user_id',o::text,'budget_month','2099-11-01','currency','THB','budget_expected_token',NULL,'budget_write_token',t::text,'budget_rollup_mode','legacy','monthly_amount',14000,'category_budgets','{"Dining":11600,"Snacks":2400}'::jsonb,'personal_category_budgets','{"Other":100}'::jsonb,'m004_child_budget',NULL);
 newrow:=oldrow||jsonb_build_object('budget_expected_token',t::text,'budget_write_token',n::text,'budget_rollup_mode','leaf-rollup-v1','monthly_amount',11600,'category_budgets','{"Dining":11600}'::jsonb,'m004_child_budget',jsonb_build_object('version',1,'owner',o::text,'month','2099-11','currency','THB','parentToken',n::text,'categoryRevision',1,'revision',1,'allocations','{}'::jsonb));
 IF pg_temp.check_transition(oldrow,newrow,tree,o,1,'convert',oldrow,newrow) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R69-01 archived root conversion'; END IF; passed:=passed+1;
 IF pg_temp.check_transition(oldrow,newrow,tree,o,1,'convert',NULL,NULL) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-02 missing review'; END IF; passed:=passed+1;
 IF pg_temp.check_transition(oldrow,newrow,tree,o,1,'convert',oldrow,newrow||'{"monthly_amount":1}'::jsonb) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-03 wrong review'; END IF; passed:=passed+1;
 x:=newrow||'{"monthly_amount":11601,"category_budgets":{"Dining":11601}}'::jsonb;
 IF pg_temp.check_transition(oldrow,x,tree,o,1,'convert',oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-04 active leaf changed'; END IF; passed:=passed+1;
 x:=newrow||'{"monthly_amount":14000,"category_budgets":{"Dining":11600,"Snacks":2400}}'::jsonb;
 IF pg_temp.check_transition(oldrow,x,tree,o,1,'convert',oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-05 new archive value'; END IF; passed:=passed+1;
 IF pg_temp.check_transition(oldrow,newrow,tree-1,o,1,'convert',oldrow,newrow) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-06 unmapped root'; END IF; passed:=passed+1;
 IF pg_temp.check_transition(oldrow,newrow,tree||'[{"id":"s2","parent":null,"group":"Expense","name":"Snacks","archived":true}]'::jsonb,o,1,'convert',oldrow,newrow) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-07 ambiguous root'; END IF; passed:=passed+1;
 IF pg_temp.check_transition(oldrow,newrow,tree,n,1,'convert',oldrow,newrow) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-08 owner'; END IF; passed:=passed+1;
 IF pg_temp.check_transition(oldrow,newrow,tree,o,2,'convert',oldrow,newrow) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-09 revision'; END IF; passed:=passed+1;
 x:=newrow||jsonb_build_object('budget_expected_token',n::text);
 IF pg_temp.check_transition(oldrow,x,tree,o,1,'convert',oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-10 token'; END IF; passed:=passed+1;
 x:=newrow||'{"currency":"USD"}'::jsonb;
 IF pg_temp.check_transition(oldrow,x,tree,o,1,'convert',oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-11 currency scope'; END IF; passed:=passed+1;
 nested_tree:=tree||'[{"id":"a","parent":"d","group":"Expense","name":"Active","archived":false},{"id":"z","parent":"d","group":"Expense","name":"Archived","archived":true}]'::jsonb;
 nested_old:=oldrow||jsonb_build_object('monthly_amount',14000,'category_budgets','{"Dining":11600,"Snacks":2400}'::jsonb,'m004_child_budget',jsonb_build_object('version',1,'owner',o::text,'month','2099-11','currency','THB','parentToken',t::text,'categoryRevision',1,'revision',1,'allocations','{"a":1000000,"z":160000}'::jsonb));
 nested_new:=newrow||jsonb_build_object('monthly_amount',10000,'category_budgets','{"Dining":10000}'::jsonb,'m004_child_budget',jsonb_build_object('version',1,'owner',o::text,'month','2099-11','currency','THB','parentToken',n::text,'categoryRevision',1,'revision',2,'allocations','{"a":1000000}'::jsonb));
 IF pg_temp.check_transition(nested_old,nested_new,nested_tree,o,1,'convert',nested_old,nested_new) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R69-12 nested archive'; END IF; passed:=passed+1;
 IF pg_temp.check_transition(nested_old,nested_new,nested_tree-4,o,1,'convert',nested_old,nested_new) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-13 unknown child'; END IF; passed:=passed+1;
 x:=jsonb_set(nested_new,'{m004_child_budget,allocations,z}','160000'::jsonb,true);
 IF pg_temp.check_transition(nested_old,x,nested_tree,o,1,'convert',nested_old,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-14 retained archived child'; END IF; passed:=passed+1;
 IF pg_temp.check_transition(nested_old||'{"budget_rollup_mode":"leaf-rollup-v1"}'::jsonb,nested_new,nested_tree,o,1,'edit') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R69-15 existing edit safety'; END IF; passed:=passed+1;
 IF passed<>15 THEN RAISE EXCEPTION 'R69 incomplete'; END IF;
 RAISE NOTICE 'R69 15/15 synthetic guard assertions passed';
END $r69$;
ROLLBACK;
