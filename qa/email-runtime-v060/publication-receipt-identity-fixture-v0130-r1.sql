-- V0130 review-only isolated regression. Not a migration or account-deletion implementation.
-- The identity table is fictional; no real auth records, functions, permissions or endpoints.
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='2s';
CREATE TEMP TABLE v0130_identity (
 id uuid PRIMARY KEY
) ON COMMIT DROP;
CREATE TEMP TABLE v0130_operation (
 id uuid PRIMARY KEY, recipient_count integer NOT NULL CHECK(recipient_count BETWEEN 1 AND 100),
 state text NOT NULL CHECK(state IN ('pending','published','cancelled'))
) ON COMMIT DROP;
CREATE TEMP TABLE v0130_inbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES pg_temp.v0130_identity(id) ON DELETE CASCADE,
 category text NOT NULL, title text NOT NULL, body text NOT NULL,
 UNIQUE(id,user_id)
) ON COMMIT DROP;
CREATE TEMP TABLE v0130_receipt (
 publication_id uuid NOT NULL REFERENCES pg_temp.v0130_operation(id) ON DELETE RESTRICT,
 recipient_id uuid NOT NULL REFERENCES pg_temp.v0130_identity(id) ON DELETE CASCADE,
 inbox_id uuid UNIQUE,
 PRIMARY KEY(publication_id,recipient_id),
 FOREIGN KEY(inbox_id,recipient_id) REFERENCES pg_temp.v0130_inbox(id,user_id) ON DELETE SET NULL (inbox_id)
) ON COMMIT DROP;
CREATE TEMP TABLE v0130_audit (
 publication_id uuid PRIMARY KEY REFERENCES pg_temp.v0130_operation(id) ON DELETE RESTRICT,
 recipient_count integer NOT NULL CHECK(recipient_count=2)
) ON COMMIT DROP;
DO $test$
DECLARE
 op constant uuid := '00000000-0000-4000-8000-000000000001';
 a constant uuid := '00000000-0000-4000-8000-000000000002';
 b constant uuid := '00000000-0000-4000-8000-000000000003';
 missing constant uuid := '00000000-0000-4000-8000-000000000004';
 scenario text; n integer; passed integer := 0; matched integer;
 failed boolean; expect_failure boolean; expected_ids uuid[]; returned_ids uuid[]; returned_inbox uuid[]; r record;
BEGIN
 FOREACH scenario IN ARRAY ARRAY['publish','missing_identity','duplicate_recipient','short_result','audit_failure','delete_inbox','delete_identity','delete_all_identities','delete_rollback','terminal_replay'] LOOP
  TRUNCATE pg_temp.v0130_receipt,pg_temp.v0130_audit,pg_temp.v0130_inbox,pg_temp.v0130_operation,pg_temp.v0130_identity;
  INSERT INTO pg_temp.v0130_identity VALUES(a),(b);
  INSERT INTO pg_temp.v0130_operation VALUES(op,2,'pending');
  failed:=false;
  expect_failure:=scenario IN ('missing_identity','duplicate_recipient','short_result','audit_failure');
  expected_ids:=ARRAY[a,b];
  BEGIN
   UPDATE pg_temp.v0130_operation SET state='published' WHERE id=op AND state='pending';
   GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'transition'; END IF;
   returned_ids:=ARRAY[]::uuid[];returned_inbox:=ARRAY[]::uuid[];
   FOR r IN EXECUTE $stmt$WITH inserted AS (INSERT INTO pg_temp.v0130_inbox (user_id,category,title,body) SELECT x.user_id,$2,$3,$4 FROM unnest($1::uuid[]) AS x(user_id) RETURNING id,user_id) INSERT INTO pg_temp.v0130_receipt (publication_id,recipient_id,inbox_id) SELECT $5::uuid,user_id,id FROM inserted RETURNING recipient_id,inbox_id$stmt$
    USING CASE WHEN scenario='missing_identity' THEN ARRAY[a,missing] WHEN scenario='duplicate_recipient' THEN ARRAY[a,a] WHEN scenario='short_result' THEN ARRAY[a] ELSE expected_ids END,
      'updates','Fixture only','Fixture only',op
   LOOP
    returned_ids:=array_append(returned_ids,r.recipient_id);
    returned_inbox:=array_append(returned_inbox,r.inbox_id);
   END LOOP;
   SELECT count(DISTINCT x) INTO matched FROM unnest(returned_inbox) AS t(x);
   IF cardinality(returned_ids)<>2 OR matched<>2 OR NOT (returned_ids @> expected_ids AND expected_ids @> returned_ids) THEN
    RAISE EXCEPTION USING ERRCODE='P1300',MESSAGE='fixture receipt mismatch';
   END IF;
   INSERT INTO pg_temp.v0130_audit VALUES(op,CASE WHEN scenario='audit_failure' THEN 1 ELSE 2 END);
  EXCEPTION
   WHEN foreign_key_violation THEN IF scenario<>'missing_identity' THEN RAISE; END IF;failed:=true;
   WHEN unique_violation THEN IF scenario<>'duplicate_recipient' THEN RAISE; END IF;failed:=true;
   WHEN check_violation THEN IF scenario<>'audit_failure' THEN RAISE; END IF;failed:=true;
   WHEN SQLSTATE 'P1300' THEN IF scenario<>'short_result' THEN RAISE; END IF;failed:=true;
  END;
  IF failed<>expect_failure THEN RAISE EXCEPTION 'unexpected outcome: %',scenario; END IF;
  IF failed THEN
   IF (SELECT state FROM pg_temp.v0130_operation WHERE id=op)<>'pending' OR EXISTS(SELECT 1 FROM pg_temp.v0130_inbox) OR EXISTS(SELECT 1 FROM pg_temp.v0130_receipt) OR EXISTS(SELECT 1 FROM pg_temp.v0130_audit) THEN RAISE EXCEPTION 'rollback mismatch: %',scenario; END IF;
  ELSE
   IF (SELECT state FROM pg_temp.v0130_operation WHERE id=op)<>'published'
    OR (SELECT count(*) FROM pg_temp.v0130_receipt receipt_row JOIN pg_temp.v0130_inbox i ON receipt_row.inbox_id=i.id AND receipt_row.recipient_id=i.user_id WHERE receipt_row.publication_id=op)<>2
    OR (SELECT count(*) FROM pg_temp.v0130_inbox)<>2
    OR (SELECT recipient_count FROM pg_temp.v0130_audit WHERE publication_id=op) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'publication mismatch'; END IF;
   IF scenario='delete_inbox' THEN
    DELETE FROM pg_temp.v0130_inbox WHERE user_id=a;
    IF NOT EXISTS(SELECT 1 FROM pg_temp.v0130_receipt WHERE recipient_id=a AND inbox_id IS NULL) OR (SELECT count(*) FROM pg_temp.v0130_receipt)<>2 THEN RAISE EXCEPTION 'inbox deletion lost dedupe'; END IF;
   ELSIF scenario IN ('delete_identity','terminal_replay') THEN
    DELETE FROM pg_temp.v0130_identity WHERE id=a;
    IF EXISTS(SELECT 1 FROM pg_temp.v0130_receipt WHERE recipient_id=a) OR EXISTS(SELECT 1 FROM pg_temp.v0130_inbox WHERE user_id=a)
     OR NOT EXISTS(SELECT 1 FROM pg_temp.v0130_receipt WHERE recipient_id=b AND inbox_id IS NOT NULL)
     OR (SELECT count(*) FROM pg_temp.v0130_inbox)<>1 THEN RAISE EXCEPTION 'identity cleanup mismatch'; END IF;
    IF scenario='terminal_replay' THEN
     UPDATE pg_temp.v0130_operation SET state='published' WHERE id=op AND state='pending';
     GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'terminal replay accepted'; END IF;
    END IF;
   ELSIF scenario='delete_all_identities' THEN
    DELETE FROM pg_temp.v0130_identity;
    IF EXISTS(SELECT 1 FROM pg_temp.v0130_receipt) OR EXISTS(SELECT 1 FROM pg_temp.v0130_inbox) THEN RAISE EXCEPTION 'identity remnants'; END IF;
   ELSIF scenario='delete_rollback' THEN
    BEGIN
     DELETE FROM pg_temp.v0130_identity WHERE id=a;
     RAISE EXCEPTION USING ERRCODE='P1301',MESSAGE='fixture deletion rollback';
    EXCEPTION WHEN SQLSTATE 'P1301' THEN NULL;
    END;
    IF (SELECT count(*) FROM pg_temp.v0130_identity)<>2 OR (SELECT count(*) FROM pg_temp.v0130_receipt WHERE inbox_id IS NOT NULL)<>2 OR (SELECT count(*) FROM pg_temp.v0130_inbox)<>2 THEN RAISE EXCEPTION 'deletion rollback mismatch'; END IF;
   END IF;
   IF (SELECT state FROM pg_temp.v0130_operation WHERE id=op)<>'published' OR (SELECT recipient_count FROM pg_temp.v0130_audit WHERE publication_id=op) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'aggregate history lost'; END IF;
  END IF;
  passed:=passed+1;
 END LOOP;
 IF passed<>10 THEN RAISE EXCEPTION 'incomplete regression'; END IF;
END $test$;
SELECT 10 AS scenarios_completed_before_rollback;
ROLLBACK;
SELECT to_regclass('pg_temp.v0130_identity') IS NULL
 AND to_regclass('pg_temp.v0130_operation') IS NULL
 AND to_regclass('pg_temp.v0130_inbox') IS NULL
 AND to_regclass('pg_temp.v0130_receipt') IS NULL
 AND to_regclass('pg_temp.v0130_audit') IS NULL AS fixtures_absent;
