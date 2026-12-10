-- M004 S2B: alternative bounded receipt lifecycle contract, REVIEW ONLY.
-- Isolated synthetic owner/ledger/receipt fixture, never a migration.
-- No Auth, real ledger/config, existing privileges or external calls.
BEGIN;
SET LOCAL statement_timeout='5s';
CREATE SCHEMA m004_receipt_retention_qa;
REVOKE ALL ON SCHEMA m004_receipt_retention_qa FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE m004_receipt_retention_qa.owner_fixture(
 owner uuid PRIMARY KEY,
 issued_seq bigint NOT NULL DEFAULT 0 CHECK(issued_seq>=0),
 CHECK(owner<>'00000000-0000-0000-0000-000000000000')
);
CREATE TABLE m004_receipt_retention_qa.ledger_fixture(
 id bigint PRIMARY KEY CHECK(id>0),
 owner uuid NOT NULL REFERENCES m004_receipt_retention_qa.owner_fixture(owner) ON DELETE CASCADE
);
CREATE TABLE m004_receipt_retention_qa.receipts(
 owner uuid NOT NULL REFERENCES m004_receipt_retention_qa.owner_fixture(owner) ON DELETE CASCADE,
 issued_seq bigint NOT NULL CHECK(issued_seq>0),
 operation_id uuid NOT NULL,
 request_binding text NOT NULL CHECK(request_binding ~ '^[a-f0-9]{64}$'),
 state text NOT NULL CHECK(state IN ('issued','claiming','ledger-confirmed','association-confirmed','deleted-confirmed')),
 record_id bigint CHECK(record_id>0),
 finished_at timestamptz,
 PRIMARY KEY(owner,issued_seq),
 UNIQUE(owner,operation_id),
 UNIQUE(record_id),
 CHECK((state IN ('issued','claiming') AND record_id IS NULL AND finished_at IS NULL)
 OR (state='ledger-confirmed' AND record_id IS NOT NULL AND finished_at IS NULL)
 OR (state IN ('association-confirmed','deleted-confirmed') AND record_id IS NOT NULL AND finished_at IS NOT NULL))
);
ALTER TABLE m004_receipt_retention_qa.owner_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_receipt_retention_qa.owner_fixture FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_receipt_retention_qa.ledger_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_receipt_retention_qa.ledger_fixture FORCE ROW LEVEL SECURITY;
ALTER TABLE m004_receipt_retention_qa.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_receipt_retention_qa.receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA m004_receipt_retention_qa FROM PUBLIC,anon,authenticated,service_role;

-- Issue is separate from dispatch/recovery. Trusted server must authenticate
-- current owner and a fresh, one-use explicit admission before issuing.
-- The function has NO client-supplied operation UUID or sequence.
-- Unknown issuance result: reconcile that admission, never issue blindly.
-- Admission authority/one-use persistence and actual operation binding
-- remain separate prerequisites. This function alone cannot prove them.
-- Capacity=4 is intentionally tiny for this fixture, NOT a production limit.
CREATE FUNCTION m004_receipt_retention_qa.issue(p_owner uuid,p_binding text)
RETURNS TABLE(issued_seq text,operation_id uuid)
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE s bigint; o uuid;
BEGIN
 SELECT f.issued_seq INTO s FROM m004_receipt_retention_qa.owner_fixture f WHERE f.owner=p_owner FOR UPDATE;
 IF NOT FOUND OR s=9223372036854775807 THEN RAISE EXCEPTION 'Owner unavailable'; END IF;
 IF (SELECT count(*) FROM m004_receipt_retention_qa.receipts r WHERE r.owner=p_owner)>=4 THEN RAISE EXCEPTION 'Fixture capacity'; END IF;
 s:=s+1;
 o:=pg_catalog.gen_random_uuid();
 UPDATE m004_receipt_retention_qa.owner_fixture f SET issued_seq=s WHERE f.owner=p_owner;
 INSERT INTO m004_receipt_retention_qa.receipts(owner,issued_seq,operation_id,request_binding,state)
 VALUES(p_owner,s,o,p_binding,'issued');
 RETURN QUERY SELECT s::text,o;
END $fn$;

-- Dispatch accepts only an EXISTING issued sequence + UUID + binding.
-- Missing/retired/unknown operations cannot create a reservation.
-- No caller-controlled sequence assignment and no claim reset.
CREATE FUNCTION m004_receipt_retention_qa.claim(p_owner uuid,p_seq bigint,p_operation uuid,p_binding text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM 1 FROM m004_receipt_retention_qa.owner_fixture WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE m004_receipt_retention_qa.receipts SET state='claiming'
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND request_binding=p_binding AND state='issued';
 RETURN FOUND;
END $fn$;

-- Synthetic ledger and receipt transaction. No live financial semantics.
CREATE FUNCTION m004_receipt_retention_qa.fixture_record(p_owner uuid,p_seq bigint,p_operation uuid,p_record bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM 1 FROM m004_receipt_retention_qa.owner_fixture WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner unavailable'; END IF;
 PERFORM 1 FROM m004_receipt_retention_qa.receipts WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND state='claiming' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'No claim'; END IF;
 INSERT INTO m004_receipt_retention_qa.ledger_fixture(id,owner) VALUES(p_record,p_owner);
 UPDATE m004_receipt_retention_qa.receipts SET state='ledger-confirmed',record_id=p_record
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation AND state='claiming';
 IF NOT FOUND THEN RAISE EXCEPTION 'Receipt mismatch'; END IF;
 RETURN true;
END $fn$;

-- Synthetic terminal transition. Real association must independently prove
-- saved metadata; actual deletion must atomically prove owner ledger deletion.
-- No absent/filtered history or client flag can establish a real deletion.
CREATE FUNCTION m004_receipt_retention_qa.fixture_finish(p_owner uuid,p_seq bigint,p_operation uuid,p_delete boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE r m004_receipt_retention_qa.receipts%ROWTYPE;
BEGIN
 PERFORM 1 FROM m004_receipt_retention_qa.owner_fixture WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner unavailable'; END IF;
 SELECT * INTO r FROM m004_receipt_retention_qa.receipts WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation FOR UPDATE;
 IF NOT FOUND OR r.state NOT IN ('ledger-confirmed','association-confirmed') OR (NOT p_delete AND r.state<>'ledger-confirmed') THEN RAISE EXCEPTION 'Not eligible'; END IF;
 IF p_delete THEN
  DELETE FROM m004_receipt_retention_qa.ledger_fixture WHERE owner=p_owner AND id=r.record_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'No confirmed deletion'; END IF;
 ELSE
  PERFORM 1 FROM m004_receipt_retention_qa.ledger_fixture WHERE owner=p_owner AND id=r.record_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing ledger'; END IF;
 END IF;
 UPDATE m004_receipt_retention_qa.receipts SET state=CASE WHEN p_delete THEN 'deleted-confirmed' ELSE 'association-confirmed' END,finished_at=clock_timestamp()
 WHERE owner=p_owner AND issued_seq=p_seq AND operation_id=p_operation;
 RETURN true;
END $fn$;

-- Explicit authorized cleanup only. 90 days and batch 2 are TEST PARAMETERS,
-- not selected production retention/limits. No scheduler; never cleanup
-- issued, claiming, ledger-confirmed or ambiguous states. Deleting terminal
-- receipts cannot make old keys issuable because issue assigns new sequences,
-- and claim never inserts. Real authority must also bind fresh admission and
-- prohibit recreation of old operation or owner identity.
CREATE FUNCTION m004_receipt_retention_qa.purge_terminal(p_owner uuid)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE removed integer;
BEGIN
 PERFORM 1 FROM m004_receipt_retention_qa.owner_fixture WHERE owner=p_owner FOR UPDATE;
 IF NOT FOUND THEN RETURN 0; END IF;
 WITH eligible AS (
  SELECT r.issued_seq FROM m004_receipt_retention_qa.receipts r
  WHERE r.owner=p_owner AND r.state IN ('association-confirmed','deleted-confirmed')
  AND r.finished_at<=clock_timestamp()-interval '90 days'
  ORDER BY r.issued_seq LIMIT 2 FOR UPDATE
 )
 DELETE FROM m004_receipt_retention_qa.receipts r USING eligible e
 WHERE r.owner=p_owner AND r.issued_seq=e.issued_seq;
 GET DIAGNOSTICS removed=ROW_COUNT;
 RETURN removed;
END $fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA m004_receipt_retention_qa FROM PUBLIC,anon,authenticated,service_role;

DO $test$
DECLARE
 a constant uuid:='00000000-0000-4000-8000-000000000101';
 b constant uuid:='00000000-0000-4000-8000-000000000102';
 h constant text:=repeat('a',64);
 s1 bigint;s2 bigint;s3 bigint;s4 bigint;s5 bigint;sb bigint;
 o1 uuid;o2 uuid;o3 uuid;o4 uuid;o5 uuid;ob uuid;
 blocked boolean; n integer;
BEGIN
 INSERT INTO m004_receipt_retention_qa.owner_fixture(owner) VALUES(a),(b);
 -- L01 independently issued monotonic sequence and server UUID.
 SELECT issued_seq::bigint,operation_id INTO s1,o1 FROM m004_receipt_retention_qa.issue(a,h);
 SELECT issued_seq::bigint,operation_id INTO s2,o2 FROM m004_receipt_retention_qa.issue(a,h);
 SELECT issued_seq::bigint,operation_id INTO sb,ob FROM m004_receipt_retention_qa.issue(b,h);
 IF s1<>1 OR s2<>2 OR sb<>1 OR o1 IS NULL OR o2 IS NULL OR ob IS NULL OR o1=o2 THEN RAISE EXCEPTION 'L01 issue'; END IF;
 -- L02 wrong sequence, UUID, owner and binding cannot claim.
 IF m004_receipt_retention_qa.claim(a,s1,o2,h) THEN RAISE EXCEPTION 'L02 sequence'; END IF;
 IF m004_receipt_retention_qa.claim(b,s1,o1,h) THEN RAISE EXCEPTION 'L02 owner'; END IF;
 IF m004_receipt_retention_qa.claim(a,s1,o1,repeat('b',64)) THEN RAISE EXCEPTION 'L02 binding'; END IF;
 -- L03 exactly one claim; duplicate does not dispatch.
 IF NOT m004_receipt_retention_qa.claim(a,s1,o1,h) THEN RAISE EXCEPTION 'L03 claim'; END IF;
 IF m004_receipt_retention_qa.claim(a,s1,o1,h) THEN RAISE EXCEPTION 'L03 duplicate'; END IF;
 -- L04 terminal association, retaining actual ledger fixture.
 PERFORM m004_receipt_retention_qa.fixture_record(a,s1,o1,9007199254740993);
 PERFORM m004_receipt_retention_qa.fixture_finish(a,s1,o1,false);
 IF NOT EXISTS(SELECT 1 FROM m004_receipt_retention_qa.receipts WHERE owner=a AND issued_seq=s1 AND state='association-confirmed' AND finished_at IS NOT NULL) THEN RAISE EXCEPTION 'L04 terminal'; END IF;
 -- L05 explicit deletion confirmation does not resurrect.
 PERFORM m004_receipt_retention_qa.claim(a,s2,o2,h);
 PERFORM m004_receipt_retention_qa.fixture_record(a,s2,o2,9007199254740995);
 PERFORM m004_receipt_retention_qa.fixture_finish(a,s2,o2,true);
 IF EXISTS(SELECT 1 FROM m004_receipt_retention_qa.ledger_fixture WHERE id=9007199254740995)
 OR NOT EXISTS(SELECT 1 FROM m004_receipt_retention_qa.receipts WHERE owner=a AND issued_seq=s2 AND state='deleted-confirmed') THEN RAISE EXCEPTION 'L05 deletion'; END IF;
 -- L06 recent terminals protected from cleanup.
 n:=m004_receipt_retention_qa.purge_terminal(a);
 IF n<>0 THEN RAISE EXCEPTION 'L06 recent'; END IF;
 -- L07 unknown and incomplete operations occupy capacity, not discarded.
 SELECT issued_seq::bigint,operation_id INTO s3,o3 FROM m004_receipt_retention_qa.issue(a,h);
 SELECT issued_seq::bigint,operation_id INTO s4,o4 FROM m004_receipt_retention_qa.issue(a,h);
 PERFORM m004_receipt_retention_qa.claim(a,s3,o3,h);
 PERFORM m004_receipt_retention_qa.claim(a,s4,o4,h);
 PERFORM m004_receipt_retention_qa.fixture_record(a,s4,o4,9007199254740997);
 blocked:=false;
 BEGIN PERFORM m004_receipt_retention_qa.issue(a,h);
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Fixture capacity' THEN RAISE; END IF;blocked:=true;END;
 IF NOT blocked THEN RAISE EXCEPTION 'L07 capacity'; END IF;
 -- L08 only test clock preparation; no production backdating.
 UPDATE m004_receipt_retention_qa.receipts SET finished_at=clock_timestamp()-interval '91 days'
 WHERE owner=a AND issued_seq IN (s1,s2);
 n:=m004_receipt_retention_qa.purge_terminal(a);
 IF n<>2 THEN RAISE EXCEPTION 'L08 eligible count'; END IF;
 IF (SELECT count(*) FROM m004_receipt_retention_qa.receipts WHERE owner=a)<>2
 OR NOT EXISTS(SELECT 1 FROM m004_receipt_retention_qa.receipts WHERE owner=a AND issued_seq=s3 AND state='claiming')
 OR NOT EXISTS(SELECT 1 FROM m004_receipt_retention_qa.receipts WHERE owner=a AND issued_seq=s4 AND state='ledger-confirmed')
 OR NOT EXISTS(SELECT 1 FROM m004_receipt_retention_qa.ledger_fixture WHERE owner=a AND id=9007199254740993)
 THEN RAISE EXCEPTION 'L08 retention isolation'; END IF;
 -- L09 retired keys cannot be recreated, even after terminal cleanup.
 IF m004_receipt_retention_qa.claim(a,s1,o1,h) THEN RAISE EXCEPTION 'L09 retired association'; END IF;
 IF m004_receipt_retention_qa.claim(a,s2,o2,h) THEN RAISE EXCEPTION 'L09 retired deletion'; END IF;
 -- L10 issuance continues above high-water mark, no sequence reuse.
 SELECT issued_seq::bigint,operation_id INTO s5,o5 FROM m004_receipt_retention_qa.issue(a,h);
 IF s5<>5 OR o5 IN (o1,o2,o3,o4) THEN RAISE EXCEPTION 'L10 sequence'; END IF;
 IF m004_receipt_retention_qa.claim(a,s5,o1,h) THEN RAISE EXCEPTION 'L10 stale UUID'; END IF;
 -- L11 owner deletion cascades only the synthetic owner's rows.
 DELETE FROM m004_receipt_retention_qa.owner_fixture WHERE owner=a;
 IF EXISTS(SELECT 1 FROM m004_receipt_retention_qa.receipts WHERE owner=a)
 OR EXISTS(SELECT 1 FROM m004_receipt_retention_qa.ledger_fixture WHERE owner=a)
 OR NOT EXISTS(SELECT 1 FROM m004_receipt_retention_qa.receipts WHERE owner=b AND issued_seq=sb AND operation_id=ob)
 THEN RAISE EXCEPTION 'L11 cascade'; END IF;
 IF m004_receipt_retention_qa.claim(a,s3,o3,h) THEN RAISE EXCEPTION 'L11 removed owner'; END IF;
 -- L12 closed ACL and invoker functions; not real RLS impersonation.
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='m004_receipt_retention_qa' AND c.relkind='r'
 AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE')))
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='m004_receipt_retention_qa' AND (p.prosecdef OR has_function_privilege('anon',p.oid,'EXECUTE')
 OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE')))
 THEN RAISE EXCEPTION 'L12 privileges'; END IF;
END $test$;
SELECT 'M004 S2B receipt retention lifecycle: 12 assertion groups completed' AS result;
ROLLBACK;
