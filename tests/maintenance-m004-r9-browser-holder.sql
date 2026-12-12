-- MMHVAULT M004 R9: manual two-session SQL Editor acceptance.
-- Auth-Staging only. No production execution. Exact source blob 54be905c7138b93495ee3f5906e60535561b91cc.
-- Approval and isolated setup required before use.
-- IMPORTANT: select ONLY one complete case from BEGIN to COMMIT, not the entire file.
-- Run the corresponding case in the other browser window immediately.
-- Stop on error. Independently verify both results and final state before next case.
-- Never rerun a case automatically. Cleanup required even on failure.
-- Window A: holder

-- ===== R01 START =====
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL lock_timeout='12s';
SET LOCAL statement_timeout='20s';
SELECT set_config('mmh_r9.role','authenticated',true),set_config('mmh_r9.session','valid',true),set_config('mmh_r9.owner','00000000-0000-4000-8000-0000000001a1',true);
DO $holder$
DECLARE deadline timestamptz; seen boolean:=false;
BEGIN
 INSERT INTO mmh_m004_r9_race_test.transactions VALUES(1,'00000000-0000-4000-8000-0000000001a1','Expense','Dining',mmh_m004_r9_race_test.entry('00000000-0000-4000-8000-0000000001a1','unused','00000000-0000-4000-8000-0000000000f1'),NULL);
 IF NOT pg_try_advisory_xact_lock(190046009,1) THEN RAISE EXCEPTION 'R01 rendezvous key busy'; END IF;
 deadline:=clock_timestamp()+interval '9 seconds';
 LOOP
  PERFORM pg_stat_clear_snapshot();
  SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE a.application_name='mmh_m004_r9_R01_contender' AND a.datname=current_database() AND pg_backend_pid()=ANY(pg_blocking_pids(a.pid))) INTO seen;
  EXIT WHEN seen OR clock_timestamp()>=deadline;
  PERFORM pg_sleep(0.05);
 END LOOP;
 IF NOT seen THEN RAISE EXCEPTION 'R01 no actual contender blocking observed'; END IF;
END $holder$;
SELECT 'R01 holder observed actual blocking' AS result;
COMMIT;
-- ===== R01 END =====

-- ===== R02 START =====
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL lock_timeout='12s';
SET LOCAL statement_timeout='20s';
SELECT set_config('mmh_r9.role','authenticated',true),set_config('mmh_r9.session','valid',true),set_config('mmh_r9.owner','00000000-0000-4000-8000-0000000002a1',true);
DO $holder$
DECLARE deadline timestamptz; seen boolean:=false;
BEGIN
 PERFORM mmh_m004_r9_race_test.remove_node('00000000-0000-4000-8000-0000000002a1','unused');
 IF NOT pg_try_advisory_xact_lock(190046009,2) THEN RAISE EXCEPTION 'R02 rendezvous key busy'; END IF;
 deadline:=clock_timestamp()+interval '9 seconds';
 LOOP
  PERFORM pg_stat_clear_snapshot();
  SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE a.application_name='mmh_m004_r9_R02_contender' AND a.datname=current_database() AND pg_backend_pid()=ANY(pg_blocking_pids(a.pid))) INTO seen;
  EXIT WHEN seen OR clock_timestamp()>=deadline;
  PERFORM pg_sleep(0.05);
 END LOOP;
 IF NOT seen THEN RAISE EXCEPTION 'R02 no actual contender blocking observed'; END IF;
END $holder$;
SELECT 'R02 holder observed actual blocking' AS result;
COMMIT;
-- ===== R02 END =====

-- ===== R03 START =====
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL lock_timeout='12s';
SET LOCAL statement_timeout='20s';
SELECT set_config('mmh_r9.role','authenticated',true),set_config('mmh_r9.session','valid',true),set_config('mmh_r9.owner','00000000-0000-4000-8000-0000000003a1',true);
DO $holder$
DECLARE deadline timestamptz; seen boolean:=false;
BEGIN
 UPDATE mmh_m004_r9_race_test.transactions SET m004_entry=mmh_m004_r9_race_test.entry('00000000-0000-4000-8000-0000000003a1','editB','00000000-0000-4000-8000-0000000000f1') WHERE id=3 AND user_id='00000000-0000-4000-8000-0000000003a1' AND m004_entry->'path'='[{"id":"editA","name":"editA"}]'::jsonb; IF NOT FOUND THEN RAISE EXCEPTION 'race edit CAS missed'; END IF;
 IF NOT pg_try_advisory_xact_lock(190046009,3) THEN RAISE EXCEPTION 'R03 rendezvous key busy'; END IF;
 deadline:=clock_timestamp()+interval '9 seconds';
 LOOP
  PERFORM pg_stat_clear_snapshot();
  SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE a.application_name='mmh_m004_r9_R03_contender' AND a.datname=current_database() AND pg_backend_pid()=ANY(pg_blocking_pids(a.pid))) INTO seen;
  EXIT WHEN seen OR clock_timestamp()>=deadline;
  PERFORM pg_sleep(0.05);
 END LOOP;
 IF NOT seen THEN RAISE EXCEPTION 'R03 no actual contender blocking observed'; END IF;
END $holder$;
SELECT 'R03 holder observed actual blocking' AS result;
COMMIT;
-- ===== R03 END =====

-- ===== R04 START =====
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL lock_timeout='12s';
SET LOCAL statement_timeout='20s';
SELECT set_config('mmh_r9.role','authenticated',true),set_config('mmh_r9.session','valid',true),set_config('mmh_r9.owner','00000000-0000-4000-8000-0000000004a1',true);
DO $holder$
DECLARE deadline timestamptz; seen boolean:=false;
BEGIN
 PERFORM mmh_m004_r9_race_test.remove_node('00000000-0000-4000-8000-0000000004a1','editB');
 IF NOT pg_try_advisory_xact_lock(190046009,4) THEN RAISE EXCEPTION 'R04 rendezvous key busy'; END IF;
 deadline:=clock_timestamp()+interval '9 seconds';
 LOOP
  PERFORM pg_stat_clear_snapshot();
  SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE a.application_name='mmh_m004_r9_R04_contender' AND a.datname=current_database() AND pg_backend_pid()=ANY(pg_blocking_pids(a.pid))) INTO seen;
  EXIT WHEN seen OR clock_timestamp()>=deadline;
  PERFORM pg_sleep(0.05);
 END LOOP;
 IF NOT seen THEN RAISE EXCEPTION 'R04 no actual contender blocking observed'; END IF;
END $holder$;
SELECT 'R04 holder observed actual blocking' AS result;
COMMIT;
-- ===== R04 END =====
