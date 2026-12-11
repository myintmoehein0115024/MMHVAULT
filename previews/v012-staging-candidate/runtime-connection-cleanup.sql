-- Separate approval required. Run only after trial endpoint disabled and runtime stopped.
-- Do not terminate unrelated sessions or revoke privileges from existing roles.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $$BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='cs_v012_trial_connection' AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication) THEN RAISE EXCEPTION 'unexpected connection role';END IF;
 IF EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='cs_v012_trial_connection' AND pid<>pg_backend_pid()) THEN RAISE EXCEPTION 'trial connections still active';END IF;
END$$;
ALTER ROLE cs_v012_trial_connection NOLOGIN PASSWORD NULL;
REVOKE cs_v012_trial_runner FROM cs_v012_trial_connection;
DROP ROLE cs_v012_trial_connection;
COMMIT;
-- Drop the isolated database only with the separately approved persistent-trial-cleanup-verifier.sql.
