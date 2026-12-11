-- CANDIDATE ONLY. Separate approval and exact target verification required.
-- Disable/revoke before dropping; never terminate unrelated sessions or use CASCADE.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
ALTER ROLE cs_v013_tls_read_qa NOLOGIN PASSWORD NULL;
COMMIT;
-- If an active connection remains, STOP and obtain separately authorized cleanup.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='cs_v013_tls_read_qa') THEN RAISE EXCEPTION 'QA_CONNECTION_STILL_ACTIVE'; END IF;
END $guard$;
DROP TABLE cs_v013_tls_fixture.probe RESTRICT;
DROP SCHEMA cs_v013_tls_fixture RESTRICT;
DROP ROLE cs_v013_tls_read_qa;
COMMIT;
SELECT to_regnamespace('cs_v013_tls_fixture') IS NULL AS schema_removed,
 NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='cs_v013_tls_read_qa') AS role_removed,
 NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='cs_v013_tls_read_qa') AS connection_removed;
