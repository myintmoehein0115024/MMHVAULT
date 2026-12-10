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
 RETURNS TABLE(issued_seq text,operation_id uuid,state text,revision text,record_id text,intent jsonb,expected_config_stamp text,expected_nested_revision text)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT r.issued_seq::text,r.operation_id,r.state,r.revision::text,r.record_id::text,r.intent,r.expected_config_stamp,r.expected_nested_revision::text
 FROM m004_save_v2_candidate.operations r
 WHERE r.owner=p_owner AND r.state IN ('issued','claiming','ledger-confirmed') AND (p_after IS NULL OR r.issued_seq>p_after)
 ORDER BY r.issued_seq LIMIT greatest(1,least(coalesce(p_limit,20),50))
$fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_save_v2_candidate FROM PUBLIC,anon,authenticated,service_role;
-- No terminal purge or real account deletion in this integrated contract yet.
-- Old reserve-on-missing API is intentionally absent. No public grant.

-- Two isolated synthetic relations; no real APP or Auth tables.
CREATE TABLE m004_save_v2_candidate.ledger_fixture(
 id bigint PRIMARY KEY CHECK(id>0), owner uuid NOT NULL REFERENCES m004_save_v2_candidate.owner_gate(owner) ON DELETE CASCADE,
 category text NOT NULL, amount numeric NOT NULL
);
CREATE TABLE m004_save_v2_candidate.config_fixture(
 owner uuid PRIMARY KEY REFERENCES m004_save_v2_candidate.owner_gate(owner) ON DELETE CASCADE,
 legacy jsonb NOT NULL, nested jsonb NOT NULL, nested_revision bigint NOT NULL
);
ALTER TABLE m004_save_v2_candidate.ledger_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_save_v2_candidate.ledger_fixture FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_save_v2_candidate.config_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_save_v2_candidate.config_fixture FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA m004_save_v2_candidate FROM PUBLIC,anon,authenticated,service_role;

-- Synthetic native INSERT and receipt in one transaction/subtransaction.
-- p_id and amount are fixture values, not a user-controlled live API.
CREATE FUNCTION m004_save_v2_candidate.fixture_save(p_owner uuid,p_seq bigint,p_op uuid,p_binding text,p_id bigint,p_fail boolean DEFAULT false)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE r m004_save_v2_candidate.operations%ROWTYPE; v text;
BEGIN
 PERFORM 1 FROM m004_save_v2_candidate.config_fixture WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Config unavailable'; END IF;
 PERFORM 1 FROM m004_save_v2_candidate.owner_gate WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner unavailable'; END IF;
 SELECT * INTO r FROM m004_save_v2_candidate.operations WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_op FOR UPDATE;
 IF NOT FOUND OR r.state<>'claiming' OR r.request_binding IS DISTINCT FROM p_binding THEN RAISE EXCEPTION 'Claim unavailable'; END IF;
 INSERT INTO m004_save_v2_candidate.ledger_fixture(id,owner,category,amount)
 VALUES(p_id,p_owner,r.intent->'canonical'->>'category',1234567890.123456789012345678) RETURNING id::text INTO v;
 PERFORM m004_save_v2_candidate.record_ledger(p_owner,p_seq,p_op,p_binding,v);
 IF p_fail THEN RAISE EXCEPTION 'Fixture ledger rollback'; END IF;
 RETURN v;
END $fn$;
CREATE FUNCTION m004_save_v2_candidate.fixture_link(p_owner uuid,p_seq bigint,p_op uuid,p_binding text,p_fail boolean DEFAULT false)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE r m004_save_v2_candidate.operations%ROWTYPE; c m004_save_v2_candidate.config_fixture%ROWTYPE;
BEGIN
 SELECT * INTO c FROM m004_save_v2_candidate.config_fixture WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Config unavailable'; END IF;
 PERFORM 1 FROM m004_save_v2_candidate.owner_gate WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner unavailable'; END IF;
 SELECT * INTO r FROM m004_save_v2_candidate.operations WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_op FOR UPDATE;
 IF NOT FOUND OR r.state<>'ledger-confirmed' OR r.request_binding IS DISTINCT FROM p_binding THEN RAISE EXCEPTION 'Receipt unavailable'; END IF;
 PERFORM 1 FROM m004_save_v2_candidate.ledger_fixture WHERE owner=p_owner AND id=r.record_id AND category=r.intent->'canonical'->>'category' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ledger unavailable'; END IF;
 IF c.nested_revision<>r.expected_nested_revision THEN RAISE EXCEPTION 'Revision conflict'; END IF;
 UPDATE m004_save_v2_candidate.config_fixture SET nested=nested||jsonb_build_object(r.record_id::text,r.intent),nested_revision=nested_revision+1
 WHERE owner=p_owner AND nested_revision=r.expected_nested_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAS failure'; END IF;
 PERFORM m004_save_v2_candidate.confirm_association(p_owner,p_seq,p_op,p_binding,r.record_id::text);
 IF p_fail THEN RAISE EXCEPTION 'Fixture link rollback'; END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_save_v2_candidate FROM PUBLIC,anon,authenticated,service_role;

DO $test$
DECLARE
 a constant uuid:='00000000-0000-4000-8000-000000000101';
 b constant uuid:='00000000-0000-4000-8000-000000000102';
 ad1 constant uuid:='00000000-0000-4000-8000-000000000201';
 ad2 constant uuid:='00000000-0000-4000-8000-000000000202';
 ad3 constant uuid:='00000000-0000-4000-8000-000000000203';
 ad4 constant uuid:='00000000-0000-4000-8000-000000000204';
 ad5 constant uuid:='00000000-0000-4000-8000-000000000205';
 h constant text:=repeat('a',64);
 i constant jsonb:='{"ids":{"type":"expense","transaction":"expense-tx","category":"dining"},"canonical":{"type":"Expense","group":"Expense","category":"Dining"},"path":[{"id":"breakfast","name":"Breakfast"}]}';
 expected_legacy constant jsonb:='{"m003":{"keep":"123.456"},"other":true}';
 s1 bigint;s2 bigint;s3 bigint;s4 bigint;s5 bigint;sb bigint;sr bigint;
 o1 uuid;o2 uuid;o3 uuid;o4 uuid;o5 uuid;ob uuid;oreplay uuid;
 v text; blocked boolean;
BEGIN
 INSERT INTO m004_save_v2_candidate.owner_gate(owner,issued_seq) VALUES(a,9007199254740992),(b,0);
 INSERT INTO m004_save_v2_candidate.config_fixture VALUES(a,expected_legacy,'{}',0),(b,expected_legacy,'{}',0);
 -- Trusted producer represented ONLY by synthetic setup rows. No live producer.
 INSERT INTO m004_save_v2_candidate.admissions(owner,admission_id,request_binding,expected_config_stamp,expected_nested_revision,intent,expires_at)
 SELECT a,x,h,'fixture-stamp',0,i,clock_timestamp()+interval '10 minutes' FROM unnest(ARRAY[ad1,ad2,ad3,ad4,ad5]) x;
 INSERT INTO m004_save_v2_candidate.admissions(owner,admission_id,request_binding,expected_config_stamp,expected_nested_revision,intent,expires_at)
 VALUES(b,ad1,h,'fixture-stamp',0,i,clock_timestamp()+interval '10 minutes');

 -- V01 reject half-consumed admission state (both NULL directions).
 blocked:=false;
 BEGIN UPDATE m004_save_v2_candidate.admissions SET used_operation=ad1 WHERE owner=a AND admission_id=ad1;
 EXCEPTION WHEN check_violation THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'V01 missing sequence'; END IF;
 blocked:=false;
 BEGIN UPDATE m004_save_v2_candidate.admissions SET used_seq=1 WHERE owner=a AND admission_id=ad1;
 EXCEPTION WHEN check_violation THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'V01 missing operation'; END IF;
 -- V02 missing admission and missing operation never create state.
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.issue(b,ad2,h,'fixture-stamp',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission unavailable' THEN RAISE; END IF; blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'V02 missing admission'; END IF;
 IF m004_save_v2_candidate.claim(a,9007199254740993,ad1,h) THEN RAISE EXCEPTION 'V02 missing claim'; END IF;
 IF EXISTS(SELECT 1 FROM m004_save_v2_candidate.operations) THEN RAISE EXCEPTION 'V02 unexpected reservation'; END IF;
 -- V03 exact request binding, source stamp, revision and intent.
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.issue(a,ad1,repeat('b',64),'fixture-stamp',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission unavailable' THEN RAISE; END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'V03 binding';END IF;
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.issue(a,ad1,h,'changed',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission unavailable' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'V03 stamp';END IF;
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.issue(a,ad1,h,'fixture-stamp',1,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission unavailable' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'V03 revision';END IF;
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.issue(a,ad1,h,'fixture-stamp',0,jsonb_set(i,'{canonical,category}','"Other"'::jsonb));
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission unavailable' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'V03 intent';END IF;
 -- V04 exact bigint issuance and consumption, then independent readback.
 SELECT issued_seq::bigint,operation_id INTO s1,o1 FROM m004_save_v2_candidate.issue(a,ad1,h,'fixture-stamp',0,i);
 IF s1 IS DISTINCT FROM 9007199254740993::bigint OR o1 IS NULL THEN RAISE EXCEPTION 'V04 issued key'; END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.admissions WHERE owner=a AND admission_id=ad1 AND used_seq=s1 AND used_operation=o1)
 OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.operations WHERE owner=a AND issued_seq=s1 AND operation_id=o1 AND state='issued' AND revision=1)
 THEN RAISE EXCEPTION 'V04 consumption'; END IF;
 -- V05 same admission readback does not consume additional sequence.
 SELECT issued_seq::bigint,operation_id INTO sr,oreplay FROM m004_save_v2_candidate.issue(a,ad1,h,'fixture-stamp',0,i);
 IF sr IS DISTINCT FROM s1 OR oreplay IS DISTINCT FROM o1 OR (SELECT issued_seq FROM m004_save_v2_candidate.owner_gate WHERE owner=a)<>s1
 OR (SELECT count(*) FROM m004_save_v2_candidate.operations WHERE owner=a)<>1 THEN RAISE EXCEPTION 'V05 replay'; END IF;
 -- V06 wrong owner, sequence, operation and binding cannot claim.
 IF m004_save_v2_candidate.claim(b,s1,o1,h) THEN RAISE EXCEPTION 'V06 owner';END IF;
 IF m004_save_v2_candidate.claim(a,s1+1,o1,h) THEN RAISE EXCEPTION 'V06 sequence';END IF;
 IF m004_save_v2_candidate.claim(a,s1,ad1,h) THEN RAISE EXCEPTION 'V06 operation';END IF;
 IF m004_save_v2_candidate.claim(a,s1,o1,repeat('b',64)) THEN RAISE EXCEPTION 'V06 binding';END IF;
 -- V07 a second member has independent issuance and recovery.
 SELECT issued_seq::bigint,operation_id INTO sb,ob FROM m004_save_v2_candidate.issue(b,ad1,h,'fixture-stamp',0,i);
 IF sb IS DISTINCT FROM 1::bigint OR ob IS NULL OR ob=o1
 OR (SELECT count(*) FROM m004_save_v2_candidate.read_pending(a))<>1
 OR (SELECT count(*) FROM m004_save_v2_candidate.read_pending(b))<>1
 OR EXISTS(SELECT 1 FROM m004_save_v2_candidate.read_pending(b) WHERE operation_id=o1)
 THEN RAISE EXCEPTION 'V07 isolation'; END IF;
 -- V08 single claim; pending recovery retains unknown outcome.
 IF NOT m004_save_v2_candidate.claim(a,s1,o1,h) THEN RAISE EXCEPTION 'V08 claim';END IF;
 IF m004_save_v2_candidate.claim(a,s1,o1,h) THEN RAISE EXCEPTION 'V08 duplicate';END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.read_pending(a) WHERE issued_seq=s1::text AND operation_id=o1 AND state='claiming' AND record_id IS NULL)
 THEN RAISE EXCEPTION 'V08 recovery'; END IF;
 -- V09 ledger and receipt atomic, exact bigint and numeric precision.
 v:=m004_save_v2_candidate.fixture_save(a,s1,o1,h,9007199254740995);
 IF v IS DISTINCT FROM '9007199254740995' THEN RAISE EXCEPTION 'V09 text ID';END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.ledger_fixture WHERE owner=a AND id=9007199254740995 AND amount=1234567890.123456789012345678)
 OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.operations WHERE owner=a AND issued_seq=s1 AND record_id=9007199254740995 AND state='ledger-confirmed' AND revision=3)
 THEN RAISE EXCEPTION 'V09 readback'; END IF;
 -- V10 completed ledger cannot be dispatched again; exact recovery cursor.
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.fixture_save(a,s1,o1,h,9007199254740997);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Claim unavailable' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked OR (SELECT count(*) FROM m004_save_v2_candidate.ledger_fixture)<>1
 OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.read_pending(a) WHERE issued_seq=s1::text AND record_id='9007199254740995')
 OR EXISTS(SELECT 1 FROM m004_save_v2_candidate.read_pending(a,s1))
 THEN RAISE EXCEPTION 'V10 replay and cursor';END IF;
 -- V11 failed association rolls back metadata and receipt together.
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.fixture_link(a,s1,o1,h,true);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Fixture link rollback' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.config_fixture c WHERE c.owner=a AND c.legacy=expected_legacy AND c.nested='{}' AND c.nested_revision=0)
 OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.operations WHERE owner=a AND issued_seq=s1 AND state='ledger-confirmed')
 THEN RAISE EXCEPTION 'V11 rollback'; END IF;
 -- V12 stale revision refuses new link; reset ONLY the synthetic fixture.
 UPDATE m004_save_v2_candidate.config_fixture SET nested_revision=1 WHERE owner=a;
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.fixture_link(a,s1,o1,h);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Revision conflict' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'V12 revision';END IF;
 UPDATE m004_save_v2_candidate.config_fixture SET nested_revision=0 WHERE owner=a;
 -- V13 association complete and original M003/other data unchanged.
 IF NOT m004_save_v2_candidate.fixture_link(a,s1,o1,h) THEN RAISE EXCEPTION 'V13 mutation';END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.config_fixture c WHERE c.owner=a AND c.legacy=expected_legacy AND c.nested->'9007199254740995'=i AND c.nested_revision=1)
 OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.operations WHERE owner=a AND issued_seq=s1 AND state='association-confirmed' AND revision=4 AND finished_at IS NOT NULL)
 OR EXISTS(SELECT 1 FROM m004_save_v2_candidate.read_pending(a))
 THEN RAISE EXCEPTION 'V13 complete';END IF;
 -- V14 expired admission and expired issued operation are distinct guards.
 UPDATE m004_save_v2_candidate.admissions SET expires_at=clock_timestamp()-interval '1 second' WHERE owner=a AND admission_id=ad2;
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.issue(a,ad2,h,'fixture-stamp',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Admission expired or capacity' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'V14 expired admission';END IF;
 SELECT issued_seq::bigint,operation_id INTO s3,o3 FROM m004_save_v2_candidate.issue(a,ad3,h,'fixture-stamp',0,i);
 UPDATE m004_save_v2_candidate.operations SET expires_at=clock_timestamp()-interval '1 second' WHERE owner=a AND issued_seq=s3;
 IF m004_save_v2_candidate.claim(a,s3,o3,h) THEN RAISE EXCEPTION 'V14 expired operation';END IF;
 -- V15 injected failure rolls back original ledger and receipt, not claim.
 SELECT issued_seq::bigint,operation_id INTO s4,o4 FROM m004_save_v2_candidate.issue(a,ad4,h,'fixture-stamp',0,i);
 IF NOT m004_save_v2_candidate.claim(a,s4,o4,h) THEN RAISE EXCEPTION 'V15 claim';END IF;
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.fixture_save(a,s4,o4,h,9007199254740997,true);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Fixture ledger rollback' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked OR EXISTS(SELECT 1 FROM m004_save_v2_candidate.ledger_fixture WHERE id=9007199254740997)
 OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.operations WHERE owner=a AND issued_seq=s4 AND state='claiming' AND record_id IS NULL)
 THEN RAISE EXCEPTION 'V15 rollback';END IF;
 IF m004_save_v2_candidate.claim(a,s4,o4,h) THEN RAISE EXCEPTION 'V15 repeat';END IF;
 -- V16 simulate terminal retirement by deleting ONLY synthetic completed receipt.
 -- Not a purge function, retention policy, or actual business deletion.
 DELETE FROM m004_save_v2_candidate.operations WHERE owner=a AND issued_seq=s1 AND state='association-confirmed';
 IF NOT FOUND THEN RAISE EXCEPTION 'V16 fixture retirement';END IF;
 IF m004_save_v2_candidate.claim(a,s1,o1,h) THEN RAISE EXCEPTION 'V16 retired claim';END IF;
 blocked:=false;
 BEGIN PERFORM m004_save_v2_candidate.issue(a,ad1,h,'fixture-stamp',0,i);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Issued operation unavailable' THEN RAISE;END IF;blocked:=true;END;
 IF NOT blocked OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.ledger_fixture WHERE owner=a AND id=9007199254740995)
 THEN RAISE EXCEPTION 'V16 retired issuance';END IF;
 -- V17 high-water mark never resets; distinct new admission, incomplete retained.
 SELECT issued_seq::bigint,operation_id INTO s5,o5 FROM m004_save_v2_candidate.issue(a,ad5,h,'fixture-stamp',0,i);
 IF s5 IS DISTINCT FROM (s4+1) OR s5<=s1 OR o5 IS NULL OR o5=o1
 OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.operations WHERE owner=a AND issued_seq=s4 AND state='claiming')
 OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.operations WHERE owner=a AND issued_seq=s3 AND state='issued')
 THEN RAISE EXCEPTION 'V17 sequence';END IF;
 -- V18 isolated owner cascade and closed privileges.
 DELETE FROM m004_save_v2_candidate.owner_gate WHERE owner=a;
 IF EXISTS(SELECT 1 FROM m004_save_v2_candidate.operations WHERE owner=a)
 OR EXISTS(SELECT 1 FROM m004_save_v2_candidate.admissions WHERE owner=a)
 OR EXISTS(SELECT 1 FROM m004_save_v2_candidate.ledger_fixture WHERE owner=a)
 OR EXISTS(SELECT 1 FROM m004_save_v2_candidate.config_fixture WHERE owner=a)
 OR NOT EXISTS(SELECT 1 FROM m004_save_v2_candidate.operations WHERE owner=b AND operation_id=ob)
 THEN RAISE EXCEPTION 'V18 owner cascade'; END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='m004_save_v2_candidate' AND c.relkind='r'
 AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE')))
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='m004_save_v2_candidate' AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE')
 OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE')))
 THEN RAISE EXCEPTION 'V18 grants'; END IF;
END $test$;
SELECT 'M004 S2B V2 integrated save: 18 assertion groups completed' AS result;
ROLLBACK;
