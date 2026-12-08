-- V0128 review fixture only. Not a migration, API, or actual notification service.
-- A receipt survives inbox-item deletion without storing message content.
-- Account deletion, retention and authorization are outside this fixture.
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='2s';
CREATE TEMP TABLE v0128_operation (
 id uuid PRIMARY KEY, recipient_count integer NOT NULL CHECK(recipient_count BETWEEN 1 AND 100),
 state text NOT NULL CHECK(state IN ('pending','published','cancelled'))
) ON COMMIT DROP;
CREATE TEMP TABLE v0128_inbox (
 id uuid PRIMARY KEY, user_id uuid NOT NULL, UNIQUE(id,user_id)
) ON COMMIT DROP;
CREATE TEMP TABLE v0128_receipt (
 publication_id uuid NOT NULL REFERENCES pg_temp.v0128_operation(id) ON DELETE RESTRICT,
 recipient_id uuid NOT NULL, inbox_id uuid UNIQUE,
 PRIMARY KEY(publication_id,recipient_id),
 FOREIGN KEY(inbox_id,recipient_id) REFERENCES pg_temp.v0128_inbox(id,user_id) ON DELETE SET NULL (inbox_id)
) ON COMMIT DROP;
CREATE TEMP TABLE v0128_audit (
 publication_id uuid PRIMARY KEY REFERENCES pg_temp.v0128_operation(id) ON DELETE RESTRICT,
 recipient_count integer NOT NULL CHECK(recipient_count=2)
) ON COMMIT DROP;
DO $test$
DECLARE
 op constant uuid := '00000000-0000-4000-8000-000000000001';
 op2 constant uuid := '00000000-0000-4000-8000-000000000002';
 a constant uuid := '00000000-0000-4000-8000-000000000003';
 b constant uuid := '00000000-0000-4000-8000-000000000004';
 i1 constant uuid := '00000000-0000-4000-8000-000000000005';
 i2 constant uuid := '00000000-0000-4000-8000-000000000006';
 i3 constant uuid := '00000000-0000-4000-8000-000000000007';
 legacy constant uuid := '00000000-0000-4000-8000-000000000008';
 scenario text; n integer; passed integer := 0;
 failed boolean; expected_failure boolean;
BEGIN
 FOREACH scenario IN ARRAY ARRAY['publish','duplicate_recipient','wrong_owner','missing_inbox','missing_publication','reuse_inbox','partial_receipt','audit_failure','after_audit','delete_inbox','distinct_publication','legacy_preserved'] LOOP
  TRUNCATE pg_temp.v0128_receipt,pg_temp.v0128_audit,pg_temp.v0128_inbox,pg_temp.v0128_operation;
  INSERT INTO pg_temp.v0128_operation VALUES(op,2,'pending'),(op2,1,'pending');
  INSERT INTO pg_temp.v0128_inbox VALUES(legacy,a);
  failed:=false;
  expected_failure:=scenario IN ('duplicate_recipient','wrong_owner','missing_inbox','missing_publication','reuse_inbox','partial_receipt','audit_failure','after_audit');
  BEGIN
   UPDATE pg_temp.v0128_operation SET state='published' WHERE id=op AND state='pending';
   GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'transition'; END IF;
   INSERT INTO pg_temp.v0128_inbox VALUES(i1,a),(i2,b);
   INSERT INTO pg_temp.v0128_receipt VALUES(op,a,i1);
   IF scenario='duplicate_recipient' THEN
    INSERT INTO pg_temp.v0128_inbox VALUES(i3,a);
    INSERT INTO pg_temp.v0128_receipt VALUES(op,a,i3);
   ELSIF scenario='wrong_owner' THEN
    INSERT INTO pg_temp.v0128_receipt VALUES(op,b,legacy);
   ELSIF scenario='missing_inbox' THEN
    INSERT INTO pg_temp.v0128_receipt VALUES(op,b,i3);
   ELSIF scenario='missing_publication' THEN
    INSERT INTO pg_temp.v0128_receipt VALUES(i3,b,i2);
   ELSIF scenario='reuse_inbox' THEN
    INSERT INTO pg_temp.v0128_receipt VALUES(op2,a,i1);
   ELSIF scenario<>'partial_receipt' THEN
    INSERT INTO pg_temp.v0128_receipt VALUES(op,b,i2);
   END IF;
   IF (SELECT count(*) FROM pg_temp.v0128_receipt WHERE publication_id=op AND inbox_id IS NOT NULL)<>2 THEN
    RAISE EXCEPTION USING ERRCODE='P1280',MESSAGE='fixture receipt count mismatch';
   END IF;
   INSERT INTO pg_temp.v0128_audit VALUES(op,CASE WHEN scenario='audit_failure' THEN 1 ELSE 2 END);
   IF scenario='after_audit' THEN RAISE EXCEPTION USING ERRCODE='P1280',MESSAGE='fixture failure after audit'; END IF;
  EXCEPTION
   WHEN unique_violation THEN IF scenario NOT IN ('duplicate_recipient','reuse_inbox') THEN RAISE; END IF; failed:=true;
   WHEN foreign_key_violation THEN IF scenario NOT IN ('wrong_owner','missing_inbox','missing_publication') THEN RAISE; END IF; failed:=true;
   WHEN check_violation THEN IF scenario<>'audit_failure' THEN RAISE; END IF; failed:=true;
   WHEN SQLSTATE 'P1280' THEN IF scenario NOT IN ('partial_receipt','after_audit') THEN RAISE; END IF; failed:=true;
  END;
  IF failed<>expected_failure THEN RAISE EXCEPTION 'unexpected outcome: %',scenario; END IF;
  IF failed THEN
   IF (SELECT state FROM pg_temp.v0128_operation WHERE id=op)<>'pending'
     OR (SELECT count(*) FROM pg_temp.v0128_inbox)<>1
     OR EXISTS(SELECT 1 FROM pg_temp.v0128_receipt)
     OR EXISTS(SELECT 1 FROM pg_temp.v0128_audit) THEN RAISE EXCEPTION 'rollback mismatch: %',scenario; END IF;
  ELSE
   IF (SELECT state FROM pg_temp.v0128_operation WHERE id=op)<>'published'
     OR (SELECT count(*) FROM pg_temp.v0128_receipt r JOIN pg_temp.v0128_inbox i ON i.id=r.inbox_id AND i.user_id=r.recipient_id WHERE r.publication_id=op)<>2
     OR (SELECT recipient_count FROM pg_temp.v0128_audit WHERE publication_id=op) IS DISTINCT FROM 2
     OR (SELECT count(*) FROM pg_temp.v0128_inbox)<>3 THEN RAISE EXCEPTION 'publication mismatch: %',scenario; END IF;
   IF scenario='delete_inbox' THEN
    DELETE FROM pg_temp.v0128_inbox WHERE id=i1;
    IF NOT EXISTS(SELECT 1 FROM pg_temp.v0128_receipt WHERE publication_id=op AND recipient_id=a AND inbox_id IS NULL) THEN RAISE EXCEPTION 'receipt lost'; END IF;
    BEGIN
     INSERT INTO pg_temp.v0128_inbox VALUES(i3,a);
     INSERT INTO pg_temp.v0128_receipt VALUES(op,a,i3);
     RAISE EXCEPTION 'replay after deletion permitted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    IF EXISTS(SELECT 1 FROM pg_temp.v0128_inbox WHERE id=i3) OR (SELECT count(*) FROM pg_temp.v0128_receipt WHERE publication_id=op)<>2 THEN RAISE EXCEPTION 'replay rollback mismatch'; END IF;
   ELSIF scenario='distinct_publication' THEN
    -- Test relation uniqueness only, not a second publication lifecycle.
    INSERT INTO pg_temp.v0128_inbox VALUES(i3,a);
    INSERT INTO pg_temp.v0128_receipt VALUES(op2,a,i3);
    IF (SELECT count(*) FROM pg_temp.v0128_receipt WHERE recipient_id=a)<>2 THEN RAISE EXCEPTION 'distinct operation blocked'; END IF;
   END IF;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_temp.v0128_inbox WHERE id=legacy AND user_id=a)
    OR EXISTS(SELECT 1 FROM pg_temp.v0128_receipt WHERE inbox_id=legacy) THEN RAISE EXCEPTION 'legacy attribution changed'; END IF;
  passed:=passed+1;
 END LOOP;
 IF passed<>12 THEN RAISE EXCEPTION 'incomplete fixture'; END IF;
END $test$;
SELECT 12 AS scenarios_completed_before_rollback;
ROLLBACK;
SELECT to_regclass('pg_temp.v0128_operation') IS NULL
 AND to_regclass('pg_temp.v0128_inbox') IS NULL
 AND to_regclass('pg_temp.v0128_receipt') IS NULL
 AND to_regclass('pg_temp.v0128_audit') IS NULL AS fixtures_absent;
