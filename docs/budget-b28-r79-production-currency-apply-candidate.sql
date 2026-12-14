-- R79: production candidate, execute only after explicit approval. Source R78 f3bda6ccedc887c9a42837ceb445483fc7f6a5b3.
-- No business-data DML, no new public endpoints, no auth/RLS/trigger changes.
BEGIN;
SET LOCAL statement_timeout='25s';
SET LOCAL lock_timeout='2s';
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
DO $r78_source$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.check_transition(jsonb,jsonb,jsonb,uuid,bigint,text,jsonb,jsonb)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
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
 OR mmh_budget_b27_private.check_totals(tree,new_alloc,new_row->'category_budgets',new_row->'personal_category_budgets',(new_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(new_alloc))>2000 OR (SELECT count(*) FROM jsonb_object_keys(old_alloc))>2000 THEN RETURN false; END IF;
 IF operation='edit' THEN
  IF jsonb_typeof(old_row->'monthly_amount') IS DISTINCT FROM 'number'
  OR mmh_budget_b27_private.check_totals(tree,old_alloc,old_row->'category_budgets',old_row->'personal_category_budgets',(old_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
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
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.check_transition(jsonb,jsonb,jsonb,uuid,bigint,text,jsonb,jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.validate_write(jsonb,jsonb,text)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE
 o uuid; meta jsonb; cfg jsonb; nested jsonb; graph jsonb; tree jsonb; rev bigint;
 old_clean jsonb; new_clean jsonb; total numeric; v_month_key date; next_token uuid;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN false; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR p_new->>'user_id' IS DISTINCT FROM o::text OR p_new->>'budget_rollup_mode' IS DISTINCT FROM 'leaf-rollup-v1'
 OR p_kind IS NULL OR p_kind NOT IN ('create','edit','convert') THEN RETURN false; END IF;
 meta:=p_new->'m004_child_budget'; next_token:=(p_new->>'budget_write_token')::uuid; v_month_key:=(p_new->>'budget_month')::date;
 IF (p_new->>'budget_month'~'^[0-9]{4}-(0[1-9]|1[0-2])-01$' AND p_new->>'currency'~'^[A-Z]{3}$'
 AND next_token IS NOT NULL AND next_token<>'00000000-0000-0000-0000-000000000000'::uuid
 AND jsonb_typeof(meta)='object' AND meta ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (meta-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND meta->'version'='1'::jsonb AND meta->>'owner'=o::text AND meta->>'month'=to_char(v_month_key,'YYYY-MM')
 AND meta->>'currency'=p_new->>'currency' AND meta->>'parentToken'=next_token::text
 AND jsonb_typeof(meta->'revision')='number' AND meta->>'revision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(meta->'categoryRevision')='number' AND meta->>'categoryRevision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(meta->'allocations')='object' AND octet_length(meta::text)<=500000
 AND jsonb_typeof(p_new->'monthly_amount')='number') IS DISTINCT FROM true THEN RETURN false; END IF;
 IF (meta->>'revision')::numeric>9007199254740991 OR (meta->>'categoryRevision')::numeric>9007199254740991 OR (SELECT count(*) FROM jsonb_object_keys(meta->'allocations'))>2000 THEN RETURN false; END IF;
 SELECT pc.config,pc.subcategories_m004 INTO cfg,nested FROM public.personal_configuration pc WHERE pc.user_id=o FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 graph:=cfg->'txHierarchyV11';
 tree:=mmh_budget_b27_private.catalog(o,cfg,nested);
 IF tree IS NULL OR meta->'categoryRevision' IS DISTINCT FROM nested->'revision' THEN RETURN false; END IF;
 rev:=(nested->>'revision')::bigint;
 IF mmh_budget_b27_private.check_totals(tree,meta->'allocations',p_new->'category_budgets',p_new->'personal_category_budgets',(p_new->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 SELECT coalesce(sum((j.value::text)::numeric),0)+(p_new->>'monthly_amount')::numeric INTO total FROM jsonb_each(p_new->'personal_category_budgets') j;
 IF total*100>9007199254740991 THEN RETURN false; END IF;
 IF p_kind='create' THEN
  RETURN (p_old IS NULL AND p_new->'budget_expected_token'='null'::jsonb AND meta->'revision'='1'::jsonb AND total>0) IS TRUE;
 END IF;
 old_clean:=p_old-ARRAY['created_at','updated_at']; new_clean:=p_new-ARRAY['created_at','updated_at'];
 IF p_kind='edit' THEN
  RETURN mmh_budget_b27_private.check_transition(old_clean,new_clean,tree,o,rev,'edit') IS TRUE;
 END IF;
 -- A conversion must have both the exact server-captured snapshot and a
 -- consumed matching review, created in the same atomic RPC transaction.
 -- No client-provided flag, role membership or GUC constitutes a permit.
 IF NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots s
 JOIN mmh_budget_b27_private.review_receipts r ON r.owner_id=s.owner_id AND r.month_key=s.month_key AND r.prior_token=s.prior_token
 WHERE s.owner_id=o AND s.month_key=v_month_key AND s.converted_token=next_token
 AND s.prior_token::text=p_old->>'budget_write_token' AND s.prior_values=p_old
 AND s.config_graph=graph AND s.config_nested=nested
 AND r.prior_values=old_clean AND r.proposed_values=new_clean
 AND r.config_graph=graph AND r.config_nested=nested
 AND r.currency=p_new->>'currency' AND r.consumed_at IS NOT NULL
 AND r.consumed_at<=r.expires_at AND r.consumed_at>=s.created_at
 AND s.created_at=transaction_timestamp()
 AND NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts rec WHERE rec.owner_id=s.owner_id AND rec.operation_id=s.operation_id)
 ) THEN RETURN false; END IF;
 RETURN mmh_budget_b27_private.check_transition(old_clean,new_clean,tree,o,rev,'convert',old_clean,new_clean) IS TRUE;
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.validate_write(jsonb,jsonb,text)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE
 o uuid; m date; op uuid; tok uuid; old_token uuid; kind text; cur text;
 old_budget public.budgets%ROWTYPE; saved_budget public.budgets%ROWTYPE;
 review_record mmh_budget_b27_private.review_receipts%ROWTYPE;
 old_values jsonb; proposed jsonb; patch jsonb; metadata jsonb; locked jsonb; tree jsonb;
 rev bigint; found_row boolean; snap uuid; rec uuid; personal_total numeric;
BEGIN
 -- This exact candidate cannot write, even if its CHECK were removed.
 -- Removing this literal gate, reconciling both original triggers, creating
 -- a least-privilege caller and enabling an RPC require a distinct review.
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR (p_request->>'owner') IS DISTINCT FROM o::text
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(p_request->'expected') IS DISTINCT FROM 'object'
 OR jsonb_typeof(p_request->'patch') IS DISTINCT FROM 'object'
 OR (p_request->>'month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 m:=((p_request->>'month')||'-01')::date; kind:=p_request->>'kind'; cur:=p_request->>'currency';
 op:=(p_request->>'operationId')::uuid; patch:=p_request->'patch'; metadata:=patch->'m004_child_budget';
 tok:=(patch->>'budget_write_token')::uuid;
 IF kind IS NULL OR kind NOT IN ('create','edit','convert') OR cur IS NULL OR cur NOT IN ('USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD')
 OR op IS NULL OR tok IS NULL OR op=tok OR op='00000000-0000-0000-0000-000000000000'::uuid OR tok='00000000-0000-0000-0000-000000000000'::uuid THEN RETURN jsonb_build_object('status','denied'); END IF;
 -- Existing row first, then config share lock: same order as legacy trigger.
 -- The unique PK protects competing first inserts; deadlocks are not retried.
 SELECT * INTO old_budget FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 found_row:=FOUND;
 IF (kind='create' AND found_row) OR (kind<>'create' AND NOT found_row) THEN RETURN jsonb_build_object('status','conflict'); END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
 tree:=locked->'tree'; rev:=(locked->>'categoryRevision')::bigint;
 IF (p_request#>>'{expected,owner}'=o::text AND p_request#>>'{expected,month}'=to_char(m,'YYYY-MM')
 AND p_request#>>'{expected,currency}'=cur AND p_request#>'{expected,categoryRevision}'=to_jsonb(rev)) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts r WHERE r.owner_id=o AND r.operation_id=op) THEN RETURN jsonb_build_object('status','review-required'); END IF;
 IF (patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb
 AND patch->>'budget_rollup_mode'='leaf-rollup-v1' AND jsonb_typeof(patch->'monthly_amount')='number'
 AND jsonb_typeof(metadata)='object' AND metadata ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (metadata-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND metadata->'version'='1'::jsonb AND metadata->>'owner'=o::text AND metadata->>'month'=to_char(m,'YYYY-MM')
 AND metadata->>'currency'=cur AND metadata->>'parentToken'=tok::text AND metadata->'categoryRevision'=to_jsonb(rev)
 AND jsonb_typeof(metadata->'allocations')='object' AND octet_length(metadata::text)<=500000) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(metadata->'allocations'))>2000 OR mmh_budget_b27_private.check_totals(tree,metadata->'allocations',patch->'category_budgets',patch->'personal_category_budgets',(patch->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT coalesce(sum((j.value::text)::numeric),0) INTO personal_total FROM jsonb_each(patch->'personal_category_budgets') j;
 IF (personal_total+(patch->>'monthly_amount')::numeric)*100>9007199254740991 THEN RETURN jsonb_build_object('status','denied'); END IF;
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',cur)||patch;
 IF kind='create' THEN
  IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR p_request#>'{expected,rowAbsent}' IS DISTINCT FROM 'true'::jsonb
  OR patch->'budget_expected_token' IS DISTINCT FROM 'null'::jsonb OR metadata->'revision' IS DISTINCT FROM '1'::jsonb
  OR (personal_total+(patch->>'monthly_amount')::numeric)=0 THEN RETURN jsonb_build_object('status','denied'); END IF;
 ELSE
  old_token:=old_budget.budget_write_token;
  old_values:=to_jsonb(old_budget)-ARRAY['created_at','updated_at'];
  IF old_budget.currency IS DISTINCT FROM cur OR p_request#>>'{expected,token}' IS DISTINCT FROM old_token::text
  OR p_request#>'{expected,revision}' IS DISTINCT FROM coalesce(nullif(old_values#>'{m004_child_budget,revision}','null'::jsonb),'0'::jsonb)
  THEN RETURN jsonb_build_object('status','conflict'); END IF;
  IF kind='convert' THEN
   IF p_review IS NULL OR p_request#>'{reviewConfirmation,confirm}' IS DISTINCT FROM 'true'::jsonb THEN RETURN jsonb_build_object('status','review-required'); END IF;
   SELECT * INTO review_record FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o AND r.review_id=p_review FOR UPDATE;
   IF NOT FOUND OR review_record.consumed_at IS NOT NULL OR review_record.expires_at<=clock_timestamp()
   OR review_record.month_key IS DISTINCT FROM m OR review_record.currency IS DISTINCT FROM cur OR review_record.prior_token IS DISTINCT FROM old_token
   OR review_record.config_graph IS DISTINCT FROM p_graph OR review_record.config_nested IS DISTINCT FROM p_nested THEN RETURN jsonb_build_object('status','review-required'); END IF;
   IF mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'convert',review_record.prior_values,review_record.proposed_values) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
   snap:=gen_random_uuid();
   INSERT INTO mmh_budget_b27_private.recovery_snapshots(owner_id,month_key,operation_id,snapshot_id,prior_token,converted_token,prior_values,config_graph,config_nested)
   VALUES(o,m,op,snap,old_token,tok,to_jsonb(old_budget),p_graph,p_nested);
   UPDATE mmh_budget_b27_private.review_receipts r SET consumed_at=clock_timestamp() WHERE r.owner_id=o AND r.review_id=p_review;
  ELSE
   IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'edit') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
  END IF;
 END IF;
 -- The existing trigger suite still rejects the new path. Never bypass it.
 IF kind='create' THEN
  INSERT INTO public.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode)
  VALUES(o,m,cur,(patch->>'monthly_amount')::numeric,patch->'category_budgets',patch->'personal_category_budgets',tok,NULL,metadata,'leaf-rollup-v1') RETURNING * INTO saved_budget;
 ELSE
  UPDATE public.budgets b SET monthly_amount=(patch->>'monthly_amount')::numeric,category_budgets=patch->'category_budgets',
   personal_category_budgets=patch->'personal_category_budgets',budget_write_token=tok,budget_expected_token=old_token,
   m004_child_budget=metadata,budget_rollup_mode='leaf-rollup-v1'
   WHERE b.user_id=o AND b.budget_month=m AND b.budget_write_token=old_token RETURNING * INTO saved_budget;
  IF NOT FOUND THEN RAISE EXCEPTION 'B27 write conflict' USING ERRCODE='40001'; END IF;
 END IF;
 IF (to_jsonb(saved_budget)-ARRAY['created_at','updated_at']) IS DISTINCT FROM jsonb_set(proposed,'{budget_expected_token}','null'::jsonb)
 OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 unconfirmed result' USING ERRCODE='23514'; END IF;
 rec:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.operation_receipts(owner_id,month_key,operation_id,receipt_id,operation_kind,currency,next_token,category_revision,result_values,snapshot_id)
 VALUES(o,m,op,rec,kind,cur,tok,rev,to_jsonb(saved_budget),snap);
 RETURN jsonb_build_object('status','committed','receiptId',rec,'operationId',op,'snapshotId',snap);
EXCEPTION WHEN unique_violation OR serialization_failure OR deadlock_detected THEN RETURN jsonb_build_object('status','conflict');
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE o uuid; m date; prior public.budgets%ROWTYPE; locked jsonb; old_values jsonb; proposed jsonb; patch jsonb; rid uuid; rev bigint;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR (p_request->>'owner') IS DISTINCT FROM o::text OR p_request->>'kind' IS DISTINCT FROM 'convert'
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb OR (p_request->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN NULL; END IF;
 m:=((p_request->>'month')||'-01')::date;
 SELECT * INTO prior FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 IF NOT FOUND OR prior.budget_rollup_mode<>'legacy' OR prior.currency IS DISTINCT FROM p_request->>'currency'
 OR prior.budget_write_token::text IS DISTINCT FROM p_request#>>'{expected,token}' THEN RETURN NULL; END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN NULL; END IF;
 rev:=(locked->>'categoryRevision')::bigint;
 IF p_request#>'{expected,categoryRevision}' IS DISTINCT FROM to_jsonb(rev) THEN RETURN NULL; END IF;
 patch:=p_request->'patch';
 IF (jsonb_typeof(patch)='object' AND patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 old_values:=to_jsonb(prior)-ARRAY['created_at','updated_at'];
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',prior.currency)||patch;
 IF mmh_budget_b27_private.check_transition(old_values,proposed,locked->'tree',o,rev,'convert',old_values,proposed) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 -- Bound storage use; no silent deletion of prior reviews. Future cleanup is separate.
 IF (SELECT count(*) FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o)>=100 THEN RETURN jsonb_build_object('status','review-capacity'); END IF;
 rid:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.review_receipts(owner_id,review_id,month_key,currency,prior_token,config_graph,config_nested,prior_values,proposed_values,expires_at)
 VALUES(o,rid,m,prior.currency,prior.budget_write_token,p_graph,p_nested,old_values,proposed,transaction_timestamp()+interval '15 minutes');
 RETURN jsonb_build_object('status','review-ready','reviewId',rid,'before',old_values,'after',proposed,'expiresAt',transaction_timestamp()+interval '15 minutes');
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_prepare_review(jsonb)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE o uuid; g jsonb; n jsonb;
BEGIN
 -- Deliberate literal gate. Enabling requires a separate reviewed change.
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'kind' IS DISTINCT FROM 'convert'
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 -- No lock here: the existing core takes the budget row lock first and
 -- then locks/checks the configuration. A changed graph fails closed.
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.prepare_review_candidate(p_request,g,n);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.b28_prepare_review(jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_commit_once(jsonb,uuid)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE o uuid; g jsonb; n jsonb; k text;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 k:=p_request->>'kind';
 IF k IS NULL OR k NOT IN ('create','edit','convert')
 OR (k='convert') IS DISTINCT FROM (p_review IS NOT NULL)
 OR (k<>'convert' AND p_request ? 'reviewConfirmation')
 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.commit_candidate(p_request,g,n,p_review);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.b28_commit_once(jsonb,uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.session_owner()') AND p.proowner='postgres'::regrole AND p.prosecdef=true AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
 SELECT CASE WHEN mmh_m004_r3_security.session_access_ok() IS TRUE
 AND mmh_n10_security.mfa_access_ok() IS TRUE
 THEN auth.uid() ELSE NULL::uuid END
$r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.session_owner()'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.read_candidate_receipt(uuid)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE o uuid; r mmh_budget_b27_private.operation_receipts%ROWTYPE; current_row public.budgets%ROWTYPE;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN NULL; END IF;
 SELECT * INTO r FROM mmh_budget_b27_private.operation_receipts x WHERE x.owner_id=o AND x.operation_id=p_operation;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO current_row FROM public.budgets b WHERE b.user_id=o AND b.budget_month=r.month_key;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('receipt',jsonb_build_object('status','committed','operationId',r.operation_id,'receiptId',r.receipt_id,'owner',o,
 'month',to_char(r.month_key,'YYYY-MM'),'currency',r.currency,'kind',r.operation_kind,'nextToken',r.next_token,'categoryRevision',r.category_revision,
 'snapshotId',r.snapshot_id,'snapshotCaptured',r.snapshot_id IS NOT NULL),'row',to_jsonb(current_row),'currentMatches',to_jsonb(current_row)=r.result_values);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.read_candidate_receipt(uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_read_receipt(uuid)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE o uuid;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000'::uuid
 THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.read_candidate_receipt(p_operation);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.b28_read_receipt(uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_prepare_review(jsonb)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef=true AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_prepare_review(p_request);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: public.b28_prepare_review(jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_commit_once(jsonb,uuid)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef=true AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_commit_once(p_request,p_review);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: public.b28_commit_once(jsonb,uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_read_receipt(uuid)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef=true AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_read_receipt(p_operation);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: public.b28_read_receipt(uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.check_totals(jsonb,jsonb,jsonb,jsonb,numeric)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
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
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.check_totals(jsonb,jsonb,jsonb,jsonb,numeric)'; END IF;
END $r78_source$;
DO $r78_catalog$
DECLARE r text;
BEGIN
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_budget_b27_private'))<>14
 OR to_regprocedure('mmh_budget_b27_private.check_currency_transition(jsonb,jsonb,jsonb,uuid,bigint,numeric,numeric,jsonb,jsonb)') IS NOT NULL
 OR (SELECT count(*) FROM pg_class WHERE relnamespace=to_regnamespace('mmh_budget_b27_private') AND relkind='r' AND relrowsecurity)<>3
 OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='mmh_budget_b27_private.review_receipts'::regclass AND attname IN ('fx_source_rate','fx_target_rate','fx_operation') AND NOT attisdropped)
 OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname IN ('m004_test_budget_owner','b27_rollup_closed'))
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b28_rollup_modes')
 OR has_column_privilege('mmh_budget_b27_writer','public.budgets','currency','UPDATE')
 THEN RAISE EXCEPTION 'R78 unexpected active baseline'; END IF;
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt'))<>3
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND (a.grantee NOT IN (p.proowner,'authenticated'::regrole) OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR (a.grantee='authenticated'::regrole AND a.is_grantable)))
 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND a.grantee='authenticated'::regrole AND NOT a.is_grantable)<>3
 THEN RAISE EXCEPTION 'R78 public RPC ACL mismatch'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
 IF has_schema_privilege(r,'mmh_budget_b27_private','USAGE') OR pg_has_role(r,'mmh_budget_b27_writer','MEMBER') OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b27_private') AND has_function_privilege(r,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'R78 private role boundary mismatch'; END IF;
 END LOOP;
END $r78_catalog$;
DO $r79_old_constraints$
BEGIN
 IF (SELECT count(*) FROM pg_constraint WHERE conrelid='mmh_budget_b27_private.operation_receipts'::regclass AND contype='c')<>5
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='mmh_budget_b27_private.operation_receipts'::regclass AND conname='operation_receipts_operation_kind_check' AND convalidated AND pg_get_constraintdef(oid)=$oldkind$CHECK ((operation_kind = ANY (ARRAY['create'::text, 'convert'::text, 'edit'::text])))$oldkind$)
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='mmh_budget_b27_private.operation_receipts'::regclass AND conname='operation_receipts_check' AND convalidated AND pg_get_constraintdef(oid)=$oldsnap$CHECK (((operation_kind = 'convert'::text) = (snapshot_id IS NOT NULL)))$oldsnap$)
 THEN RAISE EXCEPTION 'R79 old receipt constraints changed'; END IF;
END $r79_old_constraints$;
CREATE TEMP TABLE mmh_r79_before ON COMMIT DROP AS SELECT md5(jsonb_build_object(
 'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.schemaname,p.tablename,p.policyname) FROM pg_policies p WHERE (p.schemaname='public' AND p.tablename IN ('budgets','personal_configuration')) OR p.schemaname='mmh_budget_b27_private'),
 'triggers',(SELECT jsonb_agg(jsonb_build_array(t.oid,t.tgenabled,pg_get_triggerdef(t.oid)) ORDER BY t.oid) FROM pg_trigger t WHERE t.tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT t.tgisinternal),
 'relations',(SELECT jsonb_agg(jsonb_build_array(c.oid,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity) ORDER BY c.oid) FROM pg_class c WHERE c.oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) OR (c.relnamespace=to_regnamespace('mmh_budget_b27_private') AND c.relkind='r')),
 'columns',(SELECT jsonb_agg(jsonb_build_array(a.attrelid,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attgenerated,a.attidentity,coalesce((SELECT jsonb_agg(jsonb_build_array(x.grantor,x.grantee,x.privilege_type,x.is_grantable) ORDER BY x.grantor,x.grantee,x.privilege_type,x.is_grantable) FROM aclexplode(a.attacl) x WHERE NOT (a.attrelid='public.budgets'::regclass AND a.attname='currency' AND x.grantee='mmh_budget_b27_writer'::regrole AND x.privilege_type='UPDATE')),'[]'::jsonb)) ORDER BY a.attrelid,a.attnum) FROM pg_attribute a WHERE a.attnum>0 AND NOT a.attisdropped AND (a.attrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) OR a.attrelid IN (SELECT oid FROM pg_class WHERE relnamespace=to_regnamespace('mmh_budget_b27_private') AND relkind='r')) AND NOT (a.attrelid='mmh_budget_b27_private.review_receipts'::regclass AND a.attname IN ('fx_source_rate','fx_target_rate','fx_operation'))),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(c.conrelid,c.conname,pg_get_constraintdef(c.oid),c.convalidated) ORDER BY c.conrelid,c.conname) FROM pg_constraint c WHERE (c.conrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) OR c.conrelid IN (SELECT oid FROM pg_class WHERE relnamespace=to_regnamespace('mmh_budget_b27_private') AND relkind='r')) AND NOT (c.conrelid='mmh_budget_b27_private.operation_receipts'::regclass AND c.conname IN ('operation_receipts_check','operation_receipts_operation_kind_check')) AND NOT (c.conrelid='mmh_budget_b27_private.review_receipts'::regclass AND c.conname='b28_fx_review_bundle')),
 'functions',(SELECT jsonb_agg(jsonb_build_array(p.oid,p.proname,p.proowner,p.proacl,p.prosecdef,p.proconfig,p.provolatile,p.prorettype,CASE WHEN n.nspname='mmh_budget_b27_private' AND p.proname IN ('check_transition','validate_write','commit_candidate','prepare_review_candidate','b28_prepare_review','b28_commit_once') THEN NULL ELSE md5(pg_get_functiondef(p.oid)) END) ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='mmh_budget_b27_private' AND p.proname<>'check_currency_transition') OR (n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt','m004_config_guard')) OR (n.nspname,p.proname) IN (('m003_budget_guard_private','guard'),('m003_budget_guard_private','m004_child_guard'),('mmh_m004_r3_security','session_access_ok'),('mmh_n10_security','mfa_access_ok'))),
 'membership',(SELECT jsonb_agg(to_jsonb(m) ORDER BY m.roleid,m.member,m.grantor) FROM pg_auth_members m WHERE m.roleid='mmh_budget_b27_writer'::regrole OR m.member='mmh_budget_b27_writer'::regrole),
 'namespaces',(SELECT jsonb_agg(jsonb_build_array(n.oid,n.nspname,n.nspowner,n.nspacl) ORDER BY n.oid) FROM pg_namespace n WHERE n.nspname IN ('public','mmh_budget_b27_private','mmh_m004_r3_security','mmh_n10_security','m003_budget_guard_private'))
)::text) AS preserved_fingerprint;
ALTER TABLE mmh_budget_b27_private.review_receipts
 ADD COLUMN fx_source_rate numeric,
 ADD COLUMN fx_target_rate numeric,
 ADD COLUMN fx_operation uuid,
 ADD CONSTRAINT b28_fx_review_bundle CHECK ((fx_source_rate IS NULL AND fx_target_rate IS NULL AND fx_operation IS NULL) OR (fx_source_rate IS NOT NULL AND fx_target_rate IS NOT NULL AND fx_operation IS NOT NULL)) NOT VALID;
ALTER TABLE mmh_budget_b27_private.operation_receipts
 DROP CONSTRAINT operation_receipts_operation_kind_check,
 DROP CONSTRAINT operation_receipts_check,
 ADD CONSTRAINT operation_receipts_operation_kind_check CHECK(operation_kind IN ('create','convert','edit','currency')) NOT VALID,
 ADD CONSTRAINT operation_receipts_check CHECK((operation_kind IN ('convert','currency'))=(snapshot_id IS NOT NULL)) NOT VALID;
-- Validation scans only private receipt tables internally; no row contents returned or rewritten.
ALTER TABLE mmh_budget_b27_private.operation_receipts VALIDATE CONSTRAINT operation_receipts_operation_kind_check;
ALTER TABLE mmh_budget_b27_private.operation_receipts VALIDATE CONSTRAINT operation_receipts_check;
ALTER TABLE mmh_budget_b27_private.review_receipts VALIDATE CONSTRAINT b28_fx_review_bundle;
CREATE FUNCTION mmh_budget_b27_private.check_currency_transition(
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
  IF (SELECT count(*) FROM jsonb_object_keys(b->'allocations'))>2000 OR mmh_budget_b27_private.check_totals(tree,b->'allocations',a->'category_budgets',a->'personal_category_budgets',(a->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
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

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.check_transition(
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
 OR mmh_budget_b27_private.check_totals(tree,new_alloc,new_row->'category_budgets',new_row->'personal_category_budgets',(new_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(new_alloc))>2000 OR (SELECT count(*) FROM jsonb_object_keys(old_alloc))>2000 THEN RETURN false; END IF;
 IF operation='edit' THEN
  IF jsonb_typeof(old_row->'monthly_amount') IS DISTINCT FROM 'number'
  OR mmh_budget_b27_private.check_totals(tree,old_alloc,old_row->'category_budgets',old_row->'personal_category_budgets',(old_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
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

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.validate_write(p_old jsonb,p_new jsonb,p_kind text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $validate$
DECLARE
 o uuid; meta jsonb; cfg jsonb; nested jsonb; graph jsonb; tree jsonb; rev bigint;
 old_clean jsonb; new_clean jsonb; total numeric; v_month_key date; next_token uuid;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN false; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR p_new->>'user_id' IS DISTINCT FROM o::text OR p_new->>'budget_rollup_mode' IS DISTINCT FROM 'leaf-rollup-v1'
 OR p_kind IS NULL OR p_kind NOT IN ('create','edit','convert') THEN RETURN false; END IF;
 meta:=p_new->'m004_child_budget'; next_token:=(p_new->>'budget_write_token')::uuid; v_month_key:=(p_new->>'budget_month')::date;
 IF (p_new->>'budget_month'~'^[0-9]{4}-(0[1-9]|1[0-2])-01$' AND p_new->>'currency'~'^[A-Z]{3}$'
 AND next_token IS NOT NULL AND next_token<>'00000000-0000-0000-0000-000000000000'::uuid
 AND jsonb_typeof(meta)='object' AND meta ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (meta-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND meta->'version'='1'::jsonb AND meta->>'owner'=o::text AND meta->>'month'=to_char(v_month_key,'YYYY-MM')
 AND meta->>'currency'=p_new->>'currency' AND meta->>'parentToken'=next_token::text
 AND jsonb_typeof(meta->'revision')='number' AND meta->>'revision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(meta->'categoryRevision')='number' AND meta->>'categoryRevision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(meta->'allocations')='object' AND octet_length(meta::text)<=500000
 AND jsonb_typeof(p_new->'monthly_amount')='number') IS DISTINCT FROM true THEN RETURN false; END IF;
 IF (meta->>'revision')::numeric>9007199254740991 OR (meta->>'categoryRevision')::numeric>9007199254740991 OR (SELECT count(*) FROM jsonb_object_keys(meta->'allocations'))>2000 THEN RETURN false; END IF;
 SELECT pc.config,pc.subcategories_m004 INTO cfg,nested FROM public.personal_configuration pc WHERE pc.user_id=o FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 graph:=cfg->'txHierarchyV11';
 tree:=mmh_budget_b27_private.catalog(o,cfg,nested);
 IF tree IS NULL OR meta->'categoryRevision' IS DISTINCT FROM nested->'revision' THEN RETURN false; END IF;
 rev:=(nested->>'revision')::bigint;
 IF mmh_budget_b27_private.check_totals(tree,meta->'allocations',p_new->'category_budgets',p_new->'personal_category_budgets',(p_new->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 SELECT coalesce(sum((j.value::text)::numeric),0)+(p_new->>'monthly_amount')::numeric INTO total FROM jsonb_each(p_new->'personal_category_budgets') j;
 IF total*100>9007199254740991 THEN RETURN false; END IF;
 IF p_kind='create' THEN
  RETURN (p_old IS NULL AND p_new->'budget_expected_token'='null'::jsonb AND meta->'revision'='1'::jsonb AND total>0) IS TRUE;
 END IF;
 old_clean:=p_old-ARRAY['created_at','updated_at']; new_clean:=p_new-ARRAY['created_at','updated_at'];
 IF p_kind='edit' AND old_clean->>'currency' IS DISTINCT FROM new_clean->>'currency' THEN
  RETURN EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots s
   JOIN mmh_budget_b27_private.review_receipts r ON r.owner_id=s.owner_id AND r.month_key=s.month_key AND r.prior_token=s.prior_token AND r.fx_operation=s.operation_id
   WHERE s.owner_id=o AND s.month_key=v_month_key AND s.converted_token=next_token AND s.prior_token::text=p_old->>'budget_write_token'
   AND s.prior_values=p_old AND s.config_graph=graph AND s.config_nested=nested
   AND r.prior_values=old_clean AND r.proposed_values=new_clean AND r.config_graph=graph AND r.config_nested=nested
   AND r.currency=p_old->>'currency' AND r.consumed_at IS NOT NULL AND r.consumed_at<=r.expires_at AND r.consumed_at>=s.created_at AND s.created_at=transaction_timestamp()
   AND NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts rec WHERE rec.owner_id=s.owner_id AND rec.operation_id=s.operation_id)
   AND mmh_budget_b27_private.check_currency_transition(old_clean,new_clean,tree,o,rev,r.fx_source_rate,r.fx_target_rate,r.prior_values,r.proposed_values) IS TRUE);
 END IF;
 IF p_kind='edit' THEN
  RETURN mmh_budget_b27_private.check_transition(old_clean,new_clean,tree,o,rev,'edit') IS TRUE;
 END IF;
 -- A conversion must have both the exact server-captured snapshot and a
 -- consumed matching review, created in the same atomic RPC transaction.
 -- No client-provided flag, role membership or GUC constitutes a permit.
 IF NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots s
 JOIN mmh_budget_b27_private.review_receipts r ON r.owner_id=s.owner_id AND r.month_key=s.month_key AND r.prior_token=s.prior_token
 WHERE s.owner_id=o AND s.month_key=v_month_key AND s.converted_token=next_token
 AND s.prior_token::text=p_old->>'budget_write_token' AND s.prior_values=p_old
 AND s.config_graph=graph AND s.config_nested=nested
 AND r.prior_values=old_clean AND r.proposed_values=new_clean
 AND r.config_graph=graph AND r.config_nested=nested
 AND r.currency=p_new->>'currency' AND r.consumed_at IS NOT NULL
 AND r.consumed_at<=r.expires_at AND r.consumed_at>=s.created_at
 AND s.created_at=transaction_timestamp()
 AND NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts rec WHERE rec.owner_id=s.owner_id AND rec.operation_id=s.operation_id)
 ) THEN RETURN false; END IF;
 RETURN mmh_budget_b27_private.check_transition(old_clean,new_clean,tree,o,rev,'convert',old_clean,new_clean) IS TRUE;
END $validate$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.commit_candidate(p_request jsonb,p_graph jsonb,p_nested jsonb,p_review uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $r12$
DECLARE
 o uuid; m date; op uuid; tok uuid; old_token uuid; kind text; cur text;
 old_budget public.budgets%ROWTYPE; saved_budget public.budgets%ROWTYPE;
 review_record mmh_budget_b27_private.review_receipts%ROWTYPE;
 old_values jsonb; proposed jsonb; patch jsonb; metadata jsonb; locked jsonb; tree jsonb;
 rev bigint; found_row boolean; snap uuid; rec uuid; personal_total numeric;
BEGIN
 -- This exact candidate cannot write, even if its CHECK were removed.
 -- Removing this literal gate, reconciling both original triggers, creating
 -- a least-privilege caller and enabling an RPC require a distinct review.
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR (p_request->>'owner') IS DISTINCT FROM o::text
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(p_request->'expected') IS DISTINCT FROM 'object'
 OR jsonb_typeof(p_request->'patch') IS DISTINCT FROM 'object'
 OR (p_request->>'month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 m:=((p_request->>'month')||'-01')::date; kind:=p_request->>'kind'; cur:=p_request->>'currency';
 op:=(p_request->>'operationId')::uuid; patch:=p_request->'patch'; metadata:=patch->'m004_child_budget';
 tok:=(patch->>'budget_write_token')::uuid;
 IF kind IS NULL OR kind NOT IN ('create','edit','convert','currency') OR cur IS NULL OR cur NOT IN ('USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD')
 OR op IS NULL OR tok IS NULL OR op=tok OR op='00000000-0000-0000-0000-000000000000'::uuid OR tok='00000000-0000-0000-0000-000000000000'::uuid THEN RETURN jsonb_build_object('status','denied'); END IF;
 -- Existing row first, then config share lock: same order as legacy trigger.
 -- The unique PK protects competing first inserts; deadlocks are not retried.
 SELECT * INTO old_budget FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 found_row:=FOUND;
 IF (kind='create' AND found_row) OR (kind<>'create' AND NOT found_row) THEN RETURN jsonb_build_object('status','conflict'); END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
 tree:=locked->'tree'; rev:=(locked->>'categoryRevision')::bigint;
 IF (p_request#>>'{expected,owner}'=o::text AND p_request#>>'{expected,month}'=to_char(m,'YYYY-MM')
 AND p_request#>>'{expected,currency}'=CASE WHEN kind='currency' THEN old_budget.currency ELSE cur END AND p_request#>'{expected,categoryRevision}'=to_jsonb(rev)) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts r WHERE r.owner_id=o AND r.operation_id=op) THEN RETURN jsonb_build_object('status','review-required'); END IF;
 IF (patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb
 AND patch->>'budget_rollup_mode'='leaf-rollup-v1' AND jsonb_typeof(patch->'monthly_amount')='number'
 AND jsonb_typeof(metadata)='object' AND metadata ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (metadata-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND metadata->'version'='1'::jsonb AND metadata->>'owner'=o::text AND metadata->>'month'=to_char(m,'YYYY-MM')
 AND metadata->>'currency'=cur AND metadata->>'parentToken'=tok::text AND metadata->'categoryRevision'=to_jsonb(rev)
 AND jsonb_typeof(metadata->'allocations')='object' AND octet_length(metadata::text)<=500000) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(metadata->'allocations'))>2000 OR mmh_budget_b27_private.check_totals(tree,metadata->'allocations',patch->'category_budgets',patch->'personal_category_budgets',(patch->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT coalesce(sum((j.value::text)::numeric),0) INTO personal_total FROM jsonb_each(patch->'personal_category_budgets') j;
 IF (personal_total+(patch->>'monthly_amount')::numeric)*100>9007199254740991 THEN RETURN jsonb_build_object('status','denied'); END IF;
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',cur)||patch;
 IF kind='create' THEN
  IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR p_request#>'{expected,rowAbsent}' IS DISTINCT FROM 'true'::jsonb
  OR patch->'budget_expected_token' IS DISTINCT FROM 'null'::jsonb OR metadata->'revision' IS DISTINCT FROM '1'::jsonb
  OR (personal_total+(patch->>'monthly_amount')::numeric)=0 THEN RETURN jsonb_build_object('status','denied'); END IF;
 ELSE
  old_token:=old_budget.budget_write_token;
  old_values:=to_jsonb(old_budget)-ARRAY['created_at','updated_at'];
  IF ((kind='currency' AND old_budget.currency=cur) OR (kind<>'currency' AND old_budget.currency IS DISTINCT FROM cur)) OR p_request#>>'{expected,token}' IS DISTINCT FROM old_token::text
  OR p_request#>'{expected,revision}' IS DISTINCT FROM coalesce(nullif(old_values#>'{m004_child_budget,revision}','null'::jsonb),'0'::jsonb)
  THEN RETURN jsonb_build_object('status','conflict'); END IF;
  IF kind IN ('convert','currency') THEN
   IF p_review IS NULL OR p_request#>'{reviewConfirmation,confirm}' IS DISTINCT FROM 'true'::jsonb THEN RETURN jsonb_build_object('status','review-required'); END IF;
   SELECT * INTO review_record FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o AND r.review_id=p_review FOR UPDATE;
   IF NOT FOUND OR review_record.consumed_at IS NOT NULL OR review_record.expires_at<=clock_timestamp()
   OR review_record.month_key IS DISTINCT FROM m OR review_record.currency IS DISTINCT FROM old_budget.currency OR review_record.prior_token IS DISTINCT FROM old_token
   OR review_record.config_graph IS DISTINCT FROM p_graph OR review_record.config_nested IS DISTINCT FROM p_nested THEN RETURN jsonb_build_object('status','review-required'); END IF;
   IF kind='currency' THEN
    IF review_record.fx_operation IS DISTINCT FROM op OR jsonb_typeof(p_request#>'{fx,sourceRate}') IS DISTINCT FROM 'number' OR jsonb_typeof(p_request#>'{fx,targetRate}') IS DISTINCT FROM 'number'
    OR (p_request#>>'{fx,sourceRate}')::numeric IS DISTINCT FROM review_record.fx_source_rate OR (p_request#>>'{fx,targetRate}')::numeric IS DISTINCT FROM review_record.fx_target_rate
    OR mmh_budget_b27_private.check_currency_transition(old_values,proposed,tree,o,rev,review_record.fx_source_rate,review_record.fx_target_rate,review_record.prior_values,review_record.proposed_values) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
   ELSE
    IF review_record.fx_operation IS NOT NULL OR mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'convert',review_record.prior_values,review_record.proposed_values) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
   END IF;
   snap:=gen_random_uuid();
   INSERT INTO mmh_budget_b27_private.recovery_snapshots(owner_id,month_key,operation_id,snapshot_id,prior_token,converted_token,prior_values,config_graph,config_nested)
   VALUES(o,m,op,snap,old_token,tok,to_jsonb(old_budget),p_graph,p_nested);
   UPDATE mmh_budget_b27_private.review_receipts r SET consumed_at=clock_timestamp() WHERE r.owner_id=o AND r.review_id=p_review;
  ELSE
   IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'edit') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
  END IF;
 END IF;
 -- The existing trigger suite still rejects the new path. Never bypass it.
 IF kind='create' THEN
  INSERT INTO public.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode)
  VALUES(o,m,cur,(patch->>'monthly_amount')::numeric,patch->'category_budgets',patch->'personal_category_budgets',tok,NULL,metadata,'leaf-rollup-v1') RETURNING * INTO saved_budget;
 ELSE
  UPDATE public.budgets b SET currency=cur,monthly_amount=(patch->>'monthly_amount')::numeric,category_budgets=patch->'category_budgets',
   personal_category_budgets=patch->'personal_category_budgets',budget_write_token=tok,budget_expected_token=old_token,
   m004_child_budget=metadata,budget_rollup_mode='leaf-rollup-v1'
   WHERE b.user_id=o AND b.budget_month=m AND b.budget_write_token=old_token RETURNING * INTO saved_budget;
  IF NOT FOUND THEN RAISE EXCEPTION 'B27 write conflict' USING ERRCODE='40001'; END IF;
 END IF;
 IF (to_jsonb(saved_budget)-ARRAY['created_at','updated_at']) IS DISTINCT FROM jsonb_set(proposed,'{budget_expected_token}','null'::jsonb)
 OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 unconfirmed result' USING ERRCODE='23514'; END IF;
 rec:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.operation_receipts(owner_id,month_key,operation_id,receipt_id,operation_kind,currency,next_token,category_revision,result_values,snapshot_id)
 VALUES(o,m,op,rec,kind,cur,tok,rev,to_jsonb(saved_budget),snap);
 RETURN jsonb_build_object('status','committed','receiptId',rec,'operationId',op,'snapshotId',snap);
EXCEPTION WHEN unique_violation OR serialization_failure OR deadlock_detected THEN RETURN jsonb_build_object('status','conflict');
END $r12$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.prepare_review_candidate(p_request jsonb,p_graph jsonb,p_nested jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $review$
DECLARE o uuid; m date; prior public.budgets%ROWTYPE; locked jsonb; old_values jsonb; proposed jsonb; patch jsonb; rid uuid; rev bigint; k text; target text; source_rate numeric; target_rate numeric; op uuid;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR (p_request->>'owner') IS DISTINCT FROM o::text OR (p_request->>'kind' IN ('convert','currency')) IS DISTINCT FROM true
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb OR (p_request->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN NULL; END IF;
 m:=((p_request->>'month')||'-01')::date; k:=p_request->>'kind'; target:=p_request->>'currency';
 SELECT * INTO prior FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 IF NOT FOUND OR (k='convert' AND (prior.budget_rollup_mode<>'legacy' OR prior.currency IS DISTINCT FROM target)) OR (k='currency' AND (prior.budget_rollup_mode<>'leaf-rollup-v1' OR prior.currency=target))
 OR prior.budget_write_token::text IS DISTINCT FROM p_request#>>'{expected,token}' THEN RETURN NULL; END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN NULL; END IF;
 rev:=(locked->>'categoryRevision')::bigint;
 IF p_request#>'{expected,categoryRevision}' IS DISTINCT FROM to_jsonb(rev) THEN RETURN NULL; END IF;
 patch:=p_request->'patch';
 IF (jsonb_typeof(patch)='object' AND patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 old_values:=to_jsonb(prior)-ARRAY['created_at','updated_at'];
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',target)||patch;
 IF k='currency' THEN
  IF (p_request#>>'{expected,owner}'=o::text AND p_request#>>'{expected,month}'=to_char(m,'YYYY-MM') AND p_request#>>'{expected,currency}'=prior.currency
    AND p_request#>'{expected,revision}'=prior.m004_child_budget->'revision' AND jsonb_typeof(p_request#>'{fx,sourceRate}')='number' AND jsonb_typeof(p_request#>'{fx,targetRate}')='number') IS DISTINCT FROM true THEN RETURN NULL; END IF;
  op:=(p_request->>'operationId')::uuid; source_rate:=(p_request#>>'{fx,sourceRate}')::numeric; target_rate:=(p_request#>>'{fx,targetRate}')::numeric;
  IF op IS NULL OR op='00000000-0000-0000-0000-000000000000'::uuid OR op=(patch->>'budget_write_token')::uuid OR op=prior.budget_write_token
   OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts r WHERE r.owner_id=o AND r.operation_id=op)
   OR mmh_budget_b27_private.check_currency_transition(old_values,proposed,locked->'tree',o,rev,source_rate,target_rate,old_values,proposed) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 ELSE
  IF mmh_budget_b27_private.check_transition(old_values,proposed,locked->'tree',o,rev,'convert',old_values,proposed) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 END IF;
 -- Bound storage use; no silent deletion of prior reviews. Future cleanup is separate.
 IF (SELECT count(*) FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o)>=100 THEN RETURN jsonb_build_object('status','review-capacity'); END IF;
 rid:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.review_receipts(owner_id,review_id,month_key,currency,prior_token,config_graph,config_nested,prior_values,proposed_values,expires_at,fx_source_rate,fx_target_rate,fx_operation)
 VALUES(o,rid,m,prior.currency,prior.budget_write_token,p_graph,p_nested,old_values,proposed,transaction_timestamp()+interval '15 minutes',source_rate,target_rate,op);
 RETURN jsonb_build_object('status','review-ready','reviewId',rid,'before',old_values,'after',proposed,'expiresAt',transaction_timestamp()+interval '15 minutes')||CASE WHEN k='currency' THEN jsonb_build_object('fx',jsonb_build_object('sourceRate',source_rate,'targetRate',target_rate),'operationId',op) ELSE '{}'::jsonb END;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN NULL;
END $review$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.b28_prepare_review(p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid; g jsonb; n jsonb;
BEGIN
 -- Deliberate literal gate. Enabling requires a separate reviewed change.
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR (p_request->>'kind' IN ('convert','currency')) IS DISTINCT FROM true
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 -- No lock here: the existing core takes the budget row lock first and
 -- then locks/checks the configuration. A changed graph fails closed.
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.prepare_review_candidate(p_request,g,n);
END $fn$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.b28_commit_once(p_request jsonb,p_review uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid; g jsonb; n jsonb; k text;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 k:=p_request->>'kind';
 IF k IS NULL OR k NOT IN ('create','edit','convert','currency')
 OR (k IN ('convert','currency')) IS DISTINCT FROM (p_review IS NOT NULL)
 OR (k NOT IN ('convert','currency') AND p_request ? 'reviewConfirmation')
 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.commit_candidate(p_request,g,n,p_review);
END $fn$;
REVOKE ALL ON FUNCTION mmh_budget_b27_private.check_currency_transition(jsonb,jsonb,jsonb,uuid,bigint,numeric,numeric,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.check_currency_transition(jsonb,jsonb,jsonb,uuid,bigint,numeric,numeric,jsonb,jsonb) TO mmh_budget_b27_writer;
GRANT UPDATE(currency) ON public.budgets TO mmh_budget_b27_writer;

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
DO $r78_source$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.check_transition(jsonb,jsonb,jsonb,uuid,bigint,text,jsonb,jsonb)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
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
 OR mmh_budget_b27_private.check_totals(tree,new_alloc,new_row->'category_budgets',new_row->'personal_category_budgets',(new_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(new_alloc))>2000 OR (SELECT count(*) FROM jsonb_object_keys(old_alloc))>2000 THEN RETURN false; END IF;
 IF operation='edit' THEN
  IF jsonb_typeof(old_row->'monthly_amount') IS DISTINCT FROM 'number'
  OR mmh_budget_b27_private.check_totals(tree,old_alloc,old_row->'category_budgets',old_row->'personal_category_budgets',(old_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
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
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.check_transition(jsonb,jsonb,jsonb,uuid,bigint,text,jsonb,jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.validate_write(jsonb,jsonb,text)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE
 o uuid; meta jsonb; cfg jsonb; nested jsonb; graph jsonb; tree jsonb; rev bigint;
 old_clean jsonb; new_clean jsonb; total numeric; v_month_key date; next_token uuid;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN false; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR p_new->>'user_id' IS DISTINCT FROM o::text OR p_new->>'budget_rollup_mode' IS DISTINCT FROM 'leaf-rollup-v1'
 OR p_kind IS NULL OR p_kind NOT IN ('create','edit','convert') THEN RETURN false; END IF;
 meta:=p_new->'m004_child_budget'; next_token:=(p_new->>'budget_write_token')::uuid; v_month_key:=(p_new->>'budget_month')::date;
 IF (p_new->>'budget_month'~'^[0-9]{4}-(0[1-9]|1[0-2])-01$' AND p_new->>'currency'~'^[A-Z]{3}$'
 AND next_token IS NOT NULL AND next_token<>'00000000-0000-0000-0000-000000000000'::uuid
 AND jsonb_typeof(meta)='object' AND meta ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (meta-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND meta->'version'='1'::jsonb AND meta->>'owner'=o::text AND meta->>'month'=to_char(v_month_key,'YYYY-MM')
 AND meta->>'currency'=p_new->>'currency' AND meta->>'parentToken'=next_token::text
 AND jsonb_typeof(meta->'revision')='number' AND meta->>'revision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(meta->'categoryRevision')='number' AND meta->>'categoryRevision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(meta->'allocations')='object' AND octet_length(meta::text)<=500000
 AND jsonb_typeof(p_new->'monthly_amount')='number') IS DISTINCT FROM true THEN RETURN false; END IF;
 IF (meta->>'revision')::numeric>9007199254740991 OR (meta->>'categoryRevision')::numeric>9007199254740991 OR (SELECT count(*) FROM jsonb_object_keys(meta->'allocations'))>2000 THEN RETURN false; END IF;
 SELECT pc.config,pc.subcategories_m004 INTO cfg,nested FROM public.personal_configuration pc WHERE pc.user_id=o FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 graph:=cfg->'txHierarchyV11';
 tree:=mmh_budget_b27_private.catalog(o,cfg,nested);
 IF tree IS NULL OR meta->'categoryRevision' IS DISTINCT FROM nested->'revision' THEN RETURN false; END IF;
 rev:=(nested->>'revision')::bigint;
 IF mmh_budget_b27_private.check_totals(tree,meta->'allocations',p_new->'category_budgets',p_new->'personal_category_budgets',(p_new->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 SELECT coalesce(sum((j.value::text)::numeric),0)+(p_new->>'monthly_amount')::numeric INTO total FROM jsonb_each(p_new->'personal_category_budgets') j;
 IF total*100>9007199254740991 THEN RETURN false; END IF;
 IF p_kind='create' THEN
  RETURN (p_old IS NULL AND p_new->'budget_expected_token'='null'::jsonb AND meta->'revision'='1'::jsonb AND total>0) IS TRUE;
 END IF;
 old_clean:=p_old-ARRAY['created_at','updated_at']; new_clean:=p_new-ARRAY['created_at','updated_at'];
 IF p_kind='edit' AND old_clean->>'currency' IS DISTINCT FROM new_clean->>'currency' THEN
  RETURN EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots s
   JOIN mmh_budget_b27_private.review_receipts r ON r.owner_id=s.owner_id AND r.month_key=s.month_key AND r.prior_token=s.prior_token AND r.fx_operation=s.operation_id
   WHERE s.owner_id=o AND s.month_key=v_month_key AND s.converted_token=next_token AND s.prior_token::text=p_old->>'budget_write_token'
   AND s.prior_values=p_old AND s.config_graph=graph AND s.config_nested=nested
   AND r.prior_values=old_clean AND r.proposed_values=new_clean AND r.config_graph=graph AND r.config_nested=nested
   AND r.currency=p_old->>'currency' AND r.consumed_at IS NOT NULL AND r.consumed_at<=r.expires_at AND r.consumed_at>=s.created_at AND s.created_at=transaction_timestamp()
   AND NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts rec WHERE rec.owner_id=s.owner_id AND rec.operation_id=s.operation_id)
   AND mmh_budget_b27_private.check_currency_transition(old_clean,new_clean,tree,o,rev,r.fx_source_rate,r.fx_target_rate,r.prior_values,r.proposed_values) IS TRUE);
 END IF;
 IF p_kind='edit' THEN
  RETURN mmh_budget_b27_private.check_transition(old_clean,new_clean,tree,o,rev,'edit') IS TRUE;
 END IF;
 -- A conversion must have both the exact server-captured snapshot and a
 -- consumed matching review, created in the same atomic RPC transaction.
 -- No client-provided flag, role membership or GUC constitutes a permit.
 IF NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots s
 JOIN mmh_budget_b27_private.review_receipts r ON r.owner_id=s.owner_id AND r.month_key=s.month_key AND r.prior_token=s.prior_token
 WHERE s.owner_id=o AND s.month_key=v_month_key AND s.converted_token=next_token
 AND s.prior_token::text=p_old->>'budget_write_token' AND s.prior_values=p_old
 AND s.config_graph=graph AND s.config_nested=nested
 AND r.prior_values=old_clean AND r.proposed_values=new_clean
 AND r.config_graph=graph AND r.config_nested=nested
 AND r.currency=p_new->>'currency' AND r.consumed_at IS NOT NULL
 AND r.consumed_at<=r.expires_at AND r.consumed_at>=s.created_at
 AND s.created_at=transaction_timestamp()
 AND NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts rec WHERE rec.owner_id=s.owner_id AND rec.operation_id=s.operation_id)
 ) THEN RETURN false; END IF;
 RETURN mmh_budget_b27_private.check_transition(old_clean,new_clean,tree,o,rev,'convert',old_clean,new_clean) IS TRUE;
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.validate_write(jsonb,jsonb,text)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE
 o uuid; m date; op uuid; tok uuid; old_token uuid; kind text; cur text;
 old_budget public.budgets%ROWTYPE; saved_budget public.budgets%ROWTYPE;
 review_record mmh_budget_b27_private.review_receipts%ROWTYPE;
 old_values jsonb; proposed jsonb; patch jsonb; metadata jsonb; locked jsonb; tree jsonb;
 rev bigint; found_row boolean; snap uuid; rec uuid; personal_total numeric;
BEGIN
 -- This exact candidate cannot write, even if its CHECK were removed.
 -- Removing this literal gate, reconciling both original triggers, creating
 -- a least-privilege caller and enabling an RPC require a distinct review.
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR (p_request->>'owner') IS DISTINCT FROM o::text
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(p_request->'expected') IS DISTINCT FROM 'object'
 OR jsonb_typeof(p_request->'patch') IS DISTINCT FROM 'object'
 OR (p_request->>'month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 m:=((p_request->>'month')||'-01')::date; kind:=p_request->>'kind'; cur:=p_request->>'currency';
 op:=(p_request->>'operationId')::uuid; patch:=p_request->'patch'; metadata:=patch->'m004_child_budget';
 tok:=(patch->>'budget_write_token')::uuid;
 IF kind IS NULL OR kind NOT IN ('create','edit','convert','currency') OR cur IS NULL OR cur NOT IN ('USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD')
 OR op IS NULL OR tok IS NULL OR op=tok OR op='00000000-0000-0000-0000-000000000000'::uuid OR tok='00000000-0000-0000-0000-000000000000'::uuid THEN RETURN jsonb_build_object('status','denied'); END IF;
 -- Existing row first, then config share lock: same order as legacy trigger.
 -- The unique PK protects competing first inserts; deadlocks are not retried.
 SELECT * INTO old_budget FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 found_row:=FOUND;
 IF (kind='create' AND found_row) OR (kind<>'create' AND NOT found_row) THEN RETURN jsonb_build_object('status','conflict'); END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
 tree:=locked->'tree'; rev:=(locked->>'categoryRevision')::bigint;
 IF (p_request#>>'{expected,owner}'=o::text AND p_request#>>'{expected,month}'=to_char(m,'YYYY-MM')
 AND p_request#>>'{expected,currency}'=CASE WHEN kind='currency' THEN old_budget.currency ELSE cur END AND p_request#>'{expected,categoryRevision}'=to_jsonb(rev)) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts r WHERE r.owner_id=o AND r.operation_id=op) THEN RETURN jsonb_build_object('status','review-required'); END IF;
 IF (patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb
 AND patch->>'budget_rollup_mode'='leaf-rollup-v1' AND jsonb_typeof(patch->'monthly_amount')='number'
 AND jsonb_typeof(metadata)='object' AND metadata ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (metadata-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND metadata->'version'='1'::jsonb AND metadata->>'owner'=o::text AND metadata->>'month'=to_char(m,'YYYY-MM')
 AND metadata->>'currency'=cur AND metadata->>'parentToken'=tok::text AND metadata->'categoryRevision'=to_jsonb(rev)
 AND jsonb_typeof(metadata->'allocations')='object' AND octet_length(metadata::text)<=500000) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(metadata->'allocations'))>2000 OR mmh_budget_b27_private.check_totals(tree,metadata->'allocations',patch->'category_budgets',patch->'personal_category_budgets',(patch->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT coalesce(sum((j.value::text)::numeric),0) INTO personal_total FROM jsonb_each(patch->'personal_category_budgets') j;
 IF (personal_total+(patch->>'monthly_amount')::numeric)*100>9007199254740991 THEN RETURN jsonb_build_object('status','denied'); END IF;
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',cur)||patch;
 IF kind='create' THEN
  IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR p_request#>'{expected,rowAbsent}' IS DISTINCT FROM 'true'::jsonb
  OR patch->'budget_expected_token' IS DISTINCT FROM 'null'::jsonb OR metadata->'revision' IS DISTINCT FROM '1'::jsonb
  OR (personal_total+(patch->>'monthly_amount')::numeric)=0 THEN RETURN jsonb_build_object('status','denied'); END IF;
 ELSE
  old_token:=old_budget.budget_write_token;
  old_values:=to_jsonb(old_budget)-ARRAY['created_at','updated_at'];
  IF ((kind='currency' AND old_budget.currency=cur) OR (kind<>'currency' AND old_budget.currency IS DISTINCT FROM cur)) OR p_request#>>'{expected,token}' IS DISTINCT FROM old_token::text
  OR p_request#>'{expected,revision}' IS DISTINCT FROM coalesce(nullif(old_values#>'{m004_child_budget,revision}','null'::jsonb),'0'::jsonb)
  THEN RETURN jsonb_build_object('status','conflict'); END IF;
  IF kind IN ('convert','currency') THEN
   IF p_review IS NULL OR p_request#>'{reviewConfirmation,confirm}' IS DISTINCT FROM 'true'::jsonb THEN RETURN jsonb_build_object('status','review-required'); END IF;
   SELECT * INTO review_record FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o AND r.review_id=p_review FOR UPDATE;
   IF NOT FOUND OR review_record.consumed_at IS NOT NULL OR review_record.expires_at<=clock_timestamp()
   OR review_record.month_key IS DISTINCT FROM m OR review_record.currency IS DISTINCT FROM old_budget.currency OR review_record.prior_token IS DISTINCT FROM old_token
   OR review_record.config_graph IS DISTINCT FROM p_graph OR review_record.config_nested IS DISTINCT FROM p_nested THEN RETURN jsonb_build_object('status','review-required'); END IF;
   IF kind='currency' THEN
    IF review_record.fx_operation IS DISTINCT FROM op OR jsonb_typeof(p_request#>'{fx,sourceRate}') IS DISTINCT FROM 'number' OR jsonb_typeof(p_request#>'{fx,targetRate}') IS DISTINCT FROM 'number'
    OR (p_request#>>'{fx,sourceRate}')::numeric IS DISTINCT FROM review_record.fx_source_rate OR (p_request#>>'{fx,targetRate}')::numeric IS DISTINCT FROM review_record.fx_target_rate
    OR mmh_budget_b27_private.check_currency_transition(old_values,proposed,tree,o,rev,review_record.fx_source_rate,review_record.fx_target_rate,review_record.prior_values,review_record.proposed_values) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
   ELSE
    IF review_record.fx_operation IS NOT NULL OR mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'convert',review_record.prior_values,review_record.proposed_values) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
   END IF;
   snap:=gen_random_uuid();
   INSERT INTO mmh_budget_b27_private.recovery_snapshots(owner_id,month_key,operation_id,snapshot_id,prior_token,converted_token,prior_values,config_graph,config_nested)
   VALUES(o,m,op,snap,old_token,tok,to_jsonb(old_budget),p_graph,p_nested);
   UPDATE mmh_budget_b27_private.review_receipts r SET consumed_at=clock_timestamp() WHERE r.owner_id=o AND r.review_id=p_review;
  ELSE
   IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'edit') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
  END IF;
 END IF;
 -- The existing trigger suite still rejects the new path. Never bypass it.
 IF kind='create' THEN
  INSERT INTO public.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode)
  VALUES(o,m,cur,(patch->>'monthly_amount')::numeric,patch->'category_budgets',patch->'personal_category_budgets',tok,NULL,metadata,'leaf-rollup-v1') RETURNING * INTO saved_budget;
 ELSE
  UPDATE public.budgets b SET currency=cur,monthly_amount=(patch->>'monthly_amount')::numeric,category_budgets=patch->'category_budgets',
   personal_category_budgets=patch->'personal_category_budgets',budget_write_token=tok,budget_expected_token=old_token,
   m004_child_budget=metadata,budget_rollup_mode='leaf-rollup-v1'
   WHERE b.user_id=o AND b.budget_month=m AND b.budget_write_token=old_token RETURNING * INTO saved_budget;
  IF NOT FOUND THEN RAISE EXCEPTION 'B27 write conflict' USING ERRCODE='40001'; END IF;
 END IF;
 IF (to_jsonb(saved_budget)-ARRAY['created_at','updated_at']) IS DISTINCT FROM jsonb_set(proposed,'{budget_expected_token}','null'::jsonb)
 OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 unconfirmed result' USING ERRCODE='23514'; END IF;
 rec:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.operation_receipts(owner_id,month_key,operation_id,receipt_id,operation_kind,currency,next_token,category_revision,result_values,snapshot_id)
 VALUES(o,m,op,rec,kind,cur,tok,rev,to_jsonb(saved_budget),snap);
 RETURN jsonb_build_object('status','committed','receiptId',rec,'operationId',op,'snapshotId',snap);
EXCEPTION WHEN unique_violation OR serialization_failure OR deadlock_detected THEN RETURN jsonb_build_object('status','conflict');
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE o uuid; m date; prior public.budgets%ROWTYPE; locked jsonb; old_values jsonb; proposed jsonb; patch jsonb; rid uuid; rev bigint; k text; target text; source_rate numeric; target_rate numeric; op uuid;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR (p_request->>'owner') IS DISTINCT FROM o::text OR (p_request->>'kind' IN ('convert','currency')) IS DISTINCT FROM true
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb OR (p_request->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN NULL; END IF;
 m:=((p_request->>'month')||'-01')::date; k:=p_request->>'kind'; target:=p_request->>'currency';
 SELECT * INTO prior FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 IF NOT FOUND OR (k='convert' AND (prior.budget_rollup_mode<>'legacy' OR prior.currency IS DISTINCT FROM target)) OR (k='currency' AND (prior.budget_rollup_mode<>'leaf-rollup-v1' OR prior.currency=target))
 OR prior.budget_write_token::text IS DISTINCT FROM p_request#>>'{expected,token}' THEN RETURN NULL; END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN NULL; END IF;
 rev:=(locked->>'categoryRevision')::bigint;
 IF p_request#>'{expected,categoryRevision}' IS DISTINCT FROM to_jsonb(rev) THEN RETURN NULL; END IF;
 patch:=p_request->'patch';
 IF (jsonb_typeof(patch)='object' AND patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 old_values:=to_jsonb(prior)-ARRAY['created_at','updated_at'];
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',target)||patch;
 IF k='currency' THEN
  IF (p_request#>>'{expected,owner}'=o::text AND p_request#>>'{expected,month}'=to_char(m,'YYYY-MM') AND p_request#>>'{expected,currency}'=prior.currency
    AND p_request#>'{expected,revision}'=prior.m004_child_budget->'revision' AND jsonb_typeof(p_request#>'{fx,sourceRate}')='number' AND jsonb_typeof(p_request#>'{fx,targetRate}')='number') IS DISTINCT FROM true THEN RETURN NULL; END IF;
  op:=(p_request->>'operationId')::uuid; source_rate:=(p_request#>>'{fx,sourceRate}')::numeric; target_rate:=(p_request#>>'{fx,targetRate}')::numeric;
  IF op IS NULL OR op='00000000-0000-0000-0000-000000000000'::uuid OR op=(patch->>'budget_write_token')::uuid OR op=prior.budget_write_token
   OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts r WHERE r.owner_id=o AND r.operation_id=op)
   OR mmh_budget_b27_private.check_currency_transition(old_values,proposed,locked->'tree',o,rev,source_rate,target_rate,old_values,proposed) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 ELSE
  IF mmh_budget_b27_private.check_transition(old_values,proposed,locked->'tree',o,rev,'convert',old_values,proposed) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 END IF;
 -- Bound storage use; no silent deletion of prior reviews. Future cleanup is separate.
 IF (SELECT count(*) FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o)>=100 THEN RETURN jsonb_build_object('status','review-capacity'); END IF;
 rid:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.review_receipts(owner_id,review_id,month_key,currency,prior_token,config_graph,config_nested,prior_values,proposed_values,expires_at,fx_source_rate,fx_target_rate,fx_operation)
 VALUES(o,rid,m,prior.currency,prior.budget_write_token,p_graph,p_nested,old_values,proposed,transaction_timestamp()+interval '15 minutes',source_rate,target_rate,op);
 RETURN jsonb_build_object('status','review-ready','reviewId',rid,'before',old_values,'after',proposed,'expiresAt',transaction_timestamp()+interval '15 minutes')||CASE WHEN k='currency' THEN jsonb_build_object('fx',jsonb_build_object('sourceRate',source_rate,'targetRate',target_rate),'operationId',op) ELSE '{}'::jsonb END;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN NULL;
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_prepare_review(jsonb)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE o uuid; g jsonb; n jsonb;
BEGIN
 -- Deliberate literal gate. Enabling requires a separate reviewed change.
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR (p_request->>'kind' IN ('convert','currency')) IS DISTINCT FROM true
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 -- No lock here: the existing core takes the budget row lock first and
 -- then locks/checks the configuration. A changed graph fails closed.
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.prepare_review_candidate(p_request,g,n);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.b28_prepare_review(jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_commit_once(jsonb,uuid)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE o uuid; g jsonb; n jsonb; k text;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 k:=p_request->>'kind';
 IF k IS NULL OR k NOT IN ('create','edit','convert','currency')
 OR (k IN ('convert','currency')) IS DISTINCT FROM (p_review IS NOT NULL)
 OR (k NOT IN ('convert','currency') AND p_request ? 'reviewConfirmation')
 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.commit_candidate(p_request,g,n,p_review);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.b28_commit_once(jsonb,uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.session_owner()') AND p.proowner='postgres'::regrole AND p.prosecdef=true AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
 SELECT CASE WHEN mmh_m004_r3_security.session_access_ok() IS TRUE
 AND mmh_n10_security.mfa_access_ok() IS TRUE
 THEN auth.uid() ELSE NULL::uuid END
$r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.session_owner()'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.read_candidate_receipt(uuid)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE o uuid; r mmh_budget_b27_private.operation_receipts%ROWTYPE; current_row public.budgets%ROWTYPE;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN NULL; END IF;
 SELECT * INTO r FROM mmh_budget_b27_private.operation_receipts x WHERE x.owner_id=o AND x.operation_id=p_operation;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO current_row FROM public.budgets b WHERE b.user_id=o AND b.budget_month=r.month_key;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('receipt',jsonb_build_object('status','committed','operationId',r.operation_id,'receiptId',r.receipt_id,'owner',o,
 'month',to_char(r.month_key,'YYYY-MM'),'currency',r.currency,'kind',r.operation_kind,'nextToken',r.next_token,'categoryRevision',r.category_revision,
 'snapshotId',r.snapshot_id,'snapshotCaptured',r.snapshot_id IS NOT NULL),'row',to_jsonb(current_row),'currentMatches',to_jsonb(current_row)=r.result_values);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.read_candidate_receipt(uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_read_receipt(uuid)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
DECLARE o uuid;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000'::uuid
 THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.read_candidate_receipt(p_operation);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.b28_read_receipt(uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_prepare_review(jsonb)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef=true AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_prepare_review(p_request);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: public.b28_prepare_review(jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_commit_once(jsonb,uuid)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef=true AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_commit_once(p_request,p_review);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: public.b28_commit_once(jsonb,uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_read_receipt(uuid)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef=true AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_read_receipt(p_operation);
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: public.b28_read_receipt(uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.check_totals(jsonb,jsonb,jsonb,jsonb,numeric)') AND p.proowner='postgres'::regrole AND p.prosecdef=false AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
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
END $r78_body$) THEN RAISE EXCEPTION 'R78 source mismatch: mmh_budget_b27_private.check_totals(jsonb,jsonb,jsonb,jsonb,numeric)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.check_currency_transition(jsonb,jsonb,jsonb,uuid,bigint,numeric,numeric,jsonb,jsonb)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r78_body$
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
  IF (SELECT count(*) FROM jsonb_object_keys(b->'allocations'))>2000 OR mmh_budget_b27_private.check_totals(tree,b->'allocations',a->'category_budgets',a->'personal_category_budgets',(a->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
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
END $r78_body$) THEN RAISE EXCEPTION 'R79 currency guard source mismatch'; END IF;
END $r78_source$;
DO $r78_catalog$
DECLARE r text;
BEGIN
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_budget_b27_private'))<>15
 OR to_regprocedure('mmh_budget_b27_private.check_currency_transition(jsonb,jsonb,jsonb,uuid,bigint,numeric,numeric,jsonb,jsonb)') IS NULL
 OR (SELECT count(*) FROM pg_class WHERE relnamespace=to_regnamespace('mmh_budget_b27_private') AND relkind='r' AND relrowsecurity)<>3
 OR (SELECT count(*) FROM pg_attribute WHERE attrelid='mmh_budget_b27_private.review_receipts'::regclass AND NOT attisdropped AND NOT attnotnull AND ((attname IN ('fx_source_rate','fx_target_rate') AND atttypid='numeric'::regtype) OR (attname='fx_operation' AND atttypid='uuid'::regtype)))<>3
 OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname IN ('m004_test_budget_owner','b27_rollup_closed'))
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b28_rollup_modes')
 OR NOT has_column_privilege('mmh_budget_b27_writer','public.budgets','currency','UPDATE')
 THEN RAISE EXCEPTION 'R78 unexpected active baseline'; END IF;
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt'))<>3
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND (a.grantee NOT IN (p.proowner,'authenticated'::regrole) OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR (a.grantee='authenticated'::regrole AND a.is_grantable)))
 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND a.grantee='authenticated'::regrole AND NOT a.is_grantable)<>3
 THEN RAISE EXCEPTION 'R78 public RPC ACL mismatch'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
 IF has_schema_privilege(r,'mmh_budget_b27_private','USAGE') OR pg_has_role(r,'mmh_budget_b27_writer','MEMBER') OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b27_private') AND has_function_privilege(r,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'R78 private role boundary mismatch'; END IF;
 END LOOP;
END $r78_catalog$;
DO $r79_post$
DECLARE f oid:=to_regprocedure('mmh_budget_b27_private.check_currency_transition(jsonb,jsonb,jsonb,uuid,bigint,numeric,numeric,jsonb,jsonb)');
BEGIN
 IF (SELECT count(*) FROM pg_constraint WHERE conrelid='mmh_budget_b27_private.operation_receipts'::regclass AND contype='c' AND convalidated)<>5
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='mmh_budget_b27_private.operation_receipts'::regclass AND conname='operation_receipts_operation_kind_check' AND convalidated AND pg_get_constraintdef(oid)=$newkind$CHECK ((operation_kind = ANY (ARRAY['create'::text, 'convert'::text, 'edit'::text, 'currency'::text])))$newkind$)
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='mmh_budget_b27_private.operation_receipts'::regclass AND conname='operation_receipts_check' AND convalidated AND pg_get_constraintdef(oid)=$newsnap$CHECK (((operation_kind = ANY (ARRAY['convert'::text, 'currency'::text])) = (snapshot_id IS NOT NULL)))$newsnap$)
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='mmh_budget_b27_private.review_receipts'::regclass AND conname='b28_fx_review_bundle' AND convalidated AND contype='c')
 OR f IS NULL OR NOT has_function_privilege('mmh_budget_b27_writer',f,'EXECUTE')
 OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=f AND (a.grantee NOT IN (p.proowner,'mmh_budget_b27_writer'::regrole) OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR (a.grantee='mmh_budget_b27_writer'::regrole AND a.is_grantable)))
 OR (SELECT count(*) FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=f AND a.grantee='mmh_budget_b27_writer'::regrole AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)<>1
 OR (SELECT count(*) FROM pg_attribute c CROSS JOIN LATERAL aclexplode(c.attacl) a WHERE c.attrelid='public.budgets'::regclass AND c.attname='currency' AND a.grantee='mmh_budget_b27_writer'::regrole AND a.privilege_type='UPDATE' AND NOT a.is_grantable)<>1
 THEN RAISE EXCEPTION 'R79 post-update structure or permission mismatch'; END IF;
END $r79_post$;
DO $r79_compare$
DECLARE before_hash text; after_hash text;
BEGIN
 SELECT preserved_fingerprint INTO STRICT before_hash FROM pg_temp.mmh_r79_before;
 SELECT preserved_fingerprint INTO STRICT after_hash FROM (SELECT md5(jsonb_build_object(
 'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.schemaname,p.tablename,p.policyname) FROM pg_policies p WHERE (p.schemaname='public' AND p.tablename IN ('budgets','personal_configuration')) OR p.schemaname='mmh_budget_b27_private'),
 'triggers',(SELECT jsonb_agg(jsonb_build_array(t.oid,t.tgenabled,pg_get_triggerdef(t.oid)) ORDER BY t.oid) FROM pg_trigger t WHERE t.tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT t.tgisinternal),
 'relations',(SELECT jsonb_agg(jsonb_build_array(c.oid,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity) ORDER BY c.oid) FROM pg_class c WHERE c.oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) OR (c.relnamespace=to_regnamespace('mmh_budget_b27_private') AND c.relkind='r')),
 'columns',(SELECT jsonb_agg(jsonb_build_array(a.attrelid,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attgenerated,a.attidentity,coalesce((SELECT jsonb_agg(jsonb_build_array(x.grantor,x.grantee,x.privilege_type,x.is_grantable) ORDER BY x.grantor,x.grantee,x.privilege_type,x.is_grantable) FROM aclexplode(a.attacl) x WHERE NOT (a.attrelid='public.budgets'::regclass AND a.attname='currency' AND x.grantee='mmh_budget_b27_writer'::regrole AND x.privilege_type='UPDATE')),'[]'::jsonb)) ORDER BY a.attrelid,a.attnum) FROM pg_attribute a WHERE a.attnum>0 AND NOT a.attisdropped AND (a.attrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) OR a.attrelid IN (SELECT oid FROM pg_class WHERE relnamespace=to_regnamespace('mmh_budget_b27_private') AND relkind='r')) AND NOT (a.attrelid='mmh_budget_b27_private.review_receipts'::regclass AND a.attname IN ('fx_source_rate','fx_target_rate','fx_operation'))),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(c.conrelid,c.conname,pg_get_constraintdef(c.oid),c.convalidated) ORDER BY c.conrelid,c.conname) FROM pg_constraint c WHERE (c.conrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) OR c.conrelid IN (SELECT oid FROM pg_class WHERE relnamespace=to_regnamespace('mmh_budget_b27_private') AND relkind='r')) AND NOT (c.conrelid='mmh_budget_b27_private.operation_receipts'::regclass AND c.conname IN ('operation_receipts_check','operation_receipts_operation_kind_check')) AND NOT (c.conrelid='mmh_budget_b27_private.review_receipts'::regclass AND c.conname='b28_fx_review_bundle')),
 'functions',(SELECT jsonb_agg(jsonb_build_array(p.oid,p.proname,p.proowner,p.proacl,p.prosecdef,p.proconfig,p.provolatile,p.prorettype,CASE WHEN n.nspname='mmh_budget_b27_private' AND p.proname IN ('check_transition','validate_write','commit_candidate','prepare_review_candidate','b28_prepare_review','b28_commit_once') THEN NULL ELSE md5(pg_get_functiondef(p.oid)) END) ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='mmh_budget_b27_private' AND p.proname<>'check_currency_transition') OR (n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt','m004_config_guard')) OR (n.nspname,p.proname) IN (('m003_budget_guard_private','guard'),('m003_budget_guard_private','m004_child_guard'),('mmh_m004_r3_security','session_access_ok'),('mmh_n10_security','mfa_access_ok'))),
 'membership',(SELECT jsonb_agg(to_jsonb(m) ORDER BY m.roleid,m.member,m.grantor) FROM pg_auth_members m WHERE m.roleid='mmh_budget_b27_writer'::regrole OR m.member='mmh_budget_b27_writer'::regrole),
 'namespaces',(SELECT jsonb_agg(jsonb_build_array(n.oid,n.nspname,n.nspowner,n.nspacl) ORDER BY n.oid) FROM pg_namespace n WHERE n.nspname IN ('public','mmh_budget_b27_private','mmh_m004_r3_security','mmh_n10_security','m003_budget_guard_private'))
)::text) AS preserved_fingerprint) q;
 IF before_hash IS NULL OR before_hash IS DISTINCT FROM after_hash THEN RAISE EXCEPTION 'R79 unrelated security metadata changed'; END IF;
END $r79_compare$;
SELECT preserved_fingerprint AS verified_preserved_fingerprint FROM pg_temp.mmh_r79_before;
COMMIT;
