-- Requires separate approval; only for the exact isolated trial installation.
-- First stop runtime and revoke its separately approved credential/membership, if any.
-- Verify no external dependencies, role identity and exact fixture inventory before executing.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='45s';
DO $$BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'unexpected cleanup executor';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE n.nspname='cs_v012_trial' AND r.rolname='cs_v012_trial_owner') THEN RAISE EXCEPTION 'unexpected schema owner';END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v012_trial' AND c.relkind='r')<>10 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v012_trial')<>8 THEN RAISE EXCEPTION 'unexpected object inventory';END IF;
END$$;
GRANT cs_v012_trial_owner TO postgres WITH INHERIT FALSE;
GRANT cs_v012_trial_owner TO postgres WITH SET TRUE;
SET LOCAL ROLE cs_v012_trial_owner;
REVOKE EXECUTE ON FUNCTION cs_v012_trial.dispatch(uuid,uuid,bigint,bigint,text,jsonb) FROM cs_v012_trial_runner;
REVOKE USAGE ON SCHEMA cs_v012_trial FROM cs_v012_trial_runner;
DROP FUNCTION cs_v012_trial.dispatch(uuid,uuid,bigint,bigint,text,jsonb);
DROP FUNCTION cs_v012_trial.presence_write(cs_v012_trial.actor,jsonb);
DROP FUNCTION cs_v012_trial.read(text,text,jsonb);
DROP FUNCTION cs_v012_trial.write(text,text,jsonb);
DROP FUNCTION cs_v012_trial.summary(cs_v012_trial.actor,cs_v012_trial.conversation);
DROP FUNCTION cs_v012_trial.visible(cs_v012_trial.actor,cs_v012_trial.conversation);
DROP FUNCTION cs_v012_trial.identity(text);
DROP TABLE cs_v012_trial.control,cs_v012_trial.quota,cs_v012_trial.seen,cs_v012_trial.audit,cs_v012_trial.receipt,cs_v012_trial.note,cs_v012_trial.message,cs_v012_trial.conversation,cs_v012_trial.session,cs_v012_trial.actor;
DROP FUNCTION cs_v012_trial.immutable();
DROP SCHEMA cs_v012_trial RESTRICT;
RESET ROLE;
REVOKE EXECUTE ON FUNCTION public.mmh_n10_recovery_session_active(uuid,uuid,text) FROM cs_v012_trial_owner;
REVOKE SET OPTION FOR cs_v012_trial_owner FROM postgres;
DROP ROLE cs_v012_trial_runner;
DROP ROLE cs_v012_trial_owner;
COMMIT;
-- No CASCADE, DROP OWNED, generic role cleanup, or other schema changes.
