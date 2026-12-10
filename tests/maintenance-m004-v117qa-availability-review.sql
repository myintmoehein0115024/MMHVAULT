-- Auth-Staging ONLY; aggregate candidate-identity availability, not permission or login proof.
-- Separate explicit authorization required. Never return email, UUID, factor IDs or secrets.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout='5s';
WITH candidates AS (
 SELECT u.id,
  (u.raw_app_meta_data->>'mmhvault_auth_kind' IS DISTINCT FROM 'v2_auth_qa') AS legacy_marker_compatible,
  (u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now())) AS account_ready
 FROM auth.users u
 WHERE u.email ~* '^[^@[:space:]]*v117qa[^@[:space:]]*@[^@[:space:]]+[.][^@[:space:]]+$'
), readiness AS (
 SELECT c.legacy_marker_compatible,c.account_ready,
  EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=c.id AND f.factor_type::text='totp' AND f.status::text='verified') AS verified_totp
 FROM candidates c
)
SELECT jsonb_build_object(
 'historical_pattern_matches',count(*),
 'legacy_marker_compatible',count(*) FILTER(WHERE legacy_marker_compatible),
 'legacy_confirmed_not_banned_or_deleted',count(*) FILTER(WHERE legacy_marker_compatible AND account_ready),
 'legacy_ready_with_verified_totp',count(*) FILTER(WHERE legacy_marker_compatible AND account_ready AND verified_totp)
) AS availability
FROM readiness;
ROLLBACK;
