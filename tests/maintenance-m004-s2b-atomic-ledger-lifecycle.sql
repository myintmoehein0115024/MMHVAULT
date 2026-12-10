-- M004 S2B: closed ledger receipt atomic transaction/lifecycle acceptance candidate.
-- REVIEW ONLY. ROLLBACK deliberately retained. Not a migration or live RPC.
-- No existing table, Auth schema, balance function, role, grant or API modified.
-- Future trusted adapter must derive owner/current session independently.
-- No invocation by browser; owner and record arguments are NOT authorization.
BEGIN;
SET LOCAL statement_timeout='5s';
CREATE SCHEMA m004_ledger_receipt_candidate;
REVOKE ALL ON SCHEMA m004_ledger_receipt_candidate FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE m004_ledger_receipt_candidate.operations(
 owner uuid NOT NULL CHECK(owner<>'00000000-0000-0000-0000-000000000000'),
 operation_id uuid NOT NULL CHECK(operation_id<>'00000000-0000-0000-0000-000000000000'),
 -- Server-generated keyed binding of the exact canonical ledger request and intent.
 -- Key management and canonical encoding remain deployment prerequisites.
 request_binding text NOT NULL CHECK(request_binding ~ '^[0-9a-f]{64}$'),
 expected_config_stamp text NOT NULL CHECK(length(expected_config_stamp) BETWEEN 1 AND 64),
 expected_nested_revision bigint NOT NULL CHECK(expected_nested_revision BETWEEN 0 AND 9007199254740991),
 -- Stable root IDs, canonical mapping, immutable path; no amount, account,
 -- attachment, note, email, token, or other raw financial request stored here.
 intent jsonb NOT NULL CHECK((jsonb_typeof(intent)='object' AND
   intent ?& ARRAY['ids','canonical','path'] AND
   (intent-ARRAY['ids','canonical','path'])='{}'::jsonb AND
   jsonb_typeof(intent->'ids')='object' AND jsonb_typeof(intent->'canonical')='object' AND
   jsonb_typeof(intent->'path')='array' AND
   jsonb_array_length(intent->'path')<=64 AND octet_length(intent::text)<=32768) IS TRUE),
 state text NOT NULL CHECK(state IN ('reserved','claiming','ledger-confirmed','association-confirmed')),
 revision bigint NOT NULL,
 record_id bigint CHECK(record_id>0),
 reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner,operation_id),
 UNIQUE(record_id),
 CHECK((state='reserved' AND revision=1 AND record_id IS NULL)
    OR (state='claiming' AND revision=2 AND record_id IS NULL)
    OR (state='ledger-confirmed' AND revision=3 AND record_id IS NOT NULL)
    OR (state='association-confirmed' AND revision=4 AND record_id IS NOT NULL))
);
ALTER TABLE m004_ledger_receipt_candidate.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_ledger_receipt_candidate.operations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE m004_ledger_receipt_candidate.operations FROM PUBLIC,anon,authenticated,service_role;
-- No owner FK, retention deletion, quota enforcement, or real account lifecycle
-- is chosen until those policies are verified. No live use before that review.

-- Reserve binds exact immutable intent and expected config. Reuse returns only
-- existing status; a differing binding or intent is an operation conflict.
-- This is storage, not an authorization or proof of canonical request binding.
CREATE FUNCTION m004_ledger_receipt_candidate.reserve(
 p_owner uuid,p_operation uuid,p_binding text,p_stamp text,p_nested bigint,p_intent jsonb
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE r m004_ledger_receipt_candidate.operations%ROWTYPE;
BEGIN
 INSERT INTO m004_ledger_receipt_candidate.operations(owner,operation_id,request_binding,expected_config_stamp,expected_nested_revision,intent,state,revision)
 VALUES(p_owner,p_operation,p_binding,p_stamp,p_nested,p_intent,'reserved',1)
 ON CONFLICT(owner,operation_id) DO NOTHING;
 SELECT * INTO r FROM m004_ledger_receipt_candidate.operations WHERE owner=p_owner AND operation_id=p_operation FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Receipt missing'; END IF;
 IF r.request_binding IS DISTINCT FROM p_binding OR r.expected_config_stamp IS DISTINCT FROM p_stamp
 OR r.expected_nested_revision IS DISTINCT FROM p_nested OR r.intent IS DISTINCT FROM p_intent THEN RETURN 'operation-conflict'; END IF;
 RETURN r.state;
END $fn$;

-- Durable claim must COMMIT before dispatch. A second attempt cannot claim.
-- Never reset a claiming row on timeout; absence of result is not rollback proof.
CREATE FUNCTION m004_ledger_receipt_candidate.claim(
 p_owner uuid,p_operation uuid,p_binding text
) RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 WITH claimed AS (
 UPDATE m004_ledger_receipt_candidate.operations SET state='claiming',revision=2
 WHERE owner=p_owner AND operation_id=p_operation AND request_binding=p_binding AND state='reserved' AND revision=1
 RETURNING 1
 ) SELECT EXISTS(SELECT 1 FROM claimed)
$fn$;

-- Future adapter MUST invoke in the SAME transaction as original ledger INSERT,
-- while holding the owner/operation claim lock and validating the returned row.
-- This storage function alone cannot prove that linkage; no live ledger access.
-- Throws rather than returning success on a CAS or ID mismatch, so enclosing
-- transaction must rollback. Never invoke using a client-chosen existing row.
CREATE FUNCTION m004_ledger_receipt_candidate.record_ledger(
 p_owner uuid,p_operation uuid,p_binding text,p_id text
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE v_id bigint;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,18}$' THEN RAISE EXCEPTION 'Exact ledger text ID required'; END IF;
 v_id:=p_id::bigint;
 UPDATE m004_ledger_receipt_candidate.operations SET state='ledger-confirmed',revision=3,record_id=v_id
 WHERE owner=p_owner AND operation_id=p_operation AND request_binding=p_binding AND state='claiming' AND revision=2 AND record_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ledger receipt claim mismatch'; END IF;
 RETURN v_id::text;
END $fn$;

-- Future adapter MUST validate existing ledger/root/path and commit this in
-- the SAME transaction as metadata CAS; no ledger INSERT belongs in this phase.
-- Root-only intent also needs authoritative confirmation before marking complete.
CREATE FUNCTION m004_ledger_receipt_candidate.confirm_association(
 p_owner uuid,p_operation uuid,p_binding text,p_id text
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,18}$' THEN RAISE EXCEPTION 'Exact ledger text ID required'; END IF;
 UPDATE m004_ledger_receipt_candidate.operations SET state='association-confirmed',revision=4
 WHERE owner=p_owner AND operation_id=p_operation AND request_binding=p_binding
 AND record_id=p_id::bigint AND state='ledger-confirmed' AND revision=3;
 IF NOT FOUND THEN RAISE EXCEPTION 'Association receipt mismatch'; END IF;
 RETURN true;
END $fn$;

-- Read-only recovery, independent of a prior browser's memory. The trusted
-- adapter must authorize the owner AND fresh current session for every read.
-- Limit and explicit keyset cursor, no client-controlled arbitrary SQL.
-- No raw payload or keyed binding returned. No mutation or dispatch.
CREATE FUNCTION m004_ledger_receipt_candidate.read_pending(
 p_owner uuid,p_after uuid DEFAULT NULL,p_limit integer DEFAULT 20
) RETURNS TABLE(operation_id uuid,state text,revision text,record_id text,intent jsonb,expected_config_stamp text,expected_nested_revision text)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT o.operation_id,o.state,o.revision::text,o.record_id::text,o.intent,o.expected_config_stamp,o.expected_nested_revision::text
 FROM m004_ledger_receipt_candidate.operations o
 WHERE o.owner=p_owner AND o.state IN ('reserved','claiming','ledger-confirmed') AND (p_after IS NULL OR o.operation_id>p_after)
 ORDER BY o.operation_id LIMIT greatest(1,least(coalesce(p_limit,20),50))
$fn$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_ledger_receipt_candidate FROM PUBLIC,anon,authenticated,service_role;
-- No grants or policies. Explicitly closed. The schema is only a review
-- candidate: real role, dispatch transaction, verification, FK/cleanup,
-- concurrency, receipt capacity and retention must be separately approved.

-- Isolated synthetic ledger/config, deliberately no actual business or Auth data.
-- Separate rows emulate independent legacy config and ledger. The original
-- production balance functions, triggers, attachments and delete handlers
-- are NOT invoked or simulated as verified.
CREATE TABLE m004_ledger_receipt_candidate.ledger_fixture(
 id bigint PRIMARY KEY CHECK(id>0),
 owner uuid NOT NULL,
 category text NOT NULL,
 fixture_value integer NOT NULL
);
CREATE TABLE m004_ledger_receipt_candidate.config_fixture(
 owner uuid PRIMARY KEY,
 legacy jsonb NOT NULL,
 nested jsonb NOT NULL,
 nested_revision bigint NOT NULL
);
ALTER TABLE m004_ledger_receipt_candidate.ledger_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_ledger_receipt_candidate.ledger_fixture FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_ledger_receipt_candidate.config_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_ledger_receipt_candidate.config_fixture FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA m004_ledger_receipt_candidate FROM PUBLIC,anon,authenticated,service_role;
-- Ledger ID is test-only input from the synthetic generator, not public API.
-- Actual adapter must generate id from native INSERT RETURNING id::text.
-- Dispatch must run after durable claim has committed in an earlier transaction.
-- This fixture tests claim/row locking and rollback, not separate commit timing.
CREATE FUNCTION m004_ledger_receipt_candidate.fixture_insert(
 p_owner uuid,p_op uuid,p_binding text,p_generated_id bigint,p_fail boolean DEFAULT false
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE r m004_ledger_receipt_candidate.operations%ROWTYPE; v_id text;
BEGIN
 SELECT * INTO r FROM m004_ledger_receipt_candidate.operations
 WHERE owner=p_owner AND operation_id=p_op FOR UPDATE;
 IF NOT FOUND OR r.state<>'claiming' OR r.revision<>2 OR r.request_binding IS DISTINCT FROM p_binding
 THEN RAISE EXCEPTION 'No dispatch claim'; END IF;
 INSERT INTO m004_ledger_receipt_candidate.ledger_fixture(id,owner,category,fixture_value)
 VALUES(p_generated_id,p_owner,r.intent->'canonical'->>'category',123) RETURNING id::text INTO v_id;
 PERFORM m004_ledger_receipt_candidate.record_ledger(p_owner,p_op,p_binding,v_id);
 IF p_fail THEN RAISE EXCEPTION 'Synthetic rollback after ledger receipt'; END IF;
 RETURN v_id;
END $fn$;
CREATE FUNCTION m004_ledger_receipt_candidate.fixture_associate(
 p_owner uuid,p_op uuid,p_binding text,p_fail boolean DEFAULT false
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE r m004_ledger_receipt_candidate.operations%ROWTYPE; c m004_ledger_receipt_candidate.config_fixture%ROWTYPE;
BEGIN
 SELECT * INTO r FROM m004_ledger_receipt_candidate.operations WHERE owner=p_owner AND operation_id=p_op FOR UPDATE;
 IF NOT FOUND OR r.state<>'ledger-confirmed' OR r.request_binding IS DISTINCT FROM p_binding
 THEN RAISE EXCEPTION 'No association claim'; END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.ledger_fixture WHERE id=r.record_id AND owner=p_owner AND category=r.intent->'canonical'->>'category')
 THEN RAISE EXCEPTION 'Ledger unavailable or changed'; END IF;
 SELECT * INTO c FROM m004_ledger_receipt_candidate.config_fixture WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND OR c.nested_revision<>r.expected_nested_revision THEN RAISE EXCEPTION 'Config revision conflict'; END IF;
 UPDATE m004_ledger_receipt_candidate.config_fixture
 SET nested=nested||jsonb_build_object(r.record_id::text,r.intent),nested_revision=nested_revision+1
 WHERE owner=p_owner AND nested_revision=r.expected_nested_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'Config CAS failed'; END IF;
 PERFORM m004_ledger_receipt_candidate.confirm_association(p_owner,p_op,p_binding,r.record_id::text);
 IF p_fail THEN RAISE EXCEPTION 'Synthetic rollback after association receipt'; END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_ledger_receipt_candidate FROM PUBLIC,anon,authenticated,service_role;

DO $test$
DECLARE
 a constant uuid:='00000000-0000-4000-8000-000000000101';
 b constant uuid:='00000000-0000-4000-8000-000000000102';
 op constant uuid:='00000000-0000-4000-8000-000000000201';
 op2 constant uuid:='00000000-0000-4000-8000-000000000202';
 binding constant text:=repeat('a',64);
 intent constant jsonb:='{"ids":{"type":"expense","transaction":"expense","category":"dining"},"canonical":{"type":"Expense","group":"Expense","category":"Dining"},"path":[{"id":"breakfast","name":"Breakfast"}]}';
 old_config constant jsonb:='{"legacy":{"budget":"unchanged","m003":"unchanged"}}';
 blocked boolean;
 returned_id text;
BEGIN
 INSERT INTO m004_ledger_receipt_candidate.config_fixture VALUES(a,old_config,'{}',0),(b,old_config,'{}',0);
 -- A01 exact reservation, duplicate request readback and mismatched binding.
 IF m004_ledger_receipt_candidate.reserve(a,op,binding,'fixture-stamp',0,intent)<>'reserved'
 THEN RAISE EXCEPTION 'A01 initial reservation'; END IF;
 IF m004_ledger_receipt_candidate.reserve(a,op,binding,'fixture-stamp',0,intent)<>'reserved'
 THEN RAISE EXCEPTION 'A01 duplicate reservation'; END IF;
 IF m004_ledger_receipt_candidate.reserve(a,op,repeat('b',64),'fixture-stamp',0,intent)<>'operation-conflict'
 THEN RAISE EXCEPTION 'A01 binding conflict'; END IF;
 -- A02 one claim only.
 IF NOT m004_ledger_receipt_candidate.claim(a,op,binding)
 THEN RAISE EXCEPTION 'A02 initial claim'; END IF;
 IF m004_ledger_receipt_candidate.claim(a,op,binding)
 THEN RAISE EXCEPTION 'A02 duplicate claim'; END IF;
 -- A03 wrong owner cannot dispatch.
 blocked:=false;
 BEGIN PERFORM m004_ledger_receipt_candidate.fixture_insert(b,op,binding,9007199254740993);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'No dispatch claim' THEN RAISE; END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'A03 owner'; END IF;
 -- A04 rollback after ledger and receipt mutation.
 blocked:=false;
 BEGIN PERFORM m004_ledger_receipt_candidate.fixture_insert(a,op,binding,9007199254740993,true);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Synthetic rollback after ledger receipt' THEN RAISE; END IF;blocked:=true;END;
 IF NOT blocked OR EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.ledger_fixture)
 OR NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.operations WHERE owner=a AND operation_id=op AND state='claiming' AND record_id IS NULL)
 THEN RAISE EXCEPTION 'A04 rollback'; END IF;
 -- A05 independent second synthetic operation; NEVER retry op after uncertain result.
 IF m004_ledger_receipt_candidate.reserve(a,op2,binding,'fixture-stamp',0,intent)<>'reserved'
 THEN RAISE EXCEPTION 'A05 second reserve'; END IF;
 IF NOT m004_ledger_receipt_candidate.claim(a,op2,binding)
 THEN RAISE EXCEPTION 'A05 second claim'; END IF;
 -- A06 exact positive bigint is transported as text; ledger and receipt agree.
 -- Separate volatile write from readback; never depend on boolean evaluation
 -- ordering or a query snapshot taken before the write function executes.
 returned_id:=m004_ledger_receipt_candidate.fixture_insert(a,op2,binding,9007199254740995);
 IF returned_id IS DISTINCT FROM '9007199254740995' THEN RAISE EXCEPTION 'A06 exact returned ID'; END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.operations WHERE owner=a AND operation_id=op2 AND state='ledger-confirmed' AND revision=3 AND record_id=9007199254740995)
 THEN RAISE EXCEPTION 'A06 persisted receipt readback'; END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.ledger_fixture WHERE owner=a AND id=9007199254740995 AND category='Dining')
 THEN RAISE EXCEPTION 'A06 ledger readback'; END IF;
 -- A07 repeated dispatch cannot insert again.
 blocked:=false;
 BEGIN PERFORM m004_ledger_receipt_candidate.fixture_insert(a,op2,binding,9007199254740997);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'No dispatch claim' THEN RAISE; END IF;blocked:=true;END;
 IF NOT blocked OR (SELECT count(*) FROM m004_ledger_receipt_candidate.ledger_fixture)<>1 THEN RAISE EXCEPTION 'A07 replay'; END IF;
 -- A08 read pending is owner scoped; the failed operation remains unknown.
 IF (SELECT count(*) FROM m004_ledger_receipt_candidate.read_pending(a))<>2
 OR (SELECT count(*) FROM m004_ledger_receipt_candidate.read_pending(b))<>0
 THEN RAISE EXCEPTION 'A08 recovery'; END IF;
 -- A09 association rollback retains confirmed ledger and unchanged config.
 blocked:=false;
 BEGIN PERFORM m004_ledger_receipt_candidate.fixture_associate(a,op2,binding,true);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Synthetic rollback after association receipt' THEN RAISE; END IF;blocked:=true;END;
 IF NOT blocked OR NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.operations WHERE owner=a AND operation_id=op2 AND state='ledger-confirmed')
 OR NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.config_fixture WHERE owner=a AND nested_revision=0 AND nested='{}' AND legacy=old_config)
 OR (SELECT count(*) FROM m004_ledger_receipt_candidate.ledger_fixture)<>1 THEN RAISE EXCEPTION 'A09 association rollback'; END IF;
 -- A10 stale revision blocks metadata write.
 UPDATE m004_ledger_receipt_candidate.config_fixture SET nested_revision=1 WHERE owner=a;
 blocked:=false;
 BEGIN PERFORM m004_ledger_receipt_candidate.fixture_associate(a,op2,binding);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Config revision conflict' THEN RAISE; END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'A10 revision'; END IF;
 -- Reset ONLY synthetic revision inside this rollback fixture to test verified
 -- metadata completion. Real conflicts require newly verified state and policy.
 UPDATE m004_ledger_receipt_candidate.config_fixture SET nested_revision=0 WHERE owner=a;
 -- A11 metadata completion, preserving legacy/M003 data and ledger.
 IF NOT m004_ledger_receipt_candidate.fixture_associate(a,op2,binding)
 THEN RAISE EXCEPTION 'A11 association mutation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.operations WHERE owner=a AND operation_id=op2 AND state='association-confirmed')
 OR NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.config_fixture WHERE owner=a AND nested_revision=1 AND legacy=old_config AND nested->'9007199254740995'=intent)
 OR NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.config_fixture WHERE owner=b AND nested_revision=0 AND nested='{}' AND legacy=old_config)
 THEN RAISE EXCEPTION 'A11 association'; END IF;
 -- A12 legacy-only update preserves the separate nested field.
 UPDATE m004_ledger_receipt_candidate.config_fixture SET legacy=legacy||'{"legacy_edit":true}'::jsonb WHERE owner=a;
 IF NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.config_fixture WHERE owner=a AND nested->'9007199254740995'=intent AND nested_revision=1)
 THEN RAISE EXCEPTION 'A12 legacy'; END IF;
 -- A13 synthetic legacy ledger edit cannot be replayed into new ledger.
 UPDATE m004_ledger_receipt_candidate.ledger_fixture SET category='Other' WHERE owner=a AND id=9007199254740995;
 blocked:=false;
 BEGIN PERFORM m004_ledger_receipt_candidate.fixture_insert(a,op2,binding,9007199254740997);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'No dispatch claim' THEN RAISE; END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'A13 edit replay'; END IF;
 -- A14 retain historical receipt after synthetic deletion, prevent resurrection.
 DELETE FROM m004_ledger_receipt_candidate.ledger_fixture WHERE owner=a;
 blocked:=false;
 BEGIN PERFORM m004_ledger_receipt_candidate.fixture_insert(a,op2,binding,9007199254740997);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'No dispatch claim' THEN RAISE; END IF;blocked:=true;END;
 IF m004_ledger_receipt_candidate.claim(a,op2,binding)
 THEN RAISE EXCEPTION 'A14 deletion claim reopened'; END IF;
 IF NOT blocked OR EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.ledger_fixture)
 OR NOT EXISTS(SELECT 1 FROM m004_ledger_receipt_candidate.operations WHERE owner=a AND operation_id=op2 AND state='association-confirmed')
 THEN RAISE EXCEPTION 'A14 deletion replay'; END IF;
 -- A15 closed application grants. No role impersonation or live RLS proof.
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='m004_ledger_receipt_candidate' AND c.relkind='r'
 AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE')))
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='m004_ledger_receipt_candidate' AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE')
 OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE')))
 THEN RAISE EXCEPTION 'A15 privileges'; END IF;
END $test$;
SELECT 'M004 S2B atomic ledger receipt fixture: 15 assertion groups completed' AS result;
ROLLBACK;
