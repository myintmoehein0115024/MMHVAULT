-- Explicit authorized shutdown only; preserves synthetic messages and audit for acceptance review.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
GRANT cs_v012_trial_owner TO postgres WITH INHERIT FALSE;
GRANT cs_v012_trial_owner TO postgres WITH SET TRUE;
SET LOCAL ROLE cs_v012_trial_owner;
UPDATE cs_v012_trial.control SET enabled=false,expires_at=least(expires_at,clock_timestamp()) WHERE singleton;
UPDATE cs_v012_trial.session SET active=false WHERE active;
UPDATE cs_v012_trial.actor SET active=false,epoch=epoch+1 WHERE active;
DO $$BEGIN IF EXISTS(SELECT 1 FROM cs_v012_trial.control WHERE enabled) OR EXISTS(SELECT 1 FROM cs_v012_trial.session WHERE active) OR EXISTS(SELECT 1 FROM cs_v012_trial.actor WHERE active) THEN RAISE EXCEPTION 'shutdown incomplete';END IF;END$$;
RESET ROLE;
REVOKE SET OPTION FOR cs_v012_trial_owner FROM postgres;
DO $$BEGIN IF pg_has_role('postgres','cs_v012_trial_owner','SET') OR pg_has_role('postgres','cs_v012_trial_owner','USAGE') THEN RAISE EXCEPTION 'installer access retained';END IF;END$$;
COMMIT;
-- Runtime disable/remove secret and revoke/drop connection role under separate approved cleanup.
