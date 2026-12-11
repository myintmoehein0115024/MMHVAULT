-- Candidate only. Run only with separate cleanup approval after disabling the diagnostic.
-- Drop only the exact new admission objects; never CASCADE or alter existing roles.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
REVOKE ALL ON FUNCTION public.cs_v013_tls_claim(text) FROM PUBLIC,anon,authenticated,service_role;
DROP FUNCTION public.cs_v013_tls_claim(text) RESTRICT;
REVOKE ALL ON cs_v013_tls_admission.ticket FROM PUBLIC,anon,authenticated,service_role;
DROP TABLE cs_v013_tls_admission.ticket RESTRICT;
REVOKE ALL ON SCHEMA cs_v013_tls_admission FROM PUBLIC,anon,authenticated,service_role;
DROP SCHEMA cs_v013_tls_admission RESTRICT;
COMMIT;
SELECT to_regnamespace('cs_v013_tls_admission') IS NULL AS admission_schema_removed,
 to_regprocedure('public.cs_v013_tls_claim(text)') IS NULL AS admission_rpc_removed;
