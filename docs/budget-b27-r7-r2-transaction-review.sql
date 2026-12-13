-- B27 R7 R1 REVIEW ONLY. Explicit block qualification and diagnostic correction. All tables/functions temporary; synthetic fixtures only.
-- Never install as a migration. No real auth or real public tables are referenced.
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


CREATE TEMP TABLE b27_context (
 owner_id uuid PRIMARY KEY, category_revision bigint NOT NULL, tree jsonb NOT NULL
) ON COMMIT DROP;
CREATE TEMP TABLE b27_rows (
 owner_id uuid NOT NULL, month_key text NOT NULL, row_value jsonb NOT NULL,
 PRIMARY KEY(owner_id,month_key)
) ON COMMIT DROP;
CREATE TEMP TABLE b27_reviews (
 review_id uuid PRIMARY KEY, owner_id uuid NOT NULL, month_key text NOT NULL,
 old_row jsonb NOT NULL, next_row jsonb NOT NULL, consumed boolean NOT NULL DEFAULT false
) ON COMMIT DROP;
CREATE TEMP TABLE b27_snapshots (
 snapshot_id uuid PRIMARY KEY, owner_id uuid NOT NULL, month_key text NOT NULL,
 operation_id uuid NOT NULL, old_row jsonb NOT NULL, converted_token uuid NOT NULL,
 UNIQUE(owner_id,operation_id)
) ON COMMIT DROP;
CREATE TEMP TABLE b27_receipts (
 owner_id uuid NOT NULL, operation_id uuid NOT NULL, month_key text NOT NULL,
 receipt jsonb NOT NULL, result_row jsonb NOT NULL, PRIMARY KEY(owner_id,operation_id)
) ON COMMIT DROP;

CREATE FUNCTION pg_temp.b27_commit_sim(
 trusted_owner uuid, request jsonb, review_key uuid DEFAULT NULL, inject_failure boolean DEFAULT false
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $r6$
<<r7_locals>>
DECLARE
 ctx pg_temp.b27_context%ROWTYPE; old_row jsonb; new_row jsonb; patch jsonb; meta jsonb;
 review_row pg_temp.b27_reviews%ROWTYPE; saved jsonb; result_receipt jsonb;
 month_key text; op_kind text; operation_id uuid; next_token uuid;
 snapshot_id uuid; receipt_id uuid; exists_row boolean; currency_code text;
BEGIN
 IF trusted_owner IS NULL OR (jsonb_typeof(request)='object' AND request->'version'='1'::jsonb
 AND request->>'owner'=trusted_owner::text AND request->>'kind' IN ('create','edit','convert')
 AND request->>'month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND request->>'currency' ~ '^[A-Z]{3}$'
 AND jsonb_typeof(request->'expected')='object' AND jsonb_typeof(request->'patch')='object') IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
 month_key:=request->>'month'; op_kind:=request->>'kind'; currency_code:=request->>'currency';
 operation_id:=(request->>'operationId')::uuid; patch:=request->'patch'; meta:=patch->'m004_child_budget';
 next_token:=(patch->>'budget_write_token')::uuid;
 IF operation_id IS NULL OR next_token IS NULL OR operation_id=next_token
 OR operation_id='00000000-0000-0000-0000-000000000000'::uuid OR next_token='00000000-0000-0000-0000-000000000000'::uuid THEN RETURN 'denied'; END IF;
 -- Simulation of common owner lock. Production must use the actual shared configuration lock order.
 SELECT * INTO ctx FROM pg_temp.b27_context c WHERE c.owner_id=trusted_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 IF (request#>>'{expected,owner}'=trusted_owner::text AND request#>>'{expected,month}'=month_key
 AND request#>>'{expected,currency}'=currency_code AND request#>'{expected,categoryRevision}'=to_jsonb(ctx.category_revision)) IS DISTINCT FROM true THEN RETURN 'conflict'; END IF;
 IF EXISTS(SELECT 1 FROM pg_temp.b27_receipts r WHERE r.owner_id=trusted_owner AND r.operation_id=r7_locals.operation_id) THEN RETURN 'review-required'; END IF;
 SELECT r.row_value INTO old_row FROM pg_temp.b27_rows r WHERE r.owner_id=trusted_owner AND r.month_key=r7_locals.month_key FOR UPDATE;
 exists_row:=FOUND;
 IF (patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']='{}'::jsonb
 AND patch->>'budget_rollup_mode'='leaf-rollup-v1'
 AND jsonb_typeof(patch->'monthly_amount')='number'
 AND jsonb_typeof(meta)='object' AND meta ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND meta-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']='{}'::jsonb
 AND meta->'version'='1'::jsonb AND meta->>'owner'=trusted_owner::text AND meta->>'month'=month_key AND meta->>'currency'=currency_code
 AND meta->>'parentToken'=next_token::text AND meta->'categoryRevision'=to_jsonb(ctx.category_revision)
 AND jsonb_typeof(meta->'allocations')='object' AND octet_length(meta::text)<=500000) IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(meta->'allocations'))>2000 THEN RETURN 'denied'; END IF;
 IF pg_temp.b27_check_totals(ctx.tree,meta->'allocations',patch->'category_budgets',patch->'personal_category_budgets',(patch->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
 new_row:=jsonb_build_object('user_id',trusted_owner::text,'budget_month',month_key||'-01','currency',currency_code)||patch;
 IF op_kind='create' THEN
  IF exists_row OR request#>'{expected,rowAbsent}' IS DISTINCT FROM 'true'::jsonb THEN RETURN 'conflict'; END IF;
  IF review_key IS NOT NULL OR request ? 'reviewConfirmation' OR patch->'budget_expected_token' IS DISTINCT FROM 'null'::jsonb
  OR meta->'revision' IS DISTINCT FROM '1'::jsonb OR (patch->'category_budgets'='{}'::jsonb AND patch->'personal_category_budgets'='{}'::jsonb) THEN RETURN 'denied'; END IF;
 ELSE
  IF NOT exists_row OR request#>>'{expected,token}' IS DISTINCT FROM old_row->>'budget_write_token'
  OR request#>'{expected,revision}' IS DISTINCT FROM coalesce(nullif(old_row#>'{m004_child_budget,revision}','null'::jsonb),'0'::jsonb) THEN RETURN 'conflict'; END IF;
  IF op_kind='convert' THEN
   IF review_key IS NULL OR request#>'{reviewConfirmation,confirm}' IS DISTINCT FROM 'true'::jsonb THEN RETURN 'review-required'; END IF;
   SELECT * INTO review_row FROM pg_temp.b27_reviews r WHERE r.review_id=review_key AND r.owner_id=trusted_owner AND r.month_key=r7_locals.month_key FOR UPDATE;
   IF NOT FOUND OR review_row.consumed THEN RETURN 'review-required'; END IF;
   IF pg_temp.b27_check_transition(old_row,new_row,ctx.tree,trusted_owner,ctx.category_revision,'convert',review_row.old_row,review_row.next_row) IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
   snapshot_id:=gen_random_uuid();
   INSERT INTO pg_temp.b27_snapshots VALUES(snapshot_id,trusted_owner,month_key,operation_id,old_row,next_token);
   UPDATE pg_temp.b27_reviews r SET consumed=true WHERE r.review_id=review_key;
  ELSE
   IF review_key IS NOT NULL OR request ? 'reviewConfirmation' OR pg_temp.b27_check_transition(old_row,new_row,ctx.tree,trusted_owner,ctx.category_revision,'edit') IS DISTINCT FROM true THEN RETURN 'denied'; END IF;
  END IF;
 END IF;
 saved:=jsonb_set(new_row,'{budget_expected_token}','null'::jsonb);
 IF op_kind='create' THEN
  INSERT INTO pg_temp.b27_rows VALUES(trusted_owner,month_key,saved);
 ELSE
  UPDATE pg_temp.b27_rows r SET row_value=saved WHERE r.owner_id=trusted_owner AND r.month_key=r7_locals.month_key;
 END IF;
 IF inject_failure THEN RAISE EXCEPTION 'R6 injected failure' USING ERRCODE='PBR01'; END IF;
 receipt_id:=gen_random_uuid();
 result_receipt:=jsonb_build_object('status','committed','operationId',operation_id::text,'owner',trusted_owner::text,
 'month',month_key,'currency',currency_code,'kind',op_kind,'nextToken',next_token::text,'categoryRevision',ctx.category_revision,
 'receiptId',receipt_id::text,'snapshotId',snapshot_id,'snapshotCaptured',snapshot_id IS NOT NULL);
 INSERT INTO pg_temp.b27_receipts VALUES(trusted_owner,operation_id,month_key,result_receipt,saved);
 RETURN 'committed';
EXCEPTION WHEN unique_violation THEN RETURN 'conflict';
WHEN SQLSTATE 'PBR01' THEN RETURN 'failed';
WHEN OTHERS THEN RAISE;
END r7_locals $r6$;

CREATE FUNCTION pg_temp.b27_read_sim(trusted_owner uuid, operation_key uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $read$
 SELECT jsonb_build_object('receipt',r.receipt,'row',b.row_value,'originalResult',r.result_row,
 'currentMatches',b.row_value=r.result_row)
 FROM pg_temp.b27_receipts r JOIN pg_temp.b27_rows b ON b.owner_id=r.owner_id AND b.month_key=r.month_key
 WHERE r.owner_id=trusted_owner AND r.operation_id=operation_key
$read$;

DO $test$
DECLARE
 a uuid:='11111111-1111-4111-8111-111111111111'; b uuid:='99999999-9999-4999-8999-999999999999';
 t1 uuid:='22222222-2222-4222-8222-222222222222'; t2 uuid:='33333333-3333-4333-8333-333333333333';
 o1 uuid:='44444444-4444-4444-8444-444444444444'; o2 uuid:='55555555-5555-4555-8555-555555555555';
 o3 uuid:='66666666-6666-4666-8666-666666666666'; rv uuid:='77777777-7777-4777-8777-777777777777';
 tree jsonb:='[{"id":"d","parent":null,"group":"Expense","name":"Dining","archived":false},{"id":"m","parent":"d","group":"Expense","name":"Meals","archived":false},{"id":"l","parent":"m","group":"Expense","name":"Breakfast","archived":false},{"id":"p","parent":null,"group":"Personal","name":"Other","archived":false}]';
 meta jsonb; patch jsonb; req jsonb; edit_req jsonb; conv_req jsonb; legacy jsonb; converted jsonb; readback jsonb;
BEGIN
 INSERT INTO pg_temp.b27_context VALUES(a,2,tree),(b,2,tree);
 meta:=jsonb_build_object('version',1,'owner',a::text,'month','2026-12','currency','THB','parentToken',t1::text,'categoryRevision',2,'revision',1,'allocations','{"m":800,"l":800}'::jsonb);
 patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',8,'category_budgets','{"Dining":8}'::jsonb,'personal_category_budgets','{"Other":2}'::jsonb,'budget_expected_token',NULL,'budget_write_token',t1::text,'m004_child_budget',meta);
 req:=jsonb_build_object('version',1,'kind','create','owner',a::text,'month','2026-12','currency','THB','operationId',o1::text,
 'expected',jsonb_build_object('owner',a::text,'month','2026-12','currency','THB','categoryRevision',2,'rowAbsent',true),'patch',patch);
 IF pg_temp.b27_commit_sim(b,req) IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'R6 wrong owner'; END IF;
 IF pg_temp.b27_commit_sim(a,jsonb_set(req,'{expected,categoryRevision}','3')) IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'R6 stale config'; END IF;
 IF pg_temp.b27_commit_sim(a,req,NULL,true) IS DISTINCT FROM 'failed' OR EXISTS(SELECT 1 FROM pg_temp.b27_rows) OR EXISTS(SELECT 1 FROM pg_temp.b27_receipts) THEN RAISE EXCEPTION 'R6 create failure atomicity'; END IF;
 IF pg_temp.b27_commit_sim(a,req) IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R6 first create'; END IF;
 IF pg_temp.b27_commit_sim(a,req) IS DISTINCT FROM 'review-required' THEN RAISE EXCEPTION 'R6 duplicate operation'; END IF;
 IF pg_temp.b27_commit_sim(a,req||jsonb_build_object('operationId',o2::text)) IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'R6 competing create'; END IF;
 readback:=pg_temp.b27_read_sim(a,o1);
 IF (readback#>'{currentMatches}'='true'::jsonb AND readback#>'{row,budget_expected_token}'='null'::jsonb AND readback#>'{receipt,snapshotId}'='null'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R6 readback'; END IF;
 IF pg_temp.b27_read_sim(b,o1) IS NOT NULL THEN RAISE EXCEPTION 'R6 receipt isolation'; END IF;
 edit_req:=req||jsonb_build_object('kind','edit','operationId',o2::text,'expected',((req->'expected'::text)-'rowAbsent'::text)||jsonb_build_object('token',t1::text,'revision',1),
 'patch',patch||jsonb_build_object('monthly_amount',10,'category_budgets','{"Dining":10}'::jsonb,'budget_expected_token',t1::text,'budget_write_token',t2::text,
 'm004_child_budget',meta||jsonb_build_object('parentToken',t2::text,'revision',2,'allocations','{"m":1000,"l":1000}'::jsonb)));
 IF pg_temp.b27_commit_sim(a,edit_req,NULL,true) IS DISTINCT FROM 'failed' OR pg_temp.b27_read_sim(a,o2) IS NOT NULL THEN RAISE EXCEPTION 'R6 edit failure atomicity'; END IF;
 IF pg_temp.b27_commit_sim(a,edit_req) IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R6 edit'; END IF;
 IF pg_temp.b27_commit_sim(a,edit_req||jsonb_build_object('operationId',o3::text)) IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'R6 stale save'; END IF;
 IF pg_temp.b27_read_sim(a,o1)->'currentMatches' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'R6 historical receipt'; END IF;
 -- Separate synthetic legacy month. Review fixture stands in for server-issued one-time review.
 legacy:=jsonb_build_object('user_id',a::text,'budget_month','2026-11-01','currency','THB','budget_rollup_mode','legacy','budget_write_token',t1::text,'budget_expected_token',NULL,
 'monthly_amount',20,'category_budgets','{"Dining":20}'::jsonb,'personal_category_budgets','{"Other":2}'::jsonb,'m004_child_budget',meta||'{"month":"2026-11"}');
 INSERT INTO pg_temp.b27_rows VALUES(a,'2026-11',legacy);
 conv_req:=req||jsonb_build_object('kind','convert','month','2026-11','operationId',o3::text,'reviewConfirmation','{"confirm":true}'::jsonb,
 'expected',((req->'expected'::text)-'rowAbsent'::text)||jsonb_build_object('month','2026-11','token',t1::text,'revision',1),
 'patch',patch||jsonb_build_object('budget_expected_token',t1::text,'budget_write_token',t2::text,'m004_child_budget',meta||jsonb_build_object('month','2026-11','parentToken',t2::text,'revision',2)));
 converted:=jsonb_build_object('user_id',a::text,'budget_month','2026-11-01','currency','THB')||(conv_req->'patch');
 INSERT INTO pg_temp.b27_reviews VALUES(rv,a,'2026-11',legacy,converted,false);
 IF pg_temp.b27_commit_sim(a,conv_req) IS DISTINCT FROM 'review-required' THEN RAISE EXCEPTION 'R6 review required'; END IF;
 IF pg_temp.b27_commit_sim(a,conv_req,rv,true) IS DISTINCT FROM 'failed' OR EXISTS(SELECT 1 FROM pg_temp.b27_snapshots) OR (SELECT consumed FROM pg_temp.b27_reviews WHERE review_id=rv) OR (SELECT row_value FROM pg_temp.b27_rows WHERE owner_id=a AND month_key='2026-11') IS DISTINCT FROM legacy THEN RAISE EXCEPTION 'R6 conversion failure atomicity'; END IF;
 IF pg_temp.b27_commit_sim(a,conv_req,rv) IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R6 conversion'; END IF;
 IF (SELECT old_row FROM pg_temp.b27_snapshots WHERE owner_id=a AND operation_id=o3) IS DISTINCT FROM legacy THEN RAISE EXCEPTION 'R6 exact snapshot'; END IF;
 IF (SELECT consumed FROM pg_temp.b27_reviews WHERE review_id=rv) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R6 consume review'; END IF;
 IF (pg_temp.b27_read_sim(a,o3)#>'{receipt,snapshotCaptured}') IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'R6 conversion receipt'; END IF;
END $test$;
SELECT 'B27 R6 18 simulated transaction assertions passed' AS result;
ROLLBACK;
