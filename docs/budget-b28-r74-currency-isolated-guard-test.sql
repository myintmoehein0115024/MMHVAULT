-- R74: independent SQL currency guard candidate; NOT a migration.
-- Auth-Staging only, explicit approval required. No member records, no RPCs, no grants.
-- The rates are explicitly confirmed budget-conversion inputs, not proof of a live market quote.
BEGIN;
SET LOCAL statement_timeout='15s';
CREATE TEMP TABLE mmh_r74_temp_anchor(id integer) ON COMMIT DROP;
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
CREATE FUNCTION pg_temp.check_currency_transition(
 old_row jsonb,new_row jsonb,tree jsonb,owner_id uuid,category_rev bigint,
 source_rate numeric,target_rate numeric,reviewed_old jsonb,reviewed_new jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $r74$
DECLARE
 a jsonb; b jsonb; n jsonb; k text; grp text; label text; old_amt numeric; new_amt numeric; converted numeric;
 source_code text; target_code text; old_meta jsonb; new_meta jsonb; old_map jsonb; new_map jsonb;
 codes text[]:=ARRAY['USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD'];
 keys text[]:=ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'];
BEGIN
 IF owner_id IS NULL OR category_rev IS NULL OR category_rev NOT BETWEEN 1 AND 9007199254740991
 OR jsonb_typeof(old_row) IS DISTINCT FROM 'object' OR jsonb_typeof(new_row) IS DISTINCT FROM 'object'
 OR reviewed_old IS DISTINCT FROM old_row OR reviewed_new IS DISTINCT FROM new_row
 OR source_rate IS NULL OR target_rate IS NULL OR source_rate::text IN ('NaN','Infinity','-Infinity') OR target_rate::text IN ('NaN','Infinity','-Infinity')
 OR source_rate<=0 OR target_rate<=0 OR source_rate>1000000000000 OR target_rate>1000000000000
 OR scale(source_rate)>18 OR scale(target_rate)>18 THEN RETURN false; END IF;
 source_code:=old_row->>'currency';target_code:=new_row->>'currency';
 IF (source_code=ANY(codes) AND target_code=ANY(codes) AND source_code<>target_code
 AND old_row->>'user_id'=owner_id::text AND new_row->>'user_id'=owner_id::text
 AND old_row->>'budget_month'~'^[0-9]{4}-(0[1-9]|1[0-2])-01$' AND new_row->>'budget_month'=old_row->>'budget_month'
 AND old_row->>'budget_rollup_mode'='leaf-rollup-v1' AND new_row->>'budget_rollup_mode'='leaf-rollup-v1'
 AND old_row->'budget_expected_token'='null'::jsonb AND new_row->>'budget_expected_token'=old_row->>'budget_write_token'
 AND (old_row->>'budget_write_token')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
 AND (new_row->>'budget_write_token')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
 AND (new_row->>'budget_write_token')::uuid<>(old_row->>'budget_write_token')::uuid) IS DISTINCT FROM true THEN RETURN false; END IF;
 old_meta:=old_row->'m004_child_budget';new_meta:=new_row->'m004_child_budget';
 FOR a IN SELECT x FROM jsonb_array_elements(jsonb_build_array(old_row,new_row)) j(x) LOOP
  b:=a->'m004_child_budget';
  IF (jsonb_typeof(b)='object' AND b ?& keys AND b-keys='{}'::jsonb AND b->'version'='1'::jsonb
   AND b->>'owner'=owner_id::text AND b->>'month'=left(a->>'budget_month',7) AND b->>'currency'=a->>'currency'
   AND b->>'parentToken'=a->>'budget_write_token' AND b->'categoryRevision'=to_jsonb(category_rev)
   AND jsonb_typeof(b->'revision')='number' AND b->>'revision'~'^[1-9][0-9]{0,15}$'
   AND (b->>'revision')::numeric<=9007199254740991 AND jsonb_typeof(b->'allocations')='object'
   AND octet_length(b::text)<=500000 AND jsonb_typeof(a->'monthly_amount')='number') IS DISTINCT FROM true THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(b->'allocations'))>2000 OR pg_temp.check_totals(tree,b->'allocations',a->'category_budgets',a->'personal_category_budgets',(a->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
  IF (SELECT coalesce(sum((value::text)::numeric),0) FROM jsonb_each(a->'personal_category_budgets'))*100+(a->>'monthly_amount')::numeric*100>9007199254740991 THEN RETURN false; END IF;
 END LOOP;
 IF (new_meta->>'revision')::numeric<>(old_meta->>'revision')::numeric+1 THEN RETURN false; END IF;
 FOR n IN SELECT x FROM jsonb_array_elements(tree) j(x) LOOP
  k:=n->>'id';IF n->'archived'='true'::jsonb OR EXISTS(SELECT 1 FROM jsonb_array_elements(tree) j(x) WHERE x->>'parent'=k) THEN CONTINUE; END IF;
  IF n->>'parent' IS NULL THEN
   grp:=n->>'group';label:=n->>'name';
   old_map:=CASE grp WHEN 'Expense' THEN old_row->'category_budgets' ELSE old_row->'personal_category_budgets' END;
   new_map:=CASE grp WHEN 'Expense' THEN new_row->'category_budgets' ELSE new_row->'personal_category_budgets' END;
   old_amt:=coalesce((old_map->>label)::numeric,0)*100;new_amt:=coalesce((new_map->>label)::numeric,0)*100;
  ELSE old_amt:=coalesce((old_meta#>>ARRAY['allocations',k])::numeric,0);new_amt:=coalesce((new_meta#>>ARRAY['allocations',k])::numeric,0); END IF;
  -- Exact non-negative half-up rounding by integer quotient, avoiding division precision at the half-cent boundary.
  converted:=div(2*old_amt*target_rate+source_rate,2*source_rate);
  IF converted>9007199254740991 OR (old_amt>0 AND converted=0) OR converted IS DISTINCT FROM new_amt THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $r74$;
DO $test$
DECLARE
 o uuid:='11111111-1111-4111-8111-111111111111';t uuid:='22222222-2222-4222-8222-222222222222';n uuid:='33333333-3333-4333-8333-333333333333';
 tree jsonb:='[{"id":"d","parent":null,"group":"Expense","name":"Dining","archived":false},{"id":"a","parent":"d","group":"Expense","name":"Meals","archived":false},{"id":"b","parent":"d","group":"Expense","name":"Drinks","archived":false},{"id":"z","parent":"d","group":"Expense","name":"Archived","archived":true},{"id":"s","parent":null,"group":"Expense","name":"Snacks","archived":true},{"id":"p","parent":null,"group":"Personal","name":"Other","archived":false}]';
 oldrow jsonb;newrow jsonb;x jsonb;cases integer:=0;
BEGIN
 oldrow:=jsonb_build_object('user_id',o::text,'budget_month','2099-11-01','currency','THB','budget_rollup_mode','leaf-rollup-v1','budget_expected_token',NULL,'budget_write_token',t::text,'monthly_amount',350.02,'category_budgets','{"Dining":350.02}'::jsonb,'personal_category_budgets','{"Other":70}'::jsonb,'m004_child_budget',jsonb_build_object('version',1,'owner',o::text,'month','2099-11','currency','THB','parentToken',t::text,'categoryRevision',1,'revision',1,'allocations','{"a":17501,"b":17501}'::jsonb));
 newrow:=oldrow||jsonb_build_object('currency','USD','budget_expected_token',t::text,'budget_write_token',n::text,'monthly_amount',10,'category_budgets','{"Dining":10}'::jsonb,'personal_category_budgets','{"Other":2}'::jsonb,'m004_child_budget',(oldrow->'m004_child_budget')||jsonb_build_object('currency','USD','parentToken',n::text,'revision',2,'allocations','{"a":500,"b":500}'::jsonb));
 IF pg_temp.check_currency_transition(oldrow,newrow,tree,o,1,35,1,oldrow,newrow) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R74-01 valid conversion'; END IF;cases:=cases+1;
 IF pg_temp.check_currency_transition(oldrow,newrow,tree,o,1,35,1,NULL,NULL) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-02 missing review'; END IF;cases:=cases+1;
 IF pg_temp.check_currency_transition(oldrow,newrow,tree,o,1,35,2,oldrow,newrow) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-03 mismatched rate'; END IF;cases:=cases+1;
 IF pg_temp.check_currency_transition(oldrow,newrow,tree,o,1,0,1,oldrow,newrow) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-04 invalid rate'; END IF;cases:=cases+1;
 IF pg_temp.check_currency_transition(oldrow,newrow,tree,n,1,35,1,oldrow,newrow) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-05 wrong owner'; END IF;cases:=cases+1;
 IF pg_temp.check_currency_transition(oldrow,newrow,tree,o,2,35,1,oldrow,newrow) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-06 stale revision'; END IF;cases:=cases+1;
 x:=newrow||jsonb_build_object('budget_expected_token',n::text);
 IF pg_temp.check_currency_transition(oldrow,x,tree,o,1,35,1,oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-07 stale token'; END IF;cases:=cases+1;
 x:=newrow||'{"monthly_amount":11,"category_budgets":{"Dining":11}}'::jsonb;
 IF pg_temp.check_currency_transition(oldrow,x,tree,o,1,35,1,oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-08 false parent total'; END IF;cases:=cases+1;
 x:=jsonb_set(newrow,'{m004_child_budget,allocations}','{"a":499,"b":501}'::jsonb);
 IF pg_temp.check_currency_transition(oldrow,x,tree,o,1,35,1,oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-09 equal-total leaf tamper'; END IF;cases:=cases+1;
 x:=jsonb_set(newrow,'{m004_child_budget,allocations}','{"a":499,"b":500,"z":1}'::jsonb);
 IF pg_temp.check_currency_transition(oldrow,x,tree,o,1,35,1,oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-10 archived allocation'; END IF;cases:=cases+1;
 x:=newrow||'{"currency":"ZZZ"}'::jsonb;
 IF pg_temp.check_currency_transition(oldrow,x,tree,o,1,35,1,oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-11 unsupported currency'; END IF;cases:=cases+1;
 x:=newrow||'{"personal_category_budgets":{"Other":3}}'::jsonb;
 IF pg_temp.check_currency_transition(oldrow,x,tree,o,1,35,1,oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-12 personal tamper'; END IF;cases:=cases+1;
 IF pg_temp.check_currency_transition(oldrow,newrow,tree,o,1,35,1,oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-13 stale review'; END IF;cases:=cases+1;
 x:=jsonb_set(newrow,'{m004_child_budget,revision}','3'::jsonb);
 IF pg_temp.check_currency_transition(oldrow,x,tree,o,1,35,1,oldrow,x) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R74-14 revision jump'; END IF;cases:=cases+1;
 IF div(2*1*1+2,2*2)<>1 OR div(2*1*1+3,2*3)<>0 THEN RAISE EXCEPTION 'R74-15 half-up arithmetic'; END IF;cases:=cases+1;
 IF cases<>15 THEN RAISE EXCEPTION 'R74 incomplete'; END IF;
END $test$;
ROLLBACK;
