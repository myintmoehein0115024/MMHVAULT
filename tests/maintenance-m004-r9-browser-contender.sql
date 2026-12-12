-- MMHVAULT M004 R9: manual two-session SQL Editor acceptance.
-- Auth-Staging only. No production execution. Exact source blob 54be905c7138b93495ee3f5906e60535561b91cc.
-- Approval and isolated setup required before use.
-- IMPORTANT: select ONLY one complete case from BEGIN to COMMIT, not the entire file.
-- Run the corresponding case in the other browser window immediately.
-- Stop on error. Independently verify both results and final state before next case.
-- Never rerun a case automatically. Cleanup required even on failure.
-- Window B: contender

-- ===== R01 START =====
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL lock_timeout='12s';
SET LOCAL statement_timeout='20s';
SELECT set_config('mmh_r9.role','authenticated',true),set_config('mmh_r9.session','valid',true),set_config('mmh_r9.owner','00000000-0000-4000-8000-0000000001a1',true);
SET LOCAL application_name='mmh_m004_r9_R01_contender';
DO $contender$
DECLARE deadline timestamptz:=clock_timestamp()+interval '9 seconds'; ready boolean:=false;
BEGIN
 LOOP
  SELECT EXISTS(SELECT 1 FROM pg_locks l WHERE l.locktype='advisory' AND l.classid=190046009::oid AND l.objid=1::oid AND l.objsubid=2 AND l.granted AND l.database=(SELECT oid FROM pg_database WHERE datname=current_database())) INTO ready;
  EXIT WHEN ready OR clock_timestamp()>=deadline;
  PERFORM pg_sleep(0.05);
 END LOOP;
 IF NOT ready THEN RAISE EXCEPTION 'R01 holder rendezvous missing'; END IF;
 BEGIN
  PERFORM mmh_m004_r9_race_test.remove_node('00000000-0000-4000-8000-0000000001a1','unused');
 EXCEPTION WHEN check_violation THEN
  IF SQLERRM IS DISTINCT FROM 'M004 R9 transaction reference' THEN RAISE; END IF;
  RETURN;
 END;
 RAISE EXCEPTION 'R01 unexpected contender success';
END $contender$;
SELECT 'R01 contender rejected with exact expected error' AS result;
COMMIT;
-- ===== R01 END =====

-- ===== R02 START =====
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL lock_timeout='12s';
SET LOCAL statement_timeout='20s';
SELECT set_config('mmh_r9.role','authenticated',true),set_config('mmh_r9.session','valid',true),set_config('mmh_r9.owner','00000000-0000-4000-8000-0000000002a1',true);
SET LOCAL application_name='mmh_m004_r9_R02_contender';
DO $contender$
DECLARE deadline timestamptz:=clock_timestamp()+interval '9 seconds'; ready boolean:=false;
BEGIN
 LOOP
  SELECT EXISTS(SELECT 1 FROM pg_locks l WHERE l.locktype='advisory' AND l.classid=190046009::oid AND l.objid=2::oid AND l.objsubid=2 AND l.granted AND l.database=(SELECT oid FROM pg_database WHERE datname=current_database())) INTO ready;
  EXIT WHEN ready OR clock_timestamp()>=deadline;
  PERFORM pg_sleep(0.05);
 END LOOP;
 IF NOT ready THEN RAISE EXCEPTION 'R02 holder rendezvous missing'; END IF;
 BEGIN
  INSERT INTO mmh_m004_r9_race_test.transactions VALUES(2,'00000000-0000-4000-8000-0000000002a1','Expense','Dining',mmh_m004_r9_race_test.entry('00000000-0000-4000-8000-0000000002a1','unused','00000000-0000-4000-8000-0000000000f1'),NULL);
 EXCEPTION WHEN check_violation THEN
  IF SQLERRM IS DISTINCT FROM 'M004 cloud selection changed' THEN RAISE; END IF;
  RETURN;
 END;
 RAISE EXCEPTION 'R02 unexpected contender success';
END $contender$;
SELECT 'R02 contender rejected with exact expected error' AS result;
COMMIT;
-- ===== R02 END =====

-- ===== R03 START =====
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL lock_timeout='12s';
SET LOCAL statement_timeout='20s';
SELECT set_config('mmh_r9.role','authenticated',true),set_config('mmh_r9.session','valid',true),set_config('mmh_r9.owner','00000000-0000-4000-8000-0000000003a1',true);
SET LOCAL application_name='mmh_m004_r9_R03_contender';
DO $contender$
DECLARE deadline timestamptz:=clock_timestamp()+interval '9 seconds'; ready boolean:=false;
BEGIN
 LOOP
  SELECT EXISTS(SELECT 1 FROM pg_locks l WHERE l.locktype='advisory' AND l.classid=190046009::oid AND l.objid=3::oid AND l.objsubid=2 AND l.granted AND l.database=(SELECT oid FROM pg_database WHERE datname=current_database())) INTO ready;
  EXIT WHEN ready OR clock_timestamp()>=deadline;
  PERFORM pg_sleep(0.05);
 END LOOP;
 IF NOT ready THEN RAISE EXCEPTION 'R03 holder rendezvous missing'; END IF;
 BEGIN
  PERFORM mmh_m004_r9_race_test.remove_node('00000000-0000-4000-8000-0000000003a1','editB');
 EXCEPTION WHEN check_violation THEN
  IF SQLERRM IS DISTINCT FROM 'M004 R9 transaction reference' THEN RAISE; END IF;
  RETURN;
 END;
 RAISE EXCEPTION 'R03 unexpected contender success';
END $contender$;
SELECT 'R03 contender rejected with exact expected error' AS result;
COMMIT;
-- ===== R03 END =====

-- ===== R04 START =====
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL lock_timeout='12s';
SET LOCAL statement_timeout='20s';
SELECT set_config('mmh_r9.role','authenticated',true),set_config('mmh_r9.session','valid',true),set_config('mmh_r9.owner','00000000-0000-4000-8000-0000000004a1',true);
SET LOCAL application_name='mmh_m004_r9_R04_contender';
DO $contender$
DECLARE deadline timestamptz:=clock_timestamp()+interval '9 seconds'; ready boolean:=false;
BEGIN
 LOOP
  SELECT EXISTS(SELECT 1 FROM pg_locks l WHERE l.locktype='advisory' AND l.classid=190046009::oid AND l.objid=4::oid AND l.objsubid=2 AND l.granted AND l.database=(SELECT oid FROM pg_database WHERE datname=current_database())) INTO ready;
  EXIT WHEN ready OR clock_timestamp()>=deadline;
  PERFORM pg_sleep(0.05);
 END LOOP;
 IF NOT ready THEN RAISE EXCEPTION 'R04 holder rendezvous missing'; END IF;
 BEGIN
  UPDATE mmh_m004_r9_race_test.transactions SET m004_entry=mmh_m004_r9_race_test.entry('00000000-0000-4000-8000-0000000004a1','editB','00000000-0000-4000-8000-0000000000f1') WHERE id=4 AND user_id='00000000-0000-4000-8000-0000000004a1' AND m004_entry->'path'='[{"id":"editA","name":"editA"}]'::jsonb; IF NOT FOUND THEN RAISE EXCEPTION 'race edit CAS missed'; END IF;
 EXCEPTION WHEN check_violation THEN
  IF SQLERRM IS DISTINCT FROM 'M004 cloud selection changed' THEN RAISE; END IF;
  RETURN;
 END;
 RAISE EXCEPTION 'R04 unexpected contender success';
END $contender$;
SELECT 'R04 contender rejected with exact expected error' AS result;
COMMIT;
-- ===== R04 END =====
