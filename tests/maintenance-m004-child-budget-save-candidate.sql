-- REVIEW ONLY. Synthetic rollback fixture; NOT a migration.
-- Assemble in one rollback transaction with ONLY invoker_scope from
-- c4a5811b6284b7318d65059d0c71076c6198f665. No existing business/auth reads.
-- Parent budget, currency and tree are admin-seeded synthetic snapshots.
-- Actual M003 parent-row/token and M004 tree synchronization not implemented.
BEGIN;
CREATE TABLE m004_staging_candidate.child_budget_workspace(
 user_id uuid NOT NULL, month date NOT NULL CHECK(extract(day FROM month)=1),
 session_id uuid NOT NULL, allowed boolean NOT NULL DEFAULT false, expires_at timestamptz NOT NULL,
 currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 parent_token uuid NOT NULL, category_revision bigint NOT NULL CHECK(category_revision BETWEEN 0 AND 9007199254740991),
 catalog jsonb NOT NULL, caps jsonb NOT NULL,
 bound_token uuid NOT NULL, bound_category_revision bigint NOT NULL CHECK(bound_category_revision BETWEEN 0 AND 9007199254740991),
 bound_currency text NOT NULL CHECK(bound_currency ~ '^[A-Z]{3}$'), bound_catalog jsonb NOT NULL,
 allocations jsonb NOT NULL DEFAULT '{}'::jsonb,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision BETWEEN 0 AND 8),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 20),
 requests jsonb NOT NULL DEFAULT '{}'::jsonb, receipts jsonb NOT NULL DEFAULT '{}'::jsonb,
 command jsonb CHECK(command IS NULL), last_response jsonb,
 PRIMARY KEY(user_id,month),
 CHECK(jsonb_typeof(catalog)='object' AND jsonb_typeof(caps)='object' AND jsonb_typeof(bound_catalog)='object' AND jsonb_typeof(allocations)='object' AND jsonb_typeof(requests)='object' AND jsonb_typeof(receipts)='object'),
 CHECK(octet_length(catalog::text)<=1000000 AND octet_length(bound_catalog::text)<=1000000 AND octet_length(caps::text)<=300000 AND octet_length(allocations::text)<=500000 AND octet_length(requests::text)<=200000 AND octet_length(receipts::text)<=20000)
);
ALTER TABLE m004_staging_candidate.child_budget_workspace ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON m004_staging_candidate.child_budget_workspace FROM PUBLIC,anon,authenticated,service_role;
CREATE POLICY child_read ON m004_staging_candidate.child_budget_workspace FOR SELECT TO authenticated
 USING(m004_staging_candidate.invoker_scope(user_id,session_id,allowed,expires_at));
CREATE POLICY child_update ON m004_staging_candidate.child_budget_workspace FOR UPDATE TO authenticated
 USING(m004_staging_candidate.invoker_scope(user_id,session_id,allowed,expires_at))
 WITH CHECK(m004_staging_candidate.invoker_scope(user_id,session_id,allowed,expires_at));
-- Catalog key is a canonical stable root tuple + node ID, serialized by a
-- trusted adapter (fixture keys are simple strings). Catalog value:
-- {root:string,parent:string|null,archived:boolean}. Caps: root -> minor units.
-- Pure validation. No financial rows, external calls or privileged functions.
CREATE FUNCTION m004_staging_candidate.child_alloc_valid(p_alloc jsonb,p_catalog jsonb,p_caps jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE k text; v jsonb; node jsonb; ancestor jsonb; parent text; root text; cur text; amount numeric; depth int; sums jsonb:='{}'; target text; old_sum numeric; cap jsonb;
BEGIN
 IF jsonb_typeof(p_alloc) IS DISTINCT FROM 'object' OR jsonb_typeof(p_catalog) IS DISTINCT FROM 'object' OR jsonb_typeof(p_caps) IS DISTINCT FROM 'object'
 OR (SELECT count(*) FROM jsonb_object_keys(p_alloc))>2000 OR (SELECT count(*) FROM jsonb_object_keys(p_catalog))>2000 OR (SELECT count(*) FROM jsonb_object_keys(p_caps))>1024 THEN RETURN false;END IF;
 FOR k,v IN SELECT key,value FROM jsonb_each(p_alloc) LOOP
  IF jsonb_typeof(v) IS DISTINCT FROM 'number' OR v::text !~ '^[1-9][0-9]{0,15}$' THEN RETURN false;END IF;
  amount:=v::text::numeric;IF amount>9007199254740991 THEN RETURN false;END IF;
  node:=p_catalog->k;
  IF jsonb_typeof(node) IS DISTINCT FROM 'object' OR jsonb_typeof(node->'root') IS DISTINCT FROM 'string' OR jsonb_typeof(node->'archived') IS DISTINCT FROM 'boolean' OR coalesce(jsonb_typeof(node->'parent'),'missing') NOT IN ('string','null') THEN RETURN false;END IF;
  root:=node->>'root';parent:=node->>'parent';depth:=0;target:=NULL;
  -- Find nearest explicit ancestor. Walk the entire path even after finding
  -- it, to reject cycles, missing ancestors and cross-root paths.
  WHILE parent IS NOT NULL LOOP
   depth:=depth+1;IF depth>63 OR parent=k THEN RETURN false;END IF;
   ancestor:=p_catalog->parent;
   IF jsonb_typeof(ancestor) IS DISTINCT FROM 'object' OR ancestor->>'root' IS DISTINCT FROM root OR jsonb_typeof(ancestor->'archived') IS DISTINCT FROM 'boolean' OR coalesce(jsonb_typeof(ancestor->'parent'),'missing') NOT IN ('string','null') THEN RETURN false;END IF;
   IF target IS NULL AND p_alloc ? parent THEN target:=jsonb_build_array('node',parent)::text;END IF;
   parent:=ancestor->>'parent';
  END LOOP;
  cap:=p_caps->root;
  IF jsonb_typeof(cap) IS DISTINCT FROM 'number' OR cap::text !~ '^(0|[1-9][0-9]{0,15})$' OR cap::text::numeric>9007199254740991 THEN RETURN false;END IF;
  target:=coalesce(target,jsonb_build_array('root',root)::text);
  old_sum:=coalesce((sums->>target)::numeric,0)+amount;
  IF old_sum>9007199254740991 THEN RETURN false;END IF;
  sums:=sums||jsonb_build_object(target,old_sum);
 END LOOP;
 FOR k,v IN SELECT key,value FROM jsonb_each(sums) LOOP
  node:=k::jsonb;
  cap:=CASE WHEN node->>0='node' THEN p_alloc->(node->>1) ELSE p_caps->(node->>1) END;
  IF cap IS NULL OR v::text::numeric>cap::text::numeric THEN RETURN false;END IF;
 END LOOP;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION m004_staging_candidate.child_alloc_valid(jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- For rebase, verify each allocated stable node and its entire parent chain
-- retains root and parent IDs. Rename/reorder metadata is not used.
CREATE FUNCTION m004_staging_candidate.child_paths_unchanged(p_alloc jsonb,p_old jsonb,p_new jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE k text; cur text; a jsonb;b jsonb;depth int;
BEGIN
 FOR k IN SELECT jsonb_object_keys(p_alloc) LOOP
  cur:=k;depth:=0;
  WHILE cur IS NOT NULL LOOP
   depth:=depth+1;IF depth>64 THEN RETURN false;END IF;
   a:=p_old->cur;b:=p_new->cur;
   IF jsonb_typeof(a) IS DISTINCT FROM 'object' OR jsonb_typeof(b) IS DISTINCT FROM 'object' OR a->'root' IS DISTINCT FROM b->'root' OR a->'parent' IS DISTINCT FROM b->'parent' THEN RETURN false;END IF;
   cur:=a->>'parent';
  END LOOP;
 END LOOP;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION m004_staging_candidate.child_paths_unchanged(jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION m004_staging_candidate.child_apply_command()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE cmd jsonb:=NEW.command; op text;kind text;k text;val jsonb;alloc jsonb;node jsonb;cur text;depth int; archived boolean:=false;receipt jsonb;required text[];
BEGIN
 IF NOT m004_staging_candidate.invoker_scope(OLD.user_id,OLD.session_id,OLD.allowed,OLD.expires_at) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='preview forbidden';END IF;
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
CREATE TRIGGER child_command BEFORE UPDATE OF command ON m004_staging_candidate.child_budget_workspace FOR EACH ROW EXECUTE FUNCTION m004_staging_candidate.child_apply_command();
-- Temporary grants ONLY for separately approved rollback test.
GRANT USAGE ON SCHEMA m004_staging_candidate TO authenticated;
GRANT EXECUTE ON FUNCTION m004_staging_candidate.invoker_scope(uuid,uuid,boolean,timestamptz),m004_staging_candidate.child_alloc_valid(jsonb,jsonb,jsonb),m004_staging_candidate.child_paths_unchanged(jsonb,jsonb,jsonb) TO authenticated;
GRANT SELECT(user_id,month,currency,parent_token,category_revision,bound_token,bound_category_revision,bound_currency,allocations,revision,receipts,last_response),UPDATE(command) ON m004_staging_candidate.child_budget_workspace TO authenticated;
-- No public wrappers, no real account reads, no existing budget grants.
-- Per-row limits are not global read-admission enforcement.
ROLLBACK;
