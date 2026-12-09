-- DESIGN ONLY. Execute once in authorized operator dashboard, after deployment verification.
-- Output is a short-lived secret: never paste into chat, repository, or shared screenshots.
-- Two random v4 UUIDs provide 244 random bits. Only SHA-256 digest stored.
WITH generated AS MATERIALIZED (
 SELECT replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','') AS proof
), inserted AS (
 INSERT INTO mmh_cs_v032_diag.ticket(singleton,proof_digest,expires_at)
 SELECT true,encode(sha256(convert_to(proof,'UTF8')),'hex'),clock_timestamp()+interval '5 minutes' FROM generated
 ON CONFLICT(singleton) DO NOTHING RETURNING expires_at
)
SELECT generated.proof AS one_time_diagnostic_secret, inserted.expires_at FROM generated CROSS JOIN inserted;
-- Conflict returns no row; never automatically rearm.
