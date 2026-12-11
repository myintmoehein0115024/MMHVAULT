-- TEMPLATE ONLY. Empty list intentionally fails. Never commit real UUID bindings to GitHub.
-- Requires separate explicit approval, four synthetic test accounts and current MFA sessions.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
GRANT cs_v012_trial_owner TO postgres WITH INHERIT FALSE;
GRANT cs_v012_trial_owner TO postgres WITH SET TRUE;
SET LOCAL ROLE cs_v012_trial_owner;
DO $$
DECLARE bindings jsonb := '[]'::jsonb; -- replace only in approved private execution, never in public source
 b jsonb; cutoff timestamptz;
BEGIN
 IF jsonb_typeof(bindings)<>'array' OR jsonb_array_length(bindings)<>4 THEN RAISE EXCEPTION 'exactly four approved identities required'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(bindings) z WHERE jsonb_typeof(z)<>'object' OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(z) k) IS DISTINCT FROM ARRAY['role','sessionId','userId'] OR jsonb_typeof(z->'userId') IS DISTINCT FROM 'string' OR jsonb_typeof(z->'sessionId') IS DISTINCT FROM 'string' OR jsonb_typeof(z->'role') IS DISTINCT FROM 'string' OR z->>'userId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR z->>'sessionId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN RAISE EXCEPTION 'invalid binding'; END IF;
 IF (SELECT count(DISTINCT z->>'userId') FROM jsonb_array_elements(bindings) z)<>4 OR (SELECT count(DISTINCT z->>'sessionId') FROM jsonb_array_elements(bindings) z)<>4 OR (SELECT array_agg(z->>'role' ORDER BY z->>'role') FROM jsonb_array_elements(bindings) z) IS DISTINCT FROM ARRAY['agent','lead','member','member'] THEN RAISE EXCEPTION 'duplicate identity or role mismatch';END IF;
 PERFORM 1 FROM cs_v012_trial.control WHERE singleton AND NOT enabled AND used=0 FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM cs_v012_trial.actor) OR EXISTS(SELECT 1 FROM cs_v012_trial.session) OR EXISTS(SELECT 1 FROM cs_v012_trial.conversation) OR EXISTS(SELECT 1 FROM cs_v012_trial.receipt) THEN RAISE EXCEPTION 'trial not pristine';END IF;
 cutoff:=clock_timestamp()+interval '30 minutes';
 FOR b IN SELECT value FROM jsonb_array_elements(bindings) LOOP
  IF NOT coalesce(public.mmh_n10_recovery_session_active((b->>'userId')::uuid,(b->>'sessionId')::uuid,'aal2'),false) THEN RAISE EXCEPTION 'approved session unavailable';END IF;
  INSERT INTO cs_v012_trial.actor(id,role,epoch,presence) VALUES(b->>'userId',b->>'role',1,'online');
  INSERT INTO cs_v012_trial.session(id,actor,epoch,aal,active,expires_at) VALUES(b->>'sessionId',b->>'userId',1,2,true,cutoff);
 END LOOP;
 UPDATE cs_v012_trial.control SET enabled=true,expires_at=cutoff WHERE singleton AND NOT enabled AND used=0;
 IF NOT FOUND THEN RAISE EXCEPTION 'activation refused';END IF;
END$$;
RESET ROLE;
REVOKE SET OPTION FOR cs_v012_trial_owner FROM postgres;
DO $$BEGIN IF pg_has_role('postgres','cs_v012_trial_owner','SET') OR pg_has_role('postgres','cs_v012_trial_owner','USAGE') THEN RAISE EXCEPTION 'installer access retained';END IF;END$$;
COMMIT;
-- No reset of request counter, no automatic activation/extension, no Auth writes.
