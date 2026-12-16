-- MMHVAULT R79 | review candidate only, NOT a migration.
-- Baseline R78 05908a0449377e6aa15336771a2a42151ab1d616.
-- No auth hooks, no client write path, no production or staging execution.
-- This transaction always rolls back. No grant enables the RPC.
-- Future staging acceptance requires a separately approved script.
BEGIN;

CREATE SCHEMA mmh_r79_history;
REVOKE ALL ON SCHEMA mmh_r79_history FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE mmh_r79_history.signed_out_sessions (
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- Internal correlation key only; never return it to a client.
  auth_session_id uuid NOT NULL,
  device_os text NOT NULL CHECK (device_os IN
    ('iPhone','iPad','Android','Windows','macOS','Linux','Unknown')),
  browser text NOT NULL CHECK (browser IN
    ('Edge','Opera','Samsung Internet','Firefox','Chrome','Safari','Unknown')),
  signed_in_at timestamptz NOT NULL CHECK (pg_catalog.isfinite(signed_in_at)),
  last_refresh_at timestamptz CHECK (last_refresh_at IS NULL OR
    pg_catalog.isfinite(last_refresh_at)),
  signed_out_at timestamptz NOT NULL CHECK (pg_catalog.isfinite(signed_out_at)),
  -- This label is a required invariant, NOT evidence of a verified event.
  -- No role is granted INSERT and no writer is supplied by R79.
  evidence_kind text NOT NULL CHECK (evidence_kind = 'verified_local_signout'),
  PRIMARY KEY (owner_id, auth_session_id),
  CHECK (signed_out_at >= signed_in_at),
  CHECK (last_refresh_at IS NULL OR
    (last_refresh_at >= signed_in_at AND last_refresh_at <= signed_out_at))
);
CREATE INDEX signed_out_sessions_owner_time_idx
  ON mmh_r79_history.signed_out_sessions
  (owner_id, signed_out_at DESC, auth_session_id DESC);
ALTER TABLE mmh_r79_history.signed_out_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_r79_history.signed_out_sessions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE mmh_r79_history.signed_out_sessions
  FROM PUBLIC, anon, authenticated, service_role;

-- Only the installing owner can use the policy. The definer also applies
-- explicit owner and existing session authorization checks below; never rely
-- solely on RLS because privileged function owners can bypass it.
CREATE POLICY r79_owner_reader ON mmh_r79_history.signed_out_sessions
  FOR SELECT TO CURRENT_USER
  USING (owner_id = auth.uid() AND
    COALESCE(mmh_m004_r3_security.session_access_ok(), false));

-- Separate read-only endpoint; the R50/R55 RPCs and R78 UI are unchanged.
-- No user ID, session ID, IP, filter or limit supplied by a caller.
-- Results expose the latest 50 verified events only. An empty result is NOT
-- evidence of an account having no history until coverage is validated.
CREATE FUNCTION public.mmh_r79_list_signed_out_sessions()
RETURNS TABLE (
  current_device boolean,
  device_os text,
  browser text,
  signed_in_at timestamptz,
  last_refresh_at timestamptz,
  signed_out_at timestamptz,
  session_ip text,
  country_code text,
  country_source text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_owner uuid := auth.uid();
BEGIN
  IF v_owner IS NULL
    OR (auth.jwt()->>'role') IS DISTINCT FROM 'authenticated'
    OR (auth.jwt()->>'is_anonymous') IS DISTINCT FROM 'false'
    OR NOT COALESCE(mmh_m004_r3_security.session_access_ok(), false)
  THEN
    RAISE EXCEPTION 'session_not_authorized' USING errcode = '42501';
  END IF;
  RETURN QUERY
    SELECT false, h.device_os, h.browser, h.signed_in_at,
      h.last_refresh_at, h.signed_out_at,
      NULL::text, NULL::text, NULL::text
    FROM mmh_r79_history.signed_out_sessions AS h
    WHERE h.owner_id = v_owner
      AND h.evidence_kind = 'verified_local_signout'
    ORDER BY h.signed_out_at DESC, h.auth_session_id DESC
    LIMIT 50;
END;
$function$;
REVOKE ALL ON FUNCTION public.mmh_r79_list_signed_out_sessions()
  FROM PUBLIC, anon, authenticated, service_role;
-- Intentionally NO GRANT EXECUTE; no public endpoint enabled.

-- R79 acceptance gates (not executed here):
-- 1. Prove a trusted server event identifies the same owner and exact session
--    and confirms successful local sign-out; a browser request, audit log
--    without session ID, expiry, disappearance, global/others sign-out or
--    guessed IP/time association is not sufficient. No historical backfill.
-- 2. Approve a retention/deletion policy before persistence; account deletion
--    cascades. No raw IP, region, raw UA, audit payload, token or credential
--    is retained here. Optional network metadata requires separate approval.
-- 3. On free Auth-Staging only, use isolated synthetic A/B accounts and a
--    transaction rollback. Verify schema/table/RPC deny-by-default before a
--    temporary authenticated-only EXECUTE grant; exercise real signed JWTs
--    and the existing MFA/session gate, including anonymous/invalid sessions.
--    Verify A cannot read B; B cannot read A; internal IDs are never returned;
--    direct table access remains denied; ordering/ties and 50-row bound hold;
--    invalid chronology and duplicate session keys fail. Confirm role and
--    function owner/ACL, RLS, search_path and post-rollback absence.
-- 4. Verify non-anonymous JWT claim shape (missing claim fails closed), RPC
--    compatibility and the R78 unavailable/empty distinction before enabling
--    the history source flag. The existing region and revocation gates remain.
-- 5. No runtime integration, scheduled cleanup, infrastructure or release in R79.
ROLLBACK;
