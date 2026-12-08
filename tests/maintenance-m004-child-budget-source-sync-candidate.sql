-- REVIEW ONLY / rollback fixture. No live migration.
-- Compose prior invoker_scope and exact child save candidate first.
-- Separate synthetic authoritative sources; no actual budgets or auth records.
BEGIN;
CREATE TABLE m004_staging_candidate.child_parent_source(
 user_id uuid NOT NULL,month date NOT NULL CHECK(extract(day FROM month)=1),
 session_id uuid NOT NULL,allowed boolean NOT NULL DEFAULT false,expires_at timestamptz NOT NULL,
 parent_token uuid NOT NULL,currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 caps jsonb NOT NULL CHECK(jsonb_typeof(caps)='object' AND octet_length(caps::text)<=300000),
 valid boolean NOT NULL DEFAULT true,lock_marker boolean CHECK(lock_marker IS NULL),
 PRIMARY KEY(user_id,month)
);
CREATE TABLE m004_staging_candidate.child_category_source(
 user_id uuid PRIMARY KEY,session_id uuid NOT NULL,allowed boolean NOT NULL DEFAULT false,expires_at timestamptz NOT NULL,
 category_revision bigint NOT NULL CHECK(category_revision BETWEEN 0 AND 9007199254740991),
 catalog jsonb NOT NULL CHECK(jsonb_typeof(catalog)='object' AND octet_length(catalog::text)<=1000000),
 valid boolean NOT NULL DEFAULT true,lock_marker boolean CHECK(lock_marker IS NULL)
);
ALTER TABLE m004_staging_candidate.child_parent_source ENABLE ROW LEVEL SECURITY;
ALTER TABLE m004_staging_candidate.child_category_source ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON m004_staging_candidate.child_parent_source,m004_staging_candidate.child_category_source FROM PUBLIC,anon,authenticated,service_role;
CREATE POLICY parent_read ON m004_staging_candidate.child_parent_source FOR SELECT TO authenticated
 USING(m004_staging_candidate.invoker_scope(user_id,session_id,allowed,expires_at));
CREATE POLICY parent_lock ON m004_staging_candidate.child_parent_source FOR UPDATE TO authenticated
 USING(m004_staging_candidate.invoker_scope(user_id,session_id,allowed,expires_at))
 WITH CHECK(false);
CREATE POLICY category_read ON m004_staging_candidate.child_category_source FOR SELECT TO authenticated
 USING(m004_staging_candidate.invoker_scope(user_id,session_id,allowed,expires_at));
CREATE POLICY category_lock ON m004_staging_candidate.child_category_source FOR UPDATE TO authenticated
 USING(m004_staging_candidate.invoker_scope(user_id,session_id,allowed,expires_at))
 WITH CHECK(false);
-- FOR SHARE requires UPDATE on at least one column. This inert column
-- cannot actually be updated: RLS WITH CHECK(false), constraint, trigger.
-- Direct lock acquisition is a DoS consideration; never expose fixture tables.
CREATE FUNCTION m004_staging_candidate.child_deny_lock_marker()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $lock$
BEGIN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='lock marker is not writable';END $lock$;
REVOKE ALL ON FUNCTION m004_staging_candidate.child_deny_lock_marker() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER parent_marker BEFORE UPDATE OF lock_marker ON m004_staging_candidate.child_parent_source FOR EACH ROW EXECUTE FUNCTION m004_staging_candidate.child_deny_lock_marker();
CREATE TRIGGER category_marker BEFORE UPDATE OF lock_marker ON m004_staging_candidate.child_category_source FOR EACH ROW EXECUTE FUNCTION m004_staging_candidate.child_deny_lock_marker();
GRANT SELECT(user_id,month,parent_token,currency,caps,valid),UPDATE(lock_marker) ON m004_staging_candidate.child_parent_source TO authenticated;
GRANT SELECT(user_id,category_revision,catalog,valid),UPDATE(lock_marker) ON m004_staging_candidate.child_category_source TO authenticated;
-- Source snapshots and token/revision are trusted synthetic admin inputs.
-- Compact JSON array key, matching JS JSON.stringify for supported Unicode.
CREATE FUNCTION m004_staging_candidate.child_wire_key(p_parts text[])
RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $key$
 SELECT '['||string_agg(to_jsonb(v)::text,',' ORDER BY i)||']' FROM unnest(p_parts) WITH ORDINALITY a(v,i)
$key$;
REVOKE ALL ON FUNCTION m004_staging_candidate.child_wire_key(text[]) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION m004_staging_candidate.child_apply_command()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE cmd jsonb:=NEW.command; op text;kind text;k text;val jsonb;alloc jsonb;node jsonb;cur text;depth int; archived boolean:=false;receipt jsonb;required text[]; source_token uuid; source_currency text; source_caps jsonb; source_revision bigint; source_catalog jsonb; source_valid boolean;
BEGIN
 IF NOT m004_staging_candidate.invoker_scope(OLD.user_id,OLD.session_id,OLD.allowed,OLD.expires_at) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='preview forbidden';END IF;
 -- Row UPDATE already holds the child lock. Lock parent then category.
 -- Source writers must not acquire child locks after source locks.
 SELECT p.parent_token,p.currency,p.caps,p.valid INTO source_token,source_currency,source_caps,source_valid
 FROM m004_staging_candidate.child_parent_source p
 WHERE p.user_id=OLD.user_id AND p.month=OLD.month FOR SHARE;
 IF NOT FOUND OR source_valid IS DISTINCT FROM true THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='parent source unavailable';END IF;
 SELECT c.category_revision,c.catalog,c.valid INTO source_revision,source_catalog,source_valid
 FROM m004_staging_candidate.child_category_source c
 WHERE c.user_id=OLD.user_id FOR SHARE;
 IF NOT FOUND OR source_valid IS DISTINCT FROM true THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='category source unavailable';END IF;
 IF source_revision<OLD.category_revision OR (source_revision=OLD.category_revision AND source_catalog<>OLD.catalog)
 OR (source_token=OLD.parent_token AND (source_currency<>OLD.currency OR source_caps<>OLD.caps)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='source version integrity failure';
 END IF;
 OLD.parent_token:=source_token;OLD.currency:=source_currency;OLD.caps:=source_caps;
 OLD.category_revision:=source_revision;OLD.catalog:=source_catalog;
 NEW:=OLD;
 IF OLD.attempts>=20 THEN NEW.last_response:='{"status":"limited"}';RETURN NEW;END IF;
 NEW.attempts:=OLD.attempts+1;NEW.last_response:='{"status":"invalid"}';
 IF jsonb_typeof(cmd) IS DISTINCT FROM 'object' OR octet_length(cmd::text)>9000 THEN RETURN NEW;END IF;
 kind:=cmd->>'kind';
 required:=CASE kind WHEN 'edit' THEN ARRAY['amountMinor','categoryRevision','expectedRevision','kind','nodeKey','operationId','parentToken'] WHEN 'rebase' THEN ARRAY['categoryRevision','expectedRevision','kind','operationId','parentToken'] ELSE NULL END;
 IF required IS NULL OR (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(cmd) key) IS DISTINCT FROM required THEN RETURN NEW;END IF;
 op:=cmd->>'operationId';
 IF jsonb_typeof(cmd->'operationId') IS DISTINCT FROM 'string' OR op !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 OR jsonb_typeof(cmd->'expectedRevision') IS DISTINCT FROM 'string' OR coalesce(cmd->>'expectedRevision','') !~ '^(0|[1-9][0-9]{0,15})$'
 OR jsonb_typeof(cmd->'categoryRevision') IS DISTINCT FROM 'string' OR coalesce(cmd->>'categoryRevision','') !~ '^(0|[1-9][0-9]{0,15})$'
 OR jsonb_typeof(cmd->'parentToken') IS DISTINCT FROM 'string' THEN RETURN NEW;END IF;
 IF OLD.receipts ? op THEN
  IF OLD.requests->op=cmd THEN NEW.last_response:=jsonb_build_object('status','ok','receipt',OLD.receipts->op);
  ELSE NEW.last_response:='{"status":"operation-conflict"}';END IF;
  RETURN NEW;
 END IF;
 IF cmd->>'expectedRevision'<>OLD.revision::text THEN NEW.last_response:='{"status":"revision-conflict"}';RETURN NEW;END IF;
 IF cmd->>'parentToken'<>OLD.parent_token::text OR cmd->>'categoryRevision'<>OLD.category_revision::text OR OLD.bound_currency<>OLD.currency OR OLD.category_revision<OLD.bound_category_revision THEN NEW.last_response:='{"status":"context-conflict"}';RETURN NEW;END IF;
 IF OLD.revision>=8 THEN NEW.last_response:='{"status":"mutation-limit"}';RETURN NEW;END IF;
 alloc:=OLD.allocations;
 IF kind='edit' THEN
  IF OLD.bound_token<>OLD.parent_token OR OLD.bound_category_revision<>OLD.category_revision OR OLD.bound_catalog<>OLD.catalog THEN NEW.last_response:='{"status":"rebase-required"}';RETURN NEW;END IF;
  k:=cmd->>'nodeKey';val:=cmd->'amountMinor';
  IF jsonb_typeof(cmd->'nodeKey') IS DISTINCT FROM 'string' OR length(k)>1024 OR NOT OLD.catalog ? k OR jsonb_typeof(val) IS DISTINCT FROM 'number' OR val::text !~ '^(0|[1-9][0-9]{0,15})$' THEN RETURN NEW;END IF;
  IF val::text::numeric>9007199254740991 THEN RETURN NEW;END IF;
  cur:=k;depth:=0;
  WHILE cur IS NOT NULL LOOP
   depth:=depth+1;IF depth>64 THEN RETURN NEW;END IF;
   node:=OLD.catalog->cur;
   IF jsonb_typeof(node) IS DISTINCT FROM 'object' OR jsonb_typeof(node->'archived') IS DISTINCT FROM 'boolean' THEN RETURN NEW;END IF;
   archived:=archived OR (node->>'archived')::boolean;cur:=node->>'parent';
  END LOOP;
  IF archived AND val::text::numeric>coalesce((alloc->>k)::numeric,0) THEN RETURN NEW;END IF;
  IF val='0'::jsonb THEN alloc:=alloc-k;ELSE alloc:=alloc||jsonb_build_object(k,val);END IF;
 ELSE
  IF NOT m004_staging_candidate.child_paths_unchanged(alloc,OLD.bound_catalog,OLD.catalog) THEN NEW.last_response:='{"status":"review-required"}';RETURN NEW;END IF;
 END IF;
 IF NOT m004_staging_candidate.child_alloc_valid(alloc,OLD.catalog,OLD.caps) THEN NEW.last_response:='{"status":"review-required"}';RETURN NEW;END IF;
 IF NOT m004_staging_candidate.invoker_scope(OLD.user_id,OLD.session_id,OLD.allowed,OLD.expires_at) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='preview forbidden';END IF;
 receipt:=jsonb_build_object('operationId',op,'revision',(OLD.revision+1)::text,'parentToken',OLD.parent_token,'categoryRevision',OLD.category_revision::text,'status','committed');
 NEW.allocations:=alloc;NEW.revision:=OLD.revision+1;NEW.bound_token:=OLD.parent_token;NEW.bound_category_revision:=OLD.category_revision;NEW.bound_catalog:=OLD.catalog;
 NEW.requests:=OLD.requests||jsonb_build_object(op,cmd);NEW.receipts:=OLD.receipts||jsonb_build_object(op,receipt);NEW.last_response:=jsonb_build_object('status','ok','receipt',receipt);
 RETURN NEW;
END $fn$;

REVOKE ALL ON FUNCTION m004_staging_candidate.child_apply_command() FROM PUBLIC,anon,authenticated,service_role;
-- Existing child trigger references the replaced function. No new public endpoint.
-- Source reads may be current while cached child context is stale. Reader
-- must compare source versions; this fixture only guards command writes.
ROLLBACK;
