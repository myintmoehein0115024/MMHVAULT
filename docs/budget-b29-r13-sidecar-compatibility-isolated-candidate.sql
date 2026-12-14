-- B29 R13: sidecar compatibility and atomic write gate fixture. NOT A MIGRATION.
-- All writes are pg_temp only; no real member data, role changes or exposed RPC.
-- Preserves B28 budget row shape. Actual integration must restrict the permit and sidecar
-- to the verified writer and revalidate existing session/MFA/lock order and FX provenance.
BEGIN;
SET LOCAL statement_timeout='20s';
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


CREATE TEMP TABLE b29_context_fixture(
 owner_id uuid NOT NULL, month_key text NOT NULL, accounting_currency text NOT NULL,
 category_revision bigint NOT NULL, seed_token uuid NOT NULL, tree jsonb NOT NULL,
 codes text[] NOT NULL, rates jsonb NOT NULL, PRIMARY KEY(owner_id,month_key)
) ON COMMIT DROP;
CREATE TEMP TABLE b29_budget_fixture(
 owner_id uuid NOT NULL, month_key text NOT NULL, token uuid NOT NULL, payload jsonb NOT NULL,
 PRIMARY KEY(owner_id,month_key), UNIQUE(owner_id,token),
 CHECK(NOT(payload ? 'budget_originals_b29')),
 CHECK(payload->>'user_id'=owner_id::text AND payload->>'budget_month'=month_key||'-01'
 AND payload->>'budget_write_token'=token::text AND payload->'budget_expected_token'='null'::jsonb)
) ON COMMIT DROP;
CREATE TEMP TABLE b29_originals_fixture(
 owner_id uuid NOT NULL, month_key text NOT NULL, token uuid NOT NULL, payload jsonb NOT NULL,
 PRIMARY KEY(owner_id,month_key),
 FOREIGN KEY(owner_id,month_key) REFERENCES pg_temp.b29_budget_fixture(owner_id,month_key) ON DELETE CASCADE,
 CHECK((jsonb_typeof(payload)='object' AND payload#>>'{binding,owner}'=owner_id::text
   AND payload#>>'{binding,month}'=month_key AND payload#>>'{binding,token}'=token::text) IS TRUE)
) ON COMMIT DROP;
-- Simulates the private permit table. The caller cannot supply or write a permit
-- in the real RPC; it must be generated only from a server-validated patch.
CREATE TEMP TABLE b29_permit_fixture(
 owner_id uuid NOT NULL,month_key text NOT NULL, old_payload jsonb, new_payload jsonb NOT NULL,
 next_token uuid NOT NULL, PRIMARY KEY(owner_id,month_key)
) ON COMMIT DROP;
CREATE FUNCTION pg_temp.b29_guard_fixture() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $gate$
DECLARE permit pg_temp.b29_permit_fixture%ROWTYPE; prior jsonb; protected_row boolean;
BEGIN
 IF TG_OP='DELETE' THEN
  IF EXISTS(SELECT 1 FROM pg_temp.b29_originals_fixture x WHERE x.owner_id=OLD.owner_id AND x.month_key=OLD.month_key)
    THEN RAISE EXCEPTION 'fixture protected delete' USING ERRCODE='42501'; END IF;
  RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF (OLD.owner_id,OLD.month_key) IS DISTINCT FROM (NEW.owner_id,NEW.month_key)
    THEN RAISE EXCEPTION 'fixture identity change' USING ERRCODE='42501'; END IF;
  prior:=OLD.payload;
 END IF;
 protected_row:=EXISTS(SELECT 1 FROM pg_temp.b29_originals_fixture x WHERE x.owner_id=NEW.owner_id AND x.month_key=NEW.month_key);
 SELECT * INTO permit FROM pg_temp.b29_permit_fixture p WHERE p.owner_id=NEW.owner_id AND p.month_key=NEW.month_key FOR UPDATE;
 IF FOUND THEN
  IF permit.old_payload IS DISTINCT FROM prior OR permit.new_payload IS DISTINCT FROM NEW.payload
    OR permit.next_token IS DISTINCT FROM NEW.token THEN RAISE EXCEPTION 'fixture permit mismatch' USING ERRCODE='42501'; END IF;
  DELETE FROM pg_temp.b29_permit_fixture p WHERE p.owner_id=NEW.owner_id AND p.month_key=NEW.month_key;
 ELSIF protected_row THEN RAISE EXCEPTION 'fixture legacy overwrite blocked' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $gate$;
CREATE TRIGGER b29_guard_fixture BEFORE INSERT OR UPDATE OR DELETE ON pg_temp.b29_budget_fixture
FOR EACH ROW EXECUTE FUNCTION pg_temp.b29_guard_fixture();
CREATE TEMP TABLE b29_snapshot_fixture(
 owner_id uuid NOT NULL, operation_id uuid NOT NULL, snapshot_id uuid NOT NULL UNIQUE,
 prior_token uuid NOT NULL, payload jsonb NOT NULL, PRIMARY KEY(owner_id,operation_id)
) ON COMMIT DROP;
CREATE TEMP TABLE b29_receipt_fixture(
 owner_id uuid NOT NULL, operation_id uuid NOT NULL, month_key text NOT NULL,
 next_token uuid NOT NULL, request_json jsonb NOT NULL, result_row jsonb NOT NULL,
 receipt_json jsonb NOT NULL, PRIMARY KEY(owner_id,operation_id), UNIQUE(owner_id,next_token)
) ON COMMIT DROP;

CREATE FUNCTION pg_temp.b29_commit_fixture(simulated_owner uuid, req jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $commit$
DECLARE
 c pg_temp.b29_context_fixture%ROWTYPE; old_b pg_temp.b29_budget_fixture%ROWTYPE;
 prev pg_temp.b29_receipt_fixture%ROWTYPE; orig pg_temp.b29_originals_fixture%ROWTYPE; raw_new jsonb;
 m text; op uuid; tok uuid; prior uuid; binding jsonb; p jsonb; new_row jsonb;
 old_row jsonb; kind text; found_old boolean; snap uuid; receipt jsonb; affected integer;
BEGIN
 IF simulated_owner IS NULL OR (jsonb_typeof(req)='object' AND req->'version'='2'::jsonb
 AND req->>'owner'=simulated_owner::text AND req->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$'
 AND req->>'kind' IN ('independent-create','independent-edit')
 AND octet_length(req::text)<=1200000) IS DISTINCT FROM true THEN
  RETURN jsonb_build_object('status','denied'); END IF;
 m:=req->>'month'; op:=(req->>'operationId')::uuid; kind:=req->>'kind';
 IF op IS NULL OR op='00000000-0000-0000-0000-000000000000'::uuid THEN RETURN jsonb_build_object('status','denied'); END IF;
 -- Fixture context serializes same owner/month operations. For production use
 -- the existing verified lock order plus a safe first-insert serialization mechanism.
 SELECT * INTO c FROM pg_temp.b29_context_fixture x WHERE x.owner_id=simulated_owner AND x.month_key=m FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT * INTO prev FROM pg_temp.b29_receipt_fixture x WHERE x.owner_id=simulated_owner AND x.operation_id=op;
 IF FOUND THEN
  IF prev.request_json IS DISTINCT FROM req THEN RETURN jsonb_build_object('status','conflict'); END IF;
  RETURN prev.receipt_json;
 END IF;
 SELECT * INTO old_b FROM pg_temp.b29_budget_fixture x WHERE x.owner_id=simulated_owner AND x.month_key=m FOR UPDATE;
 found_old:=FOUND;
 IF (kind='independent-create')=found_old THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF found_old THEN
  SELECT * INTO orig FROM pg_temp.b29_originals_fixture x WHERE x.owner_id=simulated_owner AND x.month_key=m FOR UPDATE;
  IF FOUND AND orig.token IS DISTINCT FROM old_b.token THEN RETURN jsonb_build_object('status','conflict'); END IF;
  old_row:=old_b.payload||jsonb_build_object('budget_originals_b29',orig.payload);prior:=old_b.token;
 ELSE old_row:=NULL;prior:=c.seed_token; END IF;
 binding:=jsonb_build_object('owner',simulated_owner,'month',m,'token',prior,'categoryRevision',c.category_revision,'accountingCurrency',c.accounting_currency);
 p:=pg_temp.b29_build_patch(binding,c.tree,old_row,req,c.codes,c.rates);
 IF p IS NULL THEN RETURN jsonb_build_object('status','denied'); END IF;
 tok:=(p->>'budget_write_token')::uuid;
 new_row:=jsonb_build_object('user_id',simulated_owner,'budget_month',m||'-01','currency',c.accounting_currency)||p||jsonb_build_object('budget_expected_token',NULL);
 raw_new:=new_row-'budget_originals_b29';
 INSERT INTO pg_temp.b29_permit_fixture VALUES(simulated_owner,m,CASE WHEN found_old THEN old_b.payload ELSE NULL END,raw_new,tok);
 IF found_old THEN
  snap:=gen_random_uuid();
  INSERT INTO pg_temp.b29_snapshot_fixture(owner_id,operation_id,snapshot_id,prior_token,payload)
  VALUES(simulated_owner,op,snap,prior,old_row);
  UPDATE pg_temp.b29_budget_fixture x SET token=tok,payload=raw_new
   WHERE x.owner_id=simulated_owner AND x.month_key=m AND x.token=prior;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'fixture write conflict' USING ERRCODE='40001'; END IF;
 ELSE
  INSERT INTO pg_temp.b29_budget_fixture(owner_id,month_key,token,payload) VALUES(simulated_owner,m,tok,raw_new);
 END IF;
 INSERT INTO pg_temp.b29_originals_fixture(owner_id,month_key,token,payload)
 VALUES(simulated_owner,m,tok,new_row->'budget_originals_b29')
 ON CONFLICT(owner_id,month_key) DO UPDATE SET token=excluded.token,payload=excluded.payload;
 IF NOT EXISTS(SELECT 1 FROM pg_temp.b29_budget_fixture x JOIN pg_temp.b29_originals_fixture a USING(owner_id,month_key)
 WHERE x.owner_id=simulated_owner AND x.month_key=m AND x.token=tok AND a.token=tok
 AND x.payload||jsonb_build_object('budget_originals_b29',a.payload)=new_row)
 OR EXISTS(SELECT 1 FROM pg_temp.b29_permit_fixture WHERE owner_id=simulated_owner AND month_key=m)
 THEN RAISE EXCEPTION 'fixture readback mismatch' USING ERRCODE='23514'; END IF;
 receipt:=jsonb_build_object('status','committed','owner',simulated_owner,'month',m,'currency',c.accounting_currency,
 'operationId',op,'kind',kind,'nextToken',tok,'categoryRevision',c.category_revision,'receiptId',gen_random_uuid(),
 'snapshotId',snap,'snapshotCaptured',snap IS NOT NULL);
 INSERT INTO pg_temp.b29_receipt_fixture(owner_id,operation_id,month_key,next_token,request_json,result_row,receipt_json)
 VALUES(simulated_owner,op,m,tok,req,new_row,receipt);
 RETURN receipt;
EXCEPTION WHEN unique_violation OR serialization_failure OR deadlock_detected THEN
 -- PL/pgSQL exception subtransaction rolls back snapshot, budget, and receipt together.
 RETURN jsonb_build_object('status','conflict');
WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN jsonb_build_object('status','denied');
END $commit$;

CREATE FUNCTION pg_temp.b29_read_fixture(simulated_owner uuid, operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $read$
DECLARE r pg_temp.b29_receipt_fixture%ROWTYPE; b pg_temp.b29_budget_fixture%ROWTYPE; a pg_temp.b29_originals_fixture%ROWTYPE; merged jsonb;
BEGIN
 IF simulated_owner IS NULL OR operation IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO r FROM pg_temp.b29_receipt_fixture x WHERE x.owner_id=simulated_owner AND x.operation_id=operation;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO b FROM pg_temp.b29_budget_fixture x WHERE x.owner_id=simulated_owner AND x.month_key=r.month_key;
 IF NOT FOUND THEN RETURN jsonb_build_object('receipt',r.receipt_json,'row',NULL,'currentMatches',false); END IF;
 SELECT * INTO a FROM pg_temp.b29_originals_fixture x WHERE x.owner_id=simulated_owner AND x.month_key=r.month_key;
 IF NOT FOUND OR a.token IS DISTINCT FROM b.token THEN RETURN jsonb_build_object('receipt',r.receipt_json,'row',NULL,'currentMatches',false); END IF;
 merged:=b.payload||jsonb_build_object('budget_originals_b29',a.payload);
 RETURN jsonb_build_object('receipt',r.receipt_json,'row',merged,'currentMatches',merged=r.result_row);
END $read$;

DO $tests$
DECLARE
 o uuid:='11111111-1111-4111-8111-111111111111'; other_o uuid:='99999999-9999-4999-8999-999999999999';
 seed uuid:='22222222-2222-4222-8222-222222222222'; tok uuid:='33333333-3333-4333-8333-333333333333';
 op uuid:='44444444-4444-4444-8444-444444444444'; tok2 uuid:='55555555-5555-4555-8555-555555555555';
 op2 uuid:='66666666-6666-4666-8666-666666666666'; tok3 uuid:='77777777-7777-4777-8777-777777777777';
 op3 uuid:='88888888-8888-4888-8888-888888888888'; collision_op uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 tree jsonb:='[{"id":"dining","parent":null,"group":"Expense","name":"Dining","archived":false},{"id":"dinner","parent":"dining","group":"Expense","name":"Dinner","archived":false},{"id":"snack","parent":null,"group":"Personal","name":"Snack","archived":false}]';
 codes text[]:=ARRAY['THB','MMK','USD']; fx jsonb:='{"THB":35,"MMK":3500}';
 b jsonb; prior jsonb; patch jsonb; req jsonb; req2 jsonb; req3 jsonb; meta jsonb; originals jsonb;
 e jsonb; r jsonb; r2 jsonb; rb jsonb; saved jsonb; saved2 jsonb;
BEGIN
 INSERT INTO pg_temp.b29_context_fixture VALUES(o,'2099-12','THB',4,seed,tree,codes,fx),(other_o,'2099-12','THB',4,seed,tree,codes,fx);
 b:=jsonb_build_object('owner',o,'month','2099-12','token',seed,'categoryRevision',4,'accountingCurrency','THB');
 e:='[{"id":"dinner","amountMinor":5000000,"currency":"MMK"}]';
 originals:=pg_temp.b29_project_originals(b,'{"dinner":0,"snack":0}',NULL,e,codes,fx,tok);
 meta:=jsonb_build_object('version',1,'owner',o,'month','2099-12','currency','THB','parentToken',tok,'categoryRevision',4,'revision',1,'allocations','{"dinner":50000}'::jsonb);
 patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',500,'category_budgets','{"Dining":500}'::jsonb,'personal_category_budgets','{}'::jsonb,'budget_expected_token',NULL,'budget_write_token',tok,'m004_child_budget',meta,'budget_originals_b29',originals);
 req:=jsonb_build_object('version',2,'kind','independent-create','owner',o,'month','2099-12','currency','THB','operationId',op,'expected',jsonb_build_object('owner',o,'month','2099-12','currency','THB','categoryRevision',4,'rowAbsent',true),'edits',e,'patch',patch);
 r:=pg_temp.b29_commit_fixture(o,req);
 IF r->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R9 first save'; END IF;
 IF r->'snapshotId' IS DISTINCT FROM 'null'::jsonb OR r->'snapshotCaptured' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'R9 create receipt'; END IF;
 rb:=pg_temp.b29_read_fixture(o,op);saved:=rb->'row';
 IF rb->'currentMatches' IS DISTINCT FROM 'true'::jsonb OR saved#>>'{budget_originals_b29,leaves,dinner,currency}' IS DISTINCT FROM 'MMK' THEN RAISE EXCEPTION 'R9 original readback'; END IF;
 IF pg_temp.b29_commit_fixture(o,req) IS DISTINCT FROM r OR (SELECT count(*) FROM pg_temp.b29_receipt_fixture)<>1 THEN RAISE EXCEPTION 'R9 replay idempotency'; END IF;
 IF pg_temp.b29_commit_fixture(o,jsonb_set(req,'{patch,monthly_amount}','501'))->>'status' IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'R9 replay altered'; END IF;
 IF pg_temp.b29_commit_fixture(other_o,req)->>'status' IS DISTINCT FROM 'denied' OR pg_temp.b29_read_fixture(other_o,op) IS NOT NULL THEN RAISE EXCEPTION 'R9 owner isolation'; END IF;
 IF pg_temp.b29_commit_fixture(o,jsonb_set(req,'{operationId}',to_jsonb(op2)))->>'status' IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'R9 duplicate month'; END IF;
 b:=b||jsonb_build_object('token',tok);
 e:='[{"id":"snack","amountMinor":10000,"currency":"USD"}]';
 originals:=pg_temp.b29_project_originals(b,'{"dinner":50000,"snack":0}',saved->'budget_originals_b29',e,codes,fx,tok2);
 meta:=meta||jsonb_build_object('parentToken',tok2,'revision',2);
 patch:=patch||jsonb_build_object('personal_category_budgets','{"Snack":3500}'::jsonb,'budget_expected_token',tok,'budget_write_token',tok2,'m004_child_budget',meta,'budget_originals_b29',originals);
 req2:=req||jsonb_build_object('kind','independent-edit','operationId',op2,'expected',jsonb_build_object('owner',o,'month','2099-12','currency','THB','categoryRevision',4,'token',tok,'revision',1),'edits',e,'patch',patch);
 r2:=pg_temp.b29_commit_fixture(o,req2);rb:=pg_temp.b29_read_fixture(o,op2);saved2:=rb->'row';
 IF r2->>'status' IS DISTINCT FROM 'committed' OR rb->'currentMatches' IS DISTINCT FROM 'true'::jsonb OR saved2#>>'{budget_originals_b29,leaves,snack,currency}' IS DISTINCT FROM 'USD' THEN RAISE EXCEPTION 'R9 atomic edit'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_temp.b29_snapshot_fixture s WHERE s.owner_id=o AND s.operation_id=op2 AND s.payload=saved AND s.snapshot_id::text=r2->>'snapshotId') THEN RAISE EXCEPTION 'R9 snapshot exact'; END IF;
 IF pg_temp.b29_read_fixture(o,op)->'currentMatches' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'R9 old receipt not current'; END IF;
 IF pg_temp.b29_commit_fixture(o,jsonb_set(req2,'{operationId}',to_jsonb(op3)))->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'R9 stale edit'; END IF;
 IF pg_temp.b29_legacy_allowed(saved2,saved2-'budget_originals_b29') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R9 legacy block'; END IF;
 -- Seed an independent synthetic receipt with the next token to force a late
 -- uniqueness failure AFTER snapshot insertion and budget update.
 INSERT INTO pg_temp.b29_receipt_fixture VALUES(o,collision_op,'2099-11',tok3,'{}','{}','{}');
 b:=b||jsonb_build_object('token',tok2);
 e:='[{"id":"snack","amountMinor":20000,"currency":"USD"}]';
 originals:=pg_temp.b29_project_originals(b,'{"dinner":50000,"snack":350000}',saved2->'budget_originals_b29',e,codes,fx,tok3);
 meta:=meta||jsonb_build_object('parentToken',tok3,'revision',3);
 patch:=patch||jsonb_build_object('personal_category_budgets','{"Snack":7000}'::jsonb,'budget_expected_token',tok2,'budget_write_token',tok3,'m004_child_budget',meta,'budget_originals_b29',originals);
 req3:=req2||jsonb_build_object('operationId',op3,'expected',jsonb_build_object('owner',o,'month','2099-12','currency','THB','categoryRevision',4,'token',tok2,'revision',2),'edits',e,'patch',patch);
 IF pg_temp.b29_build_patch(b,tree,saved2,req3,codes,fx) IS DISTINCT FROM patch THEN RAISE EXCEPTION 'R9 failure fixture valid'; END IF;
 IF pg_temp.b29_commit_fixture(o,req3)->>'status' IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'R9 late receipt conflict'; END IF;
 IF EXISTS(SELECT 1 FROM pg_temp.b29_snapshot_fixture WHERE owner_id=o AND operation_id=op3) OR EXISTS(SELECT 1 FROM pg_temp.b29_receipt_fixture WHERE owner_id=o AND operation_id=op3) THEN RAISE EXCEPTION 'R9 no partial snapshot or receipt'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_temp.b29_budget_fixture WHERE owner_id=o AND token=tok2 AND payload=saved2-'budget_originals_b29') OR pg_temp.b29_read_fixture(o,op2)->'currentMatches' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'R9 budget rollback'; END IF;
 -- Additional sidecar assertions, beyond the R10 atomic fixture regression.
 IF EXISTS(SELECT 1 FROM pg_temp.b29_budget_fixture WHERE payload ? 'budget_originals_b29') THEN RAISE EXCEPTION 'R13 unchanged legacy row shape'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_temp.b29_originals_fixture WHERE owner_id=o AND month_key='2099-12' AND token=tok2 AND payload=saved2->'budget_originals_b29') THEN RAISE EXCEPTION 'R13 sidecar rollback exact'; END IF;
 IF EXISTS(SELECT 1 FROM pg_temp.b29_permit_fixture) THEN RAISE EXCEPTION 'R13 one-time permits consumed'; END IF;
 BEGIN
  UPDATE pg_temp.b29_budget_fixture SET payload=payload WHERE owner_id=o;
  RAISE EXCEPTION 'R13 legacy overwrite not blocked';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
  DELETE FROM pg_temp.b29_budget_fixture WHERE owner_id=o;
  RAISE EXCEPTION 'R13 legacy delete not blocked';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
  INSERT INTO pg_temp.b29_permit_fixture VALUES(o,'2099-12',saved2-'budget_originals_b29','{}',tok3);
  UPDATE pg_temp.b29_budget_fixture SET payload=payload WHERE owner_id=o;
  RAISE EXCEPTION 'R13 altered permit not blocked';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM pg_temp.b29_permit_fixture) THEN RAISE EXCEPTION 'R13 failed permit cleaned'; END IF;
 -- A legacy-only row remains editable with no sidecar.
 INSERT INTO pg_temp.b29_budget_fixture VALUES(other_o,'2099-12',seed,
  jsonb_build_object('user_id',other_o,'budget_month','2099-12-01','budget_write_token',seed,'budget_expected_token',NULL,'monthly_amount',100));
 UPDATE pg_temp.b29_budget_fixture SET payload=jsonb_set(payload,'{monthly_amount}','200') WHERE owner_id=other_o;
 IF NOT EXISTS(SELECT 1 FROM pg_temp.b29_budget_fixture WHERE owner_id=other_o AND payload->>'monthly_amount'='200')
 OR EXISTS(SELECT 1 FROM pg_temp.b29_originals_fixture WHERE owner_id=other_o) THEN RAISE EXCEPTION 'R13 legacy-only row compatibility'; END IF;
 RAISE NOTICE 'R13: 24 synthetic assertion positions completed';
END $tests$;
ROLLBACK;
