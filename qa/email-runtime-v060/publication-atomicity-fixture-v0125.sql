-- V0125 isolated PostgreSQL regression candidate; NOT a migration.
-- Uses V090 statements with only table identifiers remapped to session-local fixtures.
-- No production objects, credentials, APIs, real notices or privileges.
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='2s';
CREATE TEMP TABLE v0125_ledger (
 publication_id uuid PRIMARY KEY, actor_id uuid NOT NULL, session_id uuid NOT NULL,
 recipient_count integer NOT NULL CHECK(recipient_count BETWEEN 1 AND 100),
 expires_at timestamptz NOT NULL, required_steps integer NOT NULL CHECK(required_steps IN (1,2)),
 confirmed_step integer NOT NULL, state text NOT NULL, plan jsonb,
 CHECK ((state='pending' AND confirmed_step<required_steps AND plan IS NOT NULL)
 OR (state='published' AND confirmed_step=required_steps AND plan IS NULL)
 OR (state='cancelled' AND confirmed_step<required_steps AND plan IS NULL))
) ON COMMIT DROP;
CREATE TEMP TABLE v0125_inbox (
 user_id uuid PRIMARY KEY, category text NOT NULL, title text NOT NULL, body text NOT NULL
) ON COMMIT DROP;
CREATE TEMP TABLE v0125_audit (
 publication_id uuid PRIMARY KEY REFERENCES pg_temp.v0125_ledger(publication_id),
 actor_id uuid NOT NULL, category text NOT NULL, recipient_count integer NOT NULL CHECK(recipient_count=2)
) ON COMMIT DROP;
CREATE TEMP TABLE v0125_cancel_audit (
 publication_id uuid PRIMARY KEY REFERENCES pg_temp.v0125_ledger(publication_id),
 actor_id uuid NOT NULL, recipient_count integer NOT NULL CHECK(recipient_count=2), confirmed_step integer NOT NULL
) ON COMMIT DROP;
DO $test$
DECLARE
 op constant uuid := '00000000-0000-4000-8000-000000000001';
 a constant uuid := '00000000-0000-4000-8000-000000000002';
 s constant uuid := '00000000-0000-4000-8000-000000000003';
 b constant uuid := '00000000-0000-4000-8000-000000000004';
 scenario text; n integer; failures integer := 0; passed integer := 0; expected_failure boolean;
 observed_state text; observed_step integer; observed_plan jsonb; inbox_count integer; audit_count integer; cancel_count integer;
BEGIN
 FOREACH scenario IN ARRAY ARRAY['publish','after-transition','partial-inbox','inbox-constraint','audit-constraint','after-audit','cancel','cancel-audit-constraint','replay'] LOOP
  TRUNCATE pg_temp.v0125_inbox,pg_temp.v0125_audit,pg_temp.v0125_cancel_audit,pg_temp.v0125_ledger;
  INSERT INTO pg_temp.v0125_ledger VALUES(op,a,s,2,clock_timestamp()+interval '5 minutes',2,1,'pending','{"fixture":true}');
  expected_failure := scenario NOT IN ('publish','cancel','replay');
  failures := 0;
  BEGIN
   IF scenario IN ('cancel','cancel-audit-constraint') THEN
    EXECUTE $stmt$UPDATE pg_temp.v0125_ledger SET state='cancelled',plan=NULL WHERE publication_id=$1 AND actor_id=$2 AND session_id=$3 AND confirmed_step=$4 AND state='pending'$stmt$ USING op,a,s,1;
    GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'cancel row count'; END IF;
    EXECUTE $stmt$INSERT INTO pg_temp.v0125_cancel_audit (publication_id,actor_id,recipient_count,confirmed_step) VALUES ($1,$2,$3,$4)$stmt$ USING op,a,CASE WHEN scenario='cancel-audit-constraint' THEN 1 ELSE 2 END,1;
    GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'cancel audit row count'; END IF;
   ELSE
    EXECUTE $stmt$UPDATE pg_temp.v0125_ledger SET confirmed_step=confirmed_step+1,state='published',plan=NULL WHERE publication_id=$1 AND actor_id=$2 AND session_id=$3 AND confirmed_step=$4 AND state='pending' AND confirmed_step+1=required_steps AND expires_at>clock_timestamp()$stmt$ USING op,a,s,1;
    GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'transition row count'; END IF;
    IF scenario='after-transition' THEN RAISE EXCEPTION USING ERRCODE='P1250', MESSAGE='fixture failure after transition'; END IF;
    EXECUTE $stmt$INSERT INTO pg_temp.v0125_inbox (user_id,category,title,body) SELECT x.user_id,$2,$3,$4 FROM unnest($1::uuid[]) AS x(user_id)$stmt$ USING CASE WHEN scenario='partial-inbox' THEN ARRAY[a] WHEN scenario='inbox-constraint' THEN ARRAY[a,a] ELSE ARRAY[a,b] END,'updates','Fixture only','Fixture only';
    GET DIAGNOSTICS n=ROW_COUNT; IF n<>2 THEN RAISE EXCEPTION USING ERRCODE='P1250', MESSAGE='fixture partial inbox'; END IF;
    EXECUTE $stmt$INSERT INTO pg_temp.v0125_audit (publication_id,actor_id,category,recipient_count) VALUES ($1,$2,$3,$4)$stmt$ USING op,a,'updates',CASE WHEN scenario='audit-constraint' THEN 1 ELSE 2 END;
    GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'audit row count'; END IF;
    IF scenario='after-audit' THEN RAISE EXCEPTION USING ERRCODE='P1250', MESSAGE='fixture failure after audit'; END IF;
    IF scenario='replay' THEN
     EXECUTE $stmt$UPDATE pg_temp.v0125_ledger SET confirmed_step=confirmed_step+1,state='published',plan=NULL WHERE publication_id=$1 AND actor_id=$2 AND session_id=$3 AND confirmed_step=$4 AND state='pending' AND confirmed_step+1=required_steps AND expires_at>clock_timestamp()$stmt$ USING op,a,s,1;
     GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'replay changed ledger'; END IF;
    END IF;
   END IF;
  EXCEPTION
   WHEN SQLSTATE 'P1250' THEN
    IF scenario NOT IN ('after-transition','partial-inbox','after-audit') THEN RAISE; END IF;
    failures:=1;
   WHEN unique_violation THEN
    IF scenario<>'inbox-constraint' THEN RAISE; END IF;
    failures:=1;
   WHEN check_violation THEN
    IF scenario NOT IN ('audit-constraint','cancel-audit-constraint') THEN RAISE; END IF;
    failures:=1;
  END;
  IF (failures=1) IS DISTINCT FROM expected_failure THEN RAISE EXCEPTION 'unexpected outcome: %',scenario; END IF;
  SELECT state,confirmed_step,plan INTO STRICT observed_state,observed_step,observed_plan FROM pg_temp.v0125_ledger WHERE publication_id=op;
  SELECT count(*) INTO inbox_count FROM pg_temp.v0125_inbox;
  SELECT count(*) INTO audit_count FROM pg_temp.v0125_audit;
  SELECT count(*) INTO cancel_count FROM pg_temp.v0125_cancel_audit;
  IF expected_failure THEN
   IF observed_state<>'pending' OR observed_step<>1 OR observed_plan IS DISTINCT FROM '{"fixture":true}'::jsonb OR inbox_count<>0 OR audit_count<>0 OR cancel_count<>0 THEN RAISE EXCEPTION 'rollback inconsistency: %',scenario; END IF;
  ELSIF scenario='cancel' THEN
   IF observed_state<>'cancelled' OR observed_step<>1 OR observed_plan IS NOT NULL OR inbox_count<>0 OR audit_count<>0 OR cancel_count<>1 OR NOT EXISTS(SELECT 1 FROM pg_temp.v0125_cancel_audit WHERE publication_id=op AND actor_id=a AND recipient_count=2 AND confirmed_step=1) THEN RAISE EXCEPTION 'cancel inconsistency'; END IF;
  ELSE
   IF observed_state<>'published' OR observed_step<>2 OR observed_plan IS NOT NULL OR inbox_count<>2 OR audit_count<>1 OR cancel_count<>0 OR NOT EXISTS(SELECT 1 FROM pg_temp.v0125_audit WHERE publication_id=op AND actor_id=a AND category='updates' AND recipient_count=2) OR NOT EXISTS(SELECT 1 FROM pg_temp.v0125_inbox WHERE user_id=a) OR NOT EXISTS(SELECT 1 FROM pg_temp.v0125_inbox WHERE user_id=b) THEN RAISE EXCEPTION 'publish inconsistency: %',scenario; END IF;
  END IF;
  passed:=passed+1;
 END LOOP;
 IF passed<>9 THEN RAISE EXCEPTION 'incomplete regression'; END IF;
END $test$;
SELECT 9 AS scenarios_completed_before_rollback;
ROLLBACK;
SELECT to_regclass('pg_temp.v0125_ledger') IS NULL
 AND to_regclass('pg_temp.v0125_inbox') IS NULL
 AND to_regclass('pg_temp.v0125_audit') IS NULL
 AND to_regclass('pg_temp.v0125_cancel_audit') IS NULL AS fixtures_absent;
