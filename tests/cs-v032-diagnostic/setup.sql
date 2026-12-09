-- DESIGN ONLY: isolated staging diagnostic, not a staff authentication API.
-- Separate approval required. No existing auth or business object modified.
BEGIN;
SET LOCAL lock_timeout='2s';
CREATE SCHEMA mmh_cs_v032_diag;
REVOKE ALL ON SCHEMA mmh_cs_v032_diag FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE mmh_cs_v032_diag.ticket (
 singleton boolean PRIMARY KEY CHECK(singleton),
 proof_digest text NOT NULL CHECK(proof_digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz
);
ALTER TABLE mmh_cs_v032_diag.ticket ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mmh_cs_v032_diag.ticket FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA mmh_cs_v032_diag TO service_role;
GRANT SELECT, UPDATE ON mmh_cs_v032_diag.ticket TO service_role;
CREATE FUNCTION public.mmh_cs_v032_diag_consume(p_digest text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE expiry timestamptz;
BEGIN
 IF current_user <> 'service_role' OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' THEN
  RETURN jsonb_build_object('allowed',false);
 END IF;
 UPDATE mmh_cs_v032_diag.ticket t SET consumed_at=clock_timestamp()
 WHERE t.singleton AND t.proof_digest=p_digest AND t.consumed_at IS NULL
 AND t.expires_at>clock_timestamp()+interval '1 second'
 AND t.expires_at<=clock_timestamp()+interval '5 minutes'
 RETURNING t.expires_at INTO expiry;
 IF NOT FOUND THEN RETURN jsonb_build_object('allowed',false); END IF;
 RETURN jsonb_build_object('allowed',true,'validUntilMs',floor(extract(epoch FROM expiry)*1000)::bigint);
END $$;
REVOKE ALL ON FUNCTION public.mmh_cs_v032_diag_consume(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mmh_cs_v032_diag_consume(text) TO service_role;
COMMIT;
-- No ticket created by setup. Default closed.
