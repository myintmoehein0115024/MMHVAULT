-- Candidate rollback-only synthetic receipt storage test. NOT deployed.
-- No Auth calls, existing business relations, shared grants or real identities.
BEGIN;
SET LOCAL statement_timeout='5s';
CREATE TEMP TABLE m004_receipt_fixture(
 slot text PRIMARY KEY CHECK(slot='qa_v2_m004'),
 operation_id uuid NOT NULL UNIQUE,
 admission_id uuid NOT NULL UNIQUE,
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 5),
 state text NOT NULL CHECK(state IN ('reserved','claiming','created','active','reconcile','expired')),
 owner_id uuid,
 expires_at timestamptz NOT NULL,
 CHECK((state IN ('reserved','claiming','expired') AND owner_id IS NULL)
 OR (state IN ('created','active') AND owner_id IS NOT NULL) OR state='reconcile')
) ON COMMIT DROP;
DO $test$
DECLARE n integer; op constant uuid:='11111111-1111-4111-8111-111111111111'; adm constant uuid:='22222222-2222-4222-8222-222222222222'; own constant uuid:='33333333-3333-4333-8333-333333333333';
BEGIN
 INSERT INTO m004_receipt_fixture VALUES('qa_v2_m004',op,adm,1,'reserved',NULL,statement_timestamp()+interval '5 minutes');
 BEGIN
 INSERT INTO m004_receipt_fixture VALUES('qa_v2_m004','44444444-4444-4444-8444-444444444444',adm,1,'reserved',NULL,statement_timestamp()+interval '5 minutes');
 RAISE EXCEPTION 'duplicate reservation accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 UPDATE m004_receipt_fixture SET state='claiming',revision=revision+1 WHERE slot='qa_v2_m004' AND operation_id=op AND admission_id=adm AND revision=1 AND state='reserved' AND expires_at>clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'claim failed'; END IF;
 UPDATE m004_receipt_fixture SET state='claiming',revision=revision+1 WHERE slot='qa_v2_m004' AND operation_id=op AND admission_id=adm AND revision=1 AND state='reserved' AND expires_at>clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'stale claim accepted'; END IF;
 UPDATE m004_receipt_fixture SET state='created',owner_id=own,revision=revision+1 WHERE slot='qa_v2_m004' AND operation_id=op AND admission_id=adm AND revision=2 AND state='claiming' AND expires_at>clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'create receipt failed'; END IF;
 UPDATE m004_receipt_fixture SET state='active',revision=revision+1 WHERE slot='qa_v2_m004' AND operation_id=op AND admission_id=adm AND revision=3 AND state='created' AND owner_id=op AND expires_at>clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'wrong owner accepted'; END IF;
 UPDATE m004_receipt_fixture SET state='active',revision=revision+1 WHERE slot='qa_v2_m004' AND operation_id=op AND admission_id=adm AND revision=3 AND state='created' AND owner_id=own AND expires_at>clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'active receipt failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM m004_receipt_fixture WHERE revision=4 AND state='active' AND owner_id=own) THEN RAISE EXCEPTION 'final receipt mismatch'; END IF;
END $test$;
SELECT 'synthetic CAS fixture passed' AS result;
ROLLBACK;
