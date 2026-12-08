-- REVIEW ONLY / rollback fixture. NOT a deployment migration.
-- Prerequisite: in the SAME rollback transaction create m004_staging_candidate
-- and load ONLY js_text_valid and apply_category_action from corrected blob
-- 3e3aa83bbed05e3e62236cb115ebc1d02b0c822a (no old SECURITY DEFINER RPC).
-- No auth records, existing grants, roles or production data are touched.
-- This proves command-only writes, not live revocation or global read rate limits.
BEGIN;
CREATE TABLE m004_staging_candidate.invoker_workspace (
 user_id uuid PRIMARY KEY,
 session_id uuid NOT NULL,
 allowed boolean NOT NULL DEFAULT false,
 expires_at timestamptz NOT NULL,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision BETWEEN 0 AND 4),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 20),
 config jsonb NOT NULL,
 graph jsonb NOT NULL,
 receipts jsonb NOT NULL DEFAULT '{}'::jsonb,
 requests jsonb NOT NULL DEFAULT '{}'::jsonb,
 last_response jsonb,
 command jsonb CHECK(command IS NULL),
 CHECK((config->>'owner'='synthetic-'||user_id::text AND config->'version'='1'::jsonb AND
  jsonb_typeof(config->'revision')='number' AND config->>'revision'=revision::text AND
  jsonb_typeof(config->'roots')='array' AND config->'links'='[]'::jsonb) IS TRUE),
 CHECK((graph->>'ownerId'='synthetic-'||user_id::text) IS TRUE),
 CHECK(jsonb_typeof(receipts)='object' AND jsonb_typeof(requests)='object'),
 CHECK(octet_length(config::text)<=5000000 AND octet_length(graph::text)<=5000000),
 CHECK(octet_length(requests::text)<=400000 AND octet_length(receipts::text)<=10000)
);
ALTER TABLE m004_staging_candidate.invoker_workspace ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON m004_staging_candidate.invoker_workspace FROM PUBLIC,anon,authenticated,service_role;
-- Fixture uses pinned synthetic issuer and explicitly provisioned session ID.
-- This does NOT check auth.sessions or MFA factor revocation.
CREATE FUNCTION m004_staging_candidate.invoker_scope(p_user uuid,p_session uuid,p_allowed boolean,p_expires timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $scope$
DECLARE j jsonb:=auth.jwt();e text;
BEGIN
 IF p_allowed IS DISTINCT FROM true OR p_expires IS NULL OR p_expires<=clock_timestamp()
 OR auth.uid() IS DISTINCT FROM p_user OR j->>'sub' IS DISTINCT FROM p_user::text
 OR j->>'session_id' IS DISTINCT FROM p_session::text
 OR j->>'iss' IS DISTINCT FROM 'https://fixture.invalid/auth/v1'
 OR j->>'aud' IS DISTINCT FROM 'authenticated'
 OR j->>'role' IS DISTINCT FROM 'authenticated'
 OR j->>'aal' IS DISTINCT FROM 'aal2'
 OR j->'is_anonymous' IS DISTINCT FROM 'false'::jsonb
 OR jsonb_typeof(j->'exp') IS DISTINCT FROM 'number' THEN RETURN false;END IF;
 e:=j->>'exp';IF e IS NULL OR e !~ '^[0-9]{1,12}$' THEN RETURN false;END IF;
 RETURN e::bigint>extract(epoch FROM clock_timestamp());
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END $scope$;
REVOKE ALL ON FUNCTION m004_staging_candidate.invoker_scope(uuid,uuid,boolean,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
CREATE POLICY invoker_read ON m004_staging_candidate.invoker_workspace FOR SELECT TO authenticated
 USING(m004_staging_candidate.invoker_scope(user_id,session_id,allowed,expires_at));
CREATE POLICY invoker_update ON m004_staging_candidate.invoker_workspace FOR UPDATE TO authenticated
 USING(m004_staging_candidate.invoker_scope(user_id,session_id,allowed,expires_at))
 WITH CHECK(m004_staging_candidate.invoker_scope(user_id,session_id,allowed,expires_at));
-- All state changes occur in the row's BEFORE UPDATE trigger under the
-- caller's identity. The caller only receives UPDATE(command), never
-- direct configuration, receipt, revision, counter, session or gate writes.
CREATE FUNCTION m004_staging_candidate.invoker_apply_command()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $command$
DECLARE cmd jsonb:=NEW.command;op text;expected text;payload jsonb;next_cfg jsonb;receipt jsonb;
BEGIN
 IF NOT m004_staging_candidate.invoker_scope(OLD.user_id,OLD.session_id,OLD.allowed,OLD.expires_at) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='preview forbidden';
 END IF;
 NEW:=OLD;
 IF OLD.attempts>=20 THEN NEW.last_response:='{"status":"limited"}';RETURN NEW;END IF;
 NEW.attempts:=OLD.attempts+1;
 NEW.last_response:='{"status":"invalid"}';
 IF jsonb_typeof(cmd) IS DISTINCT FROM 'object' OR octet_length(cmd::text)>90000 THEN RETURN NEW;END IF;
 IF (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(cmd) key) IS DISTINCT FROM ARRAY['action','expectedRevision','ids','operationId'] THEN RETURN NEW;END IF;
 op:=cmd->>'operationId';expected:=cmd->>'expectedRevision';
 IF jsonb_typeof(cmd->'operationId') IS DISTINCT FROM 'string' OR op !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 OR jsonb_typeof(cmd->'expectedRevision') IS DISTINCT FROM 'string' OR expected !~ '^(0|[1-9][0-9]{0,15})$' THEN RETURN NEW;END IF;
 IF expected::numeric>=9007199254740991 THEN RETURN NEW;END IF;
 payload:=cmd-'operationId';
 IF OLD.receipts ? op THEN
  IF OLD.requests->op=payload THEN
   NEW.last_response:=jsonb_build_object('status','ok','subject',OLD.user_id,'session',OLD.session_id,'receipt',OLD.receipts->op);
  ELSE NEW.last_response:='{"status":"operation-conflict"}';END IF;
  RETURN NEW;
 END IF;
 IF expected<>OLD.revision::text THEN NEW.last_response:=jsonb_build_object('status','revision-conflict','revision',OLD.revision::text);RETURN NEW;END IF;
 IF OLD.revision>=4 THEN NEW.last_response:='{"status":"mutation-limit"}';RETURN NEW;END IF;
 next_cfg:=m004_staging_candidate.apply_category_action(OLD.config,OLD.graph,cmd->'ids',cmd->'action');
 IF next_cfg IS NULL OR octet_length(next_cfg::text)>5000000 OR next_cfg->'links' IS DISTINCT FROM OLD.config->'links'
 OR next_cfg->>'revision' IS DISTINCT FROM (OLD.revision+1)::text THEN RETURN NEW;END IF;
 IF NOT m004_staging_candidate.invoker_scope(OLD.user_id,OLD.session_id,OLD.allowed,OLD.expires_at) THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='preview forbidden';
 END IF;
 receipt:=jsonb_build_object('operationId',op,'revision',(OLD.revision+1)::text,'status','committed');
 NEW.config:=next_cfg;NEW.revision:=OLD.revision+1;
 NEW.receipts:=OLD.receipts||jsonb_build_object(op,receipt);
 NEW.requests:=OLD.requests||jsonb_build_object(op,payload);
 NEW.last_response:=jsonb_build_object('status','ok','subject',OLD.user_id,'session',OLD.session_id,'receipt',receipt);
 RETURN NEW;
END $command$;
REVOKE ALL ON FUNCTION m004_staging_candidate.invoker_apply_command() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER invoker_command BEFORE UPDATE OF command ON m004_staging_candidate.invoker_workspace
 FOR EACH ROW EXECUTE FUNCTION m004_staging_candidate.invoker_apply_command();
-- Only for a separately approved rollback fixture, no real deployment.
-- Exactly two admin-seeded synthetic users. Per-user 4 mutation limit is
-- deliberately a feasibility cap; NOT equivalent to the old shared 8 pool.
GRANT USAGE ON SCHEMA m004_staging_candidate TO authenticated;
GRANT EXECUTE ON FUNCTION m004_staging_candidate.invoker_scope(uuid,uuid,boolean,timestamptz),
 m004_staging_candidate.apply_category_action(jsonb,jsonb,jsonb,jsonb),
 m004_staging_candidate.js_text_valid(text,integer) TO authenticated;
GRANT SELECT(user_id,revision,config,receipts,last_response),UPDATE(command)
 ON m004_staging_candidate.invoker_workspace TO authenticated;
-- No INSERT/DELETE or UPDATE on any other column. No grants to existing auth
-- tables. Direct SELECT cannot be rate-limited with this architecture alone.
-- Do not deploy or expose this schema. No public wrapper in this fixture.
ROLLBACK;
