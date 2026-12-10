-- M004 S2B: closed durable ledger receipt storage design.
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
ROLLBACK;
