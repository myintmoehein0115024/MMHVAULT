-- R51 production activation candidate. R50 staging RPC actual saves passed, 22/22 rollback.
-- Pinned R49 production source 25124c90d776fca47965cb2e48b284d937265a21. Review only, no automatic execution.
-- R51 adds exact R37 guard recovery, role and N10 metadata checks before and after.
-- R49: correct R48 effective privilege assertion, NOT a relaxation of app ACL.
-- Staging read-only catalog: postgres inherits authenticated; authenticator
-- can SET authenticated but does not inherit it; anon/service_role do neither.
-- Never alter platform memberships. Verify direct ACL, effective nonmember
-- denial and session-bound rejection independently. Production role graph
-- not yet independently re-read; conditional effective-privilege check is fail-closed.
-- Source blob 94ee5109f562d3f5859234bd7f5e6e3c69ea0a83.
-- R45 production activation REVIEW ONLY; not approved. Requires staging and separate approval.
-- R44 installed closed RPCs; R37 private permissions. Exact source bodies pinned.
-- Does not migrate any existing budget. Keep historical snapshots and receipts.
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
DO $r45_pre$
BEGIN
 IF current_user<>'postgres'
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>17
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal)<>5
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 OR EXISTS(SELECT 1 FROM pg_class WHERE oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT relrowsecurity)
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots)
 OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts)
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND a.grantee<>p.proowner)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.session_owner()') AND p.proowner='postgres'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
 SELECT CASE WHEN false
 AND mmh_m004_r3_security.session_access_ok() IS TRUE
 AND mmh_n10_security.mfa_access_ok() IS TRUE
 THEN auth.uid() ELSE NULL::uuid END
$r45body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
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
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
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
END $r45body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.read_candidate_receipt(uuid)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid; r mmh_budget_b27_private.operation_receipts%ROWTYPE; current_row public.budgets%ROWTYPE;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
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
END $r45body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid; m date; prior public.budgets%ROWTYPE; locked jsonb; old_values jsonb; proposed jsonb; patch jsonb; rid uuid; rev bigint;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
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
END $r45body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_prepare_review(jsonb)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid; g jsonb; n jsonb;
BEGIN
 -- Deliberate literal gate. Enabling requires a separate reviewed change.
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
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
END $r45body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_commit_once(jsonb,uuid)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid; g jsonb; n jsonb; k text;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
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
END $r45body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_read_receipt(uuid)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000'::uuid
 THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.read_candidate_receipt(p_operation);
END $r45body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_prune_unused_reviews(integer)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid; cutoff timestamptz; removed integer;
BEGIN
 -- Default closed; no cleanup privilege or public route is granted by R19.
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_limit IS NULL OR p_limit<1 OR p_limit>20 THEN RETURN NULL; END IF;
 cutoff:=clock_timestamp();
 -- Scope to current owner, already expired, unused reviews only.
 -- Lock candidates and recheck eligibility at delete; no blocking on active review.
 WITH eligible AS (
  SELECT r.owner_id,r.review_id FROM mmh_budget_b27_private.review_receipts r
  WHERE r.owner_id=o AND r.consumed_at IS NULL AND r.expires_at<=cutoff
  ORDER BY r.expires_at,r.review_id LIMIT p_limit FOR UPDATE SKIP LOCKED
 )
 DELETE FROM mmh_budget_b27_private.review_receipts r USING eligible e
 WHERE r.owner_id=e.owner_id AND r.review_id=e.review_id AND r.owner_id=o
 AND r.consumed_at IS NULL AND r.expires_at<=cutoff;
 GET DIAGNOSTICS removed=ROW_COUNT;
 RETURN jsonb_build_object('status','pruned','removed',removed);
END $r45body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_prepare_review(jsonb)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_prepare_review(p_request);
END $r45body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_commit_once(jsonb,uuid)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_commit_once(p_request,p_review);
END $r45body$)
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_read_receipt(uuid)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_read_receipt(p_operation);
END $r45body$)
 OR md5(pg_get_functiondef('mmh_n10_security.mfa_access_ok()'::regprocedure)) IS DISTINCT FROM '28c9cb5db4aa8b7e605e322cacb34695'
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration') AND policyname='mmh_n10_mfa_required' AND permissive='RESTRICTIVE' AND roles=ARRAY['authenticated'::name])<>2
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 OR md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 THEN RAISE EXCEPTION 'R45 closed baseline mismatch'; END IF;
END $r45_pre$;
-- No row migration; retain legacy writes and add the second allowed mode.
ALTER TABLE public.budgets DROP CONSTRAINT b27_rollup_closed;
ALTER TABLE public.budgets ADD CONSTRAINT b28_rollup_modes CHECK (budget_rollup_mode IN ('legacy','leaf-rollup-v1')) NOT VALID;
CREATE OR REPLACE FUNCTION mmh_budget_b27_private.session_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $owner$
 SELECT CASE WHEN mmh_m004_r3_security.session_access_ok() IS TRUE
 AND mmh_n10_security.mfa_access_ok() IS TRUE
 THEN auth.uid() ELSE NULL::uuid END
$owner$;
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
END $r12$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.read_candidate_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $read$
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
END $read$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.prepare_review_candidate(p_request jsonb,p_graph jsonb,p_nested jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $review$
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
 OR p_request->>'kind' IS DISTINCT FROM 'convert'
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
 IF k IS NULL OR k NOT IN ('create','edit','convert')
 OR (k='convert') IS DISTINCT FROM (p_review IS NOT NULL)
 OR (k<>'convert' AND p_request ? 'reviewConfirmation')
 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.commit_candidate(p_request,g,n,p_review);
END $fn$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.b28_read_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000'::uuid
 THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.read_candidate_receipt(p_operation);
END $fn$;
-- Prune stays closed; do not grant DELETE or expose the private schema.
-- Preserve the distinct bootstrap grant; create a non-admin, non-inheriting self-grant.
DO $r41_before$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND grantor<>'postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 original bootstrap grant mismatch'; END IF;
END $r41_before$;
CREATE TEMP TABLE r41_membership_baseline ON COMMIT DROP AS
 SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members
 WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole;
GRANT mmh_budget_b27_writer TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY postgres;
DO $r41_temporary$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>2
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole AND NOT admin_option AND NOT inherit_option AND set_option)
 OR EXISTS(SELECT * FROM pg_temp.r41_membership_baseline EXCEPT SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members)
 OR NOT pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 temporary SET grant mismatch'; END IF;
END $r41_temporary$;
GRANT CREATE ON SCHEMA public TO mmh_budget_b27_writer;
SET LOCAL ROLE mmh_budget_b27_writer;

CREATE OR REPLACE FUNCTION public.b28_prepare_review(p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_prepare_review(p_request);
END $rpc$;

CREATE OR REPLACE FUNCTION public.b28_commit_once(p_request jsonb,p_review uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_commit_once(p_request,p_review);
END $rpc$;

CREATE OR REPLACE FUNCTION public.b28_read_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_read_receipt(p_operation);
END $rpc$;
REVOKE ALL ON FUNCTION public.b28_prepare_review(jsonb),public.b28_commit_once(jsonb,uuid),public.b28_read_receipt(uuid) FROM PUBLIC,anon,authenticated,service_role,authenticator,postgres;
GRANT EXECUTE ON FUNCTION public.b28_prepare_review(jsonb),public.b28_commit_once(jsonb,uuid),public.b28_read_receipt(uuid) TO authenticated;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM mmh_budget_b27_writer RESTRICT;
-- Restore by removing the separate non-admin grant only.
-- Revoke only postgres's separate self-grant, never the bootstrap ADMIN grant.
REVOKE mmh_budget_b27_writer FROM postgres GRANTED BY postgres RESTRICT;
DO $r41_after$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR EXISTS(SELECT * FROM pg_temp.r41_membership_baseline EXCEPT SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members)
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 exact original membership not restored'; END IF;
END $r41_after$;
DROP TABLE pg_temp.r41_membership_baseline;

DO $r45_boundary$
DECLARE r text;
BEGIN
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND has_function_privilege('authenticated',p.oid,'EXECUTE'))<>3
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE')
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 OR mmh_budget_b27_private.session_owner() IS NOT NULL
 OR mmh_budget_b27_private.b28_prune_unused_reviews(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 THEN RAISE EXCEPTION 'R45 active boundary invalid'; END IF;
 -- Direct ACL must be exactly owner + authenticated. In particular postgres
 -- must not receive a direct EXECUTE grant or a new role membership.
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt'))<>3
 THEN RAISE EXCEPTION 'R49 unexpected RPC overload or missing endpoint'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt')
 AND (a.grantee NOT IN (p.proowner,'authenticated'::regrole)
 OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE'
 OR (a.grantee='authenticated'::regrole AND a.is_grantable)))
 THEN RAISE EXCEPTION 'R49 unexpected direct RPC ACL'; END IF;
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt')
 AND a.grantee='authenticated'::regrole AND a.grantor=p.proowner AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)<>3
 THEN RAISE EXCEPTION 'R49 missing precise authenticated execute ACL'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','service_role','authenticator'] LOOP
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND has_function_privilege(r,p.oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'R49 unauthorized effective RPC privilege: %',r; END IF;
 END LOOP;
 -- PostgreSQL effective privilege includes pre-existing inherited roles.
 -- Do not modify Supabase's platform memberships to force a false negative.
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt')
 AND has_function_privilege('postgres',p.oid,'EXECUTE') IS DISTINCT FROM pg_has_role('postgres','authenticated','USAGE'))
 THEN RAISE EXCEPTION 'R49 unexpected postgres effective RPC privilege'; END IF;
 -- The administrative session currently has no verified member identity.
 -- Even with inherited execute, all three active calls must reject it.
 IF mmh_budget_b27_private.session_owner() IS NOT NULL
 THEN RAISE EXCEPTION 'R49 administrative session unexpectedly has member identity'; END IF;
 IF pg_has_role('postgres','authenticated','USAGE') THEN
 IF public.b28_prepare_review(NULL) IS NOT NULL
 OR public.b28_commit_once(NULL,NULL) IS NOT NULL
 OR public.b28_read_receipt(NULL) IS NOT NULL
 THEN RAISE EXCEPTION 'R49 unauthenticated admin RPC rejection failed'; END IF;
 END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
 IF has_schema_privilege(r,'mmh_budget_b27_private','USAGE') OR pg_has_role(r,'mmh_budget_b27_writer','MEMBER') OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b27_private') AND has_function_privilege(r,p.oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'R45 private role boundary changed'; END IF;
 END LOOP;
END $r45_boundary$;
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
SELECT 'R51 production activation security boundary verified' AS result;
ROLLBACK;
