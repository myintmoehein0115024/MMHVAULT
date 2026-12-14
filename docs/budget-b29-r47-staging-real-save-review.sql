-- B29 R47 AUTH-STAGING ONLY. Requires explicit approval. Never execute on production.
-- R76 B28 fixture 06a87b92d8f00ef9d63c6ae77d6fe5b4ce12ab80; R27 kernels e24aca4ffa8514e412daa019c01e436415d894be; R41 forwarding 3398379c2ce3e5e0f5aea752c4cf340623cd3440.
-- Preserve existing test-account allowlist, original staging security helpers and transaction-local claims.
-- No N10 equivalence or signed REST login claim. No new auth users/sessions.
-- R76: align closed inventory with exact R75 15-function set; no operational SQL changes.
-- R75 source blob 60f22416b9945d30554ce10f20ccfe961516afb7. All grants, guards, RPC fixtures and rollback retained.
-- R75 staging-only candidate. Explicit approval required. Never run on production.
-- R71 baseline plus exact R74 currency guard, review-bound rates, one extra writer column privilege and same three public RPC endpoints.
-- Synthetic rate 2:1 is a test fixture, not a market rate. Existing ledger fingerprint checks retained.
-- R71: reuse exact R49 ACL/effective-role boundary; no permission grants changed.
-- R70 R1 source blob f3e8f2d05339bd7b4cf1bd5dabdc48a2739c79de; R49 boundary source blob 25124c90d776fca47965cb2e48b284d937265a21.
-- Only the assertion block is replaced; original archive, RPC, ledger and rollback fixtures preserved.
-- R70 staging-only rollback candidate, not a migration.
-- Pinned R47 fixture fc2caf47c16c064ed5622303dd66893d1bfd6c2b; R69 validated guard 8dfb595398d98800eb2ec1cf369b3de297518d48.
-- Existing test identities and isolated months only; no transaction rows written.
-- Ledger fingerprint checks existing rows only; not an end-to-end spending projection test.
-- Not authorized for production or execution until explicit approval.
-- R47: repair R46 incorrect staging identity baseline only, and name each preserved predicate.
-- Original R45 staging blob 27f470df868dbe5b7e807cee5e50606aa71aa217. All setup, activation and test statements retained.
-- R45 staging active public RPC test candidate; not a migration.
-- Requires explicit approval, one rollback only. R42 closed setup reused as fixture.
-- Staging has no N10; exact prior two-member identity restriction used only here.
-- No new account or session, no auth mutation, no real production data.
-- R41: resolve R40 SQLSTATE 0LP01 without regranting ADMIN to the administrator.
-- PostgreSQL 17 docs: https://www.postgresql.org/docs/17/role-attributes.html
-- Original bootstrap membership is snapshotted including grantor and OID.
-- Temporary self-grant is ADMIN FALSE, INHERIT FALSE, SET TRUE; revoke by grantor.
-- No activation, no persistent membership expansion, no real budget operations.
-- Pinned source blob 89f90aa7a21f192f0230803a3eb7be6d5353ae7b.
-- R39 staging-only closed RPC ownership/ACL/teardown review; not activation.
-- R32 setup source 972b74221e2333170daa049e7199770017d9c718; R39 RPC source 89ecceb8666aa8b465f0b042f524324fc07d8cc1.
-- Reuses prior tested setup/inverse solely as fixture; no new financial test rows.
-- Budget B28 R32 staging-only compatibility test. Do not execute without explicit approval.
-- Sources:
-- docs/budget-b28-r24-production-closed-install-review.sql b9d2537e4a60e06973bbfc9e2ab0345675672b01
-- docs/budget-b28-r27-production-closed-permissions-review.sql 124627750184b65c609f4f1c1725059bf684d42f
-- docs/budget-b28-r28-closed-permission-rollback-review.sql 27f79f296486b6a4e3ee0bc4179a50c211ae2796
-- Adapt only staging baseline counts/fingerprints and missing N10 dependency.
-- Existing test-member restriction required; no membership/claims changes,
-- no production N10 emulation, no real member records, no live API, no COMMIT.
-- N10 combination and production trigger equivalence remain untested.
BEGIN;
SET LOCAL statement_timeout='25s';
SET LOCAL lock_timeout='2s';
DO $r32_environment$
BEGIN
 IF current_user<>'postgres'
 OR to_regprocedure('mmh_n10_security.mfa_access_ok()') IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='m004_test_budget_owner')
 OR NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='budgets' AND policyname='m004_test_budget_owner')
 OR NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='personal_configuration' AND policyname='m004_test_config_owner')
 THEN RAISE EXCEPTION 'R32 staging-only safety boundary'; END IF;
END $r32_environment$;
-- B28 R25 closed production install CANDIDATE; do not execute without approval.
-- R23 production metadata: 2 tables, 12 policies, 5 triggers, 9 constraints.
-- Reuse pinned B27 and R18/R19 code. No staging fixture/identity allowlist.
-- docs/budget-b27-r18-actual-save-review.sql cc190f93845d37852ddc42ee8f12bbae8d86aba5
-- docs/budget-b28-r18-closed-api-review.sql c23b3d66b8329662c1d2e0e9752a73bf905cc586
-- docs/budget-b28-r19-identity-retention-review.sql fca9c04f77e08594ebc943769611a770048fe6b0
-- This phase deliberately grants NO writer access, installs no RPC, and does
-- not change any existing trigger or function. Legacy writes remain legacy.
-- PostgreSQL 17: only unavoidable creator ADMIN membership; no automatic SET/INHERIT.
SET LOCAL createrole_self_grant='';
DO $pre$
BEGIN
 IF current_user<>'postgres' OR to_regnamespace('mmh_budget_b27_private') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer')
 OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.budgets'::regclass AND attname='budget_rollup_mode' AND NOT attisdropped)
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='m004_test_budget_owner')
 THEN RAISE EXCEPTION 'R24 unexpected production baseline'; END IF;
 IF md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 THEN RAISE EXCEPTION 'R24 production guard changed'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>10
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal)<>3
 OR (SELECT count(*) FROM pg_class WHERE oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND relrowsecurity)<>2
 THEN RAISE EXCEPTION 'R24 production security metadata changed'; END IF;
END $pre$;
CREATE SCHEMA mmh_budget_b27_private;
REVOKE ALL ON SCHEMA mmh_budget_b27_private FROM PUBLIC, anon, authenticated, service_role;
-- The first gate is deliberately impossible to enable without another reviewed DDL.
ALTER TABLE public.budgets ADD COLUMN budget_rollup_mode text NOT NULL DEFAULT 'legacy';
ALTER TABLE public.budgets ADD CONSTRAINT b27_rollup_closed CHECK (budget_rollup_mode='legacy') NOT VALID;
-- NOT VALID still enforces every inserted/updated row; avoid a full validation scan
-- in the candidate. All existing rows receive the immutable literal default.
CREATE TABLE mmh_budget_b27_private.review_receipts (
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 review_id uuid NOT NULL,
 month_key date NOT NULL CHECK (extract(day FROM month_key)=1),
 currency text NOT NULL,
 prior_token uuid NOT NULL,
 config_graph jsonb NOT NULL CHECK(jsonb_typeof(config_graph)='object'),
 config_nested jsonb NOT NULL CHECK(jsonb_typeof(config_nested)='object'),
 prior_values jsonb NOT NULL CHECK(jsonb_typeof(prior_values)='object'),
 proposed_values jsonb NOT NULL CHECK(jsonb_typeof(proposed_values)='object'),
 fx_source_rate numeric, fx_target_rate numeric, fx_operation uuid,
 CHECK ((fx_source_rate IS NULL AND fx_target_rate IS NULL AND fx_operation IS NULL) OR (fx_source_rate IS NOT NULL AND fx_target_rate IS NOT NULL AND fx_operation IS NOT NULL)),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 PRIMARY KEY(owner_id,review_id),
 CHECK(expires_at>created_at AND expires_at<=created_at+interval '15 minutes'),
 CHECK(consumed_at IS NULL OR (consumed_at>=created_at AND consumed_at<=expires_at))
);
CREATE TABLE mmh_budget_b27_private.recovery_snapshots (
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 month_key date NOT NULL CHECK (extract(day FROM month_key)=1),
 operation_id uuid NOT NULL,
 snapshot_id uuid NOT NULL,
 prior_token uuid NOT NULL,
 converted_token uuid NOT NULL CHECK (converted_token<>prior_token),
 prior_values jsonb NOT NULL CHECK(jsonb_typeof(prior_values)='object'),
 config_graph jsonb NOT NULL CHECK(jsonb_typeof(config_graph)='object'),
 config_nested jsonb NOT NULL CHECK(jsonb_typeof(config_nested)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,snapshot_id),
 UNIQUE(owner_id,operation_id),
 UNIQUE(owner_id,month_key,operation_id,snapshot_id)
);
CREATE TABLE mmh_budget_b27_private.operation_receipts (
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 month_key date NOT NULL CHECK(extract(day FROM month_key)=1),
 operation_id uuid NOT NULL,
 receipt_id uuid NOT NULL,
 operation_kind text NOT NULL CHECK(operation_kind IN ('create','convert','edit','currency')),
 currency text NOT NULL,
 next_token uuid NOT NULL,
 category_revision bigint NOT NULL CHECK(category_revision BETWEEN 1 AND 9007199254740991),
 result_values jsonb NOT NULL CHECK(jsonb_typeof(result_values)='object'),
 snapshot_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,operation_id),
 UNIQUE(owner_id,receipt_id),
 FOREIGN KEY(owner_id,month_key,operation_id,snapshot_id) REFERENCES mmh_budget_b27_private.recovery_snapshots(owner_id,month_key,operation_id,snapshot_id),
 CHECK((operation_kind IN ('convert','currency'))=(snapshot_id IS NOT NULL))
);
ALTER TABLE mmh_budget_b27_private.review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_budget_b27_private.recovery_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_budget_b27_private.operation_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_budget_b27_private FROM PUBLIC, anon, authenticated, service_role;
CREATE ROLE mmh_budget_b27_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE FUNCTION mmh_budget_b27_private.session_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $owner$
 SELECT NULL::uuid
$owner$;
-- Closed-install identity stub: production adapter must be separately installed
-- after reviewing R23 session helper and grants. No auth access in this phase.
CREATE FUNCTION mmh_budget_b27_private.catalog(owner_id uuid, cfg jsonb, nested jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $catalog$
DECLARE
 g jsonb; t jsonb; q jsonb; c jsonb; r jsonb; n jsonb; a jsonb; ids jsonb;
 types jsonb:='{}'; txs jsonb:='{}'; cats jsonb:='{}'; parts jsonb:='{}';
 result jsonb:='[]'; nodes jsonb; node_map jsonb; root_id text; node_id text;
 parent_id text; ancestor text; group_id text; name_key text; names jsonb:='{}';
 k text; root_prefix text; root_off boolean; off boolean; depth int; count_nodes int:=0;
BEGIN
 g:=cfg->'txHierarchyV11';
 IF (owner_id IS NOT NULL AND jsonb_typeof(g)='object' AND g->'version'='1'::jsonb
 AND g->>'ownerId'=owner_id::text AND jsonb_typeof(g->'types')='array'
 AND jsonb_typeof(g->'transactions')='array' AND jsonb_typeof(g->'categories')='array'
 AND jsonb_typeof(nested)='object' AND nested->'version'='1'::jsonb
 AND nested->>'owner'=owner_id::text AND nested->'links'='[]'::jsonb
 AND jsonb_typeof(nested->'roots')='array' AND jsonb_typeof(nested->'revision')='number'
 AND nested->>'revision'~'^[1-9][0-9]{0,15}$'
 AND octet_length(g::text)<=5000000 AND octet_length(nested::text)<=5000000) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 IF (nested->>'revision')::numeric>9007199254740991 OR jsonb_array_length(nested->'roots')>1024
 OR jsonb_array_length(g->'types')>2200 OR jsonb_array_length(g->'transactions')>2200 OR jsonb_array_length(g->'categories')>2200 THEN RETURN NULL; END IF;
 FOR t IN SELECT x FROM jsonb_array_elements(g->'types') j(x) LOOP
  k:=t->>'id';
  IF (jsonb_typeof(t->'id')='string' AND length(k) BETWEEN 1 AND 180 AND jsonb_typeof(t->'archived')='boolean' AND jsonb_typeof(t->'ledgerType')='string') IS DISTINCT FROM true OR types ? k THEN RETURN NULL; END IF;
  types:=jsonb_set(types,ARRAY[k],t,true);
 END LOOP;
 FOR q IN SELECT x FROM jsonb_array_elements(g->'transactions') j(x) LOOP
  k:=q->>'id';
  IF (jsonb_typeof(q->'id')='string' AND length(k) BETWEEN 1 AND 180 AND jsonb_typeof(q->'archived')='boolean' AND jsonb_typeof(q->'kindId')='string' AND types ? (q->>'parentId')) IS DISTINCT FROM true OR txs ? k THEN RETURN NULL; END IF;
  txs:=jsonb_set(txs,ARRAY[k],q,true);
 END LOOP;
 FOR c IN SELECT x FROM jsonb_array_elements(g->'categories') j(x) LOOP
  k:=c->>'id';
  IF (jsonb_typeof(c->'id')='string' AND length(k) BETWEEN 1 AND 180 AND jsonb_typeof(c->'archived')='boolean' AND jsonb_typeof(c->'label')='string' AND length(c->>'label') BETWEEN 1 AND 100 AND txs ? (c->>'parentId')) IS DISTINCT FROM true OR cats ? k THEN RETURN NULL; END IF;
  cats:=jsonb_set(cats,ARRAY[k],c,true);
 END LOOP;
 FOR r IN SELECT x FROM jsonb_array_elements(nested->'roots') j(x) LOOP
  ids:=r->'ids'; c:=cats->(ids->>'category'); q:=txs->(ids->>'transaction'); t:=types->(ids->>'type');
  IF (jsonb_typeof(ids)='object' AND ids ?& ARRAY['type','transaction','category'] AND c IS NOT NULL AND q IS NOT NULL AND t IS NOT NULL
  AND c->>'parentId'=q->>'id' AND q->>'parentId'=t->>'id' AND r#>>'{tree,owner}'=owner_id::text AND jsonb_typeof(r#>'{tree,nodes}')='array') IS DISTINCT FROM true THEN RETURN NULL; END IF;
  k:=c->>'id'; IF parts ? k THEN RETURN NULL; END IF;
  parts:=jsonb_set(parts,ARRAY[k],r#>'{tree,nodes}',true);
  count_nodes:=count_nodes+jsonb_array_length(r#>'{tree,nodes}');
  IF count_nodes>2000 THEN RETURN NULL; END IF;
 END LOOP;
 FOR c IN SELECT x FROM jsonb_array_elements(g->'categories') j(x) LOOP
  q:=txs->(c->>'parentId'); t:=types->(q->>'parentId');
  IF q->>'kindId' NOT IN ('Expense|Expense','Expense|Personal') THEN CONTINUE; END IF;
  group_id:=CASE q->>'kindId' WHEN 'Expense|Expense' THEN 'Expense' ELSE 'Personal' END;
  IF (t->>'ledgerType'='Expense' AND c->>'ledgerGroup'=group_id) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  name_key:=jsonb_build_array(group_id,c->>'label')::text;
  IF names ? name_key THEN RETURN NULL; END IF;
  names:=jsonb_set(names,ARRAY[name_key],'true',true);
  -- Exact compact JSON identity, matching JSON.stringify on the APP.
  root_prefix:='['||to_jsonb(t->>'id')::text||','||to_jsonb(q->>'id')::text||','||to_jsonb(c->>'id')::text;
  root_id:=root_prefix||']';
  root_off:=(t->>'archived')::boolean OR (q->>'archived')::boolean OR (c->>'archived')::boolean;
  result:=result||jsonb_build_array(jsonb_build_object('id',root_id,'parent',NULL,'group',group_id,'name',c->>'label','archived',root_off));
  nodes:=coalesce(parts->(c->>'id'),'[]'::jsonb); node_map:='{}';
  FOR n IN SELECT x FROM jsonb_array_elements(nodes) j(x) LOOP
   k:=n->>'id';
   IF (n->>'owner'=owner_id::text AND jsonb_typeof(n->'id')='string' AND k~'^[A-Za-z0-9_-]{1,128}$'
    AND jsonb_typeof(n->'parent') IN ('null','string') AND jsonb_typeof(n->'archived')='boolean'
    AND jsonb_typeof(n->'name')='string' AND length(n->>'name') BETWEEN 1 AND 100) IS DISTINCT FROM true OR node_map ? k THEN RETURN NULL; END IF;
   node_map:=jsonb_set(node_map,ARRAY[k],n,true);
  END LOOP;
  FOR n IN SELECT x FROM jsonb_array_elements(nodes) j(x) LOOP
   k:=n->>'id'; node_id:=root_prefix||','||to_jsonb(k)::text||']';
   ancestor:=n->>'parent'; parent_id:=CASE WHEN ancestor IS NULL THEN root_id ELSE root_prefix||','||to_jsonb(ancestor)::text||']' END;
   off:=root_off OR (n->>'archived')::boolean; depth:=1;
   WHILE ancestor IS NOT NULL LOOP
    depth:=depth+1; IF depth>64 OR ancestor=k OR NOT(node_map ? ancestor) THEN RETURN NULL; END IF;
    a:=node_map->ancestor; off:=off OR (a->>'archived')::boolean; ancestor:=a->>'parent';
   END LOOP;
   result:=result||jsonb_build_array(jsonb_build_object('id',node_id,'parent',parent_id,'group',group_id,'name',n->>'name','archived',off));
  END LOOP;
  IF jsonb_array_length(result)>2200 THEN RETURN NULL; END IF;
 END LOOP;
 RETURN result;
END $catalog$;
CREATE FUNCTION mmh_budget_b27_private.check_totals(
  tree jsonb, amounts jsonb, expense jsonb, personal jsonb, monthly numeric
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $b27$
DECLARE
  r jsonb; n jsonb; a jsonb; k text; parent_key text; item_key text;
  lookup jsonb := '{}'::jsonb; totals jsonb := '{}'::jsonb;
  child_counts jsonb := '{}'::jsonb; child_sums jsonb := '{}'::jsonb;
  root_names jsonb := '{}'::jsonb;
  root_name text; grp text; root_tag text; value_minor numeric; expected_minor numeric;
  expense_total numeric := 0; guard_count integer;
BEGIN
  IF (jsonb_typeof(tree)='array' AND jsonb_array_length(tree)<=2200
      AND jsonb_typeof(amounts)='object' AND jsonb_typeof(expense)='object'
      AND jsonb_typeof(personal)='object' AND monthly>=0
      AND monthly*100=trunc(monthly*100) AND monthly*100<=9007199254740991) IS DISTINCT FROM true THEN RETURN false; END IF;
  -- The final trigger MUST construct tree from the locked, owner-verified server
  -- category graph, not from request JSON. This kernel only checks arithmetic.
  FOR r IN SELECT x FROM jsonb_array_elements(tree) j(x) LOOP
    IF (jsonb_typeof(r)='object' AND r ?& ARRAY['id','parent','group','name','archived']
      AND jsonb_typeof(r->'id')='string' AND length(r->>'id') BETWEEN 1 AND 1024
      AND jsonb_typeof(r->'archived')='boolean'
      AND jsonb_typeof(r->'name')='string' AND length(r->>'name') BETWEEN 1 AND 100
      AND r->>'group' IN ('Expense','Personal')
      AND jsonb_typeof(r->'parent') IN ('null','string')) IS DISTINCT FROM true THEN RETURN false; END IF;
    k:=r->>'id'; IF lookup ? k THEN RETURN false; END IF;
    lookup:=jsonb_set(lookup,ARRAY[k],r,true);
  END LOOP;
  FOR k,r IN SELECT key,value FROM jsonb_each(lookup) LOOP
    parent_key:=r->>'parent';
    IF parent_key IS NOT NULL THEN
      IF NOT (lookup ? parent_key) OR lookup->parent_key->>'group' IS DISTINCT FROM r->>'group' THEN RETURN false; END IF;
      IF (lookup->parent_key->>'archived')::boolean AND NOT (r->>'archived')::boolean THEN RETURN false; END IF;
      item_key:=parent_key; guard_count:=0;
      WHILE item_key IS NOT NULL LOOP
        guard_count:=guard_count+1;
        IF guard_count>64 OR item_key=k OR NOT (lookup ? item_key) THEN RETURN false; END IF;
        item_key:=lookup->item_key->>'parent';
      END LOOP;
      child_counts:=jsonb_set(child_counts,ARRAY[parent_key],to_jsonb(coalesce((child_counts->>parent_key)::numeric,0)+1),true);
    ELSE
      root_tag:=jsonb_build_array(r->>'group',r->>'name')::text;
      IF root_names ? root_tag THEN RETURN false; END IF;
      root_names:=jsonb_set(root_names,ARRAY[root_tag],to_jsonb(k),true);
    END IF;
  END LOOP;
  FOR k,a IN SELECT key,value FROM jsonb_each(amounts) LOOP
    IF NOT (lookup ? k) OR lookup->k->>'parent' IS NULL OR jsonb_typeof(a)<>'number' OR a::text !~ '^[1-9][0-9]{0,15}$' THEN RETURN false; END IF;
    IF (a::text)::numeric>9007199254740991 OR (lookup->k->>'archived')::boolean THEN RETURN false; END IF;
  END LOOP;
  FOR grp IN SELECT x FROM unnest(ARRAY['Expense','Personal']) j(x) LOOP
    FOR root_name,a IN SELECT key,value FROM jsonb_each(CASE grp WHEN 'Expense' THEN expense ELSE personal END) LOOP
      root_tag:=jsonb_build_array(grp,root_name)::text;
      IF NOT(root_names ? root_tag) OR jsonb_typeof(a)<>'number' THEN RETURN false; END IF;
      value_minor:=(a::text)::numeric*100;
      IF value_minor<=0 OR value_minor<>trunc(value_minor) OR value_minor>9007199254740991 OR (lookup->(root_names->>root_tag)->>'archived')::boolean THEN RETURN false; END IF;
      IF grp='Expense' THEN expense_total:=expense_total+value_minor; END IF;
    END LOOP;
  END LOOP;
  IF expense_total<>monthly*100 THEN RETURN false; END IF;
  FOR k,r IN SELECT key,value FROM jsonb_each(lookup) LOOP
    parent_key:=r->>'parent';
    IF parent_key IS NULL THEN
      a:=CASE r->>'group' WHEN 'Expense' THEN expense->(r->>'name') ELSE personal->(r->>'name') END;
      value_minor:=coalesce((a::text)::numeric*100,0);
    ELSE value_minor:=coalesce((amounts->>k)::numeric,0);
    END IF;
    totals:=jsonb_set(totals,ARRAY[k],to_jsonb(value_minor),true);
    IF parent_key IS NOT NULL THEN child_sums:=jsonb_set(child_sums,ARRAY[parent_key],to_jsonb(coalesce((child_sums->>parent_key)::numeric,0)+value_minor),true); END IF;
  END LOOP;
  FOR k,r IN SELECT key,value FROM jsonb_each(lookup) LOOP
    IF (r->>'archived')::boolean AND (totals->>k)::numeric<>0 THEN RETURN false; END IF;
    IF child_counts ? k THEN
      expected_minor:=coalesce((child_sums->>k)::numeric,0);
      IF expected_minor>9007199254740991 OR (totals->>k)::numeric<>expected_minor THEN RETURN false; END IF;
    END IF;
  END LOOP;
  RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $b27$;


CREATE FUNCTION mmh_budget_b27_private.check_transition(
 old_row jsonb, new_row jsonb, tree jsonb, trusted_owner uuid, trusted_revision bigint,
 operation text, reviewed_old jsonb DEFAULT NULL, reviewed_new jsonb DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $r3$
DECLARE
 v jsonb; prior jsonb; node jsonb; k text; grp text; label text;
 old_mode text; new_mode text; old_rev numeric; old_value numeric; new_value numeric;
 leaf_changed boolean := false; is_leaf boolean; archived boolean;
 old_alloc jsonb; new_alloc jsonb; old_map jsonb; new_map jsonb;
 expected_keys text[] := ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'];
BEGIN
 -- trusted_owner and tree represent verified, locked server context in this
 -- isolated contract. They MUST NOT be accepted as authorization from clients.
 IF trusted_owner IS NULL OR trusted_revision IS NULL OR trusted_revision<1 OR trusted_revision>9007199254740991
 OR jsonb_typeof(old_row) IS DISTINCT FROM 'object' OR jsonb_typeof(new_row) IS DISTINCT FROM 'object'
 OR operation IS NULL OR operation NOT IN ('convert','edit') THEN RETURN false; END IF;
 IF (old_row->>'user_id'=trusted_owner::text AND new_row->>'user_id'=trusted_owner::text
 AND new_row->>'budget_month'=old_row->>'budget_month'
 AND old_row->>'budget_month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])-01$'
 AND new_row->>'currency'=old_row->>'currency' AND old_row->>'currency' ~ '^[A-Z]{3}$'
 AND old_row ? 'budget_expected_token' AND old_row->'budget_expected_token'='null'::jsonb
 AND new_row->>'budget_expected_token'=old_row->>'budget_write_token'
 AND (old_row->>'budget_write_token')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
 AND (new_row->>'budget_write_token')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
 AND (new_row->>'budget_write_token')::uuid<>(old_row->>'budget_write_token')::uuid) IS DISTINCT FROM true THEN RETURN false; END IF;
 old_mode:=coalesce(old_row->>'budget_rollup_mode','legacy'); new_mode:=new_row->>'budget_rollup_mode';
 IF new_mode IS DISTINCT FROM 'leaf-rollup-v1' OR (operation='convert' AND old_mode<>'legacy')
 OR (operation='edit' AND old_mode<>'leaf-rollup-v1') THEN RETURN false; END IF;
 IF NOT(old_row ? 'm004_child_budget') OR jsonb_typeof(old_row->'category_budgets') IS DISTINCT FROM 'object'
 OR jsonb_typeof(old_row->'personal_category_budgets') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 prior:=old_row->'m004_child_budget'; v:=new_row->'m004_child_budget';
 IF (jsonb_typeof(v)='object' AND v ?& expected_keys AND v-expected_keys='{}'::jsonb
 AND v->'version'='1'::jsonb AND v->>'owner'=trusted_owner::text
 AND v->>'month'=left(new_row->>'budget_month',7) AND v->>'currency'=new_row->>'currency'
 AND v->>'parentToken'=new_row->>'budget_write_token' AND v->'categoryRevision'=to_jsonb(trusted_revision)
 AND jsonb_typeof(v->'revision')='number' AND v->>'revision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(v->'allocations')='object' AND octet_length(v::text)<=500000) IS DISTINCT FROM true THEN RETURN false; END IF;
 IF prior='null'::jsonb THEN
  IF operation='edit' THEN RETURN false; END IF;
  old_rev:=0; old_alloc:='{}'::jsonb;
 ELSE
  IF (jsonb_typeof(prior)='object' AND prior ?& expected_keys AND prior-expected_keys='{}'::jsonb
  AND prior->'version'='1'::jsonb AND prior->>'owner'=trusted_owner::text
  AND prior->>'month'=left(old_row->>'budget_month',7) AND prior->>'currency'=old_row->>'currency'
  AND prior->>'parentToken'=old_row->>'budget_write_token' AND prior->'categoryRevision'=to_jsonb(trusted_revision)
  AND jsonb_typeof(prior->'revision')='number' AND prior->>'revision'~'^[1-9][0-9]{0,15}$'
  AND jsonb_typeof(prior->'allocations')='object' AND octet_length(prior::text)<=500000) IS DISTINCT FROM true THEN RETURN false; END IF;
  old_rev:=(prior->>'revision')::numeric; old_alloc:=prior->'allocations';
 END IF;
 IF old_rev>=9007199254740991 OR (v->>'revision')::numeric<>old_rev+1 THEN RETURN false; END IF;
 new_alloc:=v->'allocations';
 IF jsonb_typeof(new_row->'monthly_amount') IS DISTINCT FROM 'number'
 OR mmh_budget_b27_private.check_totals(tree,new_alloc,new_row->'category_budgets',new_row->'personal_category_budgets',(new_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(new_alloc))>2000 OR (SELECT count(*) FROM jsonb_object_keys(old_alloc))>2000 THEN RETURN false; END IF;
 IF operation='edit' THEN
  IF jsonb_typeof(old_row->'monthly_amount') IS DISTINCT FROM 'number'
  OR mmh_budget_b27_private.check_totals(tree,old_alloc,old_row->'category_budgets',old_row->'personal_category_budgets',(old_row->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 ELSE
  -- Exact server-side reviewed snapshot binding. In deployment these values
  -- must come from a one-time locked server receipt, never request JSON.
  IF reviewed_old IS NULL OR reviewed_new IS NULL OR reviewed_old IS DISTINCT FROM old_row
  OR reviewed_new IS DISTINCT FROM new_row THEN RETURN false; END IF;
 END IF;
 -- Confirmed conversion may drop verified archived plans only; unknown mappings remain blocked.
 FOR k IN SELECT x FROM jsonb_object_keys(old_alloc) j(x) LOOP
  IF (SELECT count(*) FROM jsonb_array_elements(tree) j(x) WHERE x->>'id'=k AND x->>'parent' IS NOT NULL)=0
  OR (SELECT count(*) FROM jsonb_array_elements(tree) j(x) WHERE x->>'id'=k AND x->>'parent' IS NOT NULL AND (x->'archived'='false'::jsonb OR (operation='convert' AND x->'archived'='true'::jsonb)))<>1
  OR jsonb_typeof(old_alloc->k) IS DISTINCT FROM 'number' OR old_alloc->>k !~ '^[1-9][0-9]{0,15}$'
  OR (old_alloc->>k)::numeric>9007199254740991 THEN RETURN false; END IF;
 END LOOP;
 FOR grp IN SELECT x FROM unnest(ARRAY['Expense','Personal']) j(x) LOOP
  old_map:=CASE grp WHEN 'Expense' THEN old_row->'category_budgets' ELSE old_row->'personal_category_budgets' END;
  FOR label IN SELECT x FROM jsonb_object_keys(old_map) j(x) LOOP
   IF jsonb_typeof(old_map->label) IS DISTINCT FROM 'number' OR (old_map->>label)::numeric<0
   OR (old_map->>label)::numeric*100<>trunc((old_map->>label)::numeric*100)
   OR (old_map->>label)::numeric*100>9007199254740991 THEN RETURN false; END IF;
   IF (old_map->>label)::numeric>0 AND (
    (SELECT count(*) FROM jsonb_array_elements(tree) j(x) WHERE x->>'name'=label AND x->>'group'=grp AND x->>'parent' IS NULL)<>1
    OR (SELECT count(*) FROM jsonb_array_elements(tree) j(x) WHERE x->>'name'=label AND x->>'group'=grp AND x->>'parent' IS NULL AND (x->'archived'='false'::jsonb OR (operation='convert' AND x->'archived'='true'::jsonb)))<>1
   ) THEN RETURN false; END IF;
  END LOOP;
 END LOOP;
 FOR node IN SELECT x FROM jsonb_array_elements(tree) j(x) LOOP
  k:=node->>'id'; archived:=(node->>'archived')::boolean;
  is_leaf:=NOT EXISTS(SELECT 1 FROM jsonb_array_elements(tree) j(x) WHERE x->>'parent'=k);
  IF archived OR NOT is_leaf THEN CONTINUE; END IF;
  IF node->>'parent' IS NULL THEN
   grp:=node->>'group'; label:=node->>'name';
   old_map:=CASE grp WHEN 'Expense' THEN old_row->'category_budgets' ELSE old_row->'personal_category_budgets' END;
   new_map:=CASE grp WHEN 'Expense' THEN new_row->'category_budgets' ELSE new_row->'personal_category_budgets' END;
   old_value:=coalesce((old_map->>label)::numeric,0)*100; new_value:=coalesce((new_map->>label)::numeric,0)*100;
  ELSE old_value:=coalesce((old_alloc->>k)::numeric,0); new_value:=coalesce((new_alloc->>k)::numeric,0); END IF;
  IF old_value IS DISTINCT FROM new_value THEN
   IF operation='convert' THEN RETURN false; END IF;
   leaf_changed:=true;
  END IF;
 END LOOP;
 RETURN operation='convert' OR leaf_changed;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $r3$;



CREATE FUNCTION mmh_budget_b27_private.route_mode(p_op text,p_role text,p_old text,p_new text)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $route$
 SELECT CASE
 WHEN p_op='INSERT' AND p_old IS NULL AND p_new='legacy' AND p_role<>'mmh_budget_b27_writer' THEN 'legacy'
 WHEN p_op='UPDATE' AND p_old='legacy' AND p_new='legacy' AND p_role<>'mmh_budget_b27_writer' THEN 'legacy'
 WHEN p_op='INSERT' AND p_old IS NULL AND p_new='leaf-rollup-v1' AND p_role='mmh_budget_b27_writer' THEN 'rollup'
 WHEN p_op='UPDATE' AND p_old IN ('legacy','leaf-rollup-v1') AND p_new='leaf-rollup-v1' AND p_role='mmh_budget_b27_writer' THEN 'rollup'
 ELSE 'deny' END
$route$;
CREATE FUNCTION mmh_budget_b27_private.locked_catalog(p_owner uuid,p_graph jsonb,p_nested jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE current_graph jsonb; current_nested jsonb; tree jsonb;
BEGIN
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM p_owner OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN NULL; END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO current_graph,current_nested
 FROM public.personal_configuration pc WHERE pc.user_id=p_owner FOR SHARE;
 IF NOT FOUND OR current_graph IS DISTINCT FROM p_graph OR current_nested IS DISTINCT FROM p_nested THEN RETURN NULL; END IF;
 tree:=mmh_budget_b27_private.catalog(p_owner,jsonb_build_object('txHierarchyV11',current_graph),current_nested);
 IF tree IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('tree',tree,'categoryRevision',current_nested->'revision');
END $fn$;
CREATE FUNCTION mmh_budget_b27_private.commit_candidate(p_request jsonb,p_graph jsonb,p_nested jsonb,p_review uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $r12$
DECLARE
 o uuid; m date; op uuid; tok uuid; old_token uuid; kind text; cur text;
 old_budget public.budgets%ROWTYPE; saved_budget public.budgets%ROWTYPE;
 review_record mmh_budget_b27_private.review_receipts%ROWTYPE;
 old_values jsonb; proposed jsonb; patch jsonb; metadata jsonb; locked jsonb; tree jsonb;
 rev bigint; found_row boolean; snap uuid; rec uuid; personal_total numeric;
BEGIN
 -- This exact candidate cannot write, even if its CHECK were removed.
 -- Removing this literal gate, reconciling both original triggers, creating
 -- a least-privilege caller and enabling an RPC require a distinct review.
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR (p_request->>'owner') IS DISTINCT FROM o::text
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(p_request->'expected') IS DISTINCT FROM 'object'
 OR jsonb_typeof(p_request->'patch') IS DISTINCT FROM 'object'
 OR (p_request->>'month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 m:=((p_request->>'month')||'-01')::date; kind:=p_request->>'kind'; cur:=p_request->>'currency';
 op:=(p_request->>'operationId')::uuid; patch:=p_request->'patch'; metadata:=patch->'m004_child_budget';
 tok:=(patch->>'budget_write_token')::uuid;
 IF kind IS NULL OR kind NOT IN ('create','edit','convert') OR cur IS NULL OR cur NOT IN ('USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD')
 OR op IS NULL OR tok IS NULL OR op=tok OR op='00000000-0000-0000-0000-000000000000'::uuid OR tok='00000000-0000-0000-0000-000000000000'::uuid THEN RETURN jsonb_build_object('status','denied'); END IF;
 -- Existing row first, then config share lock: same order as legacy trigger.
 -- The unique PK protects competing first inserts; deadlocks are not retried.
 SELECT * INTO old_budget FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 found_row:=FOUND;
 IF (kind='create' AND found_row) OR (kind<>'create' AND NOT found_row) THEN RETURN jsonb_build_object('status','conflict'); END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
 tree:=locked->'tree'; rev:=(locked->>'categoryRevision')::bigint;
 IF (p_request#>>'{expected,owner}'=o::text AND p_request#>>'{expected,month}'=to_char(m,'YYYY-MM')
 AND p_request#>>'{expected,currency}'=cur AND p_request#>'{expected,categoryRevision}'=to_jsonb(rev)) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts r WHERE r.owner_id=o AND r.operation_id=op) THEN RETURN jsonb_build_object('status','review-required'); END IF;
 IF (patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb
 AND patch->>'budget_rollup_mode'='leaf-rollup-v1' AND jsonb_typeof(patch->'monthly_amount')='number'
 AND jsonb_typeof(metadata)='object' AND metadata ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (metadata-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND metadata->'version'='1'::jsonb AND metadata->>'owner'=o::text AND metadata->>'month'=to_char(m,'YYYY-MM')
 AND metadata->>'currency'=cur AND metadata->>'parentToken'=tok::text AND metadata->'categoryRevision'=to_jsonb(rev)
 AND jsonb_typeof(metadata->'allocations')='object' AND octet_length(metadata::text)<=500000) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(metadata->'allocations'))>2000 OR mmh_budget_b27_private.check_totals(tree,metadata->'allocations',patch->'category_budgets',patch->'personal_category_budgets',(patch->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT coalesce(sum((j.value::text)::numeric),0) INTO personal_total FROM jsonb_each(patch->'personal_category_budgets') j;
 IF (personal_total+(patch->>'monthly_amount')::numeric)*100>9007199254740991 THEN RETURN jsonb_build_object('status','denied'); END IF;
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',cur)||patch;
 IF kind='create' THEN
  IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR p_request#>'{expected,rowAbsent}' IS DISTINCT FROM 'true'::jsonb
  OR patch->'budget_expected_token' IS DISTINCT FROM 'null'::jsonb OR metadata->'revision' IS DISTINCT FROM '1'::jsonb
  OR (personal_total+(patch->>'monthly_amount')::numeric)=0 THEN RETURN jsonb_build_object('status','denied'); END IF;
 ELSE
  old_token:=old_budget.budget_write_token;
  old_values:=to_jsonb(old_budget)-ARRAY['created_at','updated_at'];
  IF old_budget.currency IS DISTINCT FROM cur OR p_request#>>'{expected,token}' IS DISTINCT FROM old_token::text
  OR p_request#>'{expected,revision}' IS DISTINCT FROM coalesce(nullif(old_values#>'{m004_child_budget,revision}','null'::jsonb),'0'::jsonb)
  THEN RETURN jsonb_build_object('status','conflict'); END IF;
  IF kind='convert' THEN
   IF p_review IS NULL OR p_request#>'{reviewConfirmation,confirm}' IS DISTINCT FROM 'true'::jsonb THEN RETURN jsonb_build_object('status','review-required'); END IF;
   SELECT * INTO review_record FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o AND r.review_id=p_review FOR UPDATE;
   IF NOT FOUND OR review_record.consumed_at IS NOT NULL OR review_record.expires_at<=clock_timestamp()
   OR review_record.month_key IS DISTINCT FROM m OR review_record.currency IS DISTINCT FROM cur OR review_record.prior_token IS DISTINCT FROM old_token
   OR review_record.config_graph IS DISTINCT FROM p_graph OR review_record.config_nested IS DISTINCT FROM p_nested THEN RETURN jsonb_build_object('status','review-required'); END IF;
   IF mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'convert',review_record.prior_values,review_record.proposed_values) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
   snap:=gen_random_uuid();
   INSERT INTO mmh_budget_b27_private.recovery_snapshots(owner_id,month_key,operation_id,snapshot_id,prior_token,converted_token,prior_values,config_graph,config_nested)
   VALUES(o,m,op,snap,old_token,tok,to_jsonb(old_budget),p_graph,p_nested);
   UPDATE mmh_budget_b27_private.review_receipts r SET consumed_at=clock_timestamp() WHERE r.owner_id=o AND r.review_id=p_review;
  ELSE
   IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'edit') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
  END IF;
 END IF;
 -- The existing trigger suite still rejects the new path. Never bypass it.
 IF kind='create' THEN
  INSERT INTO public.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode)
  VALUES(o,m,cur,(patch->>'monthly_amount')::numeric,patch->'category_budgets',patch->'personal_category_budgets',tok,NULL,metadata,'leaf-rollup-v1') RETURNING * INTO saved_budget;
 ELSE
  UPDATE public.budgets b SET monthly_amount=(patch->>'monthly_amount')::numeric,category_budgets=patch->'category_budgets',
   personal_category_budgets=patch->'personal_category_budgets',budget_write_token=tok,budget_expected_token=old_token,
   m004_child_budget=metadata,budget_rollup_mode='leaf-rollup-v1'
   WHERE b.user_id=o AND b.budget_month=m AND b.budget_write_token=old_token RETURNING * INTO saved_budget;
  IF NOT FOUND THEN RAISE EXCEPTION 'B27 write conflict' USING ERRCODE='40001'; END IF;
 END IF;
 IF (to_jsonb(saved_budget)-ARRAY['created_at','updated_at']) IS DISTINCT FROM jsonb_set(proposed,'{budget_expected_token}','null'::jsonb)
 OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 unconfirmed result' USING ERRCODE='23514'; END IF;
 rec:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.operation_receipts(owner_id,month_key,operation_id,receipt_id,operation_kind,currency,next_token,category_revision,result_values,snapshot_id)
 VALUES(o,m,op,rec,kind,cur,tok,rev,to_jsonb(saved_budget),snap);
 RETURN jsonb_build_object('status','committed','receiptId',rec,'operationId',op,'snapshotId',snap);
EXCEPTION WHEN unique_violation OR serialization_failure OR deadlock_detected THEN RETURN jsonb_build_object('status','conflict');
END $r12$;
CREATE FUNCTION mmh_budget_b27_private.read_candidate_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $read$
DECLARE o uuid; r mmh_budget_b27_private.operation_receipts%ROWTYPE; current_row public.budgets%ROWTYPE;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN NULL; END IF;
 SELECT * INTO r FROM mmh_budget_b27_private.operation_receipts x WHERE x.owner_id=o AND x.operation_id=p_operation;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO current_row FROM public.budgets b WHERE b.user_id=o AND b.budget_month=r.month_key;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('receipt',jsonb_build_object('status','committed','operationId',r.operation_id,'receiptId',r.receipt_id,'owner',o,
 'month',to_char(r.month_key,'YYYY-MM'),'currency',r.currency,'kind',r.operation_kind,'nextToken',r.next_token,'categoryRevision',r.category_revision,
 'snapshotId',r.snapshot_id,'snapshotCaptured',r.snapshot_id IS NOT NULL),'row',to_jsonb(current_row),'currentMatches',to_jsonb(current_row)=r.result_values);
END $read$;
CREATE FUNCTION mmh_budget_b27_private.check_currency_transition(
 old_row jsonb,new_row jsonb,tree jsonb,owner_id uuid,category_rev bigint,
 source_rate numeric,target_rate numeric,reviewed_old jsonb,reviewed_new jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $r74$
DECLARE
 a jsonb; b jsonb; n jsonb; k text; grp text; label text; old_amt numeric; new_amt numeric; converted numeric;
 source_code text; target_code text; old_meta jsonb; new_meta jsonb; old_map jsonb; new_map jsonb;
 codes text[]:=ARRAY['USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD'];
 keys text[]:=ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'];
BEGIN
 IF owner_id IS NULL OR category_rev IS NULL OR category_rev NOT BETWEEN 1 AND 9007199254740991
 OR jsonb_typeof(old_row) IS DISTINCT FROM 'object' OR jsonb_typeof(new_row) IS DISTINCT FROM 'object'
 OR reviewed_old IS DISTINCT FROM old_row OR reviewed_new IS DISTINCT FROM new_row
 OR source_rate IS NULL OR target_rate IS NULL OR source_rate::text IN ('NaN','Infinity','-Infinity') OR target_rate::text IN ('NaN','Infinity','-Infinity')
 OR source_rate<=0 OR target_rate<=0 OR source_rate>1000000000000 OR target_rate>1000000000000
 OR scale(source_rate)>18 OR scale(target_rate)>18 THEN RETURN false; END IF;
 source_code:=old_row->>'currency';target_code:=new_row->>'currency';
 IF (source_code=ANY(codes) AND target_code=ANY(codes) AND source_code<>target_code
 AND old_row->>'user_id'=owner_id::text AND new_row->>'user_id'=owner_id::text
 AND old_row->>'budget_month'~'^[0-9]{4}-(0[1-9]|1[0-2])-01$' AND new_row->>'budget_month'=old_row->>'budget_month'
 AND old_row->>'budget_rollup_mode'='leaf-rollup-v1' AND new_row->>'budget_rollup_mode'='leaf-rollup-v1'
 AND old_row->'budget_expected_token'='null'::jsonb AND new_row->>'budget_expected_token'=old_row->>'budget_write_token'
 AND (old_row->>'budget_write_token')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
 AND (new_row->>'budget_write_token')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
 AND (new_row->>'budget_write_token')::uuid<>(old_row->>'budget_write_token')::uuid) IS DISTINCT FROM true THEN RETURN false; END IF;
 old_meta:=old_row->'m004_child_budget';new_meta:=new_row->'m004_child_budget';
 FOR a IN SELECT x FROM jsonb_array_elements(jsonb_build_array(old_row,new_row)) j(x) LOOP
  b:=a->'m004_child_budget';
  IF (jsonb_typeof(b)='object' AND b ?& keys AND b-keys='{}'::jsonb AND b->'version'='1'::jsonb
   AND b->>'owner'=owner_id::text AND b->>'month'=left(a->>'budget_month',7) AND b->>'currency'=a->>'currency'
   AND b->>'parentToken'=a->>'budget_write_token' AND b->'categoryRevision'=to_jsonb(category_rev)
   AND jsonb_typeof(b->'revision')='number' AND b->>'revision'~'^[1-9][0-9]{0,15}$'
   AND (b->>'revision')::numeric<=9007199254740991 AND jsonb_typeof(b->'allocations')='object'
   AND octet_length(b::text)<=500000 AND jsonb_typeof(a->'monthly_amount')='number') IS DISTINCT FROM true THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(b->'allocations'))>2000 OR mmh_budget_b27_private.check_totals(tree,b->'allocations',a->'category_budgets',a->'personal_category_budgets',(a->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
  IF (SELECT coalesce(sum((value::text)::numeric),0) FROM jsonb_each(a->'personal_category_budgets'))*100+(a->>'monthly_amount')::numeric*100>9007199254740991 THEN RETURN false; END IF;
 END LOOP;
 IF (new_meta->>'revision')::numeric<>(old_meta->>'revision')::numeric+1 THEN RETURN false; END IF;
 FOR n IN SELECT x FROM jsonb_array_elements(tree) j(x) LOOP
  k:=n->>'id';IF n->'archived'='true'::jsonb OR EXISTS(SELECT 1 FROM jsonb_array_elements(tree) j(x) WHERE x->>'parent'=k) THEN CONTINUE; END IF;
  IF n->>'parent' IS NULL THEN
   grp:=n->>'group';label:=n->>'name';
   old_map:=CASE grp WHEN 'Expense' THEN old_row->'category_budgets' ELSE old_row->'personal_category_budgets' END;
   new_map:=CASE grp WHEN 'Expense' THEN new_row->'category_budgets' ELSE new_row->'personal_category_budgets' END;
   old_amt:=coalesce((old_map->>label)::numeric,0)*100;new_amt:=coalesce((new_map->>label)::numeric,0)*100;
  ELSE old_amt:=coalesce((old_meta#>>ARRAY['allocations',k])::numeric,0);new_amt:=coalesce((new_meta#>>ARRAY['allocations',k])::numeric,0); END IF;
  -- Exact non-negative half-up rounding by integer quotient, avoiding division precision at the half-cent boundary.
  converted:=div(2*old_amt*target_rate+source_rate,2*source_rate);
  IF converted>9007199254740991 OR (old_amt>0 AND converted=0) OR converted IS DISTINCT FROM new_amt THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $r74$;
CREATE FUNCTION mmh_budget_b27_private.validate_write(p_old jsonb,p_new jsonb,p_kind text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $validate$
DECLARE
 o uuid; meta jsonb; cfg jsonb; nested jsonb; graph jsonb; tree jsonb; rev bigint;
 old_clean jsonb; new_clean jsonb; total numeric; v_month_key date; next_token uuid;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN false; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR p_new->>'user_id' IS DISTINCT FROM o::text OR p_new->>'budget_rollup_mode' IS DISTINCT FROM 'leaf-rollup-v1'
 OR p_kind IS NULL OR p_kind NOT IN ('create','edit','convert') THEN RETURN false; END IF;
 meta:=p_new->'m004_child_budget'; next_token:=(p_new->>'budget_write_token')::uuid; v_month_key:=(p_new->>'budget_month')::date;
 IF (p_new->>'budget_month'~'^[0-9]{4}-(0[1-9]|1[0-2])-01$' AND p_new->>'currency'~'^[A-Z]{3}$'
 AND next_token IS NOT NULL AND next_token<>'00000000-0000-0000-0000-000000000000'::uuid
 AND jsonb_typeof(meta)='object' AND meta ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (meta-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND meta->'version'='1'::jsonb AND meta->>'owner'=o::text AND meta->>'month'=to_char(v_month_key,'YYYY-MM')
 AND meta->>'currency'=p_new->>'currency' AND meta->>'parentToken'=next_token::text
 AND jsonb_typeof(meta->'revision')='number' AND meta->>'revision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(meta->'categoryRevision')='number' AND meta->>'categoryRevision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(meta->'allocations')='object' AND octet_length(meta::text)<=500000
 AND jsonb_typeof(p_new->'monthly_amount')='number') IS DISTINCT FROM true THEN RETURN false; END IF;
 IF (meta->>'revision')::numeric>9007199254740991 OR (meta->>'categoryRevision')::numeric>9007199254740991 OR (SELECT count(*) FROM jsonb_object_keys(meta->'allocations'))>2000 THEN RETURN false; END IF;
 SELECT pc.config,pc.subcategories_m004 INTO cfg,nested FROM public.personal_configuration pc WHERE pc.user_id=o FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 graph:=cfg->'txHierarchyV11';
 tree:=mmh_budget_b27_private.catalog(o,cfg,nested);
 IF tree IS NULL OR meta->'categoryRevision' IS DISTINCT FROM nested->'revision' THEN RETURN false; END IF;
 rev:=(nested->>'revision')::bigint;
 IF mmh_budget_b27_private.check_totals(tree,meta->'allocations',p_new->'category_budgets',p_new->'personal_category_budgets',(p_new->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN false; END IF;
 SELECT coalesce(sum((j.value::text)::numeric),0)+(p_new->>'monthly_amount')::numeric INTO total FROM jsonb_each(p_new->'personal_category_budgets') j;
 IF total*100>9007199254740991 THEN RETURN false; END IF;
 IF p_kind='create' THEN
  RETURN (p_old IS NULL AND p_new->'budget_expected_token'='null'::jsonb AND meta->'revision'='1'::jsonb AND total>0) IS TRUE;
 END IF;
 old_clean:=p_old-ARRAY['created_at','updated_at']; new_clean:=p_new-ARRAY['created_at','updated_at'];
 IF p_kind='edit' AND old_clean->>'currency' IS DISTINCT FROM new_clean->>'currency' THEN
  RETURN EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots s
   JOIN mmh_budget_b27_private.review_receipts r ON r.owner_id=s.owner_id AND r.month_key=s.month_key AND r.prior_token=s.prior_token AND r.fx_operation=s.operation_id
   WHERE s.owner_id=o AND s.month_key=v_month_key AND s.converted_token=next_token AND s.prior_token::text=p_old->>'budget_write_token'
   AND s.prior_values=p_old AND s.config_graph=graph AND s.config_nested=nested
   AND r.prior_values=old_clean AND r.proposed_values=new_clean AND r.config_graph=graph AND r.config_nested=nested
   AND r.currency=p_old->>'currency' AND r.consumed_at IS NOT NULL AND r.consumed_at<=r.expires_at AND r.consumed_at>=s.created_at AND s.created_at=transaction_timestamp()
   AND NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts rec WHERE rec.owner_id=s.owner_id AND rec.operation_id=s.operation_id)
   AND mmh_budget_b27_private.check_currency_transition(old_clean,new_clean,tree,o,rev,r.fx_source_rate,r.fx_target_rate,r.prior_values,r.proposed_values) IS TRUE);
 END IF;
 IF p_kind='edit' THEN
  RETURN mmh_budget_b27_private.check_transition(old_clean,new_clean,tree,o,rev,'edit') IS TRUE;
 END IF;
 -- A conversion must have both the exact server-captured snapshot and a
 -- consumed matching review, created in the same atomic RPC transaction.
 -- No client-provided flag, role membership or GUC constitutes a permit.
 IF NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots s
 JOIN mmh_budget_b27_private.review_receipts r ON r.owner_id=s.owner_id AND r.month_key=s.month_key AND r.prior_token=s.prior_token
 WHERE s.owner_id=o AND s.month_key=v_month_key AND s.converted_token=next_token
 AND s.prior_token::text=p_old->>'budget_write_token' AND s.prior_values=p_old
 AND s.config_graph=graph AND s.config_nested=nested
 AND r.prior_values=old_clean AND r.proposed_values=new_clean
 AND r.config_graph=graph AND r.config_nested=nested
 AND r.currency=p_new->>'currency' AND r.consumed_at IS NOT NULL
 AND r.consumed_at<=r.expires_at AND r.consumed_at>=s.created_at
 AND s.created_at=transaction_timestamp()
 AND NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts rec WHERE rec.owner_id=s.owner_id AND rec.operation_id=s.operation_id)
 ) THEN RETURN false; END IF;
 RETURN mmh_budget_b27_private.check_transition(old_clean,new_clean,tree,o,rev,'convert',old_clean,new_clean) IS TRUE;
END $validate$;

CREATE FUNCTION mmh_budget_b27_private.prepare_review_candidate(p_request jsonb,p_graph jsonb,p_nested jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $review$
DECLARE o uuid; m date; prior public.budgets%ROWTYPE; locked jsonb; old_values jsonb; proposed jsonb; patch jsonb; rid uuid; rev bigint;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR (p_request->>'owner') IS DISTINCT FROM o::text OR p_request->>'kind' IS DISTINCT FROM 'convert'
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb OR (p_request->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN NULL; END IF;
 m:=((p_request->>'month')||'-01')::date;
 SELECT * INTO prior FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 IF NOT FOUND OR prior.budget_rollup_mode<>'legacy' OR prior.currency IS DISTINCT FROM p_request->>'currency'
 OR prior.budget_write_token::text IS DISTINCT FROM p_request#>>'{expected,token}' THEN RETURN NULL; END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN NULL; END IF;
 rev:=(locked->>'categoryRevision')::bigint;
 IF p_request#>'{expected,categoryRevision}' IS DISTINCT FROM to_jsonb(rev) THEN RETURN NULL; END IF;
 patch:=p_request->'patch';
 IF (jsonb_typeof(patch)='object' AND patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 old_values:=to_jsonb(prior)-ARRAY['created_at','updated_at'];
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',prior.currency)||patch;
 IF mmh_budget_b27_private.check_transition(old_values,proposed,locked->'tree',o,rev,'convert',old_values,proposed) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 -- Bound storage use; no silent deletion of prior reviews. Future cleanup is separate.
 IF (SELECT count(*) FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o)>=100 THEN RETURN jsonb_build_object('status','review-capacity'); END IF;
 rid:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.review_receipts(owner_id,review_id,month_key,currency,prior_token,config_graph,config_nested,prior_values,proposed_values,expires_at)
 VALUES(o,rid,m,prior.currency,prior.budget_write_token,p_graph,p_nested,old_values,proposed,transaction_timestamp()+interval '15 minutes');
 RETURN jsonb_build_object('status','review-ready','reviewId',rid,'before',old_values,'after',proposed,'expiresAt',transaction_timestamp()+interval '15 minutes');
END $review$;
CREATE FUNCTION mmh_budget_b27_private.b28_prepare_review(p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid; g jsonb; n jsonb;
BEGIN
 -- Deliberate literal gate. Enabling requires a separate reviewed change.
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'kind' IS DISTINCT FROM 'convert'
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 -- No lock here: the existing core takes the budget row lock first and
 -- then locks/checks the configuration. A changed graph fails closed.
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.prepare_review_candidate(p_request,g,n);
END $fn$;
CREATE FUNCTION mmh_budget_b27_private.b28_commit_once(p_request jsonb,p_review uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid; g jsonb; n jsonb; k text;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 k:=p_request->>'kind';
 IF k IS NULL OR k NOT IN ('create','edit','convert')
 OR (k='convert') IS DISTINCT FROM (p_review IS NOT NULL)
 OR (k<>'convert' AND p_request ? 'reviewConfirmation')
 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.commit_candidate(p_request,g,n,p_review);
END $fn$;
CREATE FUNCTION mmh_budget_b27_private.b28_read_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000'::uuid
 THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.read_candidate_receipt(p_operation);
END $fn$;
CREATE FUNCTION mmh_budget_b27_private.b28_prune_unused_reviews(p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid; cutoff timestamptz; removed integer;
BEGIN
 -- Default closed; no cleanup privilege or public route is granted by R19.
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_limit IS NULL OR p_limit<1 OR p_limit>20 THEN RETURN NULL; END IF;
 cutoff:=clock_timestamp();
 -- Scope to current owner, already expired, unused reviews only.
 -- Lock candidates and recheck eligibility at delete; no blocking on active review.
 WITH eligible AS (
  SELECT r.owner_id,r.review_id FROM mmh_budget_b27_private.review_receipts r
  WHERE r.owner_id=o AND r.consumed_at IS NULL AND r.expires_at<=cutoff
  ORDER BY r.expires_at,r.review_id LIMIT p_limit FOR UPDATE SKIP LOCKED
 )
 DELETE FROM mmh_budget_b27_private.review_receipts r USING eligible e
 WHERE r.owner_id=e.owner_id AND r.review_id=e.review_id AND r.owner_id=o
 AND r.consumed_at IS NULL AND r.expires_at<=cutoff;
 GET DIAGNOSTICS removed=ROW_COUNT;
 RETURN jsonb_build_object('status','pruned','removed',removed);
END $fn$;
REVOKE ALL ON SCHEMA mmh_budget_b27_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_budget_b27_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_budget_b27_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
DO $verify$
DECLARE s oid:=to_regnamespace('mmh_budget_b27_private'); r text;
BEGIN
 IF (SELECT count(*) FROM pg_class WHERE relnamespace=s AND relkind='r' AND relrowsecurity)<>3
 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=s)<>15
 OR (SELECT count(*) FROM pg_proc WHERE pronamespace=s AND NOT prosecdef)<>15
 OR (SELECT array_agg(proname::text ORDER BY proname::text COLLATE "C") FROM pg_proc WHERE pronamespace=s) IS DISTINCT FROM ARRAY['b28_commit_once','b28_prepare_review','b28_prune_unused_reviews','b28_read_receipt','catalog','check_currency_transition','check_totals','check_transition','commit_candidate','locked_catalog','prepare_review_candidate','read_candidate_receipt','route_mode','session_owner','validate_write']
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.check_currency_transition(jsonb,jsonb,jsonb,uuid,bigint,numeric,numeric,jsonb,jsonb)')
  AND p.prorettype='boolean'::regtype AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'])
 OR EXISTS(SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=s)
 THEN RAISE EXCEPTION 'R24 private objects mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper)
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles wr ON wr.oid IN (m.roleid,m.member)
 WHERE wr.rolname='mmh_budget_b27_writer'
 AND NOT (m.roleid=wr.oid AND m.member='postgres'::regrole AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
 OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid='mmh_budget_b27_writer'::regrole AND m.member='postgres'::regrole AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)<>1
 THEN RAISE EXCEPTION 'R24 role boundary'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','mmh_budget_b27_writer'] LOOP
  IF has_schema_privilege(r,s,'USAGE') OR has_schema_privilege(r,s,'CREATE')
  OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=s AND has_function_privilege(r,oid,'EXECUTE'))
  OR EXISTS(SELECT 1 FROM pg_class WHERE relnamespace=s AND relkind='r' AND (has_table_privilege(r,oid,'SELECT') OR has_table_privilege(r,oid,'INSERT') OR has_table_privilege(r,oid,'UPDATE') OR has_table_privilege(r,oid,'DELETE')))
  THEN RAISE EXCEPTION 'R24 unexpected access %',r; END IF;
 END LOOP;
 IF mmh_budget_b27_private.session_owner() IS NOT NULL
 OR mmh_budget_b27_private.commit_candidate(NULL,NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.prepare_review_candidate(NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.read_candidate_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prune_unused_reviews(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 THEN RAISE EXCEPTION 'R24 closed gate failure'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>10
 OR md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 THEN RAISE EXCEPTION 'R24 legacy security changed'; END IF;
END $verify$;
-- Candidate is intentionally rollback-only until explicit closed-install approval.
-- Replace final ROLLBACK with COMMIT only in a separately approved install.

CREATE TEMP TABLE r32_closed_baseline ON COMMIT DROP AS SELECT jsonb_build_object(
 'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname),'[]'::jsonb) FROM pg_policies p WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration')),
 'triggers',(SELECT coalesce(jsonb_agg(jsonb_build_array(tgname,pg_get_triggerdef(oid),tgenabled) ORDER BY tgrelid,tgname),'[]'::jsonb) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal),
 'functions',jsonb_build_array(md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)),md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)),md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)),md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure))),
 'table_acl',(SELECT coalesce(jsonb_agg(jsonb_build_array(relname,relacl,relrowsecurity,relforcerowsecurity) ORDER BY relname),'[]'::jsonb) FROM pg_class WHERE oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass)),
 'column_acl',(SELECT coalesce(jsonb_agg(jsonb_build_array(attrelid,attname,attacl) ORDER BY attrelid,attnum),'[]'::jsonb) FROM pg_attribute WHERE attrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND attnum>0 AND NOT attisdropped),
 'constraints',(SELECT coalesce(jsonb_agg(jsonb_build_array(conname,pg_get_constraintdef(oid),convalidated) ORDER BY conrelid,conname),'[]'::jsonb) FROM pg_constraint WHERE conrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass)),
 'private_functions',(SELECT coalesce(jsonb_agg(jsonb_build_array(proname,pg_get_function_identity_arguments(p.oid),md5(pg_get_functiondef(p.oid)),p.proacl) ORDER BY proname,pg_get_function_identity_arguments(p.oid)),'[]'::jsonb) FROM pg_proc p WHERE pronamespace=to_regnamespace('mmh_budget_b27_private')),
 'private_tables',(SELECT coalesce(jsonb_agg(jsonb_build_array(relname,relacl,relrowsecurity) ORDER BY relname),'[]'::jsonb) FROM pg_class WHERE relnamespace=to_regnamespace('mmh_budget_b27_private') AND relkind='r'),
 'security_acl',(SELECT jsonb_build_array(n.nspacl,p.proacl) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.oid='mmh_m004_r3_security.session_access_ok()'::regprocedure),
 'membership',(SELECT coalesce(jsonb_agg(jsonb_build_array(m.roleid,m.member,m.grantor,m.admin_option,m.inherit_option,m.set_option) ORDER BY m.roleid,m.member,m.grantor),'[]'::jsonb) FROM pg_auth_members m WHERE m.roleid='mmh_budget_b27_writer'::regrole OR m.member='mmh_budget_b27_writer'::regrole)
) AS state;
-- B28 R30 production-compatible CLOSED permission/trigger preparation.
-- Review candidate, not a migration. Do NOT execute without separate approval.
-- R26 installed 14 functions, 3 tables, 1 restricted role, legacy-only constraint.
-- Source B27 R18 blob cc190f93845d37852ddc42ee8f12bbae8d86aba5; R26 install commit ead88517b93829691acdd23ac9e780ee0c1f6d52.
-- R23 found the production child/config guard differs from staging. Preserve the
-- actual production trigger body; prepend only the previously tested dispatch.
-- No app RPC, no role SET/INHERIT grants, no removal of literal closed gates,
-- no change to legacy-only CHECK or existing auth/RLS policies.
-- R29 verified N10 function fingerprint, ownership, ACL and existing policies.
-- R30 adds exact N10 boundary guards before and after the existing delta.
DO $pre$
BEGIN
 IF current_user<>'postgres' OR to_regnamespace('mmh_budget_b27_private') IS NULL
 OR to_regprocedure('mmh_n10_security.mfa_access_ok()') IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper)
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles wr ON wr.oid IN (m.roleid,m.member)
 WHERE wr.rolname='mmh_budget_b27_writer' AND NOT(m.roleid=wr.oid AND m.member='postgres'::regrole AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 THEN RAISE EXCEPTION 'R27 closed baseline required'; END IF;
 IF md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 THEN RAISE EXCEPTION 'R27 production guards changed'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>10
 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal)<>3
 THEN RAISE EXCEPTION 'R27 original security metadata changed'; END IF;
END $pre$;
-- R32: production N10 fingerprint check excluded; no N10 in staging.

-- Intentional additional hard gate: do not return any owner in this phase.
-- Later activation requires independent approval and actual session/MFA tests.
CREATE OR REPLACE FUNCTION mmh_budget_b27_private.session_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $owner$
 SELECT CASE WHEN false
 AND mmh_m004_r3_security.session_access_ok() IS TRUE
 -- Production-only N10 call omitted; literal false gate remains.
 THEN auth.uid() ELSE NULL::uuid END
$owner$;
REVOKE ALL ON FUNCTION mmh_budget_b27_private.session_owner() FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT USAGE ON SCHEMA mmh_budget_b27_private TO mmh_budget_b27_writer;
GRANT USAGE ON SCHEMA mmh_m004_r3_security TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_m004_r3_security.session_access_ok() TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.session_owner() TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.catalog(uuid,jsonb,jsonb),mmh_budget_b27_private.locked_catalog(uuid,jsonb,jsonb),mmh_budget_b27_private.check_totals(jsonb,jsonb,jsonb,jsonb,numeric),mmh_budget_b27_private.check_transition(jsonb,jsonb,jsonb,uuid,bigint,text,jsonb,jsonb),mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid),mmh_budget_b27_private.read_candidate_receipt(uuid),mmh_budget_b27_private.validate_write(jsonb,jsonb,text) TO mmh_budget_b27_writer;
GRANT SELECT ON public.budgets TO mmh_budget_b27_writer;
GRANT INSERT(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode) ON public.budgets TO mmh_budget_b27_writer;
GRANT UPDATE(currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode) ON public.budgets TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.check_currency_transition(jsonb,jsonb,jsonb,uuid,bigint,numeric,numeric,jsonb,jsonb) TO mmh_budget_b27_writer;
GRANT SELECT(user_id,config,subcategories_m004) ON public.personal_configuration TO mmh_budget_b27_writer;
-- Row locking needs an UPDATE privilege; a false WITH CHECK forbids any actual
-- config modification. Validate this separately under simulated identities.
GRANT UPDATE(updated_at) ON public.personal_configuration TO mmh_budget_b27_writer;
GRANT SELECT,INSERT ON mmh_budget_b27_private.review_receipts,mmh_budget_b27_private.recovery_snapshots,mmh_budget_b27_private.operation_receipts TO mmh_budget_b27_writer;
GRANT UPDATE(consumed_at) ON mmh_budget_b27_private.review_receipts TO mmh_budget_b27_writer;
-- Explicit per-role policies. No authenticated/anon policy changed.
CREATE POLICY b27_writer_budget_read ON public.budgets FOR SELECT TO mmh_budget_b27_writer USING(user_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_budget_insert ON public.budgets FOR INSERT TO mmh_budget_b27_writer WITH CHECK(user_id=(SELECT mmh_budget_b27_private.session_owner()) AND budget_rollup_mode='leaf-rollup-v1');
CREATE POLICY b27_writer_budget_update ON public.budgets FOR UPDATE TO mmh_budget_b27_writer USING(user_id=(SELECT mmh_budget_b27_private.session_owner())) WITH CHECK(user_id=(SELECT mmh_budget_b27_private.session_owner()) AND budget_rollup_mode='leaf-rollup-v1');
CREATE POLICY b27_writer_config_read ON public.personal_configuration FOR SELECT TO mmh_budget_b27_writer USING(user_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_config_lock ON public.personal_configuration FOR UPDATE TO mmh_budget_b27_writer USING(user_id=(SELECT mmh_budget_b27_private.session_owner())) WITH CHECK(false);
CREATE POLICY b27_writer_review_read ON mmh_budget_b27_private.review_receipts FOR SELECT TO mmh_budget_b27_writer USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_review_insert ON mmh_budget_b27_private.review_receipts FOR INSERT TO mmh_budget_b27_writer WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND consumed_at IS NULL);
CREATE POLICY b27_writer_review_consume ON mmh_budget_b27_private.review_receipts FOR UPDATE TO mmh_budget_b27_writer USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND consumed_at IS NULL) WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND consumed_at IS NOT NULL);
CREATE POLICY b27_writer_snapshot_read ON mmh_budget_b27_private.recovery_snapshots FOR SELECT TO mmh_budget_b27_writer USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_snapshot_insert ON mmh_budget_b27_private.recovery_snapshots FOR INSERT TO mmh_budget_b27_writer WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_receipt_read ON mmh_budget_b27_private.operation_receipts FOR SELECT TO mmh_budget_b27_writer USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b27_writer_receipt_insert ON mmh_budget_b27_private.operation_receipts FOR INSERT TO mmh_budget_b27_writer WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb),
 mmh_budget_b27_private.b28_prepare_review(jsonb),
 mmh_budget_b27_private.b28_commit_once(jsonb,uuid),
 mmh_budget_b27_private.b28_read_receipt(uuid) TO mmh_budget_b27_writer;
-- Pruning remains closed and ungranted. No DELETE grant added.
-- The existing two production restrictive MFA policies are untouched.

DO $dispatch$
DECLARE
 original text:=pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure);
 patched text;
 marker text:=E'\nBEGIN\n IF TG_OP=''DELETE'' THEN';
 addition text:=$addition$
 -- B27 dispatch: never trust a client-supplied mode as authorization.
 -- The original legacy body below remains byte-for-byte intact.
 IF TG_OP='INSERT' THEN
  IF ( (NEW.budget_rollup_mode='legacy' AND current_user<>'mmh_budget_b27_writer') OR (NEW.budget_rollup_mode='leaf-rollup-v1' AND current_user='mmh_budget_b27_writer') ) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'B27 unauthorized budget mode' USING ERRCODE='42501';
  END IF;
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF mmh_budget_b27_private.validate_write(NULL,to_jsonb(NEW),'create') IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 rollup insert invalid' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_OP='UPDATE' THEN
  IF ( (OLD.budget_rollup_mode='legacy' AND NEW.budget_rollup_mode='legacy' AND current_user<>'mmh_budget_b27_writer') OR (OLD.budget_rollup_mode IN ('legacy','leaf-rollup-v1') AND NEW.budget_rollup_mode='leaf-rollup-v1' AND current_user='mmh_budget_b27_writer') ) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'B27 protected mode transition' USING ERRCODE='42501';
  END IF;
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF mmh_budget_b27_private.validate_write(to_jsonb(OLD),to_jsonb(NEW),CASE OLD.budget_rollup_mode WHEN 'legacy' THEN 'convert' ELSE 'edit' END) IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 rollup update invalid' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_OP='DELETE' AND OLD.budget_rollup_mode='leaf-rollup-v1' THEN
  -- Keep the existing trusted account deletion condition; ordinary delete is forbidden.
  IF current_user='postgres' AND pg_trigger_depth()>1 THEN
   IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'B27 protected budget delete' USING ERRCODE='23514';
 END IF;
$addition$;
BEGIN
 IF (length(original)-length(replace(original,marker,'')))/length(marker)<>1
 THEN RAISE EXCEPTION 'R27 exact production insertion point missing'; END IF;
 patched:=replace(original,marker,E'\nBEGIN\n'||addition||E'\n IF TG_OP=''DELETE'' THEN');
 -- Exact reversibility of the prefix. No legacy-body substitution.
 IF replace(patched,E'\nBEGIN\n'||addition||E'\n IF TG_OP=''DELETE'' THEN',marker) IS DISTINCT FROM original
 THEN RAISE EXCEPTION 'R27 legacy body mismatch'; END IF;
 EXECUTE patched;
 IF pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure) IS DISTINCT FROM patched
 THEN RAISE EXCEPTION 'R27 installed trigger definition mismatch'; END IF;
END $dispatch$;

DO $verify$
DECLARE r text;
BEGIN
 IF mmh_budget_b27_private.session_owner() IS NOT NULL
 OR mmh_budget_b27_private.commit_candidate(NULL,NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.prepare_review_candidate(NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.read_candidate_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_prune_unused_reviews(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 THEN RAISE EXCEPTION 'R27 gate opened unexpectedly'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>15
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 OR has_table_privilege('mmh_budget_b27_writer','public.budgets','DELETE')
 OR has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.review_receipts','DELETE')
 OR has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.operation_receipts','DELETE')
 OR has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.recovery_snapshots','DELETE')
 OR has_column_privilege('mmh_budget_b27_writer','public.personal_configuration','config','UPDATE')
 OR has_column_privilege('mmh_budget_b27_writer','public.personal_configuration','subcategories_m004','UPDATE')
 THEN RAISE EXCEPTION 'R27 scoped role permissions'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
  IF has_schema_privilege(r,'mmh_budget_b27_private','USAGE')
  OR pg_has_role(r,'mmh_budget_b27_writer','MEMBER')
  OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mmh_budget_b27_private' AND has_function_privilege(r,p.oid,'EXECUTE'))
  THEN RAISE EXCEPTION 'R27 unexpected app access'; END IF;
 END LOOP;
 IF md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 THEN RAISE EXCEPTION 'R27 unrelated guards changed'; END IF;
END $verify$;
-- R32: production N10 fingerprint check excluded; no N10 in staging.
-- R24 unused-install rollback no longer applies after this delta is installed.
-- Prepare exact inverse permission/trigger delta before approving persistence.
-- Separate activation plan: verified non-bypass writer-owned callable boundary,
-- explicit API exposure and real REST tests; do not grant writer membership to
-- authenticated/anon or use a postgres-owned write RPC.

DO $r32_delta$
BEGIN
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration') AND policyname LIKE 'b27_writer_%')<>5
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private' AND policyname LIKE 'b27_writer_%')<>7
 THEN RAISE EXCEPTION 'R32 scoped policy inventory'; END IF;
 IF mmh_budget_b27_private.session_owner() IS NOT NULL THEN RAISE EXCEPTION 'R32 identity gate'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts) OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots) OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts)
 THEN RAISE EXCEPTION 'R32 closed tables not empty'; END IF;
END $r32_delta$;
-- R39 corrects R38 temporary role membership restoration, not an activation.
-- R38 source blob 7a744fa1c4ca6485dc11c5aef91a71bc2674debd. PostgreSQL 17 membership semantics still require actual staging verification.
-- B28 R39 closed API boundary candidate. Review only; no execution without approval.
-- R37 installed the private permission delta, with all seven gates closed.
-- Three public RPC names are reserved, not executable by browser roles yet.
-- The eventual write boundary is SECURITY DEFINER owned by the non-login,
-- non-bypass-RLS writer (NOT postgres); its functions call existing invoker
-- cores. No dynamic SQL, no arbitrary role, owner or configuration parameters.
DO $pre$
BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper)
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)<>1
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE')
 OR NOT has_schema_privilege('mmh_budget_b27_writer','public','USAGE')
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 OR mmh_budget_b27_private.session_owner() IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt'))
 THEN RAISE EXCEPTION 'R38 baseline mismatch'; END IF;
END $pre$;
-- Only inside this transaction: admin may create objects as the restricted owner.
-- The original bootstrap ADMIN-only membership must survive unchanged.
-- Preserve the distinct bootstrap grant; create a non-admin, non-inheriting self-grant.
DO $r41_before$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND grantor<>'postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 original bootstrap grant mismatch'; END IF;
END $r41_before$;
CREATE TEMP TABLE r41_membership_baseline ON COMMIT DROP AS
 SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members
 WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole;
GRANT mmh_budget_b27_writer TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY postgres;
DO $r41_temporary$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>2
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole AND NOT admin_option AND NOT inherit_option AND set_option)
 OR EXISTS(SELECT * FROM pg_temp.r41_membership_baseline EXCEPT SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members)
 OR NOT pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 temporary SET grant mismatch'; END IF;
END $r41_temporary$;
GRANT CREATE ON SCHEMA public TO mmh_budget_b27_writer;
SET LOCAL ROLE mmh_budget_b27_writer;
CREATE FUNCTION public.b28_prepare_review(p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_prepare_review(p_request);
END $rpc$;
CREATE FUNCTION public.b28_commit_once(p_request jsonb,p_review uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_commit_once(p_request,p_review);
END $rpc$;
CREATE FUNCTION public.b28_read_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_read_receipt(p_operation);
END $rpc$;
REVOKE ALL ON FUNCTION public.b28_prepare_review(jsonb),public.b28_commit_once(jsonb,uuid),public.b28_read_receipt(uuid) FROM PUBLIC,anon,authenticated,service_role,authenticator,postgres;
DO $closed$
BEGIN
 IF public.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR public.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR public.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 THEN RAISE EXCEPTION 'R38 closed boundary failure'; END IF;
END $closed$;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM mmh_budget_b27_writer RESTRICT;
-- Restore by removing the separate non-admin grant only.
-- Revoke only postgres's separate self-grant, never the bootstrap ADMIN grant.
REVOKE mmh_budget_b27_writer FROM postgres GRANTED BY postgres RESTRICT;
DO $r41_after$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR EXISTS(SELECT * FROM pg_temp.r41_membership_baseline EXCEPT SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members)
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 exact original membership not restored'; END IF;
END $r41_after$;
DROP TABLE pg_temp.r41_membership_baseline;
DO $verify$
DECLARE r text;
BEGIN
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'])<>3
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE')
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)<>1
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND a.grantee<>p.proowner)
 THEN RAISE EXCEPTION 'R38 owner or ACL boundary mismatch'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','postgres'] LOOP
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND has_function_privilege(r,p.oid,'EXECUTE'))
 OR (r<>'postgres' AND pg_has_role(r,'mmh_budget_b27_writer','MEMBER'))
 THEN RAISE EXCEPTION 'R38 unexpected caller privilege'; END IF;
 END LOOP;
 IF mmh_budget_b27_private.session_owner() IS NOT NULL
 OR mmh_budget_b27_private.b28_prepare_review(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_commit_once(NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR mmh_budget_b27_private.b28_read_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 THEN RAISE EXCEPTION 'R38 existing gate changed'; END IF;
END $verify$;
-- Activation is NOT included. Requires separate authorization, session/MFA,
-- protected legacy constraint transition, API grants, real REST verification,
-- and independent rollback review. Review cap and restore remain unresolved.

DO $r45_pre$
BEGIN
 IF current_user<>'postgres'
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: caller'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('budgets','personal_configuration'))<>15
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: public_policy_count'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: private_policy_count'; END IF;
 IF (SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT tgisinternal)<>3
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: trigger_count'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%')
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: legacy_constraint'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class WHERE oid IN ('public.budgets'::regclass,'public.personal_configuration'::regclass) AND NOT relrowsecurity)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: rls_enabled'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: writer_role'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: operation_receipts_empty'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: snapshots_empty'; END IF;
 IF EXISTS(SELECT 1 FROM mmh_budget_b27_private.review_receipts)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: reviews_empty'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND a.grantee<>p.proowner)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: closed_rpc_acl'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.session_owner()') AND p.proowner='postgres'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
 SELECT CASE WHEN false
 AND mmh_m004_r3_security.session_access_ok() IS TRUE
 -- Production-only N10 call omitted; literal false gate remains.
 THEN auth.uid() ELSE NULL::uuid END
$r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: mmh_budget_b27_private.session_owner()'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE
 o uuid; m date; op uuid; tok uuid; old_token uuid; kind text; cur text;
 old_budget public.budgets%ROWTYPE; saved_budget public.budgets%ROWTYPE;
 review_record mmh_budget_b27_private.review_receipts%ROWTYPE;
 old_values jsonb; proposed jsonb; patch jsonb; metadata jsonb; locked jsonb; tree jsonb;
 rev bigint; found_row boolean; snap uuid; rec uuid; personal_total numeric;
BEGIN
 -- This exact candidate cannot write, even if its CHECK were removed.
 -- Removing this literal gate, reconciling both original triggers, creating
 -- a least-privilege caller and enabling an RPC require a distinct review.
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR (p_request->>'owner') IS DISTINCT FROM o::text
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(p_request->'expected') IS DISTINCT FROM 'object'
 OR jsonb_typeof(p_request->'patch') IS DISTINCT FROM 'object'
 OR (p_request->>'month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 m:=((p_request->>'month')||'-01')::date; kind:=p_request->>'kind'; cur:=p_request->>'currency';
 op:=(p_request->>'operationId')::uuid; patch:=p_request->'patch'; metadata:=patch->'m004_child_budget';
 tok:=(patch->>'budget_write_token')::uuid;
 IF kind IS NULL OR kind NOT IN ('create','edit','convert') OR cur IS NULL OR cur NOT IN ('USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD')
 OR op IS NULL OR tok IS NULL OR op=tok OR op='00000000-0000-0000-0000-000000000000'::uuid OR tok='00000000-0000-0000-0000-000000000000'::uuid THEN RETURN jsonb_build_object('status','denied'); END IF;
 -- Existing row first, then config share lock: same order as legacy trigger.
 -- The unique PK protects competing first inserts; deadlocks are not retried.
 SELECT * INTO old_budget FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 found_row:=FOUND;
 IF (kind='create' AND found_row) OR (kind<>'create' AND NOT found_row) THEN RETURN jsonb_build_object('status','conflict'); END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
 tree:=locked->'tree'; rev:=(locked->>'categoryRevision')::bigint;
 IF (p_request#>>'{expected,owner}'=o::text AND p_request#>>'{expected,month}'=to_char(m,'YYYY-MM')
 AND p_request#>>'{expected,currency}'=cur AND p_request#>'{expected,categoryRevision}'=to_jsonb(rev)) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts r WHERE r.owner_id=o AND r.operation_id=op) THEN RETURN jsonb_build_object('status','review-required'); END IF;
 IF (patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb
 AND patch->>'budget_rollup_mode'='leaf-rollup-v1' AND jsonb_typeof(patch->'monthly_amount')='number'
 AND jsonb_typeof(metadata)='object' AND metadata ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (metadata-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND metadata->'version'='1'::jsonb AND metadata->>'owner'=o::text AND metadata->>'month'=to_char(m,'YYYY-MM')
 AND metadata->>'currency'=cur AND metadata->>'parentToken'=tok::text AND metadata->'categoryRevision'=to_jsonb(rev)
 AND jsonb_typeof(metadata->'allocations')='object' AND octet_length(metadata::text)<=500000) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(metadata->'allocations'))>2000 OR mmh_budget_b27_private.check_totals(tree,metadata->'allocations',patch->'category_budgets',patch->'personal_category_budgets',(patch->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT coalesce(sum((j.value::text)::numeric),0) INTO personal_total FROM jsonb_each(patch->'personal_category_budgets') j;
 IF (personal_total+(patch->>'monthly_amount')::numeric)*100>9007199254740991 THEN RETURN jsonb_build_object('status','denied'); END IF;
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',cur)||patch;
 IF kind='create' THEN
  IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR p_request#>'{expected,rowAbsent}' IS DISTINCT FROM 'true'::jsonb
  OR patch->'budget_expected_token' IS DISTINCT FROM 'null'::jsonb OR metadata->'revision' IS DISTINCT FROM '1'::jsonb
  OR (personal_total+(patch->>'monthly_amount')::numeric)=0 THEN RETURN jsonb_build_object('status','denied'); END IF;
 ELSE
  old_token:=old_budget.budget_write_token;
  old_values:=to_jsonb(old_budget)-ARRAY['created_at','updated_at'];
  IF old_budget.currency IS DISTINCT FROM cur OR p_request#>>'{expected,token}' IS DISTINCT FROM old_token::text
  OR p_request#>'{expected,revision}' IS DISTINCT FROM coalesce(nullif(old_values#>'{m004_child_budget,revision}','null'::jsonb),'0'::jsonb)
  THEN RETURN jsonb_build_object('status','conflict'); END IF;
  IF kind='convert' THEN
   IF p_review IS NULL OR p_request#>'{reviewConfirmation,confirm}' IS DISTINCT FROM 'true'::jsonb THEN RETURN jsonb_build_object('status','review-required'); END IF;
   SELECT * INTO review_record FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o AND r.review_id=p_review FOR UPDATE;
   IF NOT FOUND OR review_record.consumed_at IS NOT NULL OR review_record.expires_at<=clock_timestamp()
   OR review_record.month_key IS DISTINCT FROM m OR review_record.currency IS DISTINCT FROM cur OR review_record.prior_token IS DISTINCT FROM old_token
   OR review_record.config_graph IS DISTINCT FROM p_graph OR review_record.config_nested IS DISTINCT FROM p_nested THEN RETURN jsonb_build_object('status','review-required'); END IF;
   IF mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'convert',review_record.prior_values,review_record.proposed_values) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
   snap:=gen_random_uuid();
   INSERT INTO mmh_budget_b27_private.recovery_snapshots(owner_id,month_key,operation_id,snapshot_id,prior_token,converted_token,prior_values,config_graph,config_nested)
   VALUES(o,m,op,snap,old_token,tok,to_jsonb(old_budget),p_graph,p_nested);
   UPDATE mmh_budget_b27_private.review_receipts r SET consumed_at=clock_timestamp() WHERE r.owner_id=o AND r.review_id=p_review;
  ELSE
   IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'edit') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
  END IF;
 END IF;
 -- The existing trigger suite still rejects the new path. Never bypass it.
 IF kind='create' THEN
  INSERT INTO public.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode)
  VALUES(o,m,cur,(patch->>'monthly_amount')::numeric,patch->'category_budgets',patch->'personal_category_budgets',tok,NULL,metadata,'leaf-rollup-v1') RETURNING * INTO saved_budget;
 ELSE
  UPDATE public.budgets b SET monthly_amount=(patch->>'monthly_amount')::numeric,category_budgets=patch->'category_budgets',
   personal_category_budgets=patch->'personal_category_budgets',budget_write_token=tok,budget_expected_token=old_token,
   m004_child_budget=metadata,budget_rollup_mode='leaf-rollup-v1'
   WHERE b.user_id=o AND b.budget_month=m AND b.budget_write_token=old_token RETURNING * INTO saved_budget;
  IF NOT FOUND THEN RAISE EXCEPTION 'B27 write conflict' USING ERRCODE='40001'; END IF;
 END IF;
 IF (to_jsonb(saved_budget)-ARRAY['created_at','updated_at']) IS DISTINCT FROM jsonb_set(proposed,'{budget_expected_token}','null'::jsonb)
 OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 unconfirmed result' USING ERRCODE='23514'; END IF;
 rec:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.operation_receipts(owner_id,month_key,operation_id,receipt_id,operation_kind,currency,next_token,category_revision,result_values,snapshot_id)
 VALUES(o,m,op,rec,kind,cur,tok,rev,to_jsonb(saved_budget),snap);
 RETURN jsonb_build_object('status','committed','receiptId',rec,'operationId',op,'snapshotId',snap);
EXCEPTION WHEN unique_violation OR serialization_failure OR deadlock_detected THEN RETURN jsonb_build_object('status','conflict');
END $r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.read_candidate_receipt(uuid)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid; r mmh_budget_b27_private.operation_receipts%ROWTYPE; current_row public.budgets%ROWTYPE;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN NULL; END IF;
 SELECT * INTO r FROM mmh_budget_b27_private.operation_receipts x WHERE x.owner_id=o AND x.operation_id=p_operation;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO current_row FROM public.budgets b WHERE b.user_id=o AND b.budget_month=r.month_key;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('receipt',jsonb_build_object('status','committed','operationId',r.operation_id,'receiptId',r.receipt_id,'owner',o,
 'month',to_char(r.month_key,'YYYY-MM'),'currency',r.currency,'kind',r.operation_kind,'nextToken',r.next_token,'categoryRevision',r.category_revision,
 'snapshotId',r.snapshot_id,'snapshotCaptured',r.snapshot_id IS NOT NULL),'row',to_jsonb(current_row),'currentMatches',to_jsonb(current_row)=r.result_values);
END $r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: mmh_budget_b27_private.read_candidate_receipt(uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid; m date; prior public.budgets%ROWTYPE; locked jsonb; old_values jsonb; proposed jsonb; patch jsonb; rid uuid; rev bigint;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR (p_request->>'owner') IS DISTINCT FROM o::text OR p_request->>'kind' IS DISTINCT FROM 'convert'
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb OR (p_request->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN NULL; END IF;
 m:=((p_request->>'month')||'-01')::date;
 SELECT * INTO prior FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 IF NOT FOUND OR prior.budget_rollup_mode<>'legacy' OR prior.currency IS DISTINCT FROM p_request->>'currency'
 OR prior.budget_write_token::text IS DISTINCT FROM p_request#>>'{expected,token}' THEN RETURN NULL; END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN NULL; END IF;
 rev:=(locked->>'categoryRevision')::bigint;
 IF p_request#>'{expected,categoryRevision}' IS DISTINCT FROM to_jsonb(rev) THEN RETURN NULL; END IF;
 patch:=p_request->'patch';
 IF (jsonb_typeof(patch)='object' AND patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 old_values:=to_jsonb(prior)-ARRAY['created_at','updated_at'];
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',prior.currency)||patch;
 IF mmh_budget_b27_private.check_transition(old_values,proposed,locked->'tree',o,rev,'convert',old_values,proposed) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 -- Bound storage use; no silent deletion of prior reviews. Future cleanup is separate.
 IF (SELECT count(*) FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o)>=100 THEN RETURN jsonb_build_object('status','review-capacity'); END IF;
 rid:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.review_receipts(owner_id,review_id,month_key,currency,prior_token,config_graph,config_nested,prior_values,proposed_values,expires_at)
 VALUES(o,rid,m,prior.currency,prior.budget_write_token,p_graph,p_nested,old_values,proposed,transaction_timestamp()+interval '15 minutes');
 RETURN jsonb_build_object('status','review-ready','reviewId',rid,'before',old_values,'after',proposed,'expiresAt',transaction_timestamp()+interval '15 minutes');
END $r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_prepare_review(jsonb)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid; g jsonb; n jsonb;
BEGIN
 -- Deliberate literal gate. Enabling requires a separate reviewed change.
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'kind' IS DISTINCT FROM 'convert'
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 -- No lock here: the existing core takes the budget row lock first and
 -- then locks/checks the configuration. A changed graph fails closed.
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.prepare_review_candidate(p_request,g,n);
END $r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: mmh_budget_b27_private.b28_prepare_review(jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_commit_once(jsonb,uuid)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid; g jsonb; n jsonb; k text;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 k:=p_request->>'kind';
 IF k IS NULL OR k NOT IN ('create','edit','convert')
 OR (k='convert') IS DISTINCT FROM (p_review IS NOT NULL)
 OR (k<>'convert' AND p_request ? 'reviewConfirmation')
 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.commit_candidate(p_request,g,n,p_review);
END $r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: mmh_budget_b27_private.b28_commit_once(jsonb,uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_read_receipt(uuid)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid;
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000'::uuid
 THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.read_candidate_receipt(p_operation);
END $r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: mmh_budget_b27_private.b28_read_receipt(uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('mmh_budget_b27_private.b28_prune_unused_reviews(integer)') AND p.proowner='postgres'::regrole AND NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
DECLARE o uuid; cutoff timestamptz; removed integer;
BEGIN
 -- Default closed; no cleanup privilege or public route is granted by R19.
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_limit IS NULL OR p_limit<1 OR p_limit>20 THEN RETURN NULL; END IF;
 cutoff:=clock_timestamp();
 -- Scope to current owner, already expired, unused reviews only.
 -- Lock candidates and recheck eligibility at delete; no blocking on active review.
 WITH eligible AS (
  SELECT r.owner_id,r.review_id FROM mmh_budget_b27_private.review_receipts r
  WHERE r.owner_id=o AND r.consumed_at IS NULL AND r.expires_at<=cutoff
  ORDER BY r.expires_at,r.review_id LIMIT p_limit FOR UPDATE SKIP LOCKED
 )
 DELETE FROM mmh_budget_b27_private.review_receipts r USING eligible e
 WHERE r.owner_id=e.owner_id AND r.review_id=e.review_id AND r.owner_id=o
 AND r.consumed_at IS NULL AND r.expires_at<=cutoff;
 GET DIAGNOSTICS removed=ROW_COUNT;
 RETURN jsonb_build_object('status','pruned','removed',removed);
END $r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: mmh_budget_b27_private.b28_prune_unused_reviews(integer)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_prepare_review(jsonb)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_prepare_review(p_request);
END $r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: public.b28_prepare_review(jsonb)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_commit_once(jsonb,uuid)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_commit_once(p_request,p_review);
END $r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: public.b28_commit_once(jsonb,uuid)'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.b28_read_receipt(uuid)') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND p.prosrc=$r45body$
BEGIN
 IF true THEN RETURN jsonb_build_object('status','closed'); END IF;
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_read_receipt(p_operation);
END $r45body$)
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: public.b28_read_receipt(uuid)'; END IF;
 IF to_regprocedure('mmh_n10_security.mfa_access_ok()') IS NOT NULL
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: n10_absent'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='m004_test_budget_owner')
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: fixture_constraint'; END IF;
 IF md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759'
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: session_helper_hash'; END IF;
 IF md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 THEN RAISE EXCEPTION 'R47 closed baseline mismatch: m003_guard_hash'; END IF;
END $r45_pre$;
-- No row migration; retain legacy writes and add the second allowed mode.
ALTER TABLE public.budgets DROP CONSTRAINT b27_rollup_closed;
ALTER TABLE public.budgets ADD CONSTRAINT b28_rollup_modes CHECK (budget_rollup_mode IN ('legacy','leaf-rollup-v1')) NOT VALID;
CREATE OR REPLACE FUNCTION mmh_budget_b27_private.session_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $owner$
 SELECT CASE WHEN mmh_m004_r3_security.session_access_ok()
 AND auth.uid() IN ('4a4cbd51-4121-433f-8880-d0e1020be389'::uuid,'b254cca5-af95-4a0e-abe2-9e7f1e3899c7'::uuid)
 AND mmh_v2_qa_security.is_new_qa_identity() IS FALSE
 THEN auth.uid() ELSE NULL::uuid END
$owner$;
CREATE OR REPLACE FUNCTION mmh_budget_b27_private.commit_candidate(p_request jsonb,p_graph jsonb,p_nested jsonb,p_review uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $r12$
DECLARE
 o uuid; m date; op uuid; tok uuid; old_token uuid; kind text; cur text;
 old_budget public.budgets%ROWTYPE; saved_budget public.budgets%ROWTYPE;
 review_record mmh_budget_b27_private.review_receipts%ROWTYPE;
 old_values jsonb; proposed jsonb; patch jsonb; metadata jsonb; locked jsonb; tree jsonb;
 rev bigint; found_row boolean; snap uuid; rec uuid; personal_total numeric;
BEGIN
 -- This exact candidate cannot write, even if its CHECK were removed.
 -- Removing this literal gate, reconciling both original triggers, creating
 -- a least-privilege caller and enabling an RPC require a distinct review.
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR (p_request->>'owner') IS DISTINCT FROM o::text
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(p_request->'expected') IS DISTINCT FROM 'object'
 OR jsonb_typeof(p_request->'patch') IS DISTINCT FROM 'object'
 OR (p_request->>'month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 m:=((p_request->>'month')||'-01')::date; kind:=p_request->>'kind'; cur:=p_request->>'currency';
 op:=(p_request->>'operationId')::uuid; patch:=p_request->'patch'; metadata:=patch->'m004_child_budget';
 tok:=(patch->>'budget_write_token')::uuid;
 IF kind IS NULL OR kind NOT IN ('create','edit','convert','currency') OR cur IS NULL OR cur NOT IN ('USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD')
 OR op IS NULL OR tok IS NULL OR op=tok OR op='00000000-0000-0000-0000-000000000000'::uuid OR tok='00000000-0000-0000-0000-000000000000'::uuid THEN RETURN jsonb_build_object('status','denied'); END IF;
 -- Existing row first, then config share lock: same order as legacy trigger.
 -- The unique PK protects competing first inserts; deadlocks are not retried.
 SELECT * INTO old_budget FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 found_row:=FOUND;
 IF (kind='create' AND found_row) OR (kind<>'create' AND NOT found_row) THEN RETURN jsonb_build_object('status','conflict'); END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
 tree:=locked->'tree'; rev:=(locked->>'categoryRevision')::bigint;
 IF (p_request#>>'{expected,owner}'=o::text AND p_request#>>'{expected,month}'=to_char(m,'YYYY-MM')
 AND p_request#>>'{expected,currency}'=CASE WHEN kind='currency' THEN old_budget.currency ELSE cur END AND p_request#>'{expected,categoryRevision}'=to_jsonb(rev)) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts r WHERE r.owner_id=o AND r.operation_id=op) THEN RETURN jsonb_build_object('status','review-required'); END IF;
 IF (patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb
 AND patch->>'budget_rollup_mode'='leaf-rollup-v1' AND jsonb_typeof(patch->'monthly_amount')='number'
 AND jsonb_typeof(metadata)='object' AND metadata ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (metadata-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND metadata->'version'='1'::jsonb AND metadata->>'owner'=o::text AND metadata->>'month'=to_char(m,'YYYY-MM')
 AND metadata->>'currency'=cur AND metadata->>'parentToken'=tok::text AND metadata->'categoryRevision'=to_jsonb(rev)
 AND jsonb_typeof(metadata->'allocations')='object' AND octet_length(metadata::text)<=500000) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(metadata->'allocations'))>2000 OR mmh_budget_b27_private.check_totals(tree,metadata->'allocations',patch->'category_budgets',patch->'personal_category_budgets',(patch->>'monthly_amount')::numeric) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT coalesce(sum((j.value::text)::numeric),0) INTO personal_total FROM jsonb_each(patch->'personal_category_budgets') j;
 IF (personal_total+(patch->>'monthly_amount')::numeric)*100>9007199254740991 THEN RETURN jsonb_build_object('status','denied'); END IF;
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',cur)||patch;
 IF kind='create' THEN
  IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR p_request#>'{expected,rowAbsent}' IS DISTINCT FROM 'true'::jsonb
  OR patch->'budget_expected_token' IS DISTINCT FROM 'null'::jsonb OR metadata->'revision' IS DISTINCT FROM '1'::jsonb
  OR (personal_total+(patch->>'monthly_amount')::numeric)=0 THEN RETURN jsonb_build_object('status','denied'); END IF;
 ELSE
  old_token:=old_budget.budget_write_token;
  old_values:=to_jsonb(old_budget)-ARRAY['created_at','updated_at'];
  IF ((kind='currency' AND old_budget.currency=cur) OR (kind<>'currency' AND old_budget.currency IS DISTINCT FROM cur)) OR p_request#>>'{expected,token}' IS DISTINCT FROM old_token::text
  OR p_request#>'{expected,revision}' IS DISTINCT FROM coalesce(nullif(old_values#>'{m004_child_budget,revision}','null'::jsonb),'0'::jsonb)
  THEN RETURN jsonb_build_object('status','conflict'); END IF;
  IF kind IN ('convert','currency') THEN
   IF p_review IS NULL OR p_request#>'{reviewConfirmation,confirm}' IS DISTINCT FROM 'true'::jsonb THEN RETURN jsonb_build_object('status','review-required'); END IF;
   SELECT * INTO review_record FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o AND r.review_id=p_review FOR UPDATE;
   IF NOT FOUND OR review_record.consumed_at IS NOT NULL OR review_record.expires_at<=clock_timestamp()
   OR review_record.month_key IS DISTINCT FROM m OR review_record.currency IS DISTINCT FROM old_budget.currency OR review_record.prior_token IS DISTINCT FROM old_token
   OR review_record.config_graph IS DISTINCT FROM p_graph OR review_record.config_nested IS DISTINCT FROM p_nested THEN RETURN jsonb_build_object('status','review-required'); END IF;
   IF kind='currency' THEN
    IF review_record.fx_operation IS DISTINCT FROM op OR jsonb_typeof(p_request#>'{fx,sourceRate}') IS DISTINCT FROM 'number' OR jsonb_typeof(p_request#>'{fx,targetRate}') IS DISTINCT FROM 'number'
    OR (p_request#>>'{fx,sourceRate}')::numeric IS DISTINCT FROM review_record.fx_source_rate OR (p_request#>>'{fx,targetRate}')::numeric IS DISTINCT FROM review_record.fx_target_rate
    OR mmh_budget_b27_private.check_currency_transition(old_values,proposed,tree,o,rev,review_record.fx_source_rate,review_record.fx_target_rate,review_record.prior_values,review_record.proposed_values) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
   ELSE
    IF review_record.fx_operation IS NOT NULL OR mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'convert',review_record.prior_values,review_record.proposed_values) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
   END IF;
   snap:=gen_random_uuid();
   INSERT INTO mmh_budget_b27_private.recovery_snapshots(owner_id,month_key,operation_id,snapshot_id,prior_token,converted_token,prior_values,config_graph,config_nested)
   VALUES(o,m,op,snap,old_token,tok,to_jsonb(old_budget),p_graph,p_nested);
   UPDATE mmh_budget_b27_private.review_receipts r SET consumed_at=clock_timestamp() WHERE r.owner_id=o AND r.review_id=p_review;
  ELSE
   IF p_review IS NOT NULL OR p_request ? 'reviewConfirmation' OR mmh_budget_b27_private.check_transition(old_values,proposed,tree,o,rev,'edit') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
  END IF;
 END IF;
 -- The existing trigger suite still rejects the new path. Never bypass it.
 IF kind='create' THEN
  INSERT INTO public.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode)
  VALUES(o,m,cur,(patch->>'monthly_amount')::numeric,patch->'category_budgets',patch->'personal_category_budgets',tok,NULL,metadata,'leaf-rollup-v1') RETURNING * INTO saved_budget;
 ELSE
  UPDATE public.budgets b SET currency=cur,monthly_amount=(patch->>'monthly_amount')::numeric,category_budgets=patch->'category_budgets',
   personal_category_budgets=patch->'personal_category_budgets',budget_write_token=tok,budget_expected_token=old_token,
   m004_child_budget=metadata,budget_rollup_mode='leaf-rollup-v1'
   WHERE b.user_id=o AND b.budget_month=m AND b.budget_write_token=old_token RETURNING * INTO saved_budget;
  IF NOT FOUND THEN RAISE EXCEPTION 'B27 write conflict' USING ERRCODE='40001'; END IF;
 END IF;
 IF (to_jsonb(saved_budget)-ARRAY['created_at','updated_at']) IS DISTINCT FROM jsonb_set(proposed,'{budget_expected_token}','null'::jsonb)
 OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 unconfirmed result' USING ERRCODE='23514'; END IF;
 rec:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.operation_receipts(owner_id,month_key,operation_id,receipt_id,operation_kind,currency,next_token,category_revision,result_values,snapshot_id)
 VALUES(o,m,op,rec,kind,cur,tok,rev,to_jsonb(saved_budget),snap);
 RETURN jsonb_build_object('status','committed','receiptId',rec,'operationId',op,'snapshotId',snap);
EXCEPTION WHEN unique_violation OR serialization_failure OR deadlock_detected THEN RETURN jsonb_build_object('status','conflict');
END $r12$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.read_candidate_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $read$
DECLARE o uuid; r mmh_budget_b27_private.operation_receipts%ROWTYPE; current_row public.budgets%ROWTYPE;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN NULL; END IF;
 SELECT * INTO r FROM mmh_budget_b27_private.operation_receipts x WHERE x.owner_id=o AND x.operation_id=p_operation;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO current_row FROM public.budgets b WHERE b.user_id=o AND b.budget_month=r.month_key;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('receipt',jsonb_build_object('status','committed','operationId',r.operation_id,'receiptId',r.receipt_id,'owner',o,
 'month',to_char(r.month_key,'YYYY-MM'),'currency',r.currency,'kind',r.operation_kind,'nextToken',r.next_token,'categoryRevision',r.category_revision,
 'snapshotId',r.snapshot_id,'snapshotCaptured',r.snapshot_id IS NOT NULL),'row',to_jsonb(current_row),'currentMatches',to_jsonb(current_row)=r.result_values);
END $read$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.prepare_review_candidate(p_request jsonb,p_graph jsonb,p_nested jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $review$
DECLARE o uuid; m date; prior public.budgets%ROWTYPE; locked jsonb; old_values jsonb; proposed jsonb; patch jsonb; rid uuid; rev bigint; k text; target text; source_rate numeric; target_rate numeric; op uuid;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR (p_request->>'owner') IS DISTINCT FROM o::text OR (p_request->>'kind' IN ('convert','currency')) IS DISTINCT FROM true
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb OR (p_request->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN NULL; END IF;
 m:=((p_request->>'month')||'-01')::date; k:=p_request->>'kind'; target:=p_request->>'currency';
 SELECT * INTO prior FROM public.budgets b WHERE b.user_id=o AND b.budget_month=m FOR UPDATE;
 IF NOT FOUND OR (k='convert' AND (prior.budget_rollup_mode<>'legacy' OR prior.currency IS DISTINCT FROM target)) OR (k='currency' AND (prior.budget_rollup_mode<>'leaf-rollup-v1' OR prior.currency=target))
 OR prior.budget_write_token::text IS DISTINCT FROM p_request#>>'{expected,token}' THEN RETURN NULL; END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,p_graph,p_nested);
 IF locked IS NULL THEN RETURN NULL; END IF;
 rev:=(locked->>'categoryRevision')::bigint;
 IF p_request#>'{expected,categoryRevision}' IS DISTINCT FROM to_jsonb(rev) THEN RETURN NULL; END IF;
 patch:=p_request->'patch';
 IF (jsonb_typeof(patch)='object' AND patch ?& ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget']
 AND (patch-ARRAY['budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'])='{}'::jsonb) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 old_values:=to_jsonb(prior)-ARRAY['created_at','updated_at'];
 proposed:=jsonb_build_object('user_id',o::text,'budget_month',m::text,'currency',target)||patch;
 IF k='currency' THEN
  IF (p_request#>>'{expected,owner}'=o::text AND p_request#>>'{expected,month}'=to_char(m,'YYYY-MM') AND p_request#>>'{expected,currency}'=prior.currency
    AND p_request#>'{expected,revision}'=prior.m004_child_budget->'revision' AND jsonb_typeof(p_request#>'{fx,sourceRate}')='number' AND jsonb_typeof(p_request#>'{fx,targetRate}')='number') IS DISTINCT FROM true THEN RETURN NULL; END IF;
  op:=(p_request->>'operationId')::uuid; source_rate:=(p_request#>>'{fx,sourceRate}')::numeric; target_rate:=(p_request#>>'{fx,targetRate}')::numeric;
  IF op IS NULL OR op='00000000-0000-0000-0000-000000000000'::uuid OR op=(patch->>'budget_write_token')::uuid OR op=prior.budget_write_token
   OR EXISTS(SELECT 1 FROM mmh_budget_b27_private.operation_receipts r WHERE r.owner_id=o AND r.operation_id=op)
   OR mmh_budget_b27_private.check_currency_transition(old_values,proposed,locked->'tree',o,rev,source_rate,target_rate,old_values,proposed) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 ELSE
  IF mmh_budget_b27_private.check_transition(old_values,proposed,locked->'tree',o,rev,'convert',old_values,proposed) IS DISTINCT FROM true THEN RETURN NULL; END IF;
 END IF;
 -- Bound storage use; no silent deletion of prior reviews. Future cleanup is separate.
 IF (SELECT count(*) FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o)>=100 THEN RETURN jsonb_build_object('status','review-capacity'); END IF;
 rid:=gen_random_uuid();
 INSERT INTO mmh_budget_b27_private.review_receipts(owner_id,review_id,month_key,currency,prior_token,config_graph,config_nested,prior_values,proposed_values,expires_at,fx_source_rate,fx_target_rate,fx_operation)
 VALUES(o,rid,m,prior.currency,prior.budget_write_token,p_graph,p_nested,old_values,proposed,transaction_timestamp()+interval '15 minutes',source_rate,target_rate,op);
 RETURN jsonb_build_object('status','review-ready','reviewId',rid,'before',old_values,'after',proposed,'expiresAt',transaction_timestamp()+interval '15 minutes')||CASE WHEN k='currency' THEN jsonb_build_object('fx',jsonb_build_object('sourceRate',source_rate,'targetRate',target_rate),'operationId',op) ELSE '{}'::jsonb END;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN NULL;
END $review$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.b28_prepare_review(p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid; g jsonb; n jsonb;
BEGIN
 -- Deliberate literal gate. Enabling requires a separate reviewed change.
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR (p_request->>'kind' IN ('convert','currency')) IS DISTINCT FROM true
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 -- No lock here: the existing core takes the budget row lock first and
 -- then locks/checks the configuration. A changed graph fails closed.
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.prepare_review_candidate(p_request,g,n);
END $fn$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.b28_commit_once(p_request jsonb,p_review uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid; g jsonb; n jsonb; k text;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR octet_length(p_request::text)>600000
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR p_request->>'owner' IS DISTINCT FROM o::text THEN RETURN NULL; END IF;
 k:=p_request->>'kind';
 IF k IS NULL OR k NOT IN ('create','edit','convert','currency')
 OR (k IN ('convert','currency')) IS DISTINCT FROM (p_review IS NOT NULL)
 OR (k NOT IN ('convert','currency') AND p_request ? 'reviewConfirmation')
 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n
 FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_typeof(g) IS DISTINCT FROM 'object'
 OR jsonb_typeof(n) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.commit_candidate(p_request,g,n,p_review);
END $fn$;

CREATE OR REPLACE FUNCTION mmh_budget_b27_private.b28_read_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o uuid;
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR p_operation IS NULL OR p_operation='00000000-0000-0000-0000-000000000000'::uuid
 THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.read_candidate_receipt(p_operation);
END $fn$;
-- Prune stays closed; do not grant DELETE or expose the private schema.
-- Preserve the distinct bootstrap grant; create a non-admin, non-inheriting self-grant.
DO $r41_before$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND grantor<>'postgres'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 original bootstrap grant mismatch'; END IF;
END $r41_before$;
CREATE TEMP TABLE r41_membership_baseline ON COMMIT DROP AS
 SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members
 WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole;
GRANT mmh_budget_b27_writer TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY postgres;
DO $r41_temporary$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>2
 OR NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole AND member='postgres'::regrole AND grantor='postgres'::regrole AND NOT admin_option AND NOT inherit_option AND set_option)
 OR EXISTS(SELECT * FROM pg_temp.r41_membership_baseline EXCEPT SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members)
 OR NOT pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 temporary SET grant mismatch'; END IF;
END $r41_temporary$;
GRANT CREATE ON SCHEMA public TO mmh_budget_b27_writer;
SET LOCAL ROLE mmh_budget_b27_writer;

CREATE OR REPLACE FUNCTION public.b28_prepare_review(p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_prepare_review(p_request);
END $rpc$;

CREATE OR REPLACE FUNCTION public.b28_commit_once(p_request jsonb,p_review uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_commit_once(p_request,p_review);
END $rpc$;

CREATE OR REPLACE FUNCTION public.b28_read_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $rpc$
BEGIN
 -- R45: active path, existing identity and ownership checks remain.
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS NULL THEN RETURN NULL; END IF;
 RETURN mmh_budget_b27_private.b28_read_receipt(p_operation);
END $rpc$;
REVOKE ALL ON FUNCTION public.b28_prepare_review(jsonb),public.b28_commit_once(jsonb,uuid),public.b28_read_receipt(uuid) FROM PUBLIC,anon,authenticated,service_role,authenticator,postgres;
GRANT EXECUTE ON FUNCTION public.b28_prepare_review(jsonb),public.b28_commit_once(jsonb,uuid),public.b28_read_receipt(uuid) TO authenticated;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM mmh_budget_b27_writer RESTRICT;
-- Restore by removing the separate non-admin grant only.
-- Revoke only postgres's separate self-grant, never the bootstrap ADMIN grant.
REVOKE mmh_budget_b27_writer FROM postgres GRANTED BY postgres RESTRICT;
DO $r41_after$
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='mmh_budget_b27_writer'::regrole OR member='mmh_budget_b27_writer'::regrole)<>1
 OR EXISTS(SELECT * FROM pg_temp.r41_membership_baseline EXCEPT SELECT oid,roleid,member,grantor,admin_option,inherit_option,set_option FROM pg_auth_members)
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 THEN RAISE EXCEPTION 'R41 exact original membership not restored'; END IF;
END $r41_after$;
DROP TABLE pg_temp.r41_membership_baseline;

DO $r45_boundary$
DECLARE r text;
BEGIN
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND has_function_privilege('authenticated',p.oid,'EXECUTE'))<>3
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE')
 OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 OR mmh_budget_b27_private.session_owner() IS NOT NULL
 OR mmh_budget_b27_private.b28_prune_unused_reviews(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='mmh_budget_b27_private')<>7
 THEN RAISE EXCEPTION 'R45 active boundary invalid'; END IF;
 -- Direct ACL must be exactly owner + authenticated. In particular postgres
 -- must not receive a direct EXECUTE grant or a new role membership.
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt'))<>3
 THEN RAISE EXCEPTION 'R49 unexpected RPC overload or missing endpoint'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt')
 AND (a.grantee NOT IN (p.proowner,'authenticated'::regrole)
 OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE'
 OR (a.grantee='authenticated'::regrole AND a.is_grantable)))
 THEN RAISE EXCEPTION 'R49 unexpected direct RPC ACL'; END IF;
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt')
 AND a.grantee='authenticated'::regrole AND a.grantor=p.proowner AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)<>3
 THEN RAISE EXCEPTION 'R49 missing precise authenticated execute ACL'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','service_role','authenticator'] LOOP
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt') AND has_function_privilege(r,p.oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'R49 unauthorized effective RPC privilege: %',r; END IF;
 END LOOP;
 -- PostgreSQL effective privilege includes pre-existing inherited roles.
 -- Do not modify Supabase's platform memberships to force a false negative.
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN ('b28_prepare_review','b28_commit_once','b28_read_receipt')
 AND has_function_privilege('postgres',p.oid,'EXECUTE') IS DISTINCT FROM pg_has_role('postgres','authenticated','USAGE'))
 THEN RAISE EXCEPTION 'R49 unexpected postgres effective RPC privilege'; END IF;
 -- The administrative session currently has no verified member identity.
 -- Even with inherited execute, all three active calls must reject it.
 IF mmh_budget_b27_private.session_owner() IS NOT NULL
 THEN RAISE EXCEPTION 'R49 administrative session unexpectedly has member identity'; END IF;
 IF pg_has_role('postgres','authenticated','USAGE') THEN
 IF public.b28_prepare_review(NULL) IS NOT NULL
 OR public.b28_commit_once(NULL,NULL) IS NOT NULL
 OR public.b28_read_receipt(NULL) IS NOT NULL
 THEN RAISE EXCEPTION 'R49 unauthenticated admin RPC rejection failed'; END IF;
 END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
 IF has_schema_privilege(r,'mmh_budget_b27_private','USAGE') OR pg_has_role(r,'mmh_budget_b27_writer','MEMBER') OR EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b27_private') AND has_function_privilege(r,p.oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'R45 private role boundary changed'; END IF;
 END LOOP;
END $r45_boundary$;

CREATE SCHEMA mmh_budget_b29_private;
REVOKE ALL ON SCHEMA mmh_budget_b29_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
CREATE TABLE mmh_budget_b29_private.originals(
 owner_id uuid NOT NULL, month_key date NOT NULL, budget_token uuid NOT NULL,
 metadata jsonb NOT NULL,
 PRIMARY KEY(owner_id,month_key),
 FOREIGN KEY(owner_id,month_key) REFERENCES public.budgets(user_id,budget_month) ON DELETE CASCADE,
 CHECK((extract(day from month_key)=1 AND budget_token<>'00000000-0000-0000-0000-000000000000'::uuid
 AND jsonb_typeof(metadata)='object' AND metadata->'version'='1'::jsonb
 AND metadata#>>'{binding,owner}'=owner_id::text
 AND metadata#>>'{binding,month}'=to_char(month_key,'YYYY-MM')
 AND metadata#>>'{binding,token}'=budget_token::text
 AND octet_length(metadata::text)<=500000) IS TRUE)
);
CREATE TABLE mmh_budget_b29_private.write_permits(
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 month_key date NOT NULL, operation_id uuid NOT NULL,
 transaction_id xid8 NOT NULL, prior_values jsonb, proposed_values jsonb NOT NULL,
 next_token uuid NOT NULL,
 PRIMARY KEY(owner_id,month_key), UNIQUE(owner_id,operation_id),
 CHECK((extract(day from month_key)=1 AND jsonb_typeof(proposed_values)='object'
 AND (prior_values IS NULL OR jsonb_typeof(prior_values)='object')
 AND proposed_values->>'user_id'=owner_id::text
 AND proposed_values->>'budget_month'=month_key::text
 AND proposed_values->>'budget_write_token'=next_token::text
 AND octet_length(proposed_values::text)<=600000
 AND (prior_values IS NULL OR octet_length(prior_values::text)<=600000)
 AND operation_id<>next_token) IS TRUE)
);
CREATE TABLE mmh_budget_b29_private.operation_receipts(
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 month_key date NOT NULL, operation_id uuid NOT NULL, receipt_id uuid NOT NULL,
 operation_kind text NOT NULL, next_token uuid NOT NULL, category_revision bigint NOT NULL,
 request_json jsonb NOT NULL, result_values jsonb NOT NULL,
 snapshot_id uuid, prior_values jsonb, fx_evidence jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 PRIMARY KEY(owner_id,operation_id), UNIQUE(owner_id,next_token), UNIQUE(owner_id,receipt_id),
 CHECK((extract(day from month_key)=1 AND operation_kind IN ('independent-create','independent-edit')
 AND category_revision BETWEEN 1 AND 9007199254740991
 AND operation_id<>next_token
 AND (operation_kind='independent-edit')=(snapshot_id IS NOT NULL)
 AND (snapshot_id IS NOT NULL)=(prior_values IS NOT NULL)
 AND jsonb_typeof(request_json)='object' AND jsonb_typeof(result_values)='object'
 AND jsonb_typeof(fx_evidence)='object'
 AND request_json->>'owner'=owner_id::text AND request_json->>'operationId'=operation_id::text
 AND result_values->>'user_id'=owner_id::text AND result_values->>'budget_month'=month_key::text
 AND result_values->>'budget_write_token'=next_token::text
 AND result_values#>>'{budget_originals_b29,binding,token}'=next_token::text
 AND octet_length(request_json::text)<=1200000 AND octet_length(result_values::text)<=1200000
 AND (prior_values IS NULL OR octet_length(prior_values::text)<=1200000)
 AND octet_length(fx_evidence::text)<=50000) IS TRUE)
);
ALTER TABLE mmh_budget_b29_private.originals ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_budget_b29_private.write_permits ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_budget_b29_private.operation_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_budget_b29_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;

CREATE FUNCTION mmh_budget_b29_private.project_originals(
  binding jsonb, old_accounting jsonb, old_metadata jsonb,
  leaf_edits jsonb, allowed_codes text[], trusted_rates jsonb, next_token uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE
  k text; e jsonb; old_e jsonb; entry jsonb; old_originals jsonb:='{}';
  originals jsonb:='{}'; amounts jsonb:='{}'; touched jsonb:='{}';
  accounting_code text; src text; old_minor numeric; new_minor numeric;
  source_rate numeric; target_rate numeric; changed boolean:=false;
  max_minor constant numeric:=9007199254740991;
BEGIN
  IF (jsonb_typeof(binding)='object'
      AND binding ?& ARRAY['owner','month','token','categoryRevision','accountingCurrency']
      AND binding-ARRAY['owner','month','token','categoryRevision','accountingCurrency']='{}'::jsonb
      AND (binding->>'owner')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
      AND (binding->>'token')::uuid<>'00000000-0000-0000-0000-000000000000'::uuid
      AND binding->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$'
      AND jsonb_typeof(binding->'categoryRevision')='number'
      AND binding->>'categoryRevision'~'^[1-9][0-9]{0,15}$'
      AND (binding->>'categoryRevision')::numeric<=max_minor
      AND next_token IS NOT NULL AND next_token<>'00000000-0000-0000-0000-000000000000'::uuid
      AND next_token<>(binding->>'token')::uuid
      AND jsonb_typeof(old_accounting)='object' AND jsonb_typeof(leaf_edits)='array'
      AND jsonb_typeof(trusted_rates)='object' AND cardinality(allowed_codes)>0
      AND octet_length(old_accounting::text)<=500000 AND octet_length(leaf_edits::text)<=500000
      AND (SELECT count(*) FROM jsonb_object_keys(old_accounting))<=2000
      AND jsonb_array_length(leaf_edits) BETWEEN 1 AND 2000) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  accounting_code:=binding->>'accountingCurrency';
  IF (accounting_code~'^[A-Z]{3}$' AND accounting_code=ANY(allowed_codes)) IS DISTINCT FROM true THEN RETURN NULL; END IF;

  IF old_metadata IS NOT NULL THEN
    IF (jsonb_typeof(old_metadata)='object' AND old_metadata ?& ARRAY['version','binding','leaves','accountingMinorByLeaf']
        AND old_metadata-ARRAY['version','binding','leaves','accountingMinorByLeaf']='{}'::jsonb
        AND old_metadata->'version'='1'::jsonb AND old_metadata->'binding'=binding
        AND old_metadata->'accountingMinorByLeaf'=old_accounting
        AND jsonb_typeof(old_metadata->'leaves')='object'
        AND octet_length(old_metadata::text)<=500000
        AND (SELECT count(*) FROM jsonb_object_keys(old_metadata->'leaves'))=
            (SELECT count(*) FROM jsonb_object_keys(old_accounting))) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  END IF;

  FOR k, e IN SELECT key,value FROM jsonb_each(old_accounting) LOOP
    IF (length(k) BETWEEN 1 AND 1600 AND jsonb_typeof(e)='number' AND e::text~'^[0-9]{1,16}$'
        AND e::text::numeric<=max_minor) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    old_minor:=e::text::numeric;
    old_e:=CASE WHEN old_metadata IS NULL THEN jsonb_build_object('amountMinor',old_minor,'currency',accounting_code)
      ELSE old_metadata->'leaves'->k END;
    IF (jsonb_typeof(old_e)='object' AND old_e ?& ARRAY['amountMinor','currency']
        AND old_e-ARRAY['amountMinor','currency']='{}'::jsonb
        AND jsonb_typeof(old_e->'amountMinor')='number' AND old_e->>'amountMinor'~'^[0-9]{1,16}$'
        AND (old_e->>'amountMinor')::numeric<=max_minor
        AND old_e->>'currency'~'^[A-Z]{3}$' AND (old_e->>'currency')=ANY(allowed_codes)
        AND ((old_e->>'amountMinor')::numeric=0)=(old_minor=0)
        AND ((old_e->>'currency')<>accounting_code OR (old_e->>'amountMinor')::numeric=old_minor)) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    old_originals:=old_originals||jsonb_build_object(k,old_e);
  END LOOP;
  originals:=old_originals; amounts:=old_accounting;

  FOR e IN SELECT value FROM jsonb_array_elements(leaf_edits) LOOP
    k:=e->>'id'; src:=e->>'currency';
    IF (jsonb_typeof(e)='object' AND e ?& ARRAY['id','amountMinor','currency']
        AND e-ARRAY['id','amountMinor','currency']='{}'::jsonb
        AND old_accounting ? k AND NOT(touched ? k)
        AND src~'^[A-Z]{3}$' AND src=ANY(allowed_codes)
        AND jsonb_typeof(e->'amountMinor')='number' AND e->>'amountMinor'~'^[0-9]{1,16}$'
        AND (e->>'amountMinor')::numeric<=max_minor) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    touched:=touched||jsonb_build_object(k,true);
    entry:=e-'id';
    IF entry=old_originals->k THEN CONTINUE; END IF;
    changed:=true; new_minor:=(entry->>'amountMinor')::numeric;
    IF new_minor>0 AND src<>accounting_code THEN
      IF (src='USD' OR jsonb_typeof(trusted_rates->src)='number') IS DISTINCT FROM true
        OR (accounting_code='USD' OR jsonb_typeof(trusted_rates->accounting_code)='number') IS DISTINCT FROM true THEN RETURN NULL; END IF;
      source_rate:=CASE WHEN src='USD' THEN 1 ELSE (trusted_rates->>src)::numeric END;
      target_rate:=CASE WHEN accounting_code='USD' THEN 1 ELSE (trusted_rates->>accounting_code)::numeric END;
      IF (source_rate>0 AND target_rate>0 AND source_rate<=1000000000000 AND target_rate<=1000000000000
          AND scale(source_rate)<=18 AND scale(target_rate)<=18) IS DISTINCT FROM true THEN RETURN NULL; END IF;
      new_minor:=div(2*new_minor*target_rate+source_rate,2*source_rate);
      IF new_minor=0 OR new_minor>max_minor THEN RETURN NULL; END IF;
    END IF;
    originals:=originals||jsonb_build_object(k,entry);
    amounts:=amounts||jsonb_build_object(k,new_minor);
  END LOOP;
  IF NOT changed OR (SELECT coalesce(sum(value::text::numeric),0) FROM jsonb_each(amounts))>max_minor THEN RETURN NULL; END IF;
  entry:=jsonb_build_object('version',1,'binding',binding||jsonb_build_object('token',next_token),
    'leaves',originals,'accountingMinorByLeaf',amounts);
  IF octet_length(entry::text)>500000 THEN RETURN NULL; END IF;
  RETURN entry;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $fn$;

CREATE FUNCTION mmh_budget_b29_private.build_patch(
  trusted_binding jsonb, trusted_tree jsonb, old_row jsonb, req jsonb,
  trusted_codes text[], trusted_rates jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $build$
DECLARE
  kind text; create_mode boolean; k text; node jsonb; grp text; label text; parent_key text;
  old_alloc jsonb; old_exp jsonb; old_personal jsonb; old_monthly numeric;
  old_originals jsonb; old_accounting jsonb:='{}'; next_originals jsonb;
  next_amounts jsonb; sums jsonb:='{}'; alloc jsonb:='{}'; exp jsonb:='{}'; per jsonb:='{}';
  lookup jsonb:='{}'; value_minor numeric; tok uuid; op uuid; prior uuid;
  rev numeric; monthly numeric:=0; patch jsonb; metadata jsonb; count_depth integer;
  old_child jsonb; expected jsonb; bmonth text; cur text;
BEGIN
  IF (jsonb_typeof(trusted_binding)='object' AND jsonb_typeof(req)='object'
      AND octet_length(req::text)<=1200000
      AND req ?& ARRAY['version','kind','owner','month','currency','operationId','expected','edits','patch']
      AND req-ARRAY['version','kind','owner','month','currency','operationId','expected','edits','patch']='{}'::jsonb
      AND req->'version'='2'::jsonb
      AND req->>'owner'=trusted_binding->>'owner' AND req->>'month'=trusted_binding->>'month'
      AND req->>'currency'=trusted_binding->>'accountingCurrency'
      AND jsonb_typeof(req->'expected')='object' AND jsonb_typeof(req->'patch')='object') IS DISTINCT FROM true THEN RETURN NULL; END IF;
  kind:=req->>'kind'; create_mode:=kind='independent-create';
  IF kind IS NULL OR kind NOT IN ('independent-create','independent-edit')
     OR create_mode IS DISTINCT FROM (old_row IS NULL) THEN RETURN NULL; END IF;
  bmonth:=trusted_binding->>'month'; cur:=trusted_binding->>'accountingCurrency';
  prior:=(trusted_binding->>'token')::uuid; tok:=(req#>>'{patch,budget_write_token}')::uuid; op:=(req->>'operationId')::uuid;
  IF op IS NULL OR tok IS NULL OR prior IS NULL OR op IN (tok,prior,'00000000-0000-0000-0000-000000000000'::uuid)
     OR tok IN (prior,'00000000-0000-0000-0000-000000000000'::uuid) THEN RETURN NULL; END IF;
  expected:=jsonb_build_object('owner',trusted_binding->>'owner','month',bmonth,'currency',cur,'categoryRevision',trusted_binding->'categoryRevision');
  IF create_mode THEN
    expected:=expected||jsonb_build_object('rowAbsent',true); rev:=0;
    old_alloc:='{}';old_exp:='{}';old_personal:='{}';old_monthly:=0;
  ELSE
    IF (jsonb_typeof(old_row)='object' AND old_row->>'user_id'=trusted_binding->>'owner'
      AND old_row->>'budget_month'=bmonth||'-01' AND old_row->>'currency'=cur
      AND old_row->>'budget_write_token'=prior::text AND old_row->'budget_expected_token'='null'::jsonb
      AND old_row->>'budget_rollup_mode'='leaf-rollup-v1' AND old_row ? 'budget_originals_b29'
      AND jsonb_typeof(old_row->'monthly_amount')='number') IS DISTINCT FROM true THEN RETURN NULL; END IF;
    old_child:=old_row->'m004_child_budget';
    IF (jsonb_typeof(old_child)='object' AND old_child ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
      AND old_child-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']='{}'::jsonb
      AND old_child->'version'='1'::jsonb AND old_child->>'owner'=trusted_binding->>'owner'
      AND old_child->>'month'=bmonth AND old_child->>'currency'=cur AND old_child->>'parentToken'=prior::text
      AND old_child->'categoryRevision'=trusted_binding->'categoryRevision'
      AND jsonb_typeof(old_child->'revision')='number' AND old_child->>'revision'~'^[1-9][0-9]{0,15}$'
      AND (old_child->>'revision')::numeric<9007199254740991) IS DISTINCT FROM true THEN RETURN NULL; END IF;
    rev:=(old_child->>'revision')::numeric;
    expected:=expected||jsonb_build_object('token',prior,'revision',rev);
    old_alloc:=old_child->'allocations';old_exp:=old_row->'category_budgets';old_personal:=old_row->'personal_category_budgets';
    old_monthly:=(old_row->>'monthly_amount')::numeric;old_originals:=nullif(old_row->'budget_originals_b29','null'::jsonb);
  END IF;
  IF req->'expected' IS DISTINCT FROM expected
     OR mmh_budget_b27_private.check_totals(trusted_tree,old_alloc,old_exp,old_personal,old_monthly) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  FOR node IN SELECT value FROM jsonb_array_elements(trusted_tree) LOOP
    k:=node->>'id';lookup:=lookup||jsonb_build_object(k,node);
    IF (node->>'archived')::boolean OR EXISTS(SELECT 1 FROM jsonb_array_elements(trusted_tree) x WHERE x->>'parent'=k) THEN CONTINUE; END IF;
    IF node->>'parent' IS NULL THEN
      value_minor:=trunc(coalesce(((CASE node->>'group' WHEN 'Expense' THEN old_exp ELSE old_personal END) ->> (node->>'name'))::numeric*100,0));
    ELSE value_minor:=coalesce((old_alloc->>k)::numeric,0); END IF;
    old_accounting:=old_accounting||jsonb_build_object(k,value_minor);
  END LOOP;
  next_originals:=mmh_budget_b29_private.project_originals(trusted_binding,old_accounting,old_originals,req->'edits',trusted_codes,trusted_rates,tok);
  IF next_originals IS NULL THEN RETURN NULL; END IF;
  next_amounts:=next_originals->'accountingMinorByLeaf';
  -- Aggregate leaf amounts up the verified category tree, not a client subtotal.
  FOR k,value_minor IN SELECT key,value::text::numeric FROM jsonb_each(next_amounts) LOOP
    parent_key:=k;count_depth:=0;
    WHILE parent_key IS NOT NULL LOOP
      count_depth:=count_depth+1;
      IF count_depth>65 OR NOT (lookup ? parent_key) THEN RETURN NULL; END IF;
      sums:=sums||jsonb_build_object(parent_key,coalesce((sums->>parent_key)::numeric,0)+value_minor);
      parent_key:=lookup->parent_key->>'parent';
    END LOOP;
  END LOOP;
  FOR k,node IN SELECT key,value FROM jsonb_each(lookup) LOOP
    value_minor:=coalesce((sums->>k)::numeric,0);
    IF value_minor=0 THEN CONTINUE; END IF;
    IF node->>'parent' IS NOT NULL THEN alloc:=alloc||jsonb_build_object(k,value_minor);
    ELSIF node->>'group'='Expense' THEN exp:=exp||jsonb_build_object(node->>'name',value_minor/100);monthly:=monthly+value_minor/100;
    ELSE per:=per||jsonb_build_object(node->>'name',value_minor/100); END IF;
  END LOOP;
  IF create_mode AND next_amounts='{}'::jsonb OR create_mode AND (SELECT coalesce(sum(value::text::numeric),0) FROM jsonb_each(next_amounts))=0 THEN RETURN NULL; END IF;
  IF mmh_budget_b27_private.check_totals(trusted_tree,alloc,exp,per,monthly) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  metadata:=jsonb_build_object('version',1,'owner',trusted_binding->>'owner','month',bmonth,'currency',cur,'parentToken',tok,'categoryRevision',trusted_binding->'categoryRevision','revision',rev+1,'allocations',alloc);
  patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',monthly,'category_budgets',exp,'personal_category_budgets',per,
    'budget_expected_token',CASE WHEN create_mode THEN NULL::uuid ELSE prior END,'budget_write_token',tok,'m004_child_budget',metadata,'budget_originals_b29',next_originals);
  IF octet_length(metadata::text)>500000 OR patch IS DISTINCT FROM req->'patch' THEN RETURN NULL; END IF;
  RETURN patch;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $build$;

-- Pure resolver. The wrapper below obtains inputs from one database statement,
-- scoped to the verified session owner; no browser-provided FX is accepted.
CREATE FUNCTION mmh_budget_b29_private.resolve_saved_fx(
 owner_id uuid, requested_codes text[], personal_rows jsonb, legacy_row jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fx$
DECLARE
 c text; m jsonb; n integer; v numeric; source text; evidence jsonb:='{}';
 rates jsonb:='{}'; allowed constant text[]:=ARRAY['USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD'];
BEGIN
 IF owner_id IS NULL OR requested_codes IS NULL OR cardinality(requested_codes) NOT BETWEEN 1 AND 53
 OR NOT(requested_codes <@ allowed) OR array_position(requested_codes,NULL) IS NOT NULL
 OR jsonb_typeof(personal_rows) IS DISTINCT FROM 'array'
 OR jsonb_array_length(personal_rows)>53
 OR (legacy_row IS NOT NULL AND (jsonb_typeof(legacy_row) IS DISTINCT FROM 'object'
 OR legacy_row->>'user_id' IS DISTINCT FROM owner_id::text)) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(personal_rows) q WHERE
  (q->>'user_id'=owner_id::text AND q->>'source'='manual'
   AND q->>'base_code'<q->>'quote_code'
   AND (q->>'base_code'='USD' OR q->>'quote_code'='USD')
   AND jsonb_typeof(q->'rate')='number' AND (q->>'rate')::numeric BETWEEN 0.000000000001 AND 1000000000000
   AND jsonb_typeof(q->'version')='number' AND q->>'version'~'^[1-9][0-9]*$') IS DISTINCT FROM true)
 THEN RETURN NULL; END IF;
 FOREACH c IN ARRAY requested_codes LOOP
  IF c='USD' THEN
   rates:=rates||jsonb_build_object(c,1);evidence:=evidence||jsonb_build_object(c,jsonb_build_object('source','identity'));CONTINUE;
  END IF;
  SELECT count(*) INTO n FROM jsonb_array_elements(personal_rows) q
   WHERE (q->>'base_code'='USD' AND q->>'quote_code'=c) OR (q->>'quote_code'='USD' AND q->>'base_code'=c);
  IF n>1 THEN RETURN NULL; END IF;
  IF n=1 THEN
   SELECT q INTO m FROM jsonb_array_elements(personal_rows) q
    WHERE (q->>'base_code'='USD' AND q->>'quote_code'=c) OR (q->>'quote_code'='USD' AND q->>'base_code'=c);
   v:=CASE WHEN m->>'base_code'='USD' THEN (m->>'rate')::numeric ELSE round(1::numeric/(m->>'rate')::numeric,18) END;
   source:='saved-manual';
   evidence:=evidence||jsonb_build_object(c,jsonb_build_object('source',source,'base',m->>'base_code','quote',m->>'quote_code','version',m->'version','storedRate',m->'rate','updatedAt',m->'updated_at'));
  ELSE
   IF c NOT IN ('THB','MMK','CNY') OR legacy_row IS NULL THEN RETURN NULL; END IF;
   IF jsonb_typeof(legacy_row->('usd_'||lower(c))) IS DISTINCT FROM 'number' THEN RETURN NULL; END IF;
   v:=(legacy_row->>('usd_'||lower(c)))::numeric;
   evidence:=evidence||jsonb_build_object(c,jsonb_build_object('source','saved-legacy','updatedAt',legacy_row->'updated_at','storedRate',v));
  END IF;
  IF (v>0 AND v<=1000000000000 AND scale(v)<=18) IS DISTINCT FROM true THEN RETURN NULL; END IF;
  rates:=rates||jsonb_build_object(c,v);
 END LOOP;
 RETURN jsonb_build_object('rates',rates,'evidence',evidence);
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END $fx$;

CREATE FUNCTION mmh_budget_b29_private.read_saved_fx(requested_codes text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $readfx$
DECLARE o uuid; personal_rows jsonb; legacy_row jsonb;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL THEN RETURN NULL; END IF;
 SELECT
  coalesce((SELECT jsonb_agg(jsonb_build_object('user_id',p.user_id,'base_code',p.base_code,
   'quote_code',p.quote_code,'rate',p.rate,'source',p.source,'version',p.version,'updated_at',p.updated_at))
   FROM public.manual_fx_pairs p WHERE p.user_id=o AND
   ((p.base_code='USD' AND p.quote_code=ANY(requested_codes)) OR (p.quote_code='USD' AND p.base_code=ANY(requested_codes)))),'[]'::jsonb),
  (SELECT jsonb_build_object('user_id',e.user_id,'usd_thb',e.usd_thb,'usd_mmk',e.usd_mmk,'usd_cny',e.usd_cny,'updated_at',e.updated_at)
   FROM public.exchange_rates e WHERE e.user_id=o)
 INTO personal_rows,legacy_row;
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 RETURN mmh_budget_b29_private.resolve_saved_fx(o,requested_codes,personal_rows,legacy_row);
END $readfx$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_budget_b29_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
-- Deliberately no public RPC, writer access, budget triggers, or policies yet.
-- Activation must separately verify trusted FX priority, existing legacy guard
-- dispatch, receipt readback, permissions, and cascade deletion. Market-only
-- rates are not covered by this adapter and must not be silently substituted.
DO $verify$
DECLARE role_name text; f record; t record;
BEGIN
 IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace=to_regnamespace('mmh_budget_b29_private') AND c.relkind='r' AND c.relrowsecurity)<>3
 OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b29_private'))<>4
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='mmh_budget_b29_private')
 THEN RAISE EXCEPTION 'B29 R15 unexpected closed inventory'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','mmh_budget_b27_writer'] LOOP
  IF has_schema_privilege(role_name,'mmh_budget_b29_private','USAGE') OR has_schema_privilege(role_name,'mmh_budget_b29_private','CREATE') THEN RAISE EXCEPTION 'B29 R15 schema permission'; END IF;
  FOR t IN SELECT c.oid FROM pg_class c WHERE c.relnamespace=to_regnamespace('mmh_budget_b29_private') AND c.relkind='r' LOOP
   IF has_table_privilege(role_name,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN RAISE EXCEPTION 'B29 R15 table permission'; END IF;
  END LOOP;
  FOR f IN SELECT p.oid FROM pg_proc p WHERE p.pronamespace=to_regnamespace('mmh_budget_b29_private') LOOP
   IF has_function_privilege(role_name,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'B29 R15 function permission'; END IF;
  END LOOP;
 END LOOP;
END $verify$;

-- R16: private commit/read implementation. No public wrapper or new privileges.
-- The original guards are deliberately NOT replaced by this script. Unless a
-- separately verified guard consumes the exact permit, commit raises and rolls back.
CREATE FUNCTION mmh_budget_b29_private.consume_exact_permit(
 prior_row jsonb, proposed_row jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $permit$
DECLARE o uuid; m date;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN false; END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR proposed_row->>'user_id' IS DISTINCT FROM o::text THEN RETURN false; END IF;
 m:=(proposed_row->>'budget_month')::date;
 -- Atomic compare-and-delete avoids an UPDATE privilege or policy on permits.
 DELETE FROM mmh_budget_b29_private.write_permits x
 WHERE x.owner_id=o AND x.month_key=m
 AND x.transaction_id=pg_current_xact_id()
 AND x.prior_values IS NOT DISTINCT FROM (prior_row-ARRAY['created_at','updated_at'])
 AND x.proposed_values IS NOT DISTINCT FROM (proposed_row-ARRAY['created_at','updated_at'])
 AND x.next_token::text=proposed_row->>'budget_write_token'
 AND mmh_budget_b27_private.session_owner()=o;
 RETURN FOUND;
EXCEPTION WHEN invalid_text_representation OR datetime_field_overflow THEN RETURN false;
END $permit$;

CREATE FUNCTION mmh_budget_b29_private.commit_independent(req jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $commit$
DECLARE
 o uuid; m date; op uuid; tok uuid; prior uuid; kind text; cur text; rev bigint; snap uuid; rec uuid;
 b public.budgets%ROWTYPE; saved public.budgets%ROWTYPE;
 originals mmh_budget_b29_private.originals%ROWTYPE;
 receipt mmh_budget_b29_private.operation_receipts%ROWTYPE;
 graph jsonb; nested jsonb; locked jsonb; binding jsonb; old_full jsonb; prior_clean jsonb;
 patch jsonb; proposed jsonb; expected_saved jsonb; actual_saved jsonb; fx jsonb;
 needed text[]; allowed constant text[]:=ARRAY['USD','THB','MMK','CNY','AMD','JPY','KRW','KPW','HKD','MOP','TWD','MNT','BND','IDR','KHR','LAK','MYR','PHP','SGD','VND','AFN','BDT','BTN','INR','LKR','MVR','NPR','PKR','KGS','KZT','TJS','TMT','UZS','AZN','GEL','AED','BHD','ILS','IQD','IRR','JOD','KWD','LBP','OMR','QAR','SAR','SYP','TRY','YER','EUR','RUB','EGP','AUD'];
 found_old boolean; found_orig boolean;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' THEN RETURN jsonb_build_object('status','denied'); END IF;
 o:=mmh_budget_b27_private.session_owner();
 IF o IS NULL OR (jsonb_typeof(req)='object' AND req->'version'='2'::jsonb
 AND req->>'owner'=o::text AND req->>'month'~'^[0-9]{4}-(0[1-9]|1[0-2])$'
 AND req->>'kind' IN ('independent-create','independent-edit') AND req->>'currency'=ANY(allowed)
 AND jsonb_typeof(req->'edits')='array' AND jsonb_typeof(req->'patch')='object'
 AND octet_length(req::text)<=1200000) IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 m:=((req->>'month')||'-01')::date; op:=(req->>'operationId')::uuid;
 tok:=(req#>>'{patch,budget_write_token}')::uuid; kind:=req->>'kind';cur:=req->>'currency';
 IF op IS NULL OR tok IS NULL OR op=tok OR op='00000000-0000-0000-0000-000000000000'::uuid
 OR tok='00000000-0000-0000-0000-000000000000'::uuid THEN RETURN jsonb_build_object('status','denied'); END IF;
 -- Existing B28 lock order: budget row, then configuration. First inserts
 -- are protected by the existing unique key; conflicts do not retry.
 SELECT * INTO b FROM public.budgets x WHERE x.user_id=o AND x.budget_month=m FOR UPDATE;
 found_old:=FOUND;
 SELECT * INTO receipt FROM mmh_budget_b29_private.operation_receipts x WHERE x.owner_id=o AND x.operation_id=op;
 IF FOUND THEN
  IF receipt.request_json IS DISTINCT FROM req OR mmh_budget_b27_private.session_owner() IS DISTINCT FROM o
   THEN RETURN jsonb_build_object('status','conflict'); END IF;
  RETURN jsonb_build_object('status','committed','owner',o,'month',to_char(m,'YYYY-MM'),'currency',receipt.result_values->>'currency',
   'operationId',op,'kind',receipt.operation_kind,'nextToken',receipt.next_token,'categoryRevision',receipt.category_revision,
   'receiptId',receipt.receipt_id,'snapshotId',receipt.snapshot_id,'snapshotCaptured',receipt.snapshot_id IS NOT NULL);
 END IF;
 IF (kind='independent-create')=found_old THEN RETURN jsonb_build_object('status','conflict'); END IF;
 SELECT x.config->'txHierarchyV11',x.subcategories_m004 INTO graph,nested
 FROM public.personal_configuration x WHERE x.user_id=o;
 IF NOT FOUND OR jsonb_typeof(graph) IS DISTINCT FROM 'object' OR jsonb_typeof(nested) IS DISTINCT FROM 'object'
 THEN RETURN jsonb_build_object('status','conflict'); END IF;
 locked:=mmh_budget_b27_private.locked_catalog(o,graph,nested);
 IF locked IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
 rev:=(locked->>'categoryRevision')::bigint;
 IF found_old THEN
  IF b.currency IS DISTINCT FROM cur THEN RETURN jsonb_build_object('status','conflict'); END IF;
  SELECT * INTO originals FROM mmh_budget_b29_private.originals x WHERE x.owner_id=o AND x.month_key=m FOR UPDATE;
  found_orig:=FOUND;
  IF found_orig AND originals.budget_token IS DISTINCT FROM b.budget_write_token THEN RETURN jsonb_build_object('status','conflict'); END IF;
  prior:=b.budget_write_token;prior_clean:=to_jsonb(b)-ARRAY['created_at','updated_at'];
  old_full:=to_jsonb(b)||jsonb_build_object('budget_originals_b29',originals.metadata);
 ELSE
  prior:=gen_random_uuid();old_full:=NULL;prior_clean:=NULL;
 END IF;
 binding:=jsonb_build_object('owner',o,'month',to_char(m,'YYYY-MM'),'token',prior,
  'categoryRevision',rev,'accountingCurrency',cur);
 -- Only codes needed by positive cross-currency edits. Same-currency/zero
 -- edits do not depend on market availability. The server selects saved rates.
 IF jsonb_array_length(req->'edits') NOT BETWEEN 1 AND 2000 THEN RETURN jsonb_build_object('status','denied'); END IF;
 SELECT array_agg(DISTINCT v ORDER BY v) INTO needed FROM (
  SELECT 'USD'::text AS v
  UNION ALL
  SELECT e->>'currency' FROM jsonb_array_elements(req->'edits') e
   WHERE jsonb_typeof(e->'amountMinor')='number' AND (e->>'amountMinor')::numeric>0 AND e->>'currency'<>cur
  UNION ALL
  SELECT cur WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(req->'edits') e
   WHERE jsonb_typeof(e->'amountMinor')='number' AND (e->>'amountMinor')::numeric>0 AND e->>'currency'<>cur)
 ) x;
 fx:=mmh_budget_b29_private.read_saved_fx(needed);
 IF fx IS NULL THEN RETURN jsonb_build_object('status','rate-unavailable'); END IF;
 patch:=mmh_budget_b29_private.build_patch(binding,locked->'tree',old_full,req,allowed,fx->'rates');
 IF patch IS NULL THEN RETURN jsonb_build_object('status','review-required'); END IF;
 proposed:=jsonb_build_object('user_id',o,'budget_month',m,'currency',cur)||(patch-'budget_originals_b29');
 expected_saved:=jsonb_set(proposed,'{budget_expected_token}','null'::jsonb);
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RETURN jsonb_build_object('status','denied'); END IF;
 INSERT INTO mmh_budget_b29_private.write_permits(owner_id,month_key,operation_id,transaction_id,prior_values,proposed_values,next_token)
 VALUES(o,m,op,pg_current_xact_id(),prior_clean,proposed,tok);
 -- Existing triggers stay active. A separately reviewed dispatch must invoke
 -- consume_exact_permit on the pre-consumption row; no bypass is installed here.
 IF found_old THEN
  snap:=gen_random_uuid();
  UPDATE public.budgets x SET monthly_amount=(patch->>'monthly_amount')::numeric,
   category_budgets=patch->'category_budgets',personal_category_budgets=patch->'personal_category_budgets',
   budget_write_token=tok,budget_expected_token=prior,m004_child_budget=patch->'m004_child_budget',budget_rollup_mode='leaf-rollup-v1'
   WHERE x.user_id=o AND x.budget_month=m AND x.budget_write_token=prior RETURNING * INTO saved;
  IF NOT FOUND THEN RAISE EXCEPTION 'B29 write conflict' USING ERRCODE='40001'; END IF;
 ELSE
  INSERT INTO public.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,
   budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode)
  VALUES(o,m,cur,(patch->>'monthly_amount')::numeric,patch->'category_budgets',patch->'personal_category_budgets',
   tok,NULL,patch->'m004_child_budget','leaf-rollup-v1') RETURNING * INTO saved;
 END IF;
 IF (to_jsonb(saved)-ARRAY['created_at','updated_at']) IS DISTINCT FROM expected_saved
 OR EXISTS(SELECT 1 FROM mmh_budget_b29_private.write_permits x WHERE x.owner_id=o AND x.month_key=m)
 OR mmh_budget_b27_private.session_owner() IS DISTINCT FROM o
 THEN RAISE EXCEPTION 'B29 guard not integrated or readback mismatch' USING ERRCODE='23514'; END IF;
 INSERT INTO mmh_budget_b29_private.originals(owner_id,month_key,budget_token,metadata)
 VALUES(o,m,tok,patch->'budget_originals_b29')
 ON CONFLICT(owner_id,month_key) DO UPDATE SET budget_token=excluded.budget_token,metadata=excluded.metadata;
 SELECT to_jsonb(x)||jsonb_build_object('budget_originals_b29',a.metadata) INTO actual_saved
 FROM public.budgets x JOIN mmh_budget_b29_private.originals a ON a.owner_id=x.user_id AND a.month_key=x.budget_month
 WHERE x.user_id=o AND x.budget_month=m AND x.budget_write_token=tok AND a.budget_token=tok;
 IF actual_saved IS DISTINCT FROM (to_jsonb(saved)||jsonb_build_object('budget_originals_b29',patch->'budget_originals_b29'))
 OR mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RAISE EXCEPTION 'B29 sidecar readback' USING ERRCODE='23514'; END IF;
 rec:=gen_random_uuid();
 INSERT INTO mmh_budget_b29_private.operation_receipts(owner_id,month_key,operation_id,receipt_id,operation_kind,next_token,category_revision,request_json,result_values,snapshot_id,prior_values,fx_evidence)
 VALUES(o,m,op,rec,kind,tok,rev,req,actual_saved,snap,old_full,fx->'evidence');
 RETURN jsonb_build_object('status','committed','owner',o,'month',to_char(m,'YYYY-MM'),'currency',cur,
  'operationId',op,'kind',kind,'nextToken',tok,'categoryRevision',rev,'receiptId',rec,'snapshotId',snap,'snapshotCaptured',snap IS NOT NULL);
EXCEPTION WHEN unique_violation OR serialization_failure OR deadlock_detected THEN RETURN jsonb_build_object('status','conflict');
 WHEN invalid_text_representation OR datetime_field_overflow OR numeric_value_out_of_range THEN RETURN jsonb_build_object('status','denied');
END $commit$;

CREATE FUNCTION mmh_budget_b29_private.read_independent_receipt(operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $receipt$
DECLARE o uuid; r mmh_budget_b29_private.operation_receipts%ROWTYPE; merged jsonb; rec jsonb;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR operation IS NULL THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();IF o IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO r FROM mmh_budget_b29_private.operation_receipts x WHERE x.owner_id=o AND x.operation_id=operation;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT to_jsonb(b)||jsonb_build_object('budget_originals_b29',a.metadata) INTO merged
 FROM public.budgets b JOIN mmh_budget_b29_private.originals a ON a.owner_id=b.user_id AND a.month_key=b.budget_month
 WHERE b.user_id=o AND b.budget_month=r.month_key AND a.budget_token=b.budget_write_token;
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 rec:=jsonb_build_object('status','committed','owner',o,'month',to_char(r.month_key,'YYYY-MM'),'currency',r.result_values->>'currency',
 'operationId',r.operation_id,'kind',r.operation_kind,'nextToken',r.next_token,'categoryRevision',r.category_revision,
 'receiptId',r.receipt_id,'snapshotId',r.snapshot_id,'snapshotCaptured',r.snapshot_id IS NOT NULL);
 RETURN jsonb_build_object('receipt',rec,'row',merged,'currentMatches',(merged=r.result_values) IS TRUE);
END $receipt$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_budget_b29_private FROM PUBLIC,anon,authenticated,service_role,authenticator,mmh_budget_b27_writer;
DO $r16_verify$
DECLARE role_name text; f record;
BEGIN
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_budget_b29_private'))<>7 THEN RAISE EXCEPTION 'R16 function inventory'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_budget_b29_private') AND prosecdef) THEN RAISE EXCEPTION 'R16 unexpected definer'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','mmh_budget_b27_writer'] LOOP
  IF has_schema_privilege(role_name,'mmh_budget_b29_private','USAGE') THEN RAISE EXCEPTION 'R16 closed schema'; END IF;
  FOR f IN SELECT oid FROM pg_proc WHERE pronamespace=to_regnamespace('mmh_budget_b29_private') LOOP
   IF has_function_privilege(role_name,f.oid,'EXECUTE') THEN RAISE EXCEPTION 'R16 closed function'; END IF;
  END LOOP;
 END LOOP;
END $r16_verify$;

-- R17 REVIEW ONLY: integrates exact permit validation into the known B28 guard.
-- Public functions remain ungranted. No production execution is authorized.
-- Requires exact B28 guard baseline, production-equivalent fixture for testing.

-- Sidecar existence is checked under the existing writer's owner-scoped RLS.
-- The writer role is the existing NOLOGIN/NOBYPASSRLS role. Only narrowly scoped
-- table privileges are proposed; no role membership, SET ROLE or auth changes.
GRANT USAGE ON SCHEMA mmh_budget_b29_private TO mmh_budget_b27_writer;
GRANT SELECT,INSERT ON mmh_budget_b29_private.originals TO mmh_budget_b27_writer;
GRANT UPDATE(budget_token,metadata) ON mmh_budget_b29_private.originals TO mmh_budget_b27_writer;
GRANT SELECT,INSERT,DELETE ON mmh_budget_b29_private.write_permits TO mmh_budget_b27_writer;
GRANT SELECT,INSERT ON mmh_budget_b29_private.operation_receipts TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_budget_b29_private.project_originals(jsonb,jsonb,jsonb,jsonb,text[],jsonb,uuid),
 mmh_budget_b29_private.build_patch(jsonb,jsonb,jsonb,jsonb,text[],jsonb),
 mmh_budget_b29_private.resolve_saved_fx(uuid,text[],jsonb,jsonb),
 mmh_budget_b29_private.read_saved_fx(text[]),
 mmh_budget_b29_private.consume_exact_permit(jsonb,jsonb),
 mmh_budget_b29_private.commit_independent(jsonb),
 mmh_budget_b29_private.read_independent_receipt(uuid)
 TO mmh_budget_b27_writer;
-- Owner-bound policies reuse the existing session_owner() (session and MFA).
CREATE POLICY b29_originals_read ON mmh_budget_b29_private.originals FOR SELECT TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b29_originals_insert ON mmh_budget_b29_private.originals FOR INSERT TO mmh_budget_b27_writer
 WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b29_originals_update ON mmh_budget_b29_private.originals FOR UPDATE TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()))
 WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b29_permits_read ON mmh_budget_b29_private.write_permits FOR SELECT TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND transaction_id=pg_current_xact_id());
CREATE POLICY b29_permits_insert ON mmh_budget_b29_private.write_permits FOR INSERT TO mmh_budget_b27_writer
 WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND transaction_id=pg_current_xact_id());
CREATE POLICY b29_permits_delete ON mmh_budget_b29_private.write_permits FOR DELETE TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()) AND transaction_id=pg_current_xact_id());
CREATE POLICY b29_receipts_read ON mmh_budget_b29_private.operation_receipts FOR SELECT TO mmh_budget_b27_writer
 USING(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b29_receipts_insert ON mmh_budget_b29_private.operation_receipts FOR INSERT TO mmh_budget_b27_writer
 WITH CHECK(owner_id=(SELECT mmh_budget_b27_private.session_owner()));
-- Read only owner-saved FX; do not modify the Exchange data or policies of
-- existing roles. These additions are subject to separate permission tests.
GRANT SELECT(user_id,base_code,quote_code,rate,source,version,updated_at)
 ON public.manual_fx_pairs TO mmh_budget_b27_writer;
GRANT SELECT(user_id,usd_thb,usd_mmk,usd_cny,updated_at)
 ON public.exchange_rates TO mmh_budget_b27_writer;
CREATE POLICY b29_saved_manual_read ON public.manual_fx_pairs FOR SELECT TO mmh_budget_b27_writer
 USING(user_id=(SELECT mmh_budget_b27_private.session_owner()));
CREATE POLICY b29_saved_legacy_read ON public.exchange_rates FOR SELECT TO mmh_budget_b27_writer
 USING(user_id=(SELECT mmh_budget_b27_private.session_owner()));

-- Exact source insertion. Preserve original B28 branch and existing m003 guard.
-- This only changes the writer branch: a verified permit authorizes the B29
-- projection; any sidecar row without a valid permit is rejected. No direct
-- caller can invoke this route or set a permit. Ordinary B28 rows fall through.

-- Insert before the verified complete B27 dispatch, preserving its original bytes.
DO $r27_dispatch$
DECLARE
 target oid:='m003_budget_guard_private.m004_child_guard()'::regprocedure;
 d text:=pg_get_functiondef(target);
 old_dispatch text:=E'\nBEGIN\n'||$r51addition$
 -- B27 dispatch: never trust a client-supplied mode as authorization.
 -- The original legacy body below remains byte-for-byte intact.
 IF TG_OP='INSERT' THEN
  IF ( (NEW.budget_rollup_mode='legacy' AND current_user<>'mmh_budget_b27_writer') OR (NEW.budget_rollup_mode='leaf-rollup-v1' AND current_user='mmh_budget_b27_writer') ) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'B27 unauthorized budget mode' USING ERRCODE='42501';
  END IF;
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF mmh_budget_b27_private.validate_write(NULL,to_jsonb(NEW),'create') IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 rollup insert invalid' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_OP='UPDATE' THEN
  IF ( (OLD.budget_rollup_mode='legacy' AND NEW.budget_rollup_mode='legacy' AND current_user<>'mmh_budget_b27_writer') OR (OLD.budget_rollup_mode IN ('legacy','leaf-rollup-v1') AND NEW.budget_rollup_mode='leaf-rollup-v1' AND current_user='mmh_budget_b27_writer') ) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'B27 protected mode transition' USING ERRCODE='42501';
  END IF;
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF mmh_budget_b27_private.validate_write(to_jsonb(OLD),to_jsonb(NEW),CASE OLD.budget_rollup_mode WHEN 'legacy' THEN 'convert' ELSE 'edit' END) IS DISTINCT FROM true THEN RAISE EXCEPTION 'B27 rollup update invalid' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_OP='DELETE' AND OLD.budget_rollup_mode='leaf-rollup-v1' THEN
  -- Keep the existing trusted account deletion condition; ordinary delete is forbidden.
  IF current_user='postgres' AND pg_trigger_depth()>1 THEN
   IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'B27 protected budget delete' USING ERRCODE='23514';
 END IF;
$r51addition$||E'\n IF TG_OP=''DELETE'' THEN';
 new_dispatch text:=E'\nBEGIN\n'||$b29$
 -- B29 private write permit. Existing B28 paths below remain intact.
 IF TG_OP IN ('INSERT','UPDATE') AND current_user='mmh_budget_b27_writer' THEN
  IF NEW.budget_rollup_mode='leaf-rollup-v1' THEN
   IF TG_OP='INSERT' THEN
    IF mmh_budget_b29_private.consume_exact_permit(NULL,to_jsonb(NEW)) IS TRUE THEN RETURN NEW; END IF;
   ELSE
    IF OLD.user_id IS DISTINCT FROM NEW.user_id OR OLD.budget_month IS DISTINCT FROM NEW.budget_month THEN
     RAISE EXCEPTION 'B29 budget identity change' USING ERRCODE='42501';
    END IF;
    IF OLD.budget_rollup_mode='leaf-rollup-v1' AND
     mmh_budget_b29_private.consume_exact_permit(to_jsonb(OLD),to_jsonb(NEW)) IS TRUE THEN RETURN NEW; END IF;
    IF EXISTS(SELECT 1 FROM mmh_budget_b29_private.originals a WHERE a.owner_id=OLD.user_id AND a.month_key=OLD.budget_month) THEN
     RAISE EXCEPTION 'B29 original amounts protected' USING ERRCODE='42501';
    END IF;
   END IF;
  END IF;
 END IF;
$b29$||substring(old_dispatch FROM length(E'\nBEGIN\n')+1);
 next_def text;
 old_catalog jsonb;
BEGIN
 IF (length(d)-length(replace(d,old_dispatch,'')))/length(old_dispatch)<>1
 THEN RAISE EXCEPTION 'R27 exact guard baseline mismatch'; END IF;
 SELECT to_jsonb(p)-ARRAY['prosrc','probin','prosqlbody'] INTO old_catalog FROM pg_proc p WHERE p.oid=target;
 next_def:=replace(d,old_dispatch,new_dispatch);
 IF replace(next_def,new_dispatch,old_dispatch) IS DISTINCT FROM d
 THEN RAISE EXCEPTION 'R27 original guard not preserved'; END IF;
 EXECUTE next_def;
 IF pg_get_functiondef(target) IS DISTINCT FROM next_def
 OR (SELECT to_jsonb(p)-ARRAY['prosrc','probin','prosqlbody'] FROM pg_proc p WHERE p.oid=target) IS DISTINCT FROM old_catalog
 OR replace(pg_get_functiondef(target),new_dispatch,old_dispatch) IS DISTINCT FROM d
 THEN RAISE EXCEPTION 'R27 exact guard readback'; END IF;
END $r27_dispatch$;
-- Owner-scoped merged read, without altering the public.budgets row shape.
CREATE FUNCTION mmh_budget_b29_private.read_budget(p_month date)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $read$
DECLARE o uuid; b public.budgets%ROWTYPE; a mmh_budget_b29_private.originals%ROWTYPE;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR p_month IS NULL OR extract(day from p_month)<>1 THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner(); IF o IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO b FROM public.budgets x WHERE x.user_id=o AND x.budget_month=p_month FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not-set','owner',o,'month',to_char(p_month,'YYYY-MM')); END IF;
 SELECT * INTO a FROM mmh_budget_b29_private.originals x WHERE x.owner_id=o AND x.month_key=p_month;
 IF FOUND AND a.budget_token IS DISTINCT FROM b.budget_write_token THEN RETURN jsonb_build_object('status','conflict'); END IF;
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('status','ready','row',to_jsonb(b)||jsonb_build_object('budget_originals_b29',a.metadata));
END $read$;
REVOKE ALL ON FUNCTION mmh_budget_b29_private.read_budget(date) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION mmh_budget_b29_private.read_budget(date) TO mmh_budget_b27_writer;


CREATE FUNCTION mmh_budget_b29_private.quote_saved_fx(p_month date,p_currency text,p_codes text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $quote$
DECLARE o uuid; fx jsonb; cur text;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR p_month IS NULL OR extract(day from p_month)<>1
 OR p_currency IS NULL OR p_currency!~'^[A-Z]{3}$' OR p_codes IS NULL
 OR cardinality(p_codes) NOT BETWEEN 1 AND 53 OR array_position(p_codes,NULL) IS NOT NULL
 OR NOT('USD'=ANY(p_codes)) THEN RETURN NULL; END IF;
 o:=mmh_budget_b27_private.session_owner();IF o IS NULL THEN RETURN NULL; END IF;
 SELECT b.currency INTO cur FROM public.budgets b WHERE b.user_id=o AND b.budget_month=p_month;
 IF FOUND AND cur IS DISTINCT FROM p_currency THEN RETURN NULL; END IF;
 fx:=mmh_budget_b29_private.read_saved_fx(p_codes);
 IF fx IS NULL OR mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('status','ready','owner',o,'month',to_char(p_month,'YYYY-MM'),'currency',p_currency,
 'rates',fx->'rates','evidence',fx->'evidence');
END $quote$;
REVOKE ALL ON FUNCTION mmh_budget_b29_private.quote_saved_fx(date,text,text[]) FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT EXECUTE ON FUNCTION mmh_budget_b29_private.quote_saved_fx(date,text,text[]) TO mmh_budget_b27_writer;


-- Temporarily create the four wrappers under the same NOLOGIN writer, not postgres.
CREATE TEMP TABLE r47_membership_baseline ON COMMIT DROP AS SELECT * FROM pg_auth_members;
CREATE TEMP TABLE r47_schema_baseline ON COMMIT DROP AS SELECT nspacl FROM pg_namespace WHERE nspname='public';
GRANT mmh_budget_b27_writer TO postgres WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA public TO mmh_budget_b27_writer;
SET LOCAL ROLE mmh_budget_b27_writer;
CREATE FUNCTION public.b29_commit_once(req jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $rpc$
 SELECT mmh_budget_b29_private.commit_independent(req)
$rpc$;
CREATE FUNCTION public.b29_read_receipt(operation uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $rpc$
 SELECT mmh_budget_b29_private.read_independent_receipt(operation)
$rpc$;
CREATE FUNCTION public.b29_read_budget(p_month date) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $rpc$
 SELECT mmh_budget_b29_private.read_budget(p_month)
$rpc$;
CREATE FUNCTION public.b29_read_saved_fx(p_month date,p_currency text,p_codes text[]) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $rpc$
 SELECT mmh_budget_b29_private.quote_saved_fx(p_month,p_currency,p_codes)
$rpc$;
REVOKE ALL ON FUNCTION public.b29_commit_once(jsonb),public.b29_read_receipt(uuid),public.b29_read_budget(date),public.b29_read_saved_fx(date,text,text[]) FROM PUBLIC,anon,authenticated,service_role,authenticator,postgres;
GRANT EXECUTE ON FUNCTION public.b29_commit_once(jsonb),public.b29_read_receipt(uuid),public.b29_read_budget(date),public.b29_read_saved_fx(date,text,text[]) TO authenticated;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM mmh_budget_b27_writer RESTRICT;
REVOKE mmh_budget_b27_writer FROM postgres GRANTED BY postgres RESTRICT;
DO $r47_boundary$
DECLARE r text;
BEGIN
 IF EXISTS(SELECT * FROM pg_temp.r47_membership_baseline EXCEPT SELECT * FROM pg_auth_members)
 OR EXISTS(SELECT * FROM pg_auth_members EXCEPT SELECT * FROM pg_temp.r47_membership_baseline)
 OR (SELECT nspacl FROM pg_temp.r47_schema_baseline) IS DISTINCT FROM (SELECT nspacl FROM pg_namespace WHERE nspname='public')
 OR has_schema_privilege('mmh_budget_b27_writer','public','CREATE') OR pg_has_role('postgres','mmh_budget_b27_writer','SET')
 OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx') AND p.proowner='mmh_budget_b27_writer'::regrole AND p.prosecdef AND p.proconfig @> ARRAY['search_path=""'] AND has_function_privilege('authenticated',p.oid,'EXECUTE'))<>4
 THEN RAISE EXCEPTION 'R47 forwarding or restoration boundary'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','service_role','authenticator'] LOOP
 IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=to_regnamespace('public') AND p.proname IN ('b29_commit_once','b29_read_receipt','b29_read_budget','b29_read_saved_fx') AND has_function_privilege(r,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'R47 unauthorized RPC'; END IF;
 END LOOP;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','authenticator'] LOOP
 IF has_schema_privilege(r,'mmh_budget_b29_private','USAGE') OR pg_has_role(r,'mmh_budget_b27_writer','MEMBER') THEN RAISE EXCEPTION 'R47 private boundary'; END IF;
 END LOOP;
END $r47_boundary$;
CREATE TEMP TABLE mmh_r70_ledger_before ON COMMIT DROP AS
 SELECT count(*) AS row_count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\n' ORDER BY t.id),'')) AS row_hash
 FROM public.transactions t WHERE t.user_id IN ('4a4cbd51-4121-433f-8880-d0e1020be389'::uuid,'b254cca5-af95-4a0e-abe2-9e7f1e3899c7'::uuid);
DO $r18_fixture$
DECLARE
 o uuid:='4a4cbd51-4121-433f-8880-d0e1020be389'; other uuid:='b254cca5-af95-4a0e-abe2-9e7f1e3899c7';
 sid uuid; claims jsonb; g jsonb; n jsonb; old_cfg jsonb;
BEGIN
 IF current_user<>'postgres' OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='m004_test_budget_owner')
 OR EXISTS(SELECT 1 FROM public.budgets WHERE user_id IN (o,other) AND budget_month IN ('2099-11-01','2099-12-01')) THEN RAISE EXCEPTION 'R18 fixture scope'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=o AND u.email_confirmed_at IS NOT NULL AND u.is_anonymous IS FALSE AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now()))
 OR EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=o AND f.status::text='verified') THEN RAISE EXCEPTION 'R18 non-MFA test identity'; END IF;
 SELECT s.id INTO sid FROM auth.sessions s WHERE s.user_id=o AND (s.not_after IS NULL OR s.not_after>now()) ORDER BY s.id LIMIT 1;
 IF sid IS NULL THEN RAISE EXCEPTION 'R18 existing session required'; END IF;
 claims:=jsonb_build_object('sub',o::text,'role','authenticated','aal','aal1','is_anonymous',false,'session_id',sid::text);
 PERFORM set_config('request.jwt.claims',claims::text,true);
 PERFORM set_config('request.jwt.claim',claims::text,true);
 PERFORM set_config('request.jwt.claim.sub',o::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RAISE EXCEPTION 'R18 verified existing session'; END IF;
 SELECT pc.config INTO old_cfg FROM public.personal_configuration pc WHERE pc.user_id=o AND pc.subcategories_m004 IS NULL FOR UPDATE;
 IF NOT FOUND OR jsonb_typeof(old_cfg) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'R18 unused nested fixture required'; END IF;
 g:=jsonb_build_object('version',1,'ownerId',o::text,
 'types','[{"id":"e","label":"Expense","ledgerType":"Expense","archived":false}]'::jsonb,
 'transactions','[{"id":"x","label":"Expense","parentId":"e","kindId":"Expense|Expense","archived":false},{"id":"p","label":"Personal","parentId":"e","kindId":"Expense|Personal","archived":false}]'::jsonb,
 'categories','[{"id":"d","parentId":"x","ledgerGroup":"Expense","label":"Dining","archived":false},{"id":"s","parentId":"x","ledgerGroup":"Expense","label":"Shopping","archived":false},{"id":"a","parentId":"x","ledgerGroup":"Expense","label":"Snacks","archived":true},{"id":"r","parentId":"p","ledgerGroup":"Personal","label":"Other","archived":false}]'::jsonb);
 n:=jsonb_build_object('version',1,'owner',o::text,'revision',1,'links','[]'::jsonb,'roots',jsonb_build_array(jsonb_build_object('ids','{"type":"e","transaction":"x","category":"d"}'::jsonb,'tree',jsonb_build_object('owner',o::text,'nodes',jsonb_build_array(
 jsonb_build_object('owner',o::text,'id','m','parent',NULL,'root','{"type":"Expense","transaction":"Nested","category":"Root"}'::jsonb,'name','Meals','archived',false,'order',0),
 jsonb_build_object('owner',o::text,'id','b','parent','m','root','{"type":"Expense","transaction":"Nested","category":"Root"}'::jsonb,'name','Breakfast','archived',false,'order',1))))));
 UPDATE public.personal_configuration pc SET config=jsonb_set(pc.config,'{txHierarchyV11}',g,true),subcategories_m004=n,updated_at=greatest(clock_timestamp(),pc.updated_at+interval '1 microsecond') WHERE pc.user_id=o AND pc.subcategories_m004 IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'R18 fixture config'; END IF;
 -- Old-client legacy row; no existing financial data overwritten.
 INSERT INTO public.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token)
 VALUES(o,'2099-11-01','THB',25,'{"Snacks":20,"Shopping":5}'::jsonb,'{"Other":2}'::jsonb,'11111111-1111-4111-8111-111111111111');
END $r18_fixture$;

-- A new synthetic manual pair only; fail closed if the test owner already has it.
DO $r47_fx$
DECLARE o uuid:='4a4cbd51-4121-433f-8880-d0e1020be389';
BEGIN
 IF EXISTS(SELECT 1 FROM public.manual_fx_pairs WHERE user_id=o AND base_code='JPY' AND quote_code='USD') THEN RAISE EXCEPTION 'R47 synthetic pair already exists'; END IF;
 INSERT INTO public.manual_fx_pairs(user_id,base_code,quote_code,rate,source,version,created_at,updated_at)
 VALUES(o,'JPY','USD',0.01,'manual',1,transaction_timestamp(),transaction_timestamp());
END $r47_fx$;
SET LOCAL ROLE authenticated;
DO $r47_create$
DECLARE o uuid:='4a4cbd51-4121-433f-8880-d0e1020be389'; other uuid:='b254cca5-af95-4a0e-abe2-9e7f1e3899c7';
 tok uuid:='a1000000-0000-4000-8000-000000000001'; op uuid:='a2000000-0000-4000-8000-000000000001';
 breakfast text:='["e","x","d","b"]'; meals text:='["e","x","d","m"]'; shopping text:='["e","x","s"]'; personal text:='["e","p","r"]';
 q jsonb; req jsonb; patch jsonb; r jsonb; row1 jsonb; metadata jsonb; claims jsonb; bad jsonb;
BEGIN
 IF current_user<>'authenticated' OR auth.uid() IS DISTINCT FROM o THEN RAISE EXCEPTION 'R47 identity'; END IF;
 IF public.b29_read_budget('2099-12-01')->>'status' IS DISTINCT FROM 'not-set' THEN RAISE EXCEPTION 'R47 verified absence'; END IF;
 q:=public.b29_read_saved_fx('2099-12-01','USD',ARRAY['USD','JPY']);
 IF q#>'{rates,JPY}' IS DISTINCT FROM '100'::jsonb OR q#>>'{evidence,JPY,source}' IS DISTINCT FROM 'saved-manual' THEN RAISE EXCEPTION 'R47 manual inverse quote'; END IF;
 metadata:=jsonb_build_object('version',1,'binding',jsonb_build_object('owner',o,'month','2099-12','token',tok,'categoryRevision',1,'accountingCurrency','USD'),
 'leaves',jsonb_build_object(breakfast,jsonb_build_object('amountMinor',10000,'currency','JPY'),shopping,jsonb_build_object('amountMinor',0,'currency','USD'),personal,jsonb_build_object('amountMinor',200,'currency','USD')),
 'accountingMinorByLeaf',jsonb_build_object(breakfast,100,shopping,0,personal,200));
 patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',1,'category_budgets','{"Dining":1}'::jsonb,'personal_category_budgets','{"Other":2}'::jsonb,'budget_expected_token',NULL,'budget_write_token',tok,
 'm004_child_budget',jsonb_build_object('version',1,'owner',o,'month','2099-12','currency','USD','parentToken',tok,'categoryRevision',1,'revision',1,'allocations',jsonb_build_object(breakfast,100,meals,100)),'budget_originals_b29',metadata);
 req:=jsonb_build_object('version',2,'kind','independent-create','owner',o,'month','2099-12','currency','USD','operationId',op,'expected',jsonb_build_object('owner',o,'month','2099-12','currency','USD','categoryRevision',1,'rowAbsent',true),'edits',jsonb_build_array(jsonb_build_object('id',breakfast,'amountMinor',10000,'currency','JPY'),jsonb_build_object('id',personal,'amountMinor',200,'currency','USD')),'patch',patch);
 bad:=jsonb_set(req,'{patch,monthly_amount}','9');
 IF public.b29_commit_once(bad)->>'status' IS DISTINCT FROM 'review-required' THEN RAISE EXCEPTION 'R47 tampered total'; END IF;
 IF public.b29_read_budget('2099-12-01')->>'status' IS DISTINCT FROM 'not-set' OR public.b29_read_receipt(op) IS NOT NULL THEN RAISE EXCEPTION 'R47 rejected write unchanged'; END IF;
 r:=public.b29_commit_once(req);IF r->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R47 create status %',r->>'status'; END IF;
 row1:=public.b29_read_budget('2099-12-01')->'row';
 IF row1->'budget_originals_b29' IS DISTINCT FROM metadata OR row1->'monthly_amount' IS DISTINCT FROM '1'::jsonb OR row1->'personal_category_budgets' IS DISTINCT FROM '{"Other":2}'::jsonb THEN RAISE EXCEPTION 'R47 exact original readback'; END IF;
 IF public.b29_read_receipt(op)->'currentMatches' IS DISTINCT FROM 'true'::jsonb OR public.b29_read_receipt(op)#>'{receipt,snapshotId}' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'R47 create receipt'; END IF;
 IF public.b29_commit_once(req) IS DISTINCT FROM r THEN RAISE EXCEPTION 'R47 exact replay receipt'; END IF;
 IF public.b29_commit_once(jsonb_set(req,'{patch,monthly_amount}','2'))->>'status' IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'R47 tampered replay'; END IF;
 IF public.b29_read_saved_fx('2099-12-01','JPY',ARRAY['USD','JPY']) IS NOT NULL THEN RAISE EXCEPTION 'R47 accounting currency binding'; END IF;
 claims:=current_setting('request.jwt.claims')::jsonb;
 bad:=jsonb_build_object('sub',other,'role','authenticated','aal','aal2','is_anonymous',false);
 PERFORM set_config('request.jwt.claims',bad::text,true);PERFORM set_config('request.jwt.claim',bad::text,true);PERFORM set_config('request.jwt.claim.sub',other::text,true);
 IF public.b29_read_budget('2099-12-01') IS NOT NULL OR public.b29_read_receipt(op) IS NOT NULL OR public.b29_read_saved_fx('2099-12-01','USD',ARRAY['USD','JPY']) IS NOT NULL OR public.b29_commit_once(req)->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'R47 invalid session cross-owner'; END IF;
 PERFORM set_config('request.jwt.claims',claims::text,true);PERFORM set_config('request.jwt.claim',claims::text,true);PERFORM set_config('request.jwt.claim.sub',o::text,true);
 IF public.b29_read_budget('2099-12-01')->'row' IS DISTINCT FROM row1 THEN RAISE EXCEPTION 'R47 restored identity'; END IF;
END $r47_create$;
RESET ROLE;
UPDATE public.manual_fx_pairs SET rate=0.005,version=2,updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond')
 WHERE user_id='4a4cbd51-4121-433f-8880-d0e1020be389' AND base_code='JPY' AND quote_code='USD' AND rate=0.01 AND version=1;
SET LOCAL ROLE authenticated;
DO $r47_edit$
DECLARE o uuid:='4a4cbd51-4121-433f-8880-d0e1020be389';
 prior uuid:='a1000000-0000-4000-8000-000000000001'; tok uuid:='a1000000-0000-4000-8000-000000000002';
 op uuid:='a2000000-0000-4000-8000-000000000002'; oldop uuid:='a2000000-0000-4000-8000-000000000001';
 breakfast text:='["e","x","d","b"]'; shopping text:='["e","x","s"]'; personal text:='["e","p","r"]';
 row1 jsonb; q jsonb; meta jsonb; child jsonb; patch jsonb; req jsonb; stale jsonb; r jsonb; row2 jsonb; oldreq jsonb;
BEGIN
 row1:=public.b29_read_budget('2099-12-01')->'row';
 q:=public.b29_read_saved_fx('2099-12-01','USD',ARRAY['USD','JPY']);
 IF q#>'{rates,JPY}' IS DISTINCT FROM '200'::jsonb THEN RAISE EXCEPTION 'R47 changed rate'; END IF;
 meta:=jsonb_set(row1->'budget_originals_b29','{binding,token}',to_jsonb(tok));
 meta:=jsonb_set(meta,ARRAY['leaves',shopping],jsonb_build_object('amountMinor',20000,'currency','JPY'));
 meta:=jsonb_set(meta,ARRAY['accountingMinorByLeaf',shopping],'100');
 child:=(row1->'m004_child_budget')||jsonb_build_object('parentToken',tok,'revision',2);
 patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',2,'category_budgets','{"Dining":1,"Shopping":1}'::jsonb,'personal_category_budgets','{"Other":2}'::jsonb,'budget_expected_token',prior,'budget_write_token',tok,'m004_child_budget',child,'budget_originals_b29',meta);
 req:=jsonb_build_object('version',2,'kind','independent-edit','owner',o,'month','2099-12','currency','USD','operationId',op,'expected',jsonb_build_object('owner',o,'month','2099-12','currency','USD','categoryRevision',1,'token',prior,'revision',1),'edits',jsonb_build_array(jsonb_build_object('id',shopping,'amountMinor',20000,'currency','JPY')),'patch',patch);
 stale:=jsonb_set(jsonb_set(jsonb_set(req,'{patch,monthly_amount}','3'),'{patch,category_budgets,Shopping}','2'),ARRAY['patch','budget_originals_b29','accountingMinorByLeaf',shopping],'200');
 IF public.b29_commit_once(stale)->>'status' IS DISTINCT FROM 'review-required' THEN RAISE EXCEPTION 'R47 stale quote'; END IF;
 IF public.b29_read_budget('2099-12-01')->'row' IS DISTINCT FROM row1 OR public.b29_read_receipt(op) IS NOT NULL THEN RAISE EXCEPTION 'R47 stale quote unchanged'; END IF;
 r:=public.b29_commit_once(req);
 IF r->>'status' IS DISTINCT FROM 'committed' OR r->'snapshotCaptured' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'R47 edit status %',r->>'status'; END IF;
 row2:=public.b29_read_budget('2099-12-01')->'row';
 IF row2->'budget_originals_b29' IS DISTINCT FROM meta OR row2#>ARRAY['budget_originals_b29','accountingMinorByLeaf',breakfast] IS DISTINCT FROM '100'::jsonb THEN RAISE EXCEPTION 'R47 unchanged leaf and new original'; END IF;
 IF public.b29_read_receipt(op)->'currentMatches' IS DISTINCT FROM 'true'::jsonb OR public.b29_read_receipt(oldop)->'currentMatches' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'R47 receipt history'; END IF;
 IF (public.b29_commit_once(jsonb_set(req,'{operationId}','"a2000000-0000-4000-8000-000000000003"'))->>'status' IN ('review-required','conflict')) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R47 stale token'; END IF;
 -- An old B28 edit cannot overwrite a B29 sidecar.
 oldreq:=jsonb_build_object('version',1,'kind','edit','owner',o,'month','2099-12','currency','USD','operationId','a2000000-0000-4000-8000-000000000004','expected',jsonb_build_object('owner',o,'month','2099-12','currency','USD','categoryRevision',1,'token',tok,'revision',2),'patch',(patch-'budget_originals_b29')||jsonb_build_object('budget_expected_token',tok,'budget_write_token','a1000000-0000-4000-8000-000000000004','monthly_amount',3,'category_budgets','{"Dining":1,"Shopping":2}'::jsonb,'m004_child_budget',child||jsonb_build_object('parentToken','a1000000-0000-4000-8000-000000000004','revision',3)));
 BEGIN
  r:=public.b28_commit_once(oldreq,NULL);
  IF r->>'status'='committed' THEN RAISE EXCEPTION 'R47 legacy overwrite'; END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.b29_read_budget('2099-12-01')->'row' IS DISTINCT FROM row2 THEN RAISE EXCEPTION 'R47 old writer changed originals'; END IF;
END $r47_edit$;
RESET ROLE;
DO $r47_evidence$
BEGIN
 IF (SELECT count(*) FROM mmh_budget_b29_private.originals)<>1 OR (SELECT count(*) FROM mmh_budget_b29_private.operation_receipts)<>2 OR EXISTS(SELECT 1 FROM mmh_budget_b29_private.write_permits) THEN RAISE EXCEPTION 'R47 evidence inventory'; END IF;
 IF EXISTS((SELECT row_count,row_hash FROM pg_temp.mmh_r70_ledger_before) EXCEPT (SELECT count(*),md5(coalesce(string_agg(to_jsonb(t)::text,E'\n' ORDER BY t.id),'')) FROM public.transactions t WHERE t.user_id IN ('4a4cbd51-4121-433f-8880-d0e1020be389'::uuid,'b254cca5-af95-4a0e-abe2-9e7f1e3899c7'::uuid))) THEN RAISE EXCEPTION 'R47 ledger changed'; END IF;
END $r47_evidence$;
SELECT jsonb_build_object('suite','B29 R47','status','staging-integration-passed','created',1,'edited',1,'receipts',2,'real_guard',true,'signed_rest',false,'production_n10',false) AS r47_result;
ROLLBACK;
