-- Candidate only. Requires explicit authorization, no password or LOGIN in this file.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
DO $$BEGIN
 IF current_user<>'postgres' OR to_regnamespace('cs_v012_trial') IS NULL OR to_regrole('cs_v012_trial_connection') IS NOT NULL THEN RAISE EXCEPTION 'unexpected installation state'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN('cs_v012_trial_owner','cs_v012_trial_runner') AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit)=2 THEN NULL; ELSE RAISE EXCEPTION 'unexpected existing trial roles';END IF;
 IF pg_has_role('postgres','cs_v012_trial_runner','SET') OR pg_has_role('postgres','cs_v012_trial_owner','SET') THEN RAISE EXCEPTION 'unexpected existing role access'; END IF;
 IF NOT has_function_privilege('cs_v012_trial_runner','cs_v012_trial.dispatch(uuid,uuid,bigint,bigint,text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'missing dispatch';END IF;
END$$;
CREATE ROLE cs_v012_trial_connection NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
-- Temporarily allow installer to grant membership in the already-created runner only via its existing ADMIN option.
GRANT cs_v012_trial_runner TO cs_v012_trial_connection WITH INHERIT FALSE;
GRANT cs_v012_trial_runner TO cs_v012_trial_connection WITH SET TRUE;
-- PostgreSQL 17 creator membership should be ADMIN only; abort rather than widen access.
DO $$BEGIN
 IF NOT pg_has_role('cs_v012_trial_connection','cs_v012_trial_runner','SET') OR pg_has_role('cs_v012_trial_connection','cs_v012_trial_runner','USAGE') OR pg_has_role('cs_v012_trial_connection','cs_v012_trial_owner','MEMBER') THEN RAISE EXCEPTION 'unexpected role membership'; END IF;
 IF pg_has_role('postgres','cs_v012_trial_connection','SET') OR pg_has_role('postgres','cs_v012_trial_connection','USAGE') THEN RAISE EXCEPTION 'unexpected installer role access';END IF;
 IF has_schema_privilege('cs_v012_trial_connection','auth','USAGE') OR has_schema_privilege('cs_v012_trial_runner','auth','USAGE') THEN RAISE EXCEPTION 'auth access';END IF;
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND c.relkind IN('r','p','v','m','f') AND ((has_schema_privilege('cs_v012_trial_connection',n.oid,'USAGE') AND (has_table_privilege('cs_v012_trial_connection',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege('cs_v012_trial_connection',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) OR (has_schema_privilege('cs_v012_trial_runner',n.oid,'USAGE') AND (has_table_privilege('cs_v012_trial_runner',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege('cs_v012_trial_runner',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))))) THEN RAISE EXCEPTION 'unexpected inherited table privilege'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND p.prosecdef AND NOT (n.nspname='cs_v012_trial' AND p.proname='dispatch') AND (has_function_privilege('cs_v012_trial_connection',p.oid,'EXECUTE') OR has_function_privilege('cs_v012_trial_runner',p.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'unexpected inherited definer privilege'; END IF;
 IF EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND (has_schema_privilege('cs_v012_trial_connection',n.oid,'CREATE') OR has_schema_privilege('cs_v012_trial_runner',n.oid,'CREATE'))) THEN RAISE EXCEPTION 'unexpected schema create privilege';END IF;
 IF has_function_privilege('cs_v012_trial_connection','cs_v012_trial.dispatch(uuid,uuid,bigint,bigint,text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'connection inherits runner'; END IF;
END$$;
COMMIT;
-- No LOGIN or password. Stop if inherited privileges are present; do not revoke existing PUBLIC grants.
