-- Candidate only: never execute without separate approval of new-object grants.
-- New private schema must NOT be exposed through PostgREST.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $guard$
BEGIN
 IF to_regnamespace('cs_v013_tls_admission') IS NOT NULL OR to_regprocedure('public.cs_v013_tls_claim(text)') IS NOT NULL THEN RAISE EXCEPTION 'QA_COLLISION'; END IF;
END $guard$;
CREATE SCHEMA cs_v013_tls_admission;
REVOKE ALL ON SCHEMA cs_v013_tls_admission FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v013_tls_admission.ticket(
 singleton boolean PRIMARY KEY CHECK(singleton),
 subject uuid NOT NULL,
 session_id uuid NOT NULL,
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
 starts_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 CHECK(expires_at>starts_at AND expires_at<=starts_at+interval '5 minutes'),
 CHECK(consumed_at IS NULL OR (consumed_at>=starts_at AND consumed_at<expires_at))
);
ALTER TABLE cs_v013_tls_admission.ticket ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cs_v013_tls_admission.ticket FROM PUBLIC,anon,authenticated,service_role;
-- Only this new schema and ticket columns; no grants on existing objects or on probe.
GRANT USAGE ON SCHEMA cs_v013_tls_admission TO authenticated;
GRANT SELECT(singleton,subject,session_id,digest,starts_at,expires_at,consumed_at),UPDATE(consumed_at) ON cs_v013_tls_admission.ticket TO authenticated;
CREATE POLICY qa_ticket_select ON cs_v013_tls_admission.ticket FOR SELECT TO authenticated
 USING (subject=(SELECT auth.uid()) AND session_id::text=(SELECT auth.jwt()->>'session_id') AND (SELECT auth.jwt()->>'aal')='aal2' AND (SELECT auth.jwt()->>'is_anonymous')='false');
CREATE POLICY qa_ticket_update ON cs_v013_tls_admission.ticket FOR UPDATE TO authenticated
 USING (subject=(SELECT auth.uid()) AND session_id::text=(SELECT auth.jwt()->>'session_id') AND (SELECT auth.jwt()->>'aal')='aal2' AND (SELECT auth.jwt()->>'is_anonymous')='false' AND consumed_at IS NULL AND starts_at<=clock_timestamp() AND expires_at>clock_timestamp())
 WITH CHECK (subject=(SELECT auth.uid()) AND session_id::text=(SELECT auth.jwt()->>'session_id') AND (SELECT auth.jwt()->>'aal')='aal2' AND (SELECT auth.jwt()->>'is_anonymous')='false' AND consumed_at IS NOT NULL AND consumed_at>=starts_at AND consumed_at<expires_at);
CREATE FUNCTION public.cs_v013_tls_claim(p_digest text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE deadline timestamptz;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR auth.uid() IS NULL OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false' THEN RETURN jsonb_build_object('allowed',false); END IF;
 UPDATE cs_v013_tls_admission.ticket SET consumed_at=clock_timestamp()
 WHERE singleton AND subject=auth.uid() AND session_id::text=auth.jwt()->>'session_id' AND digest=p_digest AND consumed_at IS NULL AND starts_at<=clock_timestamp() AND expires_at>clock_timestamp()
 RETURNING expires_at INTO deadline;
 IF NOT FOUND THEN RETURN jsonb_build_object('allowed',false); END IF;
 RETURN jsonb_build_object('allowed',true,'validUntilMs',floor(extract(epoch FROM deadline)*1000)::bigint);
END $$;
REVOKE ALL ON FUNCTION public.cs_v013_tls_claim(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cs_v013_tls_claim(text) TO authenticated;
-- Deliberately zero tickets: no synthetic identity, session, proof, or actual credential set.
COMMIT;
