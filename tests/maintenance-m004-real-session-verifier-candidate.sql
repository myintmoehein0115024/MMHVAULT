-- REVIEW ONLY. Not a migration or deployment. No real auth rows were read in authoring.
-- This is a candidate replacement for mock-session predicates, not a callable RPC.
-- Requires separately approved bounded read-only metadata test for TWO existing MFA test identities.
-- Never grant direct execution or auth table access to anon/authenticated/service_role.
-- Must be called from a reviewed, narrowly privileged private function owner;
-- no automatic ownership change, grants, login, or production fallback.
BEGIN;
CREATE FUNCTION m004_staging_candidate.real_session_active(p_expected_issuer text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE j jsonb; who uuid; sid uuid; expiry bigint;
BEGIN
 j:=auth.jwt();who:=auth.uid();
 IF who IS NULL OR j IS NULL OR p_expected_issuer IS NULL OR
    j->>'iss' IS DISTINCT FROM p_expected_issuer OR
    j->>'aud' IS DISTINCT FROM 'authenticated' OR j->>'role' IS DISTINCT FROM 'authenticated' OR
    j->>'aal' IS DISTINCT FROM 'aal2' OR j->'is_anonymous' IS DISTINCT FROM 'false'::jsonb OR
    j->>'sub' IS DISTINCT FROM who::text OR
    coalesce(j->>'session_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR
    jsonb_typeof(j->'exp') IS DISTINCT FROM 'number' OR
    coalesce(j->>'exp','') !~ '^[0-9]{1,12}$' THEN RETURN false;END IF;
 sid:=(j->>'session_id')::uuid;expiry:=(j->>'exp')::bigint;
 IF expiry<=extract(epoch FROM clock_timestamp()) THEN RETURN false;END IF;
 -- Exact synthetic workspace; at most two preapproved identities.
 IF NOT EXISTS(SELECT 1 FROM m004_staging_candidate.gate g
  WHERE g.singleton AND g.enabled AND g.expires_at>clock_timestamp()) OR
    NOT EXISTS(SELECT 1 FROM m004_staging_candidate.workspaces w
  WHERE w.user_id=who AND w.allowed AND w.workspace='synthetic-'||who::text) OR
    (SELECT count(*) FROM m004_staging_candidate.workspaces WHERE allowed)>2 THEN RETURN false;END IF;
 -- Only a boolean; no email, credentials, MFA secret, refresh token or session
 -- record returned. Exact current session/factor pairing; missing factor fails.
 RETURN EXISTS(SELECT 1 FROM auth.sessions s
 JOIN auth.mfa_factors f ON f.id=s.factor_id AND f.user_id=s.user_id
 WHERE s.id=sid AND s.user_id=who AND s.aal::text='aal2'
 AND (s.not_after IS NULL OR s.not_after>clock_timestamp())
 AND f.status::text='verified')
 AND expiry>extract(epoch FROM clock_timestamp());
EXCEPTION WHEN insufficient_privilege OR invalid_text_representation THEN RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION m004_staging_candidate.real_session_active(text) FROM PUBLIC,anon,authenticated,service_role;
-- No grants, no wrapper, no auth schema modifications. The expected issuer
-- MUST be pinned server-side to the approved staging project; never a client argument.
-- Recheck after admission lock and immediately before mutation. Missing or
-- revoked session or factor denies. Actual Supabase factor_id population and
-- session revocation semantics must be confirmed on approved MFA identities.
ROLLBACK;
