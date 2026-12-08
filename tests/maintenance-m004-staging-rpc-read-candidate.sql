-- REVIEW ONLY. Synthetic rollback fixture, NOT production or live deployment.
-- Requires corrected candidate tables from fb5dbda in the same transaction.
-- No actual auth rows are read. No new roles or credentials.
-- The private helper is fixture-owner SECURITY DEFINER; do not deploy as-is.
-- No public wrapper execute grants are included. A later approved fixture may
-- grant only new function execution to existing authenticated inside rollback.
BEGIN;
CREATE TABLE m004_staging_candidate.rpc_mock_sessions (
 user_id uuid NOT NULL, session_id uuid PRIMARY KEY, aal text NOT NULL,
 verified boolean NOT NULL, not_after timestamptz NOT NULL
);
ALTER TABLE m004_staging_candidate.rpc_mock_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON m004_staging_candidate.rpc_mock_sessions FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION m004_staging_candidate.rpc_preview_read(p_kind text,p_operation uuid,p_after uuid,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE who uuid; sid uuid; j jsonb; exp bigint; w text; g m004_staging_candidate.gate%ROWTYPE; cfg jsonb; out_value jsonb; response_envelope jsonb;
BEGIN
 -- Only trusted gateway-authenticated claims in a future real deployment.
 -- In this fixture claims and session rows are synthetic.
 who:=auth.uid();j:=auth.jwt();
 IF who IS NULL OR (j->>'role') IS DISTINCT FROM 'authenticated' OR (j->>'aal') IS DISTINCT FROM 'aal2' OR (j->>'is_anonymous') IS DISTINCT FROM 'false' THEN RETURN '{"status":"forbidden"}';END IF;
 IF coalesce(j->>'session_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR coalesce(j->>'exp','') !~ '^[0-9]{1,12}$' THEN RETURN '{"status":"forbidden"}';END IF;
 sid:=(j->>'session_id')::uuid;exp:=(j->>'exp')::bigint;
 IF exp<=extract(epoch FROM clock_timestamp()) OR NOT EXISTS(SELECT 1 FROM m004_staging_candidate.rpc_mock_sessions m WHERE m.user_id=who AND m.session_id=sid AND m.aal='aal2' AND m.verified AND m.not_after>clock_timestamp()) THEN RETURN '{"status":"forbidden"}';END IF;
 SELECT * INTO g FROM m004_staging_candidate.gate WHERE singleton FOR UPDATE;
 IF NOT FOUND OR NOT g.enabled OR g.expires_at<=clock_timestamp() THEN RETURN '{"status":"closed"}';END IF;
 -- Reject unknown actions and malformed input. No owner or payload parameter.
 IF NOT coalesce((p_kind='snapshot' AND p_operation IS NULL AND p_after IS NULL AND p_limit IS NULL) OR (p_kind='receipt' AND p_operation IS NOT NULL AND p_after IS NULL AND p_limit IS NULL) OR (p_kind='receipts' AND p_operation IS NULL AND p_limit BETWEEN 1 AND 8),false) THEN RETURN '{"status":"forbidden"}';END IF;
 SELECT workspace INTO w FROM m004_staging_candidate.workspaces WHERE user_id=who AND allowed AND workspace='synthetic-'||who::text;
 IF NOT FOUND THEN RETURN '{"status":"forbidden"}';END IF;
 -- Recheck expiry after acquiring lock. Shared count serializes all accepted
 -- calls, including missing receipt. No auto retry and no mutation command.
 IF exp<=extract(epoch FROM clock_timestamp()) OR NOT EXISTS(SELECT 1 FROM m004_staging_candidate.rpc_mock_sessions m WHERE m.user_id=who AND m.session_id=sid AND m.aal='aal2' AND m.verified AND m.not_after>clock_timestamp()) THEN RETURN '{"status":"forbidden"}';END IF;
 IF g.admissions>=40 THEN RETURN '{"status":"limited"}';END IF;
 UPDATE m004_staging_candidate.gate SET admissions=admissions+1 WHERE singleton AND enabled AND expires_at>clock_timestamp() AND admissions<40;
 IF NOT FOUND THEN RETURN '{"status":"closed"}';END IF;
 response_envelope:=jsonb_build_object('status','ok','subject',who,'session',sid);
 IF p_kind='snapshot' THEN
  SELECT config INTO cfg FROM m004_staging_candidate.workspaces WHERE user_id=who AND workspace=w AND allowed;
  IF NOT FOUND OR (jsonb_typeof(cfg->'roots')='array' AND cfg->'links'='[]'::jsonb AND cfg->'version'='1'::jsonb) IS NOT TRUE THEN RETURN '{"status":"forbidden"}';END IF;
  RETURN response_envelope||jsonb_build_object('config',jsonb_build_object('version',1,'owner',w,'revision',cfg->>'revision','roots',cfg->'roots','links','[]'::jsonb));
 ELSIF p_kind='receipt' THEN
  SELECT jsonb_build_object('operationId',operation_id,'revision',result_row.result->>'revision','status','committed') INTO out_value FROM m004_staging_candidate.receipts result_row WHERE workspace=w AND operation_id=p_operation;
  IF NOT FOUND THEN RETURN '{"status":"not-found"}';END IF;
  RETURN response_envelope||jsonb_build_object('receipt',out_value);
 ELSE
  SELECT coalesce(jsonb_agg(jsonb_build_object('operationId',q.operation_id,'revision',q.result->>'revision','status','committed') ORDER BY q.operation_id),'[]'::jsonb) INTO out_value
  FROM (SELECT r.operation_id,r.result FROM m004_staging_candidate.receipts r WHERE r.workspace=w AND (p_after IS NULL OR r.operation_id>p_after) ORDER BY r.operation_id LIMIT p_limit) q;
  RETURN response_envelope||jsonb_build_object('receipts',out_value);
 END IF;
END $fn$;
REVOKE ALL ON FUNCTION m004_staging_candidate.rpc_preview_read(text,uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
-- Unique new public entrypoint; SECURITY INVOKER only. No replacement of
-- existing functions. Private helper has explicit auth.uid/claims checks.
CREATE FUNCTION public.mmh_m004_preview_read_v1(p_kind text,p_operation uuid,p_after uuid,p_limit integer)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT m004_staging_candidate.rpc_preview_read(p_kind,p_operation,p_after,p_limit)
$fn$;
REVOKE ALL ON FUNCTION public.mmh_m004_preview_read_v1(text,uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
-- No grant of schema usage or EXECUTE to app roles yet.
-- All objects roll back. Never commit or expose the mock-session fixture.
ROLLBACK;
