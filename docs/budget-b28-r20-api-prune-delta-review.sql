-- B28 R20: staging-only API boundary and pruning delta; NOT a migration.
-- Requires explicit approval, pinned B27 staging setup + R18/R19 closed candidates
-- + the original R18 fixture, all in one transaction. Always end with ROLLBACK.
-- Source blob IDs (verify before composition):
-- docs/budget-b27-r18-actual-save-review.sql cc190f93845d37852ddc42ee8f12bbae8d86aba5
-- docs/budget-b28-r18-closed-api-review.sql c23b3d66b8329662c1d2e0e9752a73bf905cc586
-- docs/budget-b28-r19-identity-retention-review.sql fca9c04f77e08594ebc943769611a770048fe6b0
-- Compose B27 prefix before DO $r18_fixture$, omitting only the four previously
-- passed assertion blocks ($checks$, $r12_checks$, $r14_checks$, $r16_checks$)
-- and their result SELECTs. Keep baseline preflight and all DDL.
-- Append R18 and R19 files verbatim, then original $r18_fixture$ DO block only.
-- Append this delta, then ROLLBACK. Never run B27's old test blocks again.

DO $r20_open$
DECLARE f regprocedure; def text; marker text:='IF true THEN RETURN jsonb_build_object(''status'',''closed''); END IF;';
BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='m004_test_budget_owner')
 OR mmh_budget_b27_private.session_owner() IS NULL THEN RAISE EXCEPTION 'R20 staging fixture required'; END IF;
 FOREACH f IN ARRAY ARRAY[
 'mmh_budget_b27_private.b28_prepare_review(jsonb)'::regprocedure,
 'mmh_budget_b27_private.b28_commit_once(jsonb,uuid)'::regprocedure,
 'mmh_budget_b27_private.b28_read_receipt(uuid)'::regprocedure,
 'mmh_budget_b27_private.b28_prune_unused_reviews(integer)'::regprocedure]
 LOOP
  def:=pg_get_functiondef(f);
  IF (length(def)-length(replace(def,marker,'')))/length(marker)<>1
  OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=f AND NOT prosecdef) THEN RAISE EXCEPTION 'R20 exact closed gate required'; END IF;
  -- Transaction-local test only; existing role and session checks remain.
  EXECUTE replace(def,marker,'-- R20 staging-only open gate');
 END LOOP;
END $r20_open$;
GRANT DELETE ON mmh_budget_b27_private.review_receipts TO mmh_budget_b27_writer;
CREATE POLICY b28_writer_prune_unused ON mmh_budget_b27_private.review_receipts
 FOR DELETE TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND consumed_at IS NULL AND expires_at<=clock_timestamp());
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.b28_prune_unused_reviews(integer) TO mmh_budget_b27_writer;

SET LOCAL ROLE mmh_budget_b27_writer;
DO $r20_api$
DECLARE o uuid:=mmh_budget_b27_private.session_owner(); oldtok uuid; tok uuid:=gen_random_uuid();
 op uuid:=gen_random_uuid(); req jsonb; review jsonb; ack jsonb; readback jsonb; rid uuid;
 claims jsonb; invalid_claims jsonb;
BEGIN
 IF o IS NULL THEN RAISE EXCEPTION 'R20 verified fixture owner'; END IF;
 SELECT budget_write_token INTO oldtok FROM public.budgets WHERE user_id=o AND budget_month='2099-11-01' AND budget_rollup_mode='legacy' AND monthly_amount=25;
 IF NOT FOUND THEN RAISE EXCEPTION 'R20 expected fixture row'; END IF;
 req:=jsonb_build_object('version',1,'kind','convert','owner',o::text,'month','2099-11','currency','THB','operationId',op::text,
 'expected',jsonb_build_object('owner',o::text,'month','2099-11','currency','THB','categoryRevision',1,'token',oldtok::text,'revision',0),
 'reviewConfirmation','{"confirm":true}'::jsonb,
 'patch',jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',5,'category_budgets','{"Shopping":5}'::jsonb,'personal_category_budgets','{"Other":2}'::jsonb,'budget_expected_token',oldtok::text,'budget_write_token',tok::text,
 'm004_child_budget',jsonb_build_object('version',1,'owner',o::text,'month','2099-11','currency','THB','parentToken',tok::text,'categoryRevision',1,'revision',1,'allocations','{}'::jsonb)));
 IF mmh_budget_b27_private.b28_prepare_review(jsonb_set(req,'{owner}',to_jsonb(gen_random_uuid()::text))) IS NOT NULL THEN RAISE EXCEPTION 'R20 foreign review denied'; END IF;
 IF mmh_budget_b27_private.b28_commit_once(req,NULL)->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'R20 missing review denied'; END IF;
 review:=mmh_budget_b27_private.b28_prepare_review(req);
 IF (review->>'status'='review-ready' AND review#>'{before,monthly_amount}'='25'::jsonb AND review#>'{after,monthly_amount}'='5'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R20 new review boundary'; END IF;
 rid:=(review->>'reviewId')::uuid;
 ack:=mmh_budget_b27_private.b28_commit_once(req,rid);
 IF (ack->>'status'='committed' AND ack->>'operationId'=op::text) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R20 new commit boundary'; END IF;
 readback:=mmh_budget_b27_private.b28_read_receipt(op);
 IF (readback->'currentMatches'='true'::jsonb AND readback#>>'{receipt,receiptId}'=ack->>'receiptId'
 AND readback#>'{receipt,snapshotCaptured}'='true'::jsonb AND readback#>>'{row,budget_write_token}'=tok::text) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R20 new receipt boundary'; END IF;
 IF mmh_budget_b27_private.b28_commit_once(req,rid)->>'status' IS DISTINCT FROM 'review-required' THEN RAISE EXCEPTION 'R20 replay denied'; END IF;
 claims:=current_setting('request.jwt.claims')::jsonb;
 invalid_claims:=claims-'session_id';
 PERFORM set_config('request.jwt.claims',invalid_claims::text,true);PERFORM set_config('request.jwt.claim',invalid_claims::text,true);
 IF mmh_budget_b27_private.b28_read_receipt(op) IS NOT NULL OR mmh_budget_b27_private.b28_prepare_review(req) IS NOT NULL OR mmh_budget_b27_private.b28_commit_once(req,rid) IS NOT NULL OR mmh_budget_b27_private.b28_prune_unused_reviews(20) IS NOT NULL THEN RAISE EXCEPTION 'R20 invalid session boundary'; END IF;
 PERFORM set_config('request.jwt.claims',claims::text,true);PERFORM set_config('request.jwt.claim',claims::text,true);
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RAISE EXCEPTION 'R20 session restored'; END IF;
END $r20_api$;
RESET ROLE;

-- Four synthetic review records only, no new members or sessions.
DO $r20_seed$
DECLARE o uuid:=mmh_budget_b27_private.session_owner(); x mmh_budget_b27_private.review_receipts%ROWTYPE; t timestamptz:=clock_timestamp();
BEGIN
 SELECT * INTO STRICT x FROM mmh_budget_b27_private.review_receipts WHERE owner_id=o AND consumed_at IS NOT NULL;
 INSERT INTO mmh_budget_b27_private.review_receipts(owner_id,review_id,month_key,currency,prior_token,config_graph,config_nested,prior_values,proposed_values,created_at,expires_at)
 SELECT v.owner_id,v.review_id,x.month_key,x.currency,x.prior_token,x.config_graph,x.config_nested,x.prior_values,x.proposed_values,
 CASE WHEN v.expired THEN t-interval '20 minutes' ELSE t END,CASE WHEN v.expired THEN t-interval '10 minutes' ELSE t+interval '10 minutes' END
 FROM (VALUES (o,'10000000-0000-4000-8000-000000000001'::uuid,true),
 (o,'10000000-0000-4000-8000-000000000002'::uuid,true),
 (o,'10000000-0000-4000-8000-000000000003'::uuid,false),
 ('b254cca5-af95-4a0e-abe2-9e7f1e3899c7'::uuid,'10000000-0000-4000-8000-000000000004'::uuid,true)) v(owner_id,review_id,expired);
END $r20_seed$;
SET LOCAL ROLE mmh_budget_b27_writer;
DO $r20_prune$
DECLARE o uuid:=mmh_budget_b27_private.session_owner(); n integer;
BEGIN
 IF mmh_budget_b27_private.b28_prune_unused_reviews(0) IS NOT NULL OR mmh_budget_b27_private.b28_prune_unused_reviews(21) IS NOT NULL THEN RAISE EXCEPTION 'R20 invalid limits'; END IF;
 DELETE FROM mmh_budget_b27_private.review_receipts WHERE review_id IN ('10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004') OR consumed_at IS NOT NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'R20 protected review direct delete'; END IF;
 IF mmh_budget_b27_private.b28_prune_unused_reviews(1)->'removed' IS DISTINCT FROM '1'::jsonb THEN RAISE EXCEPTION 'R20 batch limit'; END IF;
 IF mmh_budget_b27_private.b28_prune_unused_reviews(20)->'removed' IS DISTINCT FROM '1'::jsonb THEN RAISE EXCEPTION 'R20 expired cleanup'; END IF;
 IF mmh_budget_b27_private.b28_prune_unused_reviews(20)->'removed' IS DISTINCT FROM '0'::jsonb THEN RAISE EXCEPTION 'R20 empty cleanup'; END IF;
END $r20_prune$;
RESET ROLE;
DO $r20_final$
DECLARE o uuid:=mmh_budget_b27_private.session_owner(); r text;
BEGIN
 IF (SELECT count(*) FROM mmh_budget_b27_private.review_receipts WHERE owner_id=o)<>2
 OR NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts WHERE owner_id=o AND consumed_at IS NOT NULL)
 OR NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts WHERE review_id='10000000-0000-4000-8000-000000000003')
 OR NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts WHERE review_id='10000000-0000-4000-8000-000000000004')
 THEN RAISE EXCEPTION 'R20 retained protected reviews'; END IF;
 IF (SELECT count(*) FROM mmh_budget_b27_private.operation_receipts)<>1
 OR (SELECT count(*) FROM mmh_budget_b27_private.recovery_snapshots)<>1
 OR NOT EXISTS(SELECT 1 FROM public.budgets WHERE user_id=o AND budget_month='2099-11-01' AND monthly_amount=5)
 THEN RAISE EXCEPTION 'R20 protected budget evidence'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
  IF has_schema_privilege(r,'mmh_budget_b27_private','USAGE')
  OR has_table_privilege(r,'mmh_budget_b27_private.review_receipts','DELETE')
  OR has_function_privilege(r,'mmh_budget_b27_private.b28_commit_once(jsonb,uuid)','EXECUTE')
  OR has_function_privilege(r,'mmh_budget_b27_private.b28_prune_unused_reviews(integer)','EXECUTE')
  THEN RAISE EXCEPTION 'R20 forbidden app access'; END IF;
 END LOOP;
END $r20_final$;
SELECT 'B28 R20 delta assertions passed; rollback required' AS result;
-- Composer must append ROLLBACK; no COMMIT.
