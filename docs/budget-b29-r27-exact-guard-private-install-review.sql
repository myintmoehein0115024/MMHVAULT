-- B29 R27: private-only installation REVIEW candidate. DO NOT COMMIT without approval.
-- R26 live guard fingerprint pinned; R79 full legacy dispatch is the only anchor.
-- R24 tested the exact private kernels in isolation; real production guard install is untested.
-- No application-role grants, public RPC creation, role membership changes, or financial DML.
-- Separately review public wrapper ownership before activation.
BEGIN;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='3s';
DO $preflight$
BEGIN
 IF to_regclass('public.budgets') IS NULL OR to_regclass('public.manual_fx_pairs') IS NULL
 OR to_regclass('public.exchange_rates') IS NULL
 OR to_regprocedure('mmh_budget_b27_private.session_owner()') IS NULL
 OR to_regprocedure('mmh_budget_b27_private.check_totals(jsonb,jsonb,jsonb,jsonb,numeric)') IS NULL
 OR to_regnamespace('mmh_budget_b29_private') IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer'
  AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper
  AND NOT rolcreaterole AND NOT rolcreatedb)
 OR (SELECT count(*) FROM pg_attribute WHERE attrelid=to_regclass('public.budgets') AND attnum>0 AND NOT attisdropped)<>12
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('public.budgets') AND relrowsecurity)
 THEN RAISE EXCEPTION 'B29 R15 closed foundation baseline mismatch'; END IF;
END $preflight$;


DO $r51_guard$
DECLARE
 d text:=pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure);
 marker text:=E'\nBEGIN\n IF TG_OP=''DELETE'' THEN';
 inserted text:=E'\nBEGIN\n'||$r51addition$
 -- B27 dispatch: never trust a client-supplied mode as authorization.
 -- The original legacy body below remains byte-for-byte intact.
 IF TG_OP='INSERT' THEN
  IF ( (NEW.budget_rollup_mode='legacy' AND current_user<>'mmh_budget_b27_writer') OR (NEW.budget_rollup_mode='leaf-rollup-v1' AND current_user='mmh_budget_b27_writer') ) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'B27 unauthorized budget mode' USING ERRCODE='42501';
  END IF;
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF mmh_budget_b27_private.validate_write(NULL,to_jsonb(NEW),'create') IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 rollup insert invalid' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_OP='UPDATE' THEN
  IF ( (OLD.budget_rollup_mode='legacy' AND NEW.budget_rollup_mode='legacy' AND current_user<>'mmh_budget_b27_writer') OR (OLD.budget_rollup_mode IN ('legacy','leaf-rollup-v1') AND NEW.budget_rollup_mode='leaf-rollup-v1' AND current_user='mmh_budget_b27_writer') ) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'B27 protected mode transition' USING ERRCODE='42501';
  END IF;
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF mmh_budget_b27_private.validate_write(to_jsonb(OLD),to_jsonb(NEW),CASE OLD.budget_rollup_mode WHEN 'legacy' THEN 'convert' ELSE 'edit' END) IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 rollup update invalid' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_OP='DELETE' AND OLD.budget_rollup_mode='leaf-rollup-v1' THEN
  -- Keep the existing trusted account deletion condition; ordinary delete is forbidden.
  IF current_user='postgres' AND pg_trigger_depth()>1 THEN
   IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'B27 protected budget delete' USING ERRCODE='23514';
 END IF;
$r51addition$||E'\n IF TG_OP=''DELETE'' THEN';
BEGIN
 IF current_user<>'postgres' OR (length(d)-length(replace(d,inserted,'')))/length(inserted)<>1
 OR md5(replace(d,inserted,marker)) IS DISTINCT FROM 'e94abde6a4cdb7f3555c2cdc7556c5c2'
 OR md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'fb74bd8a5a0cc491dcc7b7ee05e0790c'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR md5(pg_get_functiondef('mmh_n10_security.mfa_access_ok()'::regprocedure)) IS DISTINCT FROM '28c9cb5db4aa8b7e605e322cacb34695'
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>17
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal AND tgenabled='O')<>5
 OR (SELECT count(*) FROM pg_constraint WHERE conrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND conname NOT IN ('b27_rollup_closed','b28_rollup_modes'))<>9
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND grantor<>'postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb)
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE') OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 OR pg_has_role('anon','authenticated','USAGE') OR pg_has_role('service_role','authenticated','USAGE') OR pg_has_role('authenticator','authenticated','USAGE')
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration') AND policyname='mmh_n10_mfa_required' AND permissive='RESTRICTIVE' AND roles=ARRAY['authenticated'::name] AND cmd='ALL' AND qual='( SELECT mmh_n10_security.mfa_access_ok() AS mfa_access_ok)' AND with_check=qual)<>2
 THEN RAISE EXCEPTION 'R51 production security baseline mismatch'; END IF;
END $r51_guard$;

DO $r27_live_gate$
DECLARE w oid:='mmh_budget_b27_writer'::regrole;
BEGIN
 IF md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)) IS DISTINCT FROM '236ff8cf61950fdde6921f391fc28c04'
 OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx'))
 OR NOT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid='public.budgets'::regclass AND t.tgname='m002_m004_child_budget_guard' AND t.tgenabled='O' AND t.tgtype=31 AND t.tgfoid='m003_budget_guard_private.m004_child_guard()'::regprocedure)
 OR NOT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid='public.budgets'::regclass AND t.tgname='m003_budget_guard' AND t.tgenabled='O' AND t.tgtype=31 AND t.tgfoid='m003_budget_guard_private.guard()'::regprocedure)
 OR has_schema_privilege(w,'public','CREATE') OR pg_has_role('postgres',w,'SET')
 THEN RAISE EXCEPTION 'R27 live security baseline changed'; END IF;
END $r27_live_gate$;
CREATE SCHEMA mmh_budget_b29_private;
REVOKE ALL ON SCHEMA mmh_budget_b29_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
CREATE TABLE mmh_budget_b29_private.originals(
 owner_id uuid NOT NULL, month_key date NOT NULL, budget_token uuid NOT NULL,
 metadata jsonb NOT NULL,
 PRIMARY KEY(owner_id,month_key),
 FOREIGN KEY(owner_id,month_key) REFERENCES public.budgets(user_id,budget_month) ON DELETE CASCADE,
 CHECK((extract(day from month_key)=1 AND budget_token<>'00000000-0000-0000-0000-000000000000'::uuid
 AND jsonb_typeof(metadata)='object' AND metadata->'version'='1'::jsonb
 AND metadata#>>'{binding,owner}'=owner_id::text
 AND metadata#>>'{binding,month}'=to_char(month_key,'YYYY-MM')
 AND metadata#>>'{binding,token}'=budget_token::text
 AND octet_length(metadata::text)<=500000) IS TRUE)
);
CREATE TABLE mmh_budget_b29_private.write_permits(
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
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
CREATE TABLE mmh_budget_b29_private.operation_receipts(
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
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
ALTER TABLE mmh_budget_b29_private.originals ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_budget_b29_private.write_permits ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_budget_b29_private.operation_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_budget_b29_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;

CREATE FUNCTION mmh_budget_b29_private.project_originals(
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

CREATE FUNCTION mmh_budget_b29_private.build_patch(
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
     OR mmh_budget_b27_private.check_totals(trusted_tree,old_alloc,old_exp,old_personal,old_monthly) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  FOR node IN SELECT value FROM jsonb_array_elements(trusted_tree) LOOP
    k:=node->>'id';lookup:=lookup||jsonb_build_object(k,node);
    IF (node->>'archived')::boolean OR EXISTS(SELECT 1 FROM jsonb_array_elements(trusted_tree) x WHERE x->>'parent'=k) THEN CONTINUE; END IF;
    IF node->>'parent' IS NULL THEN
      value_minor:=trunc(coalesce(((CASE node->>'group' WHEN 'Expense' THEN old_exp ELSE old_personal END) ->> (node->>'name'))::numeric*100,0));
    ELSE value_minor:=coalesce((old_alloc->>k)::numeric,0); END IF;
    old_accounting:=old_accounting||jsonb_build_object(k,value_minor);
  END LOOP;
  next_originals:=mmh_budget_b29_private.project_originals(trusted_binding,old_accounting,old_originals,req->'edits',trusted_codes,trusted_rates,tok);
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
  IF mmh_budget_b27_private.check_totals(trusted_tree,alloc,exp,per,monthly) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  metadata:=jsonb_build_object('version',1,'owner',trusted_binding->>'owner','month',bmonth,'currency',cur,'parentToken',tok,'categoryRevision',trusted_binding->'categoryRevision','revision',rev+1,'allocations',alloc);
  patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',monthly,'category_budgets',exp,'personal_category_budgets',per,
    'budget_expected_token',CASE WHEN create_mode THEN NULL::uuid ELSE prior END,'budget_write_token',tok,'m004_child_budget',metadata,'budget_originals_b29',next_originals);
  IF octet_length(metadata::text)>500000 OR patch IS DISTINCT FROM req->'patch' THEN RETURN NULL; END IF;
  RETURN patch;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $build$;

-- Pure resolver. The wrapper below obtains inputs from one database statement,
-- scoped to the verified session owner; no browser-provided FX is accepted.
CREATE FUNCTION mmh_budget_b29_private.resolve_saved_fx(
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

CREATE FUNCTION mmh_budget_b29_private.read_saved_fx(requested_codes text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $readfx$
DECLARE o uuid; personal_rows jsonb; legacy_row jsonb;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL THEN RETURN NULL; END IF;
 SELECT
  coalesce((SELECT jsonb_agg(jsonb_build_object('user_id',p.user_id,'base_code',p.base_code,
   'quote_code',p.quote_code,'rate',p.rate,'source',p.source,'version',p.version,'updated_at',p.updated_at))
   FROM public.manual_fx_pairs p WHERE p.user_id=o AND
   ((p.base_code='USD' AND p.quote_code=ANY(requested_codes)) OR (p.quote_code='USD' AND p.base_code=ANY(requested_codes)))),'[]'::jsonb),
  (SELECT jsonb_build_object('user_id',e.user_id,'usd_thb',e.usd_thb,'usd_mmk',e.usd_mmk,'usd_cny',e.usd_cny,'updated_at',e.updated_at)
   FROM public.exchange_rates e WHERE e.user_id=o)
 INTO personal_rows,legacy_row;
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 RETURN mmh_budget_b29_private.resolve_saved_fx(o,requested_codes,personal_rows,legacy_row);
END $readfx$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_budget_b29_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
-- Deliberately no public RPC, writer access, budget triggers, or policies yet.
-- Activation must separately verify trusted FX priority, existing legacy guard
-- dispatch, receipt readback, permissions, and cascade deletion. Market-only
-- rates are not covered by this adapter and must not be silently substituted.
DO $verify$
DECLARE role_name text; f record; t record;
BEGIN
 IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace=to_regnamespace('mmh_budget_b29_private') AND c.relkind='r' AND c.relrowsecurity)<>3
 OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b29_private'))<>4
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='mmh_budget_b29_private')
 THEN RAISE EXCEPTION 'B29 R15 unexpected closed inventory'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','mmh_budget_b27_writer'] LOOP
  IF has_schema_privilege(role_name,'mmh_budget_b29_private','USAGE') OR has_schema_privilege(role_name,'mmh_budget_b29_private','CREATE') THEN RAISE EXCEPTION 'B29 R15 schema permission'; END IF;
  FOR t IN SELECT c.oid FROM pg_class c WHERE c.relnamespace=to_regnamespace('mmh_budget_b29_private') AND c.relkind='r' LOOP
   IF has_table_privilege(role_name,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN RAISE EXCEPTION 'B29 R15 table permission'; END IF;
  END LOOP;
  FOR f IN SELECT p.oid FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b29_private') LOOP
   IF has_function_privilege(role_name,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'B29 R15 function permission'; END IF;
  END LOOP;
 END LOOP;
END $verify$;

-- R16: private commit/read implementation. No public wrapper or new privileges.
-- The original guards are deliberately NOT replaced by this script. Unless a
-- separately verified guard consumes the exact permit, commit raises and rolls back.
CREATE FUNCTION mmh_budget_b29_private.consume_exact_permit(
 prior_row jsonb, proposed_row jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $permit$
DECLARE o uuid; m date;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN false; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR proposed_row->>'user_id' IS DISTINCT FROM o::text THEN RETURN false; END IF;
 m:=(proposed_row->>'budget_month')::date;
 -- Atomic compare-and-delete avoids an UPDATE privilege or policy on permits.
 DELETE FROM mmh_budget_b29_private.write_permits x
 WHERE x.owner_id=o AND x.month_key=m
 AND x.transaction_id=pg_current_xact_id()
 AND x.prior_values IS NOT DISTINCT FROM (prior_row-ARRAY['created_at','updated_at'])
 AND x.proposed_values IS NOT DISTINCT FROM (proposed_row-ARRAY['created_at','updated_at'])
 AND x.next_token::text=proposed_row->>'budget_write_token'
 AND mmh_budget_b27_private.session_owner()=o;
 RETURN FOUND;
EXCEPTION WHEN invalid_text_representation OR datetime_field_overflow THEN RETURN false;
END $permit$;

CREATE FUNCTION mmh_budget_b29_private.commit_independent(req jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $commit$
DECLARE
 o uuid; m date; op uuid; tok uuid; prior uuid; kind text; cur text; rev bigint; snap uuid; rec uuid;
 b public.budgets%ROWTYPE; saved public.budgets%ROWTYPE;
 originals mmh_budget_b29_private.originals%ROWTYPE;
 receipt mmh_budget_b29_private.operation_receipts%ROWTYPE;
 graph jsonb; nested jsonb; locked jsonb; binding jsonb; old_full jsonb; prior_clean jsonb;
 patch jsonb; proposed jsonb; expected_saved jsonb; actual_saved jsonb; fx jsonb;
 needed text[]; allowed constant text[]:=ARRAY['USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD'];
 found_old boolean; found_orig boolean;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN jsonb_build_object('status','denied'); END IF;
 o:=mmh_budget_b27_private.session_owner();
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
 SELECT * INTO b FROM public.budgets x WHERE x.user_id=o AND x.budget_month=m FOR UPDATE;
 found_old:=FOUND;
 SELECT * INTO receipt FROM mmh_budget_b29_private.operation_receipts x WHERE x.owner_id=o AND x.operation_id=op;
 IF FOUND THEN
  IF receipt.request_json IS DISTINCT FROM req OR mmh_budget_b27_private.session_owner() IS DISTINCT FROM o
   THEN RETURN jsonb_build_object('status','conflict'); END IF;
  RETURN jsonb_build_object('status','committed','owner',o,'month',to_char(m,'YYYY-MM'),'currency',receipt.result_values->>'currency',
   'operationId',op,'kind',receipt.operation_kind,'nextToken',receipt.next_token,'categoryRevision',receipt.category_revision,
   'receiptId',receipt.receipt_id,'snapshotId',receipt.snapshot_id,'snapshotCaptured',receipt.snapshot_id IS NOT NULL);
 END IF;
 IF (kind='independent-create')=found_old THEN RETURN jsonb_build_object('status','conflict'); END IF;
 SELECT x.config->'txHierarchyV11',x.subcategories_m004 INTO graph,nested
 FROM public.personal_configuration x WHERE x.user_id=o;
 IF NOT FOUND OR jsonb_typeof(graph) IS DISTINCT FROM 'object' OR jsonb_typeof(nested) IS DISTINCT FROM 'object'
 THEN RETURN jsonb_build_object('status','conflict'); END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,graph,nested);
 IF locked IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
 rev:=(locked->>'categoryRevision')::bigint;
 IF found_old THEN
  IF b.currency IS DISTINCT FROM cur THEN RETURN jsonb_build_object('status','conflict'); END IF;
  SELECT * INTO originals FROM mmh_budget_b29_private.originals x WHERE x.owner_id=o AND x.month_key=m FOR UPDATE;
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
 fx:=mmh_budget_b29_private.read_saved_fx(needed);
 IF fx IS NULL THEN RETURN jsonb_build_object('status','rate-unavailable'); END IF;
 patch:=mmh_budget_b29_private.build_patch(binding,locked->'tree',old_full,req,allowed,fx->'rates');
 IF patch IS NULL THEN RETURN jsonb_build_object('status','review-required'); END IF;
 proposed:=jsonb_build_object('user_id',o,'budget_month',m,'currency',cur)||(patch-'budget_originals_b29');
 expected_saved:=jsonb_set(proposed,'{budget_expected_token}','null'::jsonb);
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RETURN jsonb_build_object('status','denied'); END IF;
 INSERT INTO mmh_budget_b29_private.write_permits(owner_id,month_key,operation_id,transaction_id,prior_values,proposed_values,next_token)
 VALUES(o,m,op,pg_current_xact_id(),prior_clean,proposed,tok);
 -- Existing triggers stay active. A separately reviewed dispatch must invoke
 -- consume_exact_permit on the pre-consumption row; no bypass is installed here.
 IF found_old THEN
  snap:=gen_random_uuid();
  UPDATE public.budgets x SET monthly_amount=(patch->>'monthly_amount')::numeric,
   category_budgets=patch->'category_budgets',personal_category_budgets=patch->'personal_category_budgets',
   budget_write_token=tok,budget_expected_token=prior,m004_child_budget=patch->'m004_child_budget',budget_rollup_mode='leaf-rollup-v1'
   WHERE x.user_id=o AND x.budget_month=m AND x.budget_write_token=prior RETURNING * INTO saved;
  IF NOT FOUND THEN RAISE EXCEPTION 'B29 write conflict' USING ERRCODE='40001'; END IF;
 ELSE
  INSERT INTO public.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,
   budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode)
  VALUES(o,m,cur,(patch->>'monthly_amount')::numeric,patch->'category_budgets',patch->'personal_category_budgets',
   tok,NULL,patch->'m004_child_budget','leaf-rollup-v1') RETURNING * INTO saved;
 END IF;
 IF (to_jsonb(saved)-ARRAY['created_at','updated_at']) IS DISTINCT FROM expected_saved
 OR EXISTS(SELECT 1 FROM mmh_budget_b29_private.write_permits x WHERE x.owner_id=o AND x.month_key=m)
 OR mmh_budget_b27_private.session_owner() IS DISTINCT FROM o
 THEN RAISE EXCEPTION 'B29 guard not integrated or readback mismatch' USING ERRCODE='23514'; END IF;
 INSERT INTO mmh_budget_b29_private.originals(owner_id,month_key,budget_token,metadata)
 VALUES(o,m,tok,patch->'budget_originals_b29')
 ON CONFLICT(owner_id,month_key) DO UPDATE SET budget_token=excluded.budget_token,metadata=excluded.metadata;
 SELECT to_jsonb(x)||jsonb_build_object('budget_originals_b29',a.metadata) INTO actual_saved
 FROM public.budgets x JOIN mmh_budget_b29_private.originals a ON a.owner_id=x.user_id AND a.month_key=x.budget_month
 WHERE x.user_id=o AND x.budget_month=m AND x.budget_write_token=tok AND a.budget_token=tok;
 IF actual_saved IS DISTINCT FROM (to_jsonb(saved)||jsonb_build_object('budget_originals_b29',patch->'budget_originals_b29'))
 OR mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RAISE EXCEPTION 'B29 sidecar readback' USING ERRCODE='23514'; END IF;
 rec:=gen_random_uuid();
 INSERT INTO mmh_budget_b29_private.operation_receipts(owner_id,month_key,operation_id,receipt_id,operation_kind,next_token,category_revision,request_json,result_values,snapshot_id,prior_values,fx_evidence)
 VALUES(o,m,op,rec,kind,tok,rev,req,actual_saved,snap,old_full,fx->'evidence');
 RETURN jsonb_build_object('status','committed','owner',o,'month',to_char(m,'YYYY-MM'),'currency',cur,
  'operationId',op,'kind',kind,'nextToken',tok,'categoryRevision',rev,'receiptId',rec,'snapshotId',snap,'snapshotCaptured',snap IS NOT NULL);
EXCEPTION WHEN unique_violation OR serialization_failure OR deadlock_detected THEN RETURN jsonb_build_object('status','conflict');
 WHEN invalid_text_representation OR datetime_field_overflow OR numeric_value_out_of_range THEN RETURN jsonb_build_object('status','denied');
END $commit$;

CREATE FUNCTION mmh_budget_b29_private.read_independent_receipt(operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $receipt$
DECLARE o uuid; r mmh_budget_b29_private.operation_receipts%ROWTYPE; merged jsonb; rec jsonb;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR operation IS NULL THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();IF o IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO r FROM mmh_budget_b29_private.operation_receipts x WHERE x.owner_id=o AND x.operation_id=operation;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT to_jsonb(b)||jsonb_build_object('budget_originals_b29',a.metadata) INTO merged
 FROM public.budgets b JOIN mmh_budget_b29_private.originals a ON a.owner_id=b.user_id AND a.month_key=b.budget_month
 WHERE b.user_id=o AND b.budget_month=r.month_key AND a.budget_token=b.budget_write_token;
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 rec:=jsonb_build_object('status','committed','owner',o,'month',to_char(r.month_key,'YYYY-MM'),'currency',r.result_values->>'currency',
 'operationId',r.operation_id,'kind',r.operation_kind,'nextToken',r.next_token,'categoryRevision',r.category_revision,
 'receiptId',r.receipt_id,'snapshotId',r.snapshot_id,'snapshotCaptured',r.snapshot_id IS NOT NULL);
 RETURN jsonb_build_object('receipt',rec,'row',merged,'currentMatches',(merged=r.result_values) IS TRUE);
END $receipt$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_budget_b29_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
DO $r16_verify$
DECLARE role_name text; f record;
BEGIN
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_budget_b29_private'))<>7 THEN RAISE EXCEPTION 'R16 function inventory'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_budget_b29_private') AND prosecdef) THEN RAISE EXCEPTION 'R16 unexpected definer'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','mmh_budget_b27_writer'] LOOP
  IF has_schema_privilege(role_name,'mmh_budget_b29_private','USAGE') THEN RAISE EXCEPTION 'R16 closed schema'; END IF;
  FOR f IN SELECT oid FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_budget_b29_private') LOOP
   IF has_function_privilege(role_name,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'R16 closed function'; END IF;
  END LOOP;
 END LOOP;
END $r16_verify$;

-- R17 REVIEW ONLY: integrates exact permit validation into the known B28 guard.
-- Public functions remain ungranted. No production execution is authorized.
-- Requires exact B28 guard baseline, production-equivalent fixture for testing.

-- Sidecar existence is checked under the existing writer's owner-scoped RLS.
-- The writer role is the existing NOLOGIN/NOBYPASSRLS role. Only narrowly scoped
-- table privileges are proposed; no role membership, SET ROLE or auth changes.
GRANT USAGE ON SCHEMA mmh_budget_b29_private TO mmh_budget_b27_writer;
GRANT SELECT,INSERT ON mmh_budget_b29_private.originals TO mmh_budget_b27_writer;
GRANT UPDATE(budget_token,metadata) ON mmh_budget_b29_private.originals TO mmh_budget_b27_writer;
GRANT SELECT,INSERT,DELETE ON mmh_budget_b29_private.write_permits TO mmh_budget_b27_writer;
GRANT SELECT,INSERT ON mmh_budget_b29_private.operation_receipts TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_budget_b29_private.project_originals(jsonb,jsonb,jsonb,jsonb,text[],jsonb,uuid),
 mmh_budget_b29_private.build_patch(jsonb,jsonb,jsonb,jsonb,text[],jsonb),
 mmh_budget_b29_private.resolve_saved_fx(uuid,text[],jsonb,jsonb),
 mmh_budget_b29_private.read_saved_fx(text[]),
 mmh_budget_b29_private.consume_exact_permit(jsonb,jsonb),
 mmh_budget_b29_private.commit_independent(jsonb),
 mmh_budget_b29_private.read_independent_receipt(uuid)
 TO mmh_budget_b27_writer;
-- Owner-bound policies reuse the existing session_owner() (session and MFA).
CREATE POLICY b29_originals_read ON mmh_budget_b29_private.originals FOR SELECT TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b29_originals_insert ON mmh_budget_b29_private.originals FOR INSERT TO mmh_budget_b27_writer
 WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b29_originals_update ON mmh_budget_b29_private.originals FOR UPDATE TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()))
 WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b29_permits_read ON mmh_budget_b29_private.write_permits FOR SELECT TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND transaction_id=pg_current_xact_id());
CREATE POLICY b29_permits_insert ON mmh_budget_b29_private.write_permits FOR INSERT TO mmh_budget_b27_writer
 WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND transaction_id=pg_current_xact_id());
CREATE POLICY b29_permits_delete ON mmh_budget_b29_private.write_permits FOR DELETE TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND transaction_id=pg_current_xact_id());
CREATE POLICY b29_receipts_read ON mmh_budget_b29_private.operation_receipts FOR SELECT TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b29_receipts_insert ON mmh_budget_b29_private.operation_receipts FOR INSERT TO mmh_budget_b27_writer
 WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
-- Read only owner-saved FX; do not modify the Exchange data or policies of
-- existing roles. These additions are subject to separate permission tests.
GRANT SELECT(user_id,base_code,quote_code,rate,source,version,updated_at)
 ON public.manual_fx_pairs TO mmh_budget_b27_writer;
GRANT SELECT(user_id,usd_thb,usd_mmk,usd_cny,updated_at)
 ON public.exchange_rates TO mmh_budget_b27_writer;
CREATE POLICY b29_saved_manual_read ON public.manual_fx_pairs FOR SELECT TO mmh_budget_b27_writer
 USING(user_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b29_saved_legacy_read ON public.exchange_rates FOR SELECT TO mmh_budget_b27_writer
 USING(user_id=(SELECT mmh_budget_b27_private.session_owner()));

-- Exact source insertion. Preserve original B28 branch and existing m003 guard.
-- This only changes the writer branch: a verified permit authorizes the B29
-- projection; any sidecar row without a valid permit is rejected. No direct
-- caller can invoke this route or set a permit. Ordinary B28 rows fall through.

-- Insert before the verified complete B27 dispatch, preserving its original bytes.
DO $r27_dispatch$
DECLARE
 target oid:='m003_budget_guard_private.m004_child_guard()'::regprocedure;
 d text:=pg_get_functiondef(target);
 old_dispatch text:=E'\nBEGIN\n'||$r51addition$
 -- B27 dispatch: never trust a client-supplied mode as authorization.
 -- The original legacy body below remains byte-for-byte intact.
 IF TG_OP='INSERT' THEN
  IF ( (NEW.budget_rollup_mode='legacy' AND current_user<>'mmh_budget_b27_writer') OR (NEW.budget_rollup_mode='leaf-rollup-v1' AND current_user='mmh_budget_b27_writer') ) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'B27 unauthorized budget mode' USING ERRCODE='42501';
  END IF;
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF mmh_budget_b27_private.validate_write(NULL,to_jsonb(NEW),'create') IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 rollup insert invalid' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_OP='UPDATE' THEN
  IF ( (OLD.budget_rollup_mode='legacy' AND NEW.budget_rollup_mode='legacy' AND current_user<>'mmh_budget_b27_writer') OR (OLD.budget_rollup_mode IN ('legacy','leaf-rollup-v1') AND NEW.budget_rollup_mode='leaf-rollup-v1' AND current_user='mmh_budget_b27_writer') ) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'B27 protected mode transition' USING ERRCODE='42501';
  END IF;
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF mmh_budget_b27_private.validate_write(to_jsonb(OLD),to_jsonb(NEW),CASE OLD.budget_rollup_mode WHEN 'legacy' THEN 'convert' ELSE 'edit' END) IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 rollup update invalid' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_OP='DELETE' AND OLD.budget_rollup_mode='leaf-rollup-v1' THEN
  -- Keep the existing trusted account deletion condition; ordinary delete is forbidden.
  IF current_user='postgres' AND pg_trigger_depth()>1 THEN
   IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'B27 protected budget delete' USING ERRCODE='23514';
 END IF;
$r51addition$||E'\n IF TG_OP=''DELETE'' THEN';
 new_dispatch text:=E'\nBEGIN\n'||$b29$
 -- B29 private write permit. Existing B28 paths below remain intact.
 IF TG_OP IN ('INSERT','UPDATE') AND current_user='mmh_budget_b27_writer' THEN
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF TG_OP='INSERT' THEN
    IF mmh_budget_b29_private.consume_exact_permit(NULL,to_jsonb(NEW)) IS TRUE THEN RETURN NEW; END IF;
   ELSE
    IF OLD.user_id IS DISTINCT FROM NEW.user_id OR OLD.budget_month IS DISTINCT FROM NEW.budget_month THEN
     RAISE EXCEPTION 'B29 budget identity change' USING ERRCODE='42501';
    END IF;
    IF OLD.budget_rollup_mode='leaf-rollup-v1' AND
     mmh_budget_b29_private.consume_exact_permit(to_jsonb(OLD),to_jsonb(NEW)) IS TRUE THEN RETURN NEW; END IF;
    IF EXISTS(SELECT 1 FROM mmh_budget_b29_private.originals a WHERE a.owner_id=OLD.user_id AND a.month_key=OLD.budget_month) THEN
     RAISE EXCEPTION 'B29 original amounts protected' USING ERRCODE='42501';
    END IF;
   END IF;
  END IF;
 END IF;
$b29$||substring(old_dispatch FROM length(E'\nBEGIN\n')+1);
 next_def text;
 old_catalog jsonb;
BEGIN
 IF md5(d) IS DISTINCT FROM '236ff8cf61950fdde6921f391fc28c04'
 OR (length(d)-length(replace(d,old_dispatch,'')))/length(old_dispatch)<>1
 THEN RAISE EXCEPTION 'R27 exact guard baseline mismatch'; END IF;
 SELECT to_jsonb(p)-ARRAY['prosrc','probin','prosqlbody'] INTO old_catalog FROM pg_proc p WHERE p.oid=target;
 next_def:=replace(d,old_dispatch,new_dispatch);
 IF replace(next_def,new_dispatch,old_dispatch) IS DISTINCT FROM d
 THEN RAISE EXCEPTION 'R27 original guard not preserved'; END IF;
 EXECUTE next_def;
 IF pg_get_functiondef(target) IS DISTINCT FROM next_def
 OR (SELECT to_jsonb(p)-ARRAY['prosrc','probin','prosqlbody'] FROM pg_proc p WHERE p.oid=target) IS DISTINCT FROM old_catalog
 OR md5(replace(pg_get_functiondef(target),new_dispatch,old_dispatch)) IS DISTINCT FROM '236ff8cf61950fdde6921f391fc28c04'
 THEN RAISE EXCEPTION 'R27 exact guard readback'; END IF;
END $r27_dispatch$;
-- Owner-scoped merged read, without altering the public.budgets row shape.
CREATE FUNCTION mmh_budget_b29_private.read_budget(p_month date)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $read$
DECLARE o uuid; b public.budgets%ROWTYPE; a mmh_budget_b29_private.originals%ROWTYPE;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR p_month IS NULL OR extract(day from p_month)<>1 THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner(); IF o IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO b FROM public.budgets x WHERE x.user_id=o AND x.budget_month=p_month FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not-set','owner',o,'month',to_char(p_month,'YYYY-MM')); END IF;
 SELECT * INTO a FROM mmh_budget_b29_private.originals x WHERE x.owner_id=o AND x.month_key=p_month;
 IF FOUND AND a.budget_token IS DISTINCT FROM b.budget_write_token THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('status','ready','row',to_jsonb(b)||jsonb_build_object('budget_originals_b29',a.metadata));
END $read$;
REVOKE ALL ON FUNCTION mmh_budget_b29_private.read_budget(date) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION mmh_budget_b29_private.read_budget(date) TO mmh_budget_b27_writer;


CREATE FUNCTION mmh_budget_b29_private.quote_saved_fx(p_month date,p_currency text,p_codes text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $quote$
DECLARE o uuid; fx jsonb; cur text;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR p_month IS NULL OR extract(day from p_month)<>1
 OR p_currency IS NULL OR p_currency!~'^[A-Z]{3}$' OR p_codes IS NULL
 OR cardinality(p_codes) NOT BETWEEN 1 AND 53 OR array_position(p_codes,NULL) IS NOT NULL
 OR NOT('USD'=ANY(p_codes)) THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();IF o IS NULL THEN RETURN NULL; END IF;
 SELECT b.currency INTO cur FROM public.budgets b WHERE b.user_id=o AND b.budget_month=p_month;
 IF FOUND AND cur IS DISTINCT FROM p_currency THEN RETURN NULL; END IF;
 fx:=mmh_budget_b29_private.read_saved_fx(p_codes);
 IF fx IS NULL OR mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('status','ready','owner',o,'month',to_char(p_month,'YYYY-MM'),'currency',p_currency,
 'rates',fx->'rates','evidence',fx->'evidence');
END $quote$;
REVOKE ALL ON FUNCTION mmh_budget_b29_private.quote_saved_fx(date,text,text[]) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION mmh_budget_b29_private.quote_saved_fx(date,text,text[]) TO mmh_budget_b27_writer;

-- Closed phase: private kernels available only to the existing NOLOGIN writer.
-- No public B29 entry exists. Do not change B28 or authentication entry points.
DO $r27_final$
DECLARE role_name text; f record;
BEGIN
 IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b29_private') AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'])<>9
 OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace=to_regnamespace('mmh_budget_b29_private') AND c.relkind='r' AND c.relrowsecurity)<>3
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b29_private')<>8
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND policyname IN ('b29_saved_manual_read','b29_saved_legacy_read'))<>2
 OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx'))
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE')
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'fb74bd8a5a0cc491dcc7b7ee05e0790c'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR md5(pg_get_functiondef('mmh_n10_security.mfa_access_ok()'::regprocedure)) IS DISTINCT FROM '28c9cb5db4aa8b7e605e322cacb34695'
 OR (SELECT count(*) FROM pg_attribute WHERE attrelid='public.budgets'::regclass AND attnum>0 AND NOT attisdropped)<>12
 THEN RAISE EXCEPTION 'R27 private phase inventory or preserved baseline'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
  IF has_schema_privilege(role_name,'mmh_budget_b29_private','USAGE') OR pg_has_role(role_name,'mmh_budget_b27_writer','MEMBER') THEN RAISE EXCEPTION 'R27 application role boundary'; END IF;
  FOR f IN SELECT oid FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_budget_b29_private') LOOP
   IF has_function_privilege(role_name,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'R27 closed private functions'; END IF;
  END LOOP;
 END LOOP;
END $r27_final$;
SELECT jsonb_build_object('suite','B29 R27','status','private-review-passed','private_functions',9,'private_tables',3,'public_rpc',0,'guard_md5',md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure))) AS r27_result;
ROLLBACK;
