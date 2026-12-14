-- B29 R18 isolated production-shaped RPC harness. NOT production migration.
-- Uses exact R18 private function bodies mapped into one dedicated test schema.
-- Auth session, B28 catalog and fallback guard are SIMULATED, not actual auth.
-- Existing roles/tables/functions/policies untouched; all objects rollback.
BEGIN;
SET LOCAL statement_timeout='25s';
SET LOCAL lock_timeout='3s';
DO $pre$
BEGIN
 IF current_user<>'postgres' OR to_regnamespace('mmh_b29_r23_qa') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_b29_r23_writer')
 THEN RAISE EXCEPTION 'R18 fixture baseline mismatch'; END IF;
END $pre$;
CREATE ROLE mmh_b29_r23_writer NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT mmh_b29_r23_writer TO postgres WITH INHERIT FALSE, SET TRUE;
CREATE SCHEMA mmh_b29_r23_qa;
REVOKE ALL ON SCHEMA mmh_b29_r23_qa FROM PUBLIC,anon,authenticated,service_role,authenticator;
CREATE TABLE mmh_b29_r23_qa.users(id uuid PRIMARY KEY);
CREATE TABLE mmh_b29_r23_qa.budgets(
 user_id uuid NOT NULL REFERENCES mmh_b29_r23_qa.users(id) ON DELETE CASCADE,
 budget_month date NOT NULL,currency text NOT NULL,monthly_amount numeric NOT NULL,
 category_budgets jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),personal_category_budgets jsonb NOT NULL,
 budget_write_token uuid NOT NULL,budget_expected_token uuid,m004_child_budget jsonb,budget_rollup_mode text NOT NULL,
 PRIMARY KEY(user_id,budget_month),CHECK(budget_expected_token IS NULL));
CREATE TABLE mmh_b29_r23_qa.personal_configuration(user_id uuid PRIMARY KEY,config jsonb NOT NULL,subcategories_m004 jsonb NOT NULL);
CREATE TABLE mmh_b29_r23_qa.manual_fx_pairs(user_id uuid,base_code text,quote_code text,rate numeric,source text,version bigint,updated_at timestamptz,PRIMARY KEY(user_id,base_code,quote_code));
CREATE TABLE mmh_b29_r23_qa.exchange_rates(user_id uuid PRIMARY KEY,usd_thb numeric,usd_mmk numeric,usd_cny numeric,updated_at timestamptz);
-- Test-only owner selector. Never use this GUC for real session authentication.
CREATE FUNCTION mmh_b29_r23_qa.session_owner() RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $mock$
 SELECT CASE WHEN current_setting('mmh_b29_r23.session_ok',true)='yes'
 THEN nullif(current_setting('mmh_b29_r23.owner',true),'')::uuid ELSE NULL::uuid END
$mock$;
CREATE FUNCTION mmh_b29_r23_qa.locked_catalog(o uuid,g jsonb,n jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $mock$
DECLARE c mmh_b29_r23_qa.personal_configuration%ROWTYPE;
BEGIN
 IF o IS DISTINCT FROM mmh_b29_r23_qa.session_owner() THEN RETURN NULL; END IF;
 SELECT * INTO c FROM mmh_b29_r23_qa.personal_configuration x WHERE user_id=o FOR SHARE;
 IF NOT FOUND OR c.config->'txHierarchyV11' IS DISTINCT FROM g OR c.subcategories_m004 IS DISTINCT FROM n THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('tree',g->'tree','categoryRevision',n->'revision');
END $mock$;
CREATE FUNCTION mmh_b29_r23_qa.check_totals(tree jsonb,amounts jsonb,expense jsonb,personal jsonb,monthly numeric) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $totals$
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
CREATE TABLE mmh_b29_r23_qa.originals(
 owner_id uuid NOT NULL, month_key date NOT NULL, budget_token uuid NOT NULL,
 metadata jsonb NOT NULL,
 PRIMARY KEY(owner_id,month_key),
 FOREIGN KEY(owner_id,month_key) REFERENCES mmh_b29_r23_qa.budgets(user_id,budget_month) ON DELETE CASCADE,
 CHECK((extract(day from month_key)=1 AND budget_token<>'00000000-0000-0000-0000-000000000000'::uuid
 AND jsonb_typeof(metadata)='object' AND metadata->'version'='1'::jsonb
 AND metadata#>>'{binding,owner}'=owner_id::text
 AND metadata#>>'{binding,month}'=to_char(month_key,'YYYY-MM')
 AND metadata#>>'{binding,token}'=budget_token::text
 AND octet_length(metadata::text)<=500000) IS TRUE)
);
CREATE TABLE mmh_b29_r23_qa.write_permits(
 owner_id uuid NOT NULL REFERENCES mmh_b29_r23_qa.users(id) ON DELETE CASCADE,
 month_key date NOT NULL, operation_id uuid NOT NULL,
 transaction_id xid8 NOT NULL, prior_values jsonb, proposed_values jsonb NOT NULL,
 next_token uuid NOT NULL,
 PRIMARY KEY(owner_id,month_key), UNIQUE(owner_id,operation_id),
 CHECK((extract(day from month_key)=1 AND jsonb_typeof(proposed_values)='object'
 AND (prior_values IS NULL OR jsonb_typeof(prior_values)='object')
 AND proposed_values->>'user_id'=owner_id::text
 AND proposed_values->>'budget_month'=month_key::text
 AND proposed_values->>'budget_write_token'=next_token::text
 AND octet_length(proposed_values::text)<=600000
 AND (prior_values IS NULL OR octet_length(prior_values::text)<=600000)
 AND operation_id<>next_token) IS TRUE)
);
CREATE TABLE mmh_b29_r23_qa.operation_receipts(
 owner_id uuid NOT NULL REFERENCES mmh_b29_r23_qa.users(id) ON DELETE CASCADE,
 month_key date NOT NULL, operation_id uuid NOT NULL, receipt_id uuid NOT NULL,
 operation_kind text NOT NULL, next_token uuid NOT NULL, category_revision bigint NOT NULL,
 request_json jsonb NOT NULL, result_values jsonb NOT NULL,
 snapshot_id uuid, prior_values jsonb, fx_evidence jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 PRIMARY KEY(owner_id,operation_id), UNIQUE(owner_id,next_token), UNIQUE(owner_id,receipt_id),
 CHECK((extract(day from month_key)=1 AND operation_kind IN ('independent-create','independent-edit')
 AND category_revision BETWEEN 1 AND 9007199254740991
 AND operation_id<>next_token
 AND (operation_kind='independent-edit')=(snapshot_id IS NOT NULL)
 AND (snapshot_id IS NOT NULL)=(prior_values IS NOT NULL)
 AND jsonb_typeof(request_json)='object' AND jsonb_typeof(result_values)='object'
 AND jsonb_typeof(fx_evidence)='object'
 AND request_json->>'owner'=owner_id::text AND request_json->>'operationId'=operation_id::text
 AND result_values->>'user_id'=owner_id::text AND result_values->>'budget_month'=month_key::text
 AND result_values->>'budget_write_token'=next_token::text
 AND result_values#>>'{budget_originals_b29,binding,token}'=next_token::text
 AND octet_length(request_json::text)<=1200000 AND octet_length(result_values::text)<=1200000
 AND (prior_values IS NULL OR octet_length(prior_values::text)<=1200000)
 AND octet_length(fx_evidence::text)<=50000) IS TRUE)
);
ALTER TABLE mmh_b29_r23_qa.originals ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_b29_r23_qa.write_permits ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_b29_r23_qa.operation_receipts ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION mmh_b29_r23_qa.project_originals(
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

CREATE FUNCTION mmh_b29_r23_qa.build_patch(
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
     OR mmh_b29_r23_qa.check_totals(trusted_tree,old_alloc,old_exp,old_personal,old_monthly) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  FOR node IN SELECT value FROM jsonb_array_elements(trusted_tree) LOOP
    k:=node->>'id';lookup:=lookup||jsonb_build_object(k,node);
    IF (node->>'archived')::boolean OR EXISTS(SELECT 1 FROM jsonb_array_elements(trusted_tree) x WHERE x->>'parent'=k) THEN CONTINUE; END IF;
    IF node->>'parent' IS NULL THEN
      value_minor:=trunc(coalesce(((CASE node->>'group' WHEN 'Expense' THEN old_exp ELSE old_personal END) ->> (node->>'name'))::numeric*100,0));
    ELSE value_minor:=coalesce((old_alloc->>k)::numeric,0); END IF;
    old_accounting:=old_accounting||jsonb_build_object(k,value_minor);
  END LOOP;
  next_originals:=mmh_b29_r23_qa.project_originals(trusted_binding,old_accounting,old_originals,req->'edits',trusted_codes,trusted_rates,tok);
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
  IF mmh_b29_r23_qa.check_totals(trusted_tree,alloc,exp,per,monthly) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  metadata:=jsonb_build_object('version',1,'owner',trusted_binding->>'owner','month',bmonth,'currency',cur,'parentToken',tok,'categoryRevision',trusted_binding->'categoryRevision','revision',rev+1,'allocations',alloc);
  patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',monthly,'category_budgets',exp,'personal_category_budgets',per,
    'budget_expected_token',CASE WHEN create_mode THEN NULL::uuid ELSE prior END,'budget_write_token',tok,'m004_child_budget',metadata,'budget_originals_b29',next_originals);
  IF octet_length(metadata::text)>500000 OR patch IS DISTINCT FROM req->'patch' THEN RETURN NULL; END IF;
  RETURN patch;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $build$;

-- Pure resolver. The wrapper below obtains inputs from one database statement,
-- scoped to the verified session owner; no browser-provided FX is accepted.
CREATE FUNCTION mmh_b29_r23_qa.resolve_saved_fx(
 owner_id uuid, requested_codes text[], personal_rows jsonb, legacy_row jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fx$
DECLARE
 c text; m jsonb; n integer; v numeric; source text; evidence jsonb:='{}';
 rates jsonb:='{}'; allowed constant text[]:=ARRAY['USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD'];
BEGIN
 IF owner_id IS NULL OR requested_codes IS NULL OR cardinality(requested_codes) NOT BETWEEN 1 AND 53
 OR NOT(requested_codes <@ allowed) OR array_position(requested_codes,NULL) IS NOT NULL
 OR jsonb_typeof(personal_rows) IS DISTINCT FROM 'array'
 OR jsonb_array_length(personal_rows)>53
 OR (legacy_row IS NOT NULL AND (jsonb_typeof(legacy_row) IS DISTINCT FROM 'object'
 OR legacy_row->>'user_id' IS DISTINCT FROM owner_id::text)) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(personal_rows) q WHERE
  (q->>'user_id'=owner_id::text AND q->>'source'='manual'
   AND q->>'base_code'<q->>'quote_code'
   AND (q->>'base_code'='USD' OR q->>'quote_code'='USD')
   AND jsonb_typeof(q->'rate')='number' AND (q->>'rate')::numeric BETWEEN 0.000000000001 AND 1000000000000
   AND jsonb_typeof(q->'version')='number' AND q->>'version'~'^[1-9][0-9]*$') IS DISTINCT FROM true)
 THEN RETURN NULL; END IF;
 FOREACH c IN ARRAY requested_codes LOOP
  IF c='USD' THEN
   rates:=rates||jsonb_build_object(c,1);evidence:=evidence||jsonb_build_object(c,jsonb_build_object('source','identity'));CONTINUE;
  END IF;
  SELECT count(*) INTO n FROM jsonb_array_elements(personal_rows) q
   WHERE (q->>'base_code'='USD' AND q->>'quote_code'=c) OR (q->>'quote_code'='USD' AND q->>'base_code'=c);
  IF n>1 THEN RETURN NULL; END IF;
  IF n=1 THEN
   SELECT q INTO m FROM jsonb_array_elements(personal_rows) q
    WHERE (q->>'base_code'='USD' AND q->>'quote_code'=c) OR (q->>'quote_code'='USD' AND q->>'base_code'=c);
   v:=CASE WHEN m->>'base_code'='USD' THEN (m->>'rate')::numeric ELSE round(1::numeric/(m->>'rate')::numeric,18) END;
   source:='saved-manual';
   evidence:=evidence||jsonb_build_object(c,jsonb_build_object('source',source,'base',m->>'base_code','quote',m->>'quote_code','version',m->'version','storedRate',m->'rate','updatedAt',m->'updated_at'));
  ELSE
   IF c NOT IN ('THB','MMK','CNY') OR legacy_row IS NULL THEN RETURN NULL; END IF;
   IF jsonb_typeof(legacy_row->('usd_'||lower(c))) IS DISTINCT FROM 'number' THEN RETURN NULL; END IF;
   v:=(legacy_row->>('usd_'||lower(c)))::numeric;
   evidence:=evidence||jsonb_build_object(c,jsonb_build_object('source','saved-legacy','updatedAt',legacy_row->'updated_at','storedRate',v));
  END IF;
  IF (v>0 AND v<=1000000000000 AND scale(v)<=18) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  rates:=rates||jsonb_build_object(c,v);
 END LOOP;
 RETURN jsonb_build_object('rates',rates,'evidence',evidence);
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $fx$;

CREATE FUNCTION mmh_b29_r23_qa.read_saved_fx(requested_codes text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $readfx$
DECLARE o uuid; personal_rows jsonb; legacy_row jsonb;
BEGIN
 IF current_user<>'mmh_b29_r23_writer' THEN RETURN NULL; END IF;
 o:=mmh_b29_r23_qa.session_owner();
 IF o IS NULL THEN RETURN NULL; END IF;
 SELECT
  coalesce((SELECT jsonb_agg(jsonb_build_object('user_id',p.user_id,'base_code',p.base_code,
   'quote_code',p.quote_code,'rate',p.rate,'source',p.source,'version',p.version,'updated_at',p.updated_at))
   FROM mmh_b29_r23_qa.manual_fx_pairs p WHERE p.user_id=o AND
   ((p.base_code='USD' AND p.quote_code=ANY(requested_codes)) OR (p.quote_code='USD' AND p.base_code=ANY(requested_codes)))),'[]'::jsonb),
  (SELECT jsonb_build_object('user_id',e.user_id,'usd_thb',e.usd_thb,'usd_mmk',e.usd_mmk,'usd_cny',e.usd_cny,'updated_at',e.updated_at)
   FROM mmh_b29_r23_qa.exchange_rates e WHERE e.user_id=o)
 INTO personal_rows,legacy_row;
 IF mmh_b29_r23_qa.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 RETURN mmh_b29_r23_qa.resolve_saved_fx(o,requested_codes,personal_rows,legacy_row);
END $readfx$;
CREATE FUNCTION mmh_b29_r23_qa.consume_exact_permit(
 prior_row jsonb, proposed_row jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $permit$
DECLARE o uuid; m date;
BEGIN
 IF current_user<>'mmh_b29_r23_writer' THEN RETURN false; END IF;
 o:=mmh_b29_r23_qa.session_owner();
 IF o IS NULL OR proposed_row->>'user_id' IS DISTINCT FROM o::text THEN RETURN false; END IF;
 m:=(proposed_row->>'budget_month')::date;
 -- Atomic compare-and-delete avoids an UPDATE privilege or policy on permits.
 DELETE FROM mmh_b29_r23_qa.write_permits x
 WHERE x.owner_id=o AND x.month_key=m
 AND x.transaction_id=pg_current_xact_id()
 AND x.prior_values IS NOT DISTINCT FROM (prior_row-ARRAY['created_at','updated_at'])
 AND x.proposed_values IS NOT DISTINCT FROM (proposed_row-ARRAY['created_at','updated_at'])
 AND x.next_token::text=proposed_row->>'budget_write_token'
 AND mmh_b29_r23_qa.session_owner()=o;
 RETURN FOUND;
EXCEPTION WHEN invalid_text_representation OR datetime_field_overflow THEN RETURN false;
END $permit$;

CREATE FUNCTION mmh_b29_r23_qa.commit_independent(req jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $commit$
DECLARE
 o uuid; m date; op uuid; tok uuid; prior uuid; kind text; cur text; rev bigint; snap uuid; rec uuid;
 b mmh_b29_r23_qa.budgets%ROWTYPE; saved mmh_b29_r23_qa.budgets%ROWTYPE;
 originals mmh_b29_r23_qa.originals%ROWTYPE;
 receipt mmh_b29_r23_qa.operation_receipts%ROWTYPE;
 graph jsonb; nested jsonb; locked jsonb; binding jsonb; old_full jsonb; prior_clean jsonb;
 patch jsonb; proposed jsonb; expected_saved jsonb; actual_saved jsonb; fx jsonb;
 needed text[]; allowed constant text[]:=ARRAY['USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD'];
 found_old boolean; found_orig boolean;
BEGIN
 IF current_user<>'mmh_b29_r23_writer' THEN RETURN jsonb_build_object('status','denied'); END IF;
 o:=mmh_b29_r23_qa.session_owner();
 IF o IS NULL OR (jsonb_typeof(req)='object' AND req->'version'='2'::jsonb
 AND req->>'owner'=o::text AND req->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$'
 AND req->>'kind' IN ('independent-create','independent-edit') AND req->>'currency'=ANY(allowed)
 AND jsonb_typeof(req->'edits')='array' AND jsonb_typeof(req->'patch')='object'
 AND octet_length(req::text)<=1200000) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 m:=((req->>'month')||'-01')::date; op:=(req->>'operationId')::uuid;
 tok:=(req#>>'{patch,budget_write_token}')::uuid; kind:=req->>'kind';cur:=req->>'currency';
 IF op IS NULL OR tok IS NULL OR op=tok OR op='00000000-0000-0000-0000-000000000000'::uuid
 OR tok='00000000-0000-0000-0000-000000000000'::uuid THEN RETURN jsonb_build_object('status','denied'); END IF;
 -- Existing B28 lock order: budget row, then configuration. First inserts
 -- are protected by the existing unique key; conflicts do not retry.
 SELECT * INTO b FROM mmh_b29_r23_qa.budgets x WHERE x.user_id=o AND x.budget_month=m FOR UPDATE;
 found_old:=FOUND;
 SELECT * INTO receipt FROM mmh_b29_r23_qa.operation_receipts x WHERE x.owner_id=o AND x.operation_id=op;
 IF FOUND THEN
  IF receipt.request_json IS DISTINCT FROM req OR mmh_b29_r23_qa.session_owner() IS DISTINCT FROM o
   THEN RETURN jsonb_build_object('status','conflict'); END IF;
  RETURN jsonb_build_object('status','committed','owner',o,'month',to_char(m,'YYYY-MM'),'currency',receipt.result_values->>'currency',
   'operationId',op,'kind',receipt.operation_kind,'nextToken',receipt.next_token,'categoryRevision',receipt.category_revision,
   'receiptId',receipt.receipt_id,'snapshotId',receipt.snapshot_id,'snapshotCaptured',receipt.snapshot_id IS NOT NULL);
 END IF;
 IF (kind='independent-create')=found_old THEN RETURN jsonb_build_object('status','conflict'); END IF;
 SELECT x.config->'txHierarchyV11',x.subcategories_m004 INTO graph,nested
 FROM mmh_b29_r23_qa.personal_configuration x WHERE x.user_id=o;
 IF NOT FOUND OR jsonb_typeof(graph) IS DISTINCT FROM 'object' OR jsonb_typeof(nested) IS DISTINCT FROM 'object'
 THEN RETURN jsonb_build_object('status','conflict'); END IF;
 locked:=mmh_b29_r23_qa.locked_catalog(o,graph,nested);
 IF locked IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
 rev:=(locked->>'categoryRevision')::bigint;
 IF found_old THEN
  IF b.currency IS DISTINCT FROM cur THEN RETURN jsonb_build_object('status','conflict'); END IF;
  SELECT * INTO originals FROM mmh_b29_r23_qa.originals x WHERE x.owner_id=o AND x.month_key=m FOR UPDATE;
  found_orig:=FOUND;
  IF found_orig AND originals.budget_token IS DISTINCT FROM b.budget_write_token THEN RETURN jsonb_build_object('status','conflict'); END IF;
  prior:=b.budget_write_token;prior_clean:=to_jsonb(b)-ARRAY['created_at','updated_at'];
  old_full:=to_jsonb(b)||jsonb_build_object('budget_originals_b29',originals.metadata);
 ELSE
  prior:=gen_random_uuid();old_full:=NULL;prior_clean:=NULL;
 END IF;
 binding:=jsonb_build_object('owner',o,'month',to_char(m,'YYYY-MM'),'token',prior,
  'categoryRevision',rev,'accountingCurrency',cur);
 -- Only codes needed by positive cross-currency edits. Same-currency/zero
 -- edits do not depend on market availability. The server selects saved rates.
 IF jsonb_array_length(req->'edits') NOT BETWEEN 1 AND 2000 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT array_agg(DISTINCT v ORDER BY v) INTO needed FROM (
  SELECT 'USD'::text AS v
  UNION ALL
  SELECT e->>'currency' FROM jsonb_array_elements(req->'edits') e
   WHERE jsonb_typeof(e->'amountMinor')='number' AND (e->>'amountMinor')::numeric>0 AND e->>'currency'<>cur
  UNION ALL
  SELECT cur WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(req->'edits') e
   WHERE jsonb_typeof(e->'amountMinor')='number' AND (e->>'amountMinor')::numeric>0 AND e->>'currency'<>cur)
 ) x;
 fx:=mmh_b29_r23_qa.read_saved_fx(needed);
 IF fx IS NULL THEN RETURN jsonb_build_object('status','rate-unavailable'); END IF;
 patch:=mmh_b29_r23_qa.build_patch(binding,locked->'tree',old_full,req,allowed,fx->'rates');
 IF patch IS NULL THEN RETURN jsonb_build_object('status','review-required'); END IF;
 proposed:=jsonb_build_object('user_id',o,'budget_month',m,'currency',cur)||(patch-'budget_originals_b29');
 expected_saved:=jsonb_set(proposed,'{budget_expected_token}','null'::jsonb);
 IF mmh_b29_r23_qa.session_owner() IS DISTINCT FROM o THEN RETURN jsonb_build_object('status','denied'); END IF;
 INSERT INTO mmh_b29_r23_qa.write_permits(owner_id,month_key,operation_id,transaction_id,prior_values,proposed_values,next_token)
 VALUES(o,m,op,pg_current_xact_id(),prior_clean,proposed,tok);
 -- Existing triggers stay active. A separately reviewed dispatch must invoke
 -- consume_exact_permit on the pre-consumption row; no bypass is installed here.
 IF found_old THEN
  snap:=gen_random_uuid();
  UPDATE mmh_b29_r23_qa.budgets x SET monthly_amount=(patch->>'monthly_amount')::numeric,
   category_budgets=patch->'category_budgets',personal_category_budgets=patch->'personal_category_budgets',
   budget_write_token=tok,budget_expected_token=prior,m004_child_budget=patch->'m004_child_budget',budget_rollup_mode='leaf-rollup-v1'
   WHERE x.user_id=o AND x.budget_month=m AND x.budget_write_token=prior RETURNING * INTO saved;
  IF NOT FOUND THEN RAISE EXCEPTION 'B29 write conflict' USING ERRCODE='40001'; END IF;
 ELSE
  INSERT INTO mmh_b29_r23_qa.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,
   budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode)
  VALUES(o,m,cur,(patch->>'monthly_amount')::numeric,patch->'category_budgets',patch->'personal_category_budgets',
   tok,NULL,patch->'m004_child_budget','leaf-rollup-v1') RETURNING * INTO saved;
 END IF;
 IF (to_jsonb(saved)-ARRAY['created_at','updated_at']) IS DISTINCT FROM expected_saved
 OR EXISTS(SELECT 1 FROM mmh_b29_r23_qa.write_permits x WHERE x.owner_id=o AND x.month_key=m)
 OR mmh_b29_r23_qa.session_owner() IS DISTINCT FROM o
 THEN RAISE EXCEPTION 'B29 guard not integrated or readback mismatch' USING ERRCODE='23514'; END IF;
 INSERT INTO mmh_b29_r23_qa.originals(owner_id,month_key,budget_token,metadata)
 VALUES(o,m,tok,patch->'budget_originals_b29')
 ON CONFLICT(owner_id,month_key) DO UPDATE SET budget_token=excluded.budget_token,metadata=excluded.metadata;
 SELECT to_jsonb(x)||jsonb_build_object('budget_originals_b29',a.metadata) INTO actual_saved
 FROM mmh_b29_r23_qa.budgets x JOIN mmh_b29_r23_qa.originals a ON a.owner_id=x.user_id AND a.month_key=x.budget_month
 WHERE x.user_id=o AND x.budget_month=m AND x.budget_write_token=tok AND a.budget_token=tok;
 IF actual_saved IS DISTINCT FROM (to_jsonb(saved)||jsonb_build_object('budget_originals_b29',patch->'budget_originals_b29'))
 OR mmh_b29_r23_qa.session_owner() IS DISTINCT FROM o THEN RAISE EXCEPTION 'B29 sidecar readback' USING ERRCODE='23514'; END IF;
 rec:=gen_random_uuid();
 INSERT INTO mmh_b29_r23_qa.operation_receipts(owner_id,month_key,operation_id,receipt_id,operation_kind,next_token,category_revision,request_json,result_values,snapshot_id,prior_values,fx_evidence)
 VALUES(o,m,op,rec,kind,tok,rev,req,actual_saved,snap,old_full,fx->'evidence');
 RETURN jsonb_build_object('status','committed','owner',o,'month',to_char(m,'YYYY-MM'),'currency',cur,
  'operationId',op,'kind',kind,'nextToken',tok,'categoryRevision',rev,'receiptId',rec,'snapshotId',snap,'snapshotCaptured',snap IS NOT NULL);
EXCEPTION WHEN unique_violation OR serialization_failure OR deadlock_detected THEN RETURN jsonb_build_object('status','conflict');
 WHEN invalid_text_representation OR datetime_field_overflow OR numeric_value_out_of_range THEN RETURN jsonb_build_object('status','denied');
END $commit$;

CREATE FUNCTION mmh_b29_r23_qa.read_independent_receipt(operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $receipt$
DECLARE o uuid; r mmh_b29_r23_qa.operation_receipts%ROWTYPE; merged jsonb; rec jsonb;
BEGIN
 IF current_user<>'mmh_b29_r23_writer' OR operation IS NULL THEN RETURN NULL; END IF;
 o:=mmh_b29_r23_qa.session_owner();IF o IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO r FROM mmh_b29_r23_qa.operation_receipts x WHERE x.owner_id=o AND x.operation_id=operation;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT to_jsonb(b)||jsonb_build_object('budget_originals_b29',a.metadata) INTO merged
 FROM mmh_b29_r23_qa.budgets b JOIN mmh_b29_r23_qa.originals a ON a.owner_id=b.user_id AND a.month_key=b.budget_month
 WHERE b.user_id=o AND b.budget_month=r.month_key AND a.budget_token=b.budget_write_token;
 IF mmh_b29_r23_qa.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 rec:=jsonb_build_object('status','committed','owner',o,'month',to_char(r.month_key,'YYYY-MM'),'currency',r.result_values->>'currency',
 'operationId',r.operation_id,'kind',r.operation_kind,'nextToken',r.next_token,'categoryRevision',r.category_revision,
 'receiptId',r.receipt_id,'snapshotId',r.snapshot_id,'snapshotCaptured',r.snapshot_id IS NOT NULL);
 RETURN jsonb_build_object('receipt',rec,'row',merged,'currentMatches',(merged=r.result_values) IS TRUE);
END $receipt$;
CREATE FUNCTION mmh_b29_r23_qa.read_budget(p_month date)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $read$
DECLARE o uuid; b mmh_b29_r23_qa.budgets%ROWTYPE; a mmh_b29_r23_qa.originals%ROWTYPE;
BEGIN
 IF current_user<>'mmh_b29_r23_writer' OR p_month IS NULL OR extract(day from p_month)<>1 THEN RETURN NULL; END IF;
 o:=mmh_b29_r23_qa.session_owner(); IF o IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO b FROM mmh_b29_r23_qa.budgets x WHERE x.user_id=o AND x.budget_month=p_month FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not-set','owner',o,'month',to_char(p_month,'YYYY-MM')); END IF;
 SELECT * INTO a FROM mmh_b29_r23_qa.originals x WHERE x.owner_id=o AND x.month_key=p_month;
 IF FOUND AND a.budget_token IS DISTINCT FROM b.budget_write_token THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF mmh_b29_r23_qa.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('status','ready','row',to_jsonb(b)||jsonb_build_object('budget_originals_b29',a.metadata));
END $read$;
-- Exact R17 dispatch fragment. Legacy B28 validation below is a fixture stub,
-- and expected-token consumption is a fixture emulation of m003, not its code.
CREATE FUNCTION mmh_b29_r23_qa.guard_fixture() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $mock$
BEGIN
-- B29 private write permit. Existing B28 paths below remain intact.
 IF TG_OP IN ('INSERT','UPDATE') AND current_user='mmh_b29_r23_writer' THEN
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF TG_OP='INSERT' THEN
    IF mmh_b29_r23_qa.consume_exact_permit(NULL,to_jsonb(NEW)) IS TRUE THEN RETURN NEW; END IF;
   ELSE
    IF OLD.user_id IS DISTINCT FROM NEW.user_id OR OLD.budget_month IS DISTINCT FROM NEW.budget_month THEN
     RAISE EXCEPTION 'B29 budget identity change' USING ERRCODE='42501';
    END IF;
    IF OLD.budget_rollup_mode='leaf-rollup-v1' AND
     mmh_b29_r23_qa.consume_exact_permit(to_jsonb(OLD),to_jsonb(NEW)) IS TRUE THEN RETURN NEW; END IF;
    IF EXISTS(SELECT 1 FROM mmh_b29_r23_qa.originals a WHERE a.owner_id=OLD.user_id AND a.month_key=OLD.budget_month) THEN
     RAISE EXCEPTION 'B29 original amounts protected' USING ERRCODE='42501';
    END IF;
   END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN
  IF OLD.budget_rollup_mode='leaf-rollup-v1' AND NOT(current_user='postgres' AND pg_trigger_depth()>1) THEN RAISE EXCEPTION 'fixture protected delete' USING ERRCODE='42501'; END IF;
  RETURN OLD;
 END IF;
 IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN RAISE EXCEPTION 'fixture B28 fallback closed' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $mock$;
CREATE FUNCTION mmh_b29_r23_qa.consume_token_fixture() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $mock$
BEGIN
 IF TG_OP='UPDATE' AND NEW.budget_expected_token IS DISTINCT FROM OLD.budget_write_token THEN RAISE EXCEPTION 'fixture token mismatch' USING ERRCODE='23514'; END IF;
 NEW.budget_expected_token:=NULL; RETURN NEW;
END $mock$;
CREATE TRIGGER a_guard BEFORE INSERT OR UPDATE OR DELETE ON mmh_b29_r23_qa.budgets FOR EACH ROW EXECUTE FUNCTION mmh_b29_r23_qa.guard_fixture();
CREATE TRIGGER b_consume BEFORE INSERT OR UPDATE ON mmh_b29_r23_qa.budgets FOR EACH ROW EXECUTE FUNCTION mmh_b29_r23_qa.consume_token_fixture();
ALTER TABLE mmh_b29_r23_qa.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_b29_r23_qa.personal_configuration ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_b29_r23_qa.manual_fx_pairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_b29_r23_qa.exchange_rates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_b29_r23_qa FROM PUBLIC,anon,authenticated,service_role,authenticator;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_b29_r23_qa FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT USAGE ON SCHEMA mmh_b29_r23_qa TO mmh_b29_r23_writer;
GRANT SELECT,INSERT ON mmh_b29_r23_qa.originals TO mmh_b29_r23_writer;
GRANT UPDATE(budget_token,metadata) ON mmh_b29_r23_qa.originals TO mmh_b29_r23_writer;
GRANT SELECT,INSERT,DELETE ON mmh_b29_r23_qa.write_permits TO mmh_b29_r23_writer;
GRANT SELECT,INSERT ON mmh_b29_r23_qa.operation_receipts TO mmh_b29_r23_writer;
GRANT EXECUTE ON FUNCTION mmh_b29_r23_qa.project_originals(jsonb,jsonb,jsonb,jsonb,text[],jsonb,uuid),
 mmh_b29_r23_qa.build_patch(jsonb,jsonb,jsonb,jsonb,text[],jsonb),
 mmh_b29_r23_qa.resolve_saved_fx(uuid,text[],jsonb,jsonb),
 mmh_b29_r23_qa.read_saved_fx(text[]),
 mmh_b29_r23_qa.consume_exact_permit(jsonb,jsonb),
 mmh_b29_r23_qa.commit_independent(jsonb),
 mmh_b29_r23_qa.read_independent_receipt(uuid)
 TO mmh_b29_r23_writer;
-- Owner-bound policies reuse the existing session_owner() (session and MFA).
CREATE POLICY b29_originals_read ON mmh_b29_r23_qa.originals FOR SELECT TO mmh_b29_r23_writer
 USING(owner_id=(SELECT mmh_b29_r23_qa.session_owner()));
CREATE POLICY b29_originals_insert ON mmh_b29_r23_qa.originals FOR INSERT TO mmh_b29_r23_writer
 WITH CHECK(owner_id=(SELECT mmh_b29_r23_qa.session_owner()));
CREATE POLICY b29_originals_update ON mmh_b29_r23_qa.originals FOR UPDATE TO mmh_b29_r23_writer
 USING(owner_id=(SELECT mmh_b29_r23_qa.session_owner()))
 WITH CHECK(owner_id=(SELECT mmh_b29_r23_qa.session_owner()));
CREATE POLICY b29_permits_read ON mmh_b29_r23_qa.write_permits FOR SELECT TO mmh_b29_r23_writer
 USING(owner_id=(SELECT mmh_b29_r23_qa.session_owner()) AND transaction_id=pg_current_xact_id());
CREATE POLICY b29_permits_insert ON mmh_b29_r23_qa.write_permits FOR INSERT TO mmh_b29_r23_writer
 WITH CHECK(owner_id=(SELECT mmh_b29_r23_qa.session_owner()) AND transaction_id=pg_current_xact_id());
CREATE POLICY b29_permits_delete ON mmh_b29_r23_qa.write_permits FOR DELETE TO mmh_b29_r23_writer
 USING(owner_id=(SELECT mmh_b29_r23_qa.session_owner()) AND transaction_id=pg_current_xact_id());
CREATE POLICY b29_receipts_read ON mmh_b29_r23_qa.operation_receipts FOR SELECT TO mmh_b29_r23_writer
 USING(owner_id=(SELECT mmh_b29_r23_qa.session_owner()));
CREATE POLICY b29_receipts_insert ON mmh_b29_r23_qa.operation_receipts FOR INSERT TO mmh_b29_r23_writer
 WITH CHECK(owner_id=(SELECT mmh_b29_r23_qa.session_owner()));
-- Read only owner-saved FX; do not modify the Exchange data or policies of
-- existing roles. These additions are subject to separate permission tests.
GRANT SELECT(user_id,base_code,quote_code,rate,source,version,updated_at)
 ON mmh_b29_r23_qa.manual_fx_pairs TO mmh_b29_r23_writer;
GRANT SELECT(user_id,usd_thb,usd_mmk,usd_cny,updated_at)
 ON mmh_b29_r23_qa.exchange_rates TO mmh_b29_r23_writer;
CREATE POLICY b29_saved_manual_read ON mmh_b29_r23_qa.manual_fx_pairs FOR SELECT TO mmh_b29_r23_writer
 USING(user_id=(SELECT mmh_b29_r23_qa.session_owner()));
CREATE POLICY b29_saved_legacy_read ON mmh_b29_r23_qa.exchange_rates FOR SELECT TO mmh_b29_r23_writer
 USING(user_id=(SELECT mmh_b29_r23_qa.session_owner()));
GRANT EXECUTE ON FUNCTION mmh_b29_r23_qa.session_owner(),mmh_b29_r23_qa.locked_catalog(uuid,jsonb,jsonb),mmh_b29_r23_qa.check_totals(jsonb,jsonb,jsonb,jsonb,numeric),mmh_b29_r23_qa.read_budget(date) TO mmh_b29_r23_writer;
GRANT SELECT,INSERT,UPDATE ON mmh_b29_r23_qa.budgets TO mmh_b29_r23_writer;
GRANT SELECT,UPDATE ON mmh_b29_r23_qa.personal_configuration TO mmh_b29_r23_writer;
CREATE POLICY fixture_budget ON mmh_b29_r23_qa.budgets FOR ALL TO mmh_b29_r23_writer USING(user_id=mmh_b29_r23_qa.session_owner()) WITH CHECK(user_id=mmh_b29_r23_qa.session_owner());
CREATE POLICY fixture_config ON mmh_b29_r23_qa.personal_configuration FOR ALL TO mmh_b29_r23_writer USING(user_id=mmh_b29_r23_qa.session_owner()) WITH CHECK(user_id=mmh_b29_r23_qa.session_owner());
CREATE FUNCTION mmh_b29_r23_qa.quote_saved_fx(p_month date,p_currency text,p_codes text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $quote$
DECLARE o uuid; fx jsonb; cur text;
BEGIN
 IF current_user<>'mmh_b29_r23_writer' OR p_month IS NULL OR extract(day from p_month)<>1
 OR p_currency IS NULL OR p_currency!~'^[A-Z]{3}
INSERT INTO mmh_b29_r23_qa.users VALUES('11111111-1111-4111-8111-111111111111'),('99999999-9999-4999-8999-999999999999');
INSERT INTO mmh_b29_r23_qa.personal_configuration SELECT id,'{"txHierarchyV11":{"tree":[{"id":"dining","parent":null,"group":"Expense","name":"Dining","archived":false},{"id":"dinner","parent":"dining","group":"Expense","name":"Dinner","archived":false},{"id":"snack","parent":null,"group":"Personal","name":"Snack","archived":false}]}}','{"revision":4}' FROM mmh_b29_r23_qa.users;
INSERT INTO mmh_b29_r23_qa.exchange_rates SELECT id,35,3500,7,transaction_timestamp() FROM mmh_b29_r23_qa.users;
INSERT INTO mmh_b29_r23_qa.manual_fx_pairs VALUES('11111111-1111-4111-8111-111111111111','MMK','USD',0.00025,'manual',1,transaction_timestamp());
-- Private functions invoked as a real constrained NOLOGIN role in this transaction.
SET LOCAL ROLE mmh_b29_r23_writer;
SELECT set_config('mmh_b29_r23.owner','11111111-1111-4111-8111-111111111111',true),set_config('mmh_b29_r23.session_ok','yes',true);
DO $test$
DECLARE o uuid:='11111111-1111-4111-8111-111111111111'; other_o uuid:='99999999-9999-4999-8999-999999999999';
 tok uuid:='33333333-3333-4333-8333-333333333333'; op uuid:='44444444-4444-4444-8444-444444444444';
 tok2 uuid:='55555555-5555-4555-8555-555555555555'; op2 uuid:='66666666-6666-4666-8666-666666666666';
 b jsonb; fx jsonb; meta jsonb; orig jsonb; patch jsonb; req jsonb; req2 jsonb; r jsonb; r2 jsonb; saved jsonb; saved2 jsonb;
 e jsonb; seed uuid:=gen_random_uuid();
BEGIN
 fx:=mmh_b29_r23_qa.read_saved_fx(ARRAY['USD','MMK','THB']);
 IF fx#>'{rates,MMK}' IS DISTINCT FROM '4000'::jsonb OR fx#>>'{evidence,MMK,source}' IS DISTINCT FROM 'saved-manual' THEN RAISE EXCEPTION 'R18 manual precedence'; END IF;
 IF fx#>'{rates,THB}' IS DISTINCT FROM '35'::jsonb THEN RAISE EXCEPTION 'R18 legacy FX'; END IF;
 IF mmh_b29_r23_qa.read_saved_fx(ARRAY['JPY']) IS NOT NULL THEN RAISE EXCEPTION 'R18 missing rate closed'; END IF;
 IF has_table_privilege(current_user,'mmh_b29_r23_qa.write_permits','UPDATE') THEN RAISE EXCEPTION 'R18 no permit update privilege'; END IF;
 IF (SELECT count(*) FROM mmh_b29_r23_qa.exchange_rates)<>1 THEN RAISE EXCEPTION 'R18 owner FX RLS'; END IF;
 b:=jsonb_build_object('owner',o,'month','2099-12','token',seed,'categoryRevision',4,'accountingCurrency','THB');
 e:='[{"id":"dinner","amountMinor":8000000,"currency":"MMK"}]';
 orig:=mmh_b29_r23_qa.project_originals(b,'{"dinner":0,"snack":0}',NULL,e,ARRAY['USD','THB','MMK'],fx->'rates',tok);
 meta:=jsonb_build_object('version',1,'owner',o,'month','2099-12','currency','THB','parentToken',tok,'categoryRevision',4,'revision',1,'allocations','{"dinner":70000}'::jsonb);
 patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',700,'category_budgets','{"Dining":700}'::jsonb,'personal_category_budgets','{}'::jsonb,'budget_expected_token',NULL,'budget_write_token',tok,'m004_child_budget',meta,'budget_originals_b29',orig);
 req:=jsonb_build_object('version',2,'kind','independent-create','owner',o,'month','2099-12','currency','THB','operationId',op,'expected',jsonb_build_object('owner',o,'month','2099-12','currency','THB','categoryRevision',4,'rowAbsent',true),'edits',e,'patch',patch);
 r:=mmh_b29_r23_qa.commit_independent(req);
 IF r->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R18 first save'; END IF;
 saved:=mmh_b29_r23_qa.read_budget('2099-12-01')->'row';
 IF saved#>>'{budget_originals_b29,leaves,dinner,currency}' IS DISTINCT FROM 'MMK' THEN RAISE EXCEPTION 'R18 source readback'; END IF;
 IF mmh_b29_r23_qa.read_independent_receipt(op)->'currentMatches' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'R18 receipt readback'; END IF;
 IF mmh_b29_r23_qa.commit_independent(req) IS DISTINCT FROM r THEN RAISE EXCEPTION 'R18 duplicate receipt'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_b29_r23_qa.write_permits) THEN RAISE EXCEPTION 'R18 permit consumed'; END IF;
 b:=b||jsonb_build_object('token',tok);
 e:='[{"id":"snack","amountMinor":10000,"currency":"USD"}]';
 orig:=mmh_b29_r23_qa.project_originals(b,'{"dinner":70000,"snack":0}',saved->'budget_originals_b29',e,ARRAY['USD','THB','MMK'],fx->'rates',tok2);
 meta:=meta||jsonb_build_object('parentToken',tok2,'revision',2);
 patch:=patch||jsonb_build_object('personal_category_budgets','{"Snack":3500}'::jsonb,'budget_expected_token',tok,'budget_write_token',tok2,'m004_child_budget',meta,'budget_originals_b29',orig);
 req2:=req||jsonb_build_object('kind','independent-edit','operationId',op2,'expected',jsonb_build_object('owner',o,'month','2099-12','currency','THB','categoryRevision',4,'token',tok,'revision',1),'edits',e,'patch',patch);
 r2:=mmh_b29_r23_qa.commit_independent(req2);
 IF r2->>'status' IS DISTINCT FROM 'committed' OR r2->'snapshotCaptured' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'R18 edit snapshot'; END IF;
 saved2:=mmh_b29_r23_qa.read_budget('2099-12-01')->'row';
 IF saved2#>>'{budget_originals_b29,leaves,snack,currency}' IS DISTINCT FROM 'USD' OR saved2#>>'{budget_originals_b29,leaves,dinner,currency}' IS DISTINCT FROM 'MMK' THEN RAISE EXCEPTION 'R18 mixed originals'; END IF;
 IF mmh_b29_r23_qa.read_independent_receipt(op)->'currentMatches' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'R18 old receipt'; END IF;
 BEGIN
  UPDATE mmh_b29_r23_qa.budgets SET monthly_amount=999 WHERE user_id=o;
  RAISE EXCEPTION 'R18 unauthorized old writer update';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF mmh_b29_r23_qa.read_budget('2099-12-01')->'row' IS DISTINCT FROM saved2 THEN RAISE EXCEPTION 'R18 rejected write unchanged'; END IF;
 PERFORM set_config('mmh_b29_r23.owner',other_o::text,true);
 IF mmh_b29_r23_qa.read_independent_receipt(op2) IS NOT NULL OR mmh_b29_r23_qa.commit_independent(req2)->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'R18 cross owner'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_b29_r23_qa.originals) THEN RAISE EXCEPTION 'R18 originals RLS'; END IF;
 PERFORM set_config('mmh_b29_r23.owner',o::text,true);PERFORM set_config('mmh_b29_r23.session_ok','no',true);
 IF mmh_b29_r23_qa.read_budget('2099-12-01') IS NOT NULL OR mmh_b29_r23_qa.commit_independent(req2)->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'R18 simulated revoked session'; END IF;
END $test$;
-- Capture the pre-change quote as a transaction-local fixture value only.
SELECT set_config('mmh_b29_r23.session_ok','yes',true);
DO $quote_tests$
DECLARE o uuid:='11111111-1111-4111-8111-111111111111'; q jsonb;
BEGIN
 q:=mmh_b29_r23_qa.quote_saved_fx('2099-12-01','THB',ARRAY['USD','THB']);
 IF q->>'status' IS DISTINCT FROM 'ready' OR q->>'owner' IS DISTINCT FROM o::text OR q->>'month' IS DISTINCT FROM '2099-12' OR q->>'currency' IS DISTINCT FROM 'THB' OR q#>'{rates,THB}' IS DISTINCT FROM '35'::jsonb THEN RAISE EXCEPTION 'R23 quote binding'; END IF;
 IF mmh_b29_r23_qa.quote_saved_fx('2099-12-02','THB',ARRAY['USD','THB']) IS NOT NULL THEN RAISE EXCEPTION 'R23 invalid month day'; END IF;
 IF mmh_b29_r23_qa.quote_saved_fx('2099-12-01','USD',ARRAY['USD','THB']) IS NOT NULL THEN RAISE EXCEPTION 'R23 saved currency mismatch'; END IF;
 IF mmh_b29_r23_qa.quote_saved_fx('2099-12-01','THB',ARRAY['THB']) IS NOT NULL THEN RAISE EXCEPTION 'R23 missing USD identity'; END IF;
 IF mmh_b29_r23_qa.quote_saved_fx('2099-12-01','THB',ARRAY['USD','JPY']) IS NOT NULL THEN RAISE EXCEPTION 'R23 absent saved rate'; END IF;
 IF has_column_privilege(current_user,'mmh_b29_r23_qa.exchange_rates','usd_thb','UPDATE') THEN RAISE EXCEPTION 'R23 FX write denied'; END IF;
 PERFORM set_config('mmh_b29_r23.quote',q::text,true);
 PERFORM set_config('mmh_b29_r23.session_ok','no',true);
 IF mmh_b29_r23_qa.quote_saved_fx('2099-12-01','THB',ARRAY['USD','THB']) IS NOT NULL THEN RAISE EXCEPTION 'R23 inactive session quote'; END IF;
END $quote_tests$;
RESET ROLE;
-- Only the isolated synthetic rate is changed, between quote and commit.
UPDATE mmh_b29_r23_qa.exchange_rates SET usd_thb=40 WHERE user_id='11111111-1111-4111-8111-111111111111';
SET LOCAL ROLE mmh_b29_r23_writer;
SELECT set_config('mmh_b29_r23.session_ok','yes',true);
DO $changed_rate$
DECLARE o uuid:='11111111-1111-4111-8111-111111111111';
 tok uuid:='77777777-7777-4777-8777-777777777777'; op uuid:='88888888-8888-4888-8888-888888888888';
 old_row jsonb; q jsonb; b jsonb; e jsonb; a jsonb; meta jsonb; patch jsonb; req jsonb; r jsonb;
BEGIN
 old_row:=mmh_b29_r23_qa.read_budget('2099-12-01')->'row';
 q:=current_setting('mmh_b29_r23.quote')::jsonb;
 b:=jsonb_build_object('owner',o,'month','2099-12','token',old_row->>'budget_write_token','categoryRevision',4,'accountingCurrency','THB');
 e:='[{"id":"snack","amountMinor":20000,"currency":"USD"}]';
 a:=mmh_b29_r23_qa.project_originals(b,old_row#>'{budget_originals_b29,accountingMinorByLeaf}',old_row->'budget_originals_b29',e,ARRAY['USD','THB','MMK'],q->'rates',tok);
 meta:=(old_row->'m004_child_budget')||jsonb_build_object('parentToken',tok,'revision',3);
 patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',700,'category_budgets','{"Dining":700}'::jsonb,'personal_category_budgets','{"Snack":7000}'::jsonb,'budget_expected_token',old_row->>'budget_write_token','budget_write_token',tok,'m004_child_budget',meta,'budget_originals_b29',a);
 req:=jsonb_build_object('version',2,'kind','independent-edit','owner',o,'month','2099-12','currency','THB','operationId',op,'expected',jsonb_build_object('owner',o,'month','2099-12','currency','THB','categoryRevision',4,'token',old_row->>'budget_write_token','revision',2),'edits',e,'patch',patch);
 IF mmh_b29_r23_qa.commit_independent(req)->>'status' IS DISTINCT FROM 'review-required' THEN RAISE EXCEPTION 'R23 stale quote rejected'; END IF;
 IF mmh_b29_r23_qa.read_budget('2099-12-01')->'row' IS DISTINCT FROM old_row OR mmh_b29_r23_qa.read_independent_receipt(op) IS NOT NULL OR EXISTS(SELECT 1 FROM mmh_b29_r23_qa.write_permits) THEN RAISE EXCEPTION 'R23 stale quote no mutation'; END IF;
 q:=mmh_b29_r23_qa.quote_saved_fx('2099-12-01','THB',ARRAY['USD','THB']);
 IF q#>'{rates,THB}' IS DISTINCT FROM '40'::jsonb THEN RAISE EXCEPTION 'R23 fresh quote'; END IF;
 a:=mmh_b29_r23_qa.project_originals(b,old_row#>'{budget_originals_b29,accountingMinorByLeaf}',old_row->'budget_originals_b29',e,ARRAY['USD','THB','MMK'],q->'rates',tok);
 patch:=patch||jsonb_build_object('personal_category_budgets','{"Snack":8000}'::jsonb,'budget_originals_b29',a);
 req:=req||jsonb_build_object('patch',patch);
 r:=mmh_b29_r23_qa.commit_independent(req);
 IF r->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R23 fresh quote commit'; END IF;
 IF mmh_b29_r23_qa.read_independent_receipt(op)->'currentMatches' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'R23 fresh quote receipt'; END IF;
 IF mmh_b29_r23_qa.read_budget('2099-12-01')#>'{row,budget_originals_b29,accountingMinorByLeaf,dinner}' IS DISTINCT FROM '70000'::jsonb THEN RAISE EXCEPTION 'R23 unchanged leaf accounting'; END IF;
END $changed_rate$;
RESET ROLE;
DELETE FROM mmh_b29_r23_qa.users WHERE id='11111111-1111-4111-8111-111111111111';
DO $cascade$
BEGIN
 IF EXISTS(SELECT 1 FROM mmh_b29_r23_qa.budgets WHERE user_id='11111111-1111-4111-8111-111111111111')
 OR EXISTS(SELECT 1 FROM mmh_b29_r23_qa.originals WHERE owner_id='11111111-1111-4111-8111-111111111111')
 OR EXISTS(SELECT 1 FROM mmh_b29_r23_qa.operation_receipts WHERE owner_id='11111111-1111-4111-8111-111111111111')
 OR EXISTS(SELECT 1 FROM mmh_b29_r23_qa.write_permits WHERE owner_id='11111111-1111-4111-8111-111111111111')
 THEN RAISE EXCEPTION 'R23 simulated account cascade'; END IF;
 IF NOT EXISTS(SELECT 1 FROM mmh_b29_r23_qa.users WHERE id='99999999-9999-4999-8999-999999999999') THEN RAISE EXCEPTION 'R23 other fixture owner preserved'; END IF;
END $cascade$;
DO $acl$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_b29_r23_writer' AND (rolcanlogin OR rolbypassrls OR rolsuper)) THEN RAISE EXCEPTION 'R18 role flags'; END IF;
 IF has_schema_privilege('authenticated','mmh_b29_r23_qa','USAGE') OR has_function_privilege('anon','mmh_b29_r23_qa.commit_independent(jsonb)','EXECUTE') THEN RAISE EXCEPTION 'R18 closed fixture boundary'; END IF;
END $acl$;
SELECT jsonb_build_object('status','passed','suite','B29 R23','assertions',56) AS r23_result;
ROLLBACK;
 OR p_codes IS NULL
 OR cardinality(p_codes) NOT BETWEEN 1 AND 53 OR array_position(p_codes,NULL) IS NOT NULL
 OR NOT('USD'=ANY(p_codes)) THEN RETURN NULL; END IF;
 o:=mmh_b29_r23_qa.session_owner();IF o IS NULL THEN RETURN NULL; END IF;
 SELECT b.currency INTO cur FROM mmh_b29_r23_qa.budgets b WHERE b.user_id=o AND b.budget_month=p_month;
 IF FOUND AND cur IS DISTINCT FROM p_currency THEN RETURN NULL; END IF;
 fx:=mmh_b29_r23_qa.read_saved_fx(p_codes);
 IF fx IS NULL OR mmh_b29_r23_qa.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('status','ready','owner',o,'month',to_char(p_month,'YYYY-MM'),'currency',p_currency,
 'rates',fx->'rates','evidence',fx->'evidence');
END $quote$;
REVOKE ALL ON FUNCTION mmh_b29_r23_qa.quote_saved_fx(date,text,text[]) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION mmh_b29_r23_qa.quote_saved_fx(date,text,text[]) TO mmh_b29_r23_writer;
-- Synthetic data only; no real auth.users or member records.
INSERT INTO mmh_b29_r23_qa.users VALUES('11111111-1111-4111-8111-111111111111'),('99999999-9999-4999-8999-999999999999');
INSERT INTO mmh_b29_r23_qa.personal_configuration SELECT id,'{"txHierarchyV11":{"tree":[{"id":"dining","parent":null,"group":"Expense","name":"Dining","archived":false},{"id":"dinner","parent":"dining","group":"Expense","name":"Dinner","archived":false},{"id":"snack","parent":null,"group":"Personal","name":"Snack","archived":false}]}}','{"revision":4}' FROM mmh_b29_r23_qa.users;
INSERT INTO mmh_b29_r23_qa.exchange_rates SELECT id,35,3500,7,transaction_timestamp() FROM mmh_b29_r23_qa.users;
INSERT INTO mmh_b29_r23_qa.manual_fx_pairs VALUES('11111111-1111-4111-8111-111111111111','MMK','USD',0.00025,'manual',1,transaction_timestamp());
-- Private functions invoked as a real constrained NOLOGIN role in this transaction.
SET LOCAL ROLE mmh_b29_r23_writer;
SELECT set_config('mmh_b29_r23.owner','11111111-1111-4111-8111-111111111111',true),set_config('mmh_b29_r23.session_ok','yes',true);
DO $test$
DECLARE o uuid:='11111111-1111-4111-8111-111111111111'; other_o uuid:='99999999-9999-4999-8999-999999999999';
 tok uuid:='33333333-3333-4333-8333-333333333333'; op uuid:='44444444-4444-4444-8444-444444444444';
 tok2 uuid:='55555555-5555-4555-8555-555555555555'; op2 uuid:='66666666-6666-4666-8666-666666666666';
 b jsonb; fx jsonb; meta jsonb; orig jsonb; patch jsonb; req jsonb; req2 jsonb; r jsonb; r2 jsonb; saved jsonb; saved2 jsonb;
 e jsonb; seed uuid:=gen_random_uuid();
BEGIN
 fx:=mmh_b29_r23_qa.read_saved_fx(ARRAY['USD','MMK','THB']);
 IF fx#>'{rates,MMK}' IS DISTINCT FROM '4000'::jsonb OR fx#>>'{evidence,MMK,source}' IS DISTINCT FROM 'saved-manual' THEN RAISE EXCEPTION 'R18 manual precedence'; END IF;
 IF fx#>'{rates,THB}' IS DISTINCT FROM '35'::jsonb THEN RAISE EXCEPTION 'R18 legacy FX'; END IF;
 IF mmh_b29_r23_qa.read_saved_fx(ARRAY['JPY']) IS NOT NULL THEN RAISE EXCEPTION 'R18 missing rate closed'; END IF;
 IF has_table_privilege(current_user,'mmh_b29_r23_qa.write_permits','UPDATE') THEN RAISE EXCEPTION 'R18 no permit update privilege'; END IF;
 IF (SELECT count(*) FROM mmh_b29_r23_qa.exchange_rates)<>1 THEN RAISE EXCEPTION 'R18 owner FX RLS'; END IF;
 b:=jsonb_build_object('owner',o,'month','2099-12','token',seed,'categoryRevision',4,'accountingCurrency','THB');
 e:='[{"id":"dinner","amountMinor":8000000,"currency":"MMK"}]';
 orig:=mmh_b29_r23_qa.project_originals(b,'{"dinner":0,"snack":0}',NULL,e,ARRAY['USD','THB','MMK'],fx->'rates',tok);
 meta:=jsonb_build_object('version',1,'owner',o,'month','2099-12','currency','THB','parentToken',tok,'categoryRevision',4,'revision',1,'allocations','{"dinner":70000}'::jsonb);
 patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',700,'category_budgets','{"Dining":700}'::jsonb,'personal_category_budgets','{}'::jsonb,'budget_expected_token',NULL,'budget_write_token',tok,'m004_child_budget',meta,'budget_originals_b29',orig);
 req:=jsonb_build_object('version',2,'kind','independent-create','owner',o,'month','2099-12','currency','THB','operationId',op,'expected',jsonb_build_object('owner',o,'month','2099-12','currency','THB','categoryRevision',4,'rowAbsent',true),'edits',e,'patch',patch);
 r:=mmh_b29_r23_qa.commit_independent(req);
 IF r->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R18 first save'; END IF;
 saved:=mmh_b29_r23_qa.read_budget('2099-12-01')->'row';
 IF saved#>>'{budget_originals_b29,leaves,dinner,currency}' IS DISTINCT FROM 'MMK' THEN RAISE EXCEPTION 'R18 source readback'; END IF;
 IF mmh_b29_r23_qa.read_independent_receipt(op)->'currentMatches' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'R18 receipt readback'; END IF;
 IF mmh_b29_r23_qa.commit_independent(req) IS DISTINCT FROM r THEN RAISE EXCEPTION 'R18 duplicate receipt'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_b29_r23_qa.write_permits) THEN RAISE EXCEPTION 'R18 permit consumed'; END IF;
 b:=b||jsonb_build_object('token',tok);
 e:='[{"id":"snack","amountMinor":10000,"currency":"USD"}]';
 orig:=mmh_b29_r23_qa.project_originals(b,'{"dinner":70000,"snack":0}',saved->'budget_originals_b29',e,ARRAY['USD','THB','MMK'],fx->'rates',tok2);
 meta:=meta||jsonb_build_object('parentToken',tok2,'revision',2);
 patch:=patch||jsonb_build_object('personal_category_budgets','{"Snack":3500}'::jsonb,'budget_expected_token',tok,'budget_write_token',tok2,'m004_child_budget',meta,'budget_originals_b29',orig);
 req2:=req||jsonb_build_object('kind','independent-edit','operationId',op2,'expected',jsonb_build_object('owner',o,'month','2099-12','currency','THB','categoryRevision',4,'token',tok,'revision',1),'edits',e,'patch',patch);
 r2:=mmh_b29_r23_qa.commit_independent(req2);
 IF r2->>'status' IS DISTINCT FROM 'committed' OR r2->'snapshotCaptured' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'R18 edit snapshot'; END IF;
 saved2:=mmh_b29_r23_qa.read_budget('2099-12-01')->'row';
 IF saved2#>>'{budget_originals_b29,leaves,snack,currency}' IS DISTINCT FROM 'USD' OR saved2#>>'{budget_originals_b29,leaves,dinner,currency}' IS DISTINCT FROM 'MMK' THEN RAISE EXCEPTION 'R18 mixed originals'; END IF;
 IF mmh_b29_r23_qa.read_independent_receipt(op)->'currentMatches' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'R18 old receipt'; END IF;
 BEGIN
  UPDATE mmh_b29_r23_qa.budgets SET monthly_amount=999 WHERE user_id=o;
  RAISE EXCEPTION 'R18 unauthorized old writer update';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF mmh_b29_r23_qa.read_budget('2099-12-01')->'row' IS DISTINCT FROM saved2 THEN RAISE EXCEPTION 'R18 rejected write unchanged'; END IF;
 PERFORM set_config('mmh_b29_r23.owner',other_o::text,true);
 IF mmh_b29_r23_qa.read_independent_receipt(op2) IS NOT NULL OR mmh_b29_r23_qa.commit_independent(req2)->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'R18 cross owner'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_b29_r23_qa.originals) THEN RAISE EXCEPTION 'R18 originals RLS'; END IF;
 PERFORM set_config('mmh_b29_r23.owner',o::text,true);PERFORM set_config('mmh_b29_r23.session_ok','no',true);
 IF mmh_b29_r23_qa.read_budget('2099-12-01') IS NOT NULL OR mmh_b29_r23_qa.commit_independent(req2)->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'R18 simulated revoked session'; END IF;
END $test$;
RESET ROLE;
DO $acl$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_b29_r23_writer' AND (rolcanlogin OR rolbypassrls OR rolsuper)) THEN RAISE EXCEPTION 'R18 role flags'; END IF;
 IF has_schema_privilege('authenticated','mmh_b29_r23_qa','USAGE') OR has_function_privilege('anon','mmh_b29_r23_qa.commit_independent(jsonb)','EXECUTE') THEN RAISE EXCEPTION 'R18 closed fixture boundary'; END IF;
END $acl$;
ROLLBACK;
