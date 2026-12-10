-- M004 V2 unified closed storage contract candidate, NOT a migration.
-- No real owner/ledger access, no grant/policy, no admission creation endpoint.
-- Prepared only; execute only after separately approved isolated review.
BEGIN;
SET LOCAL statement_timeout='5s';
CREATE SCHEMA m004_save_v2_candidate;
REVOKE ALL ON SCHEMA m004_save_v2_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE m004_save_v2_candidate.owner_gate(
 owner uuid PRIMARY KEY, issued_seq bigint NOT NULL DEFAULT 0 CHECK(issued_seq>=0),
 CHECK(owner<>'00000000-0000-0000-0000-000000000000')
);
-- Admission producer intentionally absent; must be a separately reviewed
-- one-use fresh intent, with server-owned keyed request/config/path binding.
-- No caller-created owner, arbitrary admission or raw payload storage.
CREATE TABLE m004_save_v2_candidate.admissions(
 owner uuid NOT NULL REFERENCES m004_save_v2_candidate.owner_gate(owner) ON DELETE CASCADE,
 admission_id uuid NOT NULL, request_binding text NOT NULL CHECK(request_binding ~ '^[0-9a-f]{64}$'),
 expected_config_stamp text NOT NULL CHECK(length(expected_config_stamp) BETWEEN 1 AND 64),
 expected_nested_revision bigint NOT NULL CHECK(expected_nested_revision BETWEEN 0 AND 9007199254740991),
 intent jsonb NOT NULL CHECK((jsonb_typeof(intent)='object' AND intent ?& ARRAY['ids','canonical','path'] AND (intent-ARRAY['ids','canonical','path'])='{}'::jsonb AND octet_length(intent::text)<=32768) IS TRUE),
 expires_at timestamptz NOT NULL,
 used_seq bigint, used_operation uuid,
 PRIMARY KEY(owner,admission_id), UNIQUE(owner,used_seq),
 CHECK((used_seq IS NULL AND used_operation IS NULL) OR (used_seq IS NOT NULL AND used_seq>0 AND used_operation IS NOT NULL))
);
CREATE TABLE m004_save_v2_candidate.operations(
 owner uuid NOT NULL REFERENCES m004_save_v2_candidate.owner_gate(owner) ON DELETE CASCADE,
 issued_seq bigint NOT NULL CHECK(issued_seq>0), operation_id uuid NOT NULL, admission_id uuid NOT NULL,
 request_binding text NOT NULL CHECK(request_binding ~ '^[0-9a-f]{64}$'),
 expected_config_stamp text NOT NULL CHECK(length(expected_config_stamp) BETWEEN 1 AND 64),
 expected_nested_revision bigint NOT NULL CHECK(expected_nested_revision BETWEEN 0 AND 9007199254740991),
 intent jsonb NOT NULL CHECK((jsonb_typeof(intent)='object' AND intent ?& ARRAY['ids','canonical','path'] AND (intent-ARRAY['ids','canonical','path'])='{}'::jsonb AND jsonb_typeof(intent->'ids')='object' AND jsonb_typeof(intent->'canonical')='object' AND jsonb_typeof(intent->'path')='array' AND jsonb_array_length(intent->'path')<=64 AND octet_length(intent::text)<=32768) IS TRUE),
 expires_at timestamptz NOT NULL, state text NOT NULL, revision bigint NOT NULL,
 record_id bigint CHECK(record_id>0), finished_at timestamptz,
 PRIMARY KEY(owner,issued_seq), UNIQUE(owner,operation_id), UNIQUE(owner,admission_id), UNIQUE(record_id),
 CHECK((state='issued' AND revision=1 AND record_id IS NULL AND finished_at IS NULL)
 OR (state='claiming' AND revision=2 AND record_id IS NULL AND finished_at IS NULL)
 OR (state='ledger-confirmed' AND revision=3 AND record_id IS NOT NULL AND finished_at IS NULL)
 OR (state='association-confirmed' AND revision=4 AND record_id IS NOT NULL AND finished_at IS NOT NULL))
);
ALTER TABLE m004_save_v2_candidate.owner_gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_save_v2_candidate.owner_gate FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_save_v2_candidate.admissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_save_v2_candidate.admissions FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_save_v2_candidate.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_save_v2_candidate.operations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA m004_save_v2_candidate FROM PUBLIC,anon,authenticated,service_role;
-- Existing admission only; exact replay returns the same key if still present.
-- Missing/retired admission or operation never recreated. Capacity 4 is a
-- fixture value only. Actual capacity, admission expiry issuance/cleanup,
-- deletion/tombstone policy, owner lifecycle and driver remain gated.
CREATE FUNCTION m004_save_v2_candidate.issue(
 p_owner uuid,p_admission uuid,p_binding text,p_stamp text,p_revision bigint,p_intent jsonb
) RETURNS TABLE(issued_seq text,operation_id uuid)
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE a m004_save_v2_candidate.admissions%ROWTYPE; s bigint; o uuid;
BEGIN
 SELECT g.issued_seq INTO s FROM m004_save_v2_candidate.owner_gate g WHERE g.owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner unavailable'; END IF;
 SELECT * INTO a FROM m004_save_v2_candidate.admissions x WHERE x.owner=p_owner AND x.admission_id=p_admission FOR UPDATE;
 IF NOT FOUND OR a.request_binding IS DISTINCT FROM p_binding OR a.expected_config_stamp IS DISTINCT FROM p_stamp
 OR a.expected_nested_revision IS DISTINCT FROM p_revision OR a.intent IS DISTINCT FROM p_intent THEN RAISE EXCEPTION 'Admission unavailable'; END IF;
 IF a.used_seq IS NOT NULL THEN
  RETURN QUERY SELECT r.issued_seq::text,r.operation_id FROM m004_save_v2_candidate.operations r
  WHERE r.owner=p_owner AND r.issued_seq=a.used_seq AND r.operation_id=a.used_operation AND r.admission_id=p_admission AND r.request_binding=p_binding;
  IF NOT FOUND THEN RAISE EXCEPTION 'Issued operation unavailable'; END IF;
  RETURN;
 END IF;
 IF a.expires_at<=clock_timestamp() OR s=9223372036854775807 THEN RAISE EXCEPTION 'Admission expired or capacity'; END IF;
 IF (SELECT count(*) FROM m004_save_v2_candidate.operations r WHERE r.owner=p_owner)>=4 THEN RAISE EXCEPTION 'Fixture capacity'; END IF;
 s:=s+1;o:=pg_catalog.gen_random_uuid();
 UPDATE m004_save_v2_candidate.owner_gate g SET issued_seq=s WHERE g.owner=p_owner;
 INSERT INTO m004_save_v2_candidate.operations(owner,issued_seq,operation_id,admission_id,request_binding,expected_config_stamp,expected_nested_revision,intent,expires_at,state,revision)
 VALUES(p_owner,s,o,p_admission,p_binding,p_stamp,p_revision,p_intent,a.expires_at,'issued',1);
 UPDATE m004_save_v2_candidate.admissions x SET used_seq=s,used_operation=o WHERE x.owner=p_owner AND x.admission_id=p_admission AND x.used_seq IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Admission consumed'; END IF;
 RETURN QUERY SELECT s::text,o;
END $fn$;
CREATE FUNCTION m004_save_v2_candidate.claim(p_owner uuid,p_seq bigint,p_operation uuid,p_binding text)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM 1 FROM m004_save_v2_candidate.owner_gate WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE m004_save_v2_candidate.operations SET state='claiming',revision=2
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND request_binding=p_binding
 AND state='issued' AND revision=1 AND expires_at>clock_timestamp();
 RETURN FOUND;
END $fn$;
-- Trusted adapter must already hold config/gate/receipt locks and commit in
-- the SAME transaction as original native INSERT. Function alone is not proof.
CREATE FUNCTION m004_save_v2_candidate.record_ledger(p_owner uuid,p_seq bigint,p_operation uuid,p_binding text,p_id text)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE v bigint;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,18}$' THEN RAISE EXCEPTION 'Exact ID required'; END IF;
 v:=p_id::bigint;
 UPDATE m004_save_v2_candidate.operations SET state='ledger-confirmed',revision=3,record_id=v
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND request_binding=p_binding AND state='claiming' AND revision=2 AND record_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim mismatch'; END IF;
 RETURN v::text;
END $fn$;
CREATE FUNCTION m004_save_v2_candidate.confirm_association(p_owner uuid,p_seq bigint,p_operation uuid,p_binding text,p_id text)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,18}$' THEN RAISE EXCEPTION 'Exact ID required'; END IF;
 UPDATE m004_save_v2_candidate.operations SET state='association-confirmed',revision=4,finished_at=clock_timestamp()
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND request_binding=p_binding
 AND record_id=p_id::bigint AND state='ledger-confirmed' AND revision=3;
 IF NOT FOUND THEN RAISE EXCEPTION 'Association mismatch'; END IF;
 RETURN true;
END $fn$;
CREATE FUNCTION m004_save_v2_candidate.read_pending(p_owner uuid,p_after bigint DEFAULT NULL,p_limit integer DEFAULT 20)
 RETURNS TABLE(owner text,issued_seq text,operation_id uuid,state text,revision text,record_id text,intent jsonb,expected_config_stamp text,expected_nested_revision text)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT r.owner::text,r.issued_seq::text,r.operation_id,r.state,r.revision::text,r.record_id::text,r.intent,r.expected_config_stamp,r.expected_nested_revision::text
 FROM m004_save_v2_candidate.operations r
 WHERE r.owner=p_owner AND r.state IN ('issued','claiming','ledger-confirmed') AND (p_after IS NULL OR r.issued_seq>p_after)
 ORDER BY r.issued_seq LIMIT greatest(1,least(coalesce(p_limit,20),50))
$fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_save_v2_candidate FROM PUBLIC,anon,authenticated,service_role;
-- No terminal purge or real account deletion in this integrated contract yet.
-- Old reserve-on-missing API is intentionally absent. No public grant.
ROLLBACK;
