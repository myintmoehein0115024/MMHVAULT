-- DESIGN ONLY: after authorized test or timeout. First deploy closed handler if possible.
BEGIN;
SET LOCAL lock_timeout='2s';
DROP FUNCTION public.mmh_cs_v032_diag_consume(text);
DROP TABLE mmh_cs_v032_diag.ticket;
DROP SCHEMA mmh_cs_v032_diag;
COMMIT;
SELECT to_regnamespace('mmh_cs_v032_diag') IS NULL AS schema_removed,
 to_regprocedure('public.mmh_cs_v032_diag_consume(text)') IS NULL AS rpc_removed;
-- No CASCADE, no other object removal. Delete only exact diagnostic Edge Function separately.
