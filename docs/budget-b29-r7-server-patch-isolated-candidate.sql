-- B29 R7 isolated server patch reconstruction and old-client compatibility guard.
-- NOT A MIGRATION; no persistent DDL, real user records, RPC, or privileges.
-- Trusted arguments below must be derived under server session/row/config locks.
BEGIN;
SET LOCAL statement_timeout='15s';

CREATE FUNCTION pg_temp.b29_project_originals(
  binding jsonb, old_accounting jsonb, old_metadata jsonb,
  leaf_edits jsonb, allowed_codes text[], trusted_rates jsonb, next_token uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE
  k text; e jsonb; old_e jsonb; entry jsonb; old_originals jsonb:='{}';
  originals jsonb:='{}'; amounts jsonb:='{}'; touched jsonb:='{}';
  accounting_code text; src text; old_minor numeric; new_minor numeric;
  source_rate numeric; target_rate numeric; changed boolean:=false;
  max_minor constant numeric:=9007199254740991;
BEGIN
  IF (jsonb_typeof(binding)='object'
      AND binding ?& ARRAY['owner','month','token','categoryRevision','accountingCurrency']
      AND binding-ARRAY['owner','month','token','categoryRevision','accountingCurrency']='{}'::jsonb
      AND (binding->>'owner')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
      AND (binding->>'token')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
      AND binding->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$'
      AND jsonb_typeof(binding->'categoryRevision')='number'
      AND binding->>'categoryRevision'~'^[1-9][0-9]{0,15}$'
      AND (binding->>'categoryRevision')::numeric<=max_minor
      AND next_token IS NOT NULL AND next_token<>'00000000-0000-0000-0000-000000000000'::uuid
      AND next_token<>(binding->>'token')::uuid
      AND jsonb_typeof(old_accounting)='object' AND jsonb_typeof(leaf_edits)='array'
      AND jsonb_typeof(trusted_rates)='object' AND cardinality(allowed_codes)>0
      AND octet_length(old_accounting::text)<=500000 AND octet_length(leaf_edits::text)<=500000
      AND (SELECT count(*) FROM jsonb_object_keys(old_accounting))<=2000
      AND jsonb_array_length(leaf_edits) BETWEEN 1 AND 2000) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  accounting_code:=binding->>'accountingCurrency';
  IF (accounting_code~'^[A-Z]{3}$' AND accounting_code=ANY(allowed_codes)) IS DISTINCT FROM true THEN RETURN NULL; END IF;

  IF old_metadata IS NOT NULL THEN
    IF (jsonb_typeof(old_metadata)='object' AND old_metadata ?& ARRAY['version','binding','leaves','accountingMinorByLeaf']
        AND old_metadata-ARRAY['version','binding','leaves','accountingMinorByLeaf']='{}'::jsonb
        AND old_metadata->'version'='1'::jsonb AND old_metadata->'binding'=binding
        AND old_metadata->'accountingMinorByLeaf'=old_accounting
        AND jsonb_typeof(old_metadata->'leaves')='object'
        AND octet_length(old_metadata::text)<=500000
        AND (SELECT count(*) FROM jsonb_object_keys(old_metadata->'leaves'))=
            (SELECT count(*) FROM jsonb_object_keys(old_accounting))) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  END IF;

  FOR k, e IN SELECT key,value FROM jsonb_each(old_accounting) LOOP
    IF (length(k) BETWEEN 1 AND 1600 AND jsonb_typeof(e)='number' AND e::text~'^[0-9]{1,16}$'
        AND e::text::numeric<=max_minor) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    old_minor:=e::text::numeric;
    old_e:=CASE WHEN old_metadata IS NULL THEN jsonb_build_object('amountMinor',old_minor,'currency',accounting_code)
      ELSE old_metadata->'leaves'->k END;
    IF (jsonb_typeof(old_e)='object' AND old_e ?& ARRAY['amountMinor','currency']
        AND old_e-ARRAY['amountMinor','currency']='{}'::jsonb
        AND jsonb_typeof(old_e->'amountMinor')='number' AND old_e->>'amountMinor'~'^[0-9]{1,16}$'
        AND (old_e->>'amountMinor')::numeric<=max_minor
        AND old_e->>'currency'~'^[A-Z]{3}$' AND (old_e->>'currency')=ANY(allowed_codes)
        AND ((old_e->>'amountMinor')::numeric=0)=(old_minor=0)
        AND ((old_e->>'currency')<>accounting_code OR (old_e->>'amountMinor')::numeric=old_minor)) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    old_originals:=old_originals||jsonb_build_object(k,old_e);
  END LOOP;
  originals:=old_originals; amounts:=old_accounting;

  FOR e IN SELECT value FROM jsonb_array_elements(leaf_edits) LOOP
    k:=e->>'id'; src:=e->>'currency';
    IF (jsonb_typeof(e)='object' AND e ?& ARRAY['id','amountMinor','currency']
        AND e-ARRAY['id','amountMinor','currency']='{}'::jsonb
        AND old_accounting ? k AND NOT(touched ? k)
        AND src~'^[A-Z]{3}$' AND src=ANY(allowed_codes)
        AND jsonb_typeof(e->'amountMinor')='number' AND e->>'amountMinor'~'^[0-9]{1,16}$'
        AND (e->>'amountMinor')::numeric<=max_minor) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    touched:=touched||jsonb_build_object(k,true);
    entry:=e-'id';
    IF entry=old_originals->k THEN CONTINUE; END IF;
    changed:=true; new_minor:=(entry->>'amountMinor')::numeric;
    IF new_minor>0 AND src<>accounting_code THEN
      IF (src='USD' OR jsonb_typeof(trusted_rates->src)='number') IS DISTINCT FROM true
        OR (accounting_code='USD' OR jsonb_typeof(trusted_rates->accounting_code)='number') IS DISTINCT FROM true THEN RETURN NULL; END IF;
      source_rate:=CASE WHEN src='USD' THEN 1 ELSE (trusted_rates->>src)::numeric END;
      target_rate:=CASE WHEN accounting_code='USD' THEN 1 ELSE (trusted_rates->>accounting_code)::numeric END;
      IF (source_rate>0 AND target_rate>0 AND source_rate<=1000000000000 AND target_rate<=1000000000000
          AND scale(source_rate)<=18 AND scale(target_rate)<=18) IS DISTINCT FROM true THEN RETURN NULL; END IF;
      new_minor:=div(2*new_minor*target_rate+source_rate,2*source_rate);
      IF new_minor=0 OR new_minor>max_minor THEN RETURN NULL; END IF;
    END IF;
    originals:=originals||jsonb_build_object(k,entry);
    amounts:=amounts||jsonb_build_object(k,new_minor);
  END LOOP;
  IF NOT changed OR (SELECT coalesce(sum(value::text::numeric),0) FROM jsonb_each(amounts))>max_minor THEN RETURN NULL; END IF;
  entry:=jsonb_build_object('version',1,'binding',binding||jsonb_build_object('token',next_token),
    'leaves',originals,'accountingMinorByLeaf',amounts);
  IF octet_length(entry::text)>500000 THEN RETURN NULL; END IF;
  RETURN entry;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $fn$;


CREATE FUNCTION pg_temp.b29_check_totals(tree jsonb,amounts jsonb,expense jsonb,personal jsonb,monthly numeric) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $totals$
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
END $totals$;

CREATE FUNCTION pg_temp.b29_build_patch(
  trusted_binding jsonb, trusted_tree jsonb, old_row jsonb, req jsonb,
  trusted_codes text[], trusted_rates jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $build$
DECLARE
  kind text; create_mode boolean; k text; node jsonb; grp text; label text; parent_key text;
  old_alloc jsonb; old_exp jsonb; old_personal jsonb; old_monthly numeric;
  old_originals jsonb; old_accounting jsonb:='{}'; next_originals jsonb;
  next_amounts jsonb; sums jsonb:='{}'; alloc jsonb:='{}'; exp jsonb:='{}'; per jsonb:='{}';
  lookup jsonb:='{}'; value_minor numeric; tok uuid; op uuid; prior uuid;
  rev numeric; monthly numeric:=0; patch jsonb; metadata jsonb; count_depth integer;
  old_child jsonb; expected jsonb; bmonth text; cur text;
BEGIN
  IF (jsonb_typeof(trusted_binding)='object' AND jsonb_typeof(req)='object'
      AND octet_length(req::text)<=1200000
      AND req ?& ARRAY['version','kind','owner','month','currency','operationId','expected','edits','patch']
      AND req-ARRAY['version','kind','owner','month','currency','operationId','expected','edits','patch']='{}'::jsonb
      AND req->'version'='2'::jsonb
      AND req->>'owner'=trusted_binding->>'owner' AND req->>'month'=trusted_binding->>'month'
      AND req->>'currency'=trusted_binding->>'accountingCurrency'
      AND jsonb_typeof(req->'expected')='object' AND jsonb_typeof(req->'patch')='object') IS DISTINCT FROM true THEN RETURN NULL; END IF;
  kind:=req->>'kind'; create_mode:=kind='independent-create';
  IF kind IS NULL OR kind NOT IN ('independent-create','independent-edit')
     OR create_mode IS DISTINCT FROM (old_row IS NULL) THEN RETURN NULL; END IF;
  bmonth:=trusted_binding->>'month'; cur:=trusted_binding->>'accountingCurrency';
  prior:=(trusted_binding->>'token')::uuid; tok:=(req#>>'{patch,budget_write_token}')::uuid; op:=(req->>'operationId')::uuid;
  IF op IS NULL OR tok IS NULL OR prior IS NULL OR op IN (tok,prior,'00000000-0000-0000-0000-000000000000'::uuid)
     OR tok IN (prior,'00000000-0000-0000-0000-000000000000'::uuid) THEN RETURN NULL; END IF;
  expected:=jsonb_build_object('owner',trusted_binding->>'owner','month',bmonth,'currency',cur,'categoryRevision',trusted_binding->'categoryRevision');
  IF create_mode THEN
    expected:=expected||jsonb_build_object('rowAbsent',true); rev:=0;
    old_alloc:='{}';old_exp:='{}';old_personal:='{}';old_monthly:=0;
  ELSE
    IF (jsonb_typeof(old_row)='object' AND old_row->>'user_id'=trusted_binding->>'owner'
      AND old_row->>'budget_month'=bmonth||'-01' AND old_row->>'currency'=cur
      AND old_row->>'budget_write_token'=prior::text AND old_row->'budget_expected_token'='null'::jsonb
      AND old_row->>'budget_rollup_mode'='leaf-rollup-v1' AND old_row ? 'budget_originals_b29'
      AND jsonb_typeof(old_row->'monthly_amount')='number') IS DISTINCT FROM true THEN RETURN NULL; END IF;
    old_child:=old_row->'m004_child_budget';
    IF (jsonb_typeof(old_child)='object' AND old_child ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
      AND old_child-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']='{}'::jsonb
      AND old_child->'version'='1'::jsonb AND old_child->>'owner'=trusted_binding->>'owner'
      AND old_child->>'month'=bmonth AND old_child->>'currency'=cur AND old_child->>'parentToken'=prior::text
      AND old_child->'categoryRevision'=trusted_binding->'categoryRevision'
      AND jsonb_typeof(old_child->'revision')='number' AND old_child->>'revision'~'^[1-9][0-9]{0,15}$'
      AND (old_child->>'revision')::numeric<9007199254740991) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    rev:=(old_child->>'revision')::numeric;
    expected:=expected||jsonb_build_object('token',prior,'revision',rev);
    old_alloc:=old_child->'allocations';old_exp:=old_row->'category_budgets';old_personal:=old_row->'personal_category_budgets';
    old_monthly:=(old_row->>'monthly_amount')::numeric;old_originals:=nullif(old_row->'budget_originals_b29','null'::jsonb);
  END IF;
  IF req->'expected' IS DISTINCT FROM expected
     OR pg_temp.b29_check_totals(trusted_tree,old_alloc,old_exp,old_personal,old_monthly) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  FOR node IN SELECT value FROM jsonb_array_elements(trusted_tree) LOOP
    k:=node->>'id';lookup:=lookup||jsonb_build_object(k,node);
    IF (node->>'archived')::boolean OR EXISTS(SELECT 1 FROM jsonb_array_elements(trusted_tree) x WHERE x->>'parent'=k) THEN CONTINUE; END IF;
    IF node->>'parent' IS NULL THEN
      value_minor:=trunc(coalesce(((CASE node->>'group' WHEN 'Expense' THEN old_exp ELSE old_personal END) ->> (node->>'name'))::numeric*100,0));
    ELSE value_minor:=coalesce((old_alloc->>k)::numeric,0); END IF;
    old_accounting:=old_accounting||jsonb_build_object(k,value_minor);
  END LOOP;
  next_originals:=pg_temp.b29_project_originals(trusted_binding,old_accounting,old_originals,req->'edits',trusted_codes,trusted_rates,tok);
  IF next_originals IS NULL THEN RETURN NULL; END IF;
  next_amounts:=next_originals->'accountingMinorByLeaf';
  -- Aggregate leaf amounts up the verified category tree, not a client subtotal.
  FOR k,value_minor IN SELECT key,value::text::numeric FROM jsonb_each(next_amounts) LOOP
    parent_key:=k;count_depth:=0;
    WHILE parent_key IS NOT NULL LOOP
      count_depth:=count_depth+1;
      IF count_depth>65 OR NOT (lookup ? parent_key) THEN RETURN NULL; END IF;
      sums:=sums||jsonb_build_object(parent_key,coalesce((sums->>parent_key)::numeric,0)+value_minor);
      parent_key:=lookup->parent_key->>'parent';
    END LOOP;
  END LOOP;
  FOR k,node IN SELECT key,value FROM jsonb_each(lookup) LOOP
    value_minor:=coalesce((sums->>k)::numeric,0);
    IF value_minor=0 THEN CONTINUE; END IF;
    IF node->>'parent' IS NOT NULL THEN alloc:=alloc||jsonb_build_object(k,value_minor);
    ELSIF node->>'group'='Expense' THEN exp:=exp||jsonb_build_object(node->>'name',value_minor/100);monthly:=monthly+value_minor/100;
    ELSE per:=per||jsonb_build_object(node->>'name',value_minor/100); END IF;
  END LOOP;
  IF create_mode AND next_amounts='{}'::jsonb OR create_mode AND (SELECT coalesce(sum(value::text::numeric),0) FROM jsonb_each(next_amounts))=0 THEN RETURN NULL; END IF;
  IF pg_temp.b29_check_totals(trusted_tree,alloc,exp,per,monthly) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  metadata:=jsonb_build_object('version',1,'owner',trusted_binding->>'owner','month',bmonth,'currency',cur,'parentToken',tok,'categoryRevision',trusted_binding->'categoryRevision','revision',rev+1,'allocations',alloc);
  patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',monthly,'category_budgets',exp,'personal_category_budgets',per,
    'budget_expected_token',CASE WHEN create_mode THEN NULL::uuid ELSE prior END,'budget_write_token',tok,'m004_child_budget',metadata,'budget_originals_b29',next_originals);
  IF octet_length(metadata::text)>500000 OR patch IS DISTINCT FROM req->'patch' THEN RETURN NULL; END IF;
  RETURN patch;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $build$;

-- Ordinary legacy insert/update predicate for integration into the existing write guard.
-- Account deletion/cascade remains governed by its existing separately verified path.
-- A real trigger must determine trusted_b29_path itself, never from request JSON.
CREATE FUNCTION pg_temp.b29_legacy_allowed(old_row jsonb,new_row jsonb)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $guard$
 SELECT ((old_row IS NULL OR old_row->'budget_originals_b29'='null'::jsonb)
    AND (new_row IS NULL OR new_row->'budget_originals_b29'='null'::jsonb)) IS TRUE
$guard$;

DO $tests$
DECLARE
 b jsonb:='{"owner":"11111111-1111-4111-8111-111111111111","month":"2099-12","token":"22222222-2222-4222-8222-222222222222","categoryRevision":4,"accountingCurrency":"THB"}';
 tree jsonb:='[{"id":"dining","parent":null,"group":"Expense","name":"Dining","archived":false},{"id":"dinner","parent":"dining","group":"Expense","name":"Dinner","archived":false},{"id":"snack","parent":null,"group":"Personal","name":"Snack","archived":false}]';
 prior jsonb; patch jsonb; req jsonb; meta jsonb; originals jsonb; changed jsonb;
 tok uuid:='33333333-3333-4333-8333-333333333333'; op uuid:='44444444-4444-4444-8444-444444444444';
 codes text[]:=ARRAY['THB','MMK','USD']; fx jsonb:='{"THB":35,"MMK":3500}';
 edits jsonb:='[{"id":"dinner","amountMinor":5000000,"currency":"MMK"}]';
BEGIN
 prior:=jsonb_build_object('user_id',b->>'owner','budget_month','2099-12-01','currency','THB','budget_write_token',b->>'token','budget_expected_token',NULL,'budget_rollup_mode','leaf-rollup-v1','monthly_amount',500,'category_budgets','{"Dining":500}'::jsonb,'personal_category_budgets','{"Snack":100}'::jsonb,'budget_originals_b29',NULL,'m004_child_budget',jsonb_build_object('version',1,'owner',b->>'owner','month','2099-12','currency','THB','parentToken',b->>'token','categoryRevision',4,'revision',3,'allocations','{"dinner":50000}'::jsonb));
 originals:=pg_temp.b29_project_originals(b,'{"dinner":50000,"snack":10000}',NULL,edits,codes,fx,tok);
 meta:=prior->'m004_child_budget'||jsonb_build_object('parentToken',tok,'revision',4);
 patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',500,'category_budgets','{"Dining":500}'::jsonb,'personal_category_budgets','{"Snack":100}'::jsonb,'budget_expected_token',b->>'token','budget_write_token',tok,'m004_child_budget',meta,'budget_originals_b29',originals);
 req:=jsonb_build_object('version',2,'kind','independent-edit','owner',b->>'owner','month','2099-12','currency','THB','operationId',op,'expected',jsonb_build_object('owner',b->>'owner','month','2099-12','currency','THB','categoryRevision',4,'token',b->>'token','revision',3),'edits',edits,'patch',patch);
 IF pg_temp.b29_build_patch(b,tree,prior,req,codes,fx) IS DISTINCT FROM patch THEN RAISE EXCEPTION 'R7 original-only edit'; END IF;
 IF pg_temp.b29_build_patch(b,tree,prior,jsonb_set(req,'{patch,monthly_amount}','501'),codes,fx) IS NOT NULL THEN RAISE EXCEPTION 'R7 forged total'; END IF;
 IF pg_temp.b29_build_patch(b,tree,prior,jsonb_set(req,'{patch,budget_originals_b29,leaves,dinner,amountMinor}','1'),codes,fx) IS NOT NULL THEN RAISE EXCEPTION 'R7 forged original'; END IF;
 IF pg_temp.b29_build_patch(b,tree,prior,jsonb_set(req,'{expected,revision}','4'),codes,fx) IS NOT NULL THEN RAISE EXCEPTION 'R7 stale revision'; END IF;
 IF pg_temp.b29_build_patch(b,tree,prior,jsonb_set(req,'{owner}','"55555555-5555-4555-8555-555555555555"'),codes,fx) IS NOT NULL THEN RAISE EXCEPTION 'R7 wrong owner'; END IF;
 IF pg_temp.b29_build_patch(b,tree,prior,jsonb_set(req,'{currency}','"USD"'),codes,fx) IS NOT NULL THEN RAISE EXCEPTION 'R7 accounting currency changed'; END IF;
 IF pg_temp.b29_build_patch(b,tree,prior,req,codes,'{"THB":35,"MMK":4000}') IS NOT NULL THEN RAISE EXCEPTION 'R7 server FX mismatch'; END IF;
 IF pg_temp.b29_build_patch(b,tree,prior,req,codes,'{}') IS NOT NULL THEN RAISE EXCEPTION 'R7 absent trusted rates'; END IF;
 IF pg_temp.b29_build_patch(b,tree,prior,jsonb_set(req,'{edits}','[{"id":"dining","amountMinor":50000,"currency":"THB"}]'),codes,fx) IS NOT NULL THEN RAISE EXCEPTION 'R7 parent edit'; END IF;
 IF pg_temp.b29_build_patch(b,tree,prior,jsonb_set(req,'{version}','1'),codes,fx) IS NOT NULL THEN RAISE EXCEPTION 'R7 old protocol'; END IF;
 IF pg_temp.b29_build_patch(b,tree,prior,jsonb_set(req,'{kind}','"independent-create"'),codes,fx) IS NOT NULL THEN RAISE EXCEPTION 'R7 duplicate creation'; END IF;
 changed:=prior||patch;
 IF pg_temp.b29_legacy_allowed(prior,prior) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R7 legacy compatibility'; END IF;
 IF pg_temp.b29_legacy_allowed(changed,prior) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R7 legacy overwrite'; END IF;
 IF pg_temp.b29_legacy_allowed(prior,changed) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R7 legacy metadata injection'; END IF;
 IF pg_temp.b29_legacy_allowed(changed,changed) IS DISTINCT FROM false THEN RAISE EXCEPTION 'R7 stale legacy write'; END IF;
 IF pg_temp.b29_legacy_allowed(prior,prior-'budget_originals_b29') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R7 missing field fails closed'; END IF;
 RAISE NOTICE 'R7: 16 synthetic assertion positions completed';
END $tests$;
ROLLBACK;
