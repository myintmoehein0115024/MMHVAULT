-- B27 R10 review-only installation candidate for Auth-Staging. NOT a migration.
-- All operations within one transaction, ending in ROLLBACK.
-- No member records read or changed by the assertions. No API exposed.
-- Existing guards/policies are not replaced; new storage is intentionally CLOSED.
BEGIN;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='3s';
DO $pre$
BEGIN
 IF current_database() IS NULL OR to_regclass('public.budgets') IS NULL OR to_regclass('public.personal_configuration') IS NULL THEN RAISE EXCEPTION 'R10 missing baseline'; END IF;
 IF md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759' THEN RAISE EXCEPTION 'R10 unexpected staging baseline'; END IF;
 IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='mmh_budget_b27_private')
 OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.budgets'::regclass AND attname='budget_rollup_mode' AND NOT attisdropped) THEN RAISE EXCEPTION 'R10 existing candidate objects'; END IF;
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
 operation_kind text NOT NULL CHECK(operation_kind IN ('create','convert','edit')),
 currency text NOT NULL,
 next_token uuid NOT NULL,
 category_revision bigint NOT NULL CHECK(category_revision BETWEEN 1 AND 9007199254740991),
 result_values jsonb NOT NULL CHECK(jsonb_typeof(result_values)='object'),
 snapshot_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,operation_id),
 UNIQUE(owner_id,receipt_id),
 FOREIGN KEY(owner_id,month_key,operation_id,snapshot_id) REFERENCES mmh_budget_b27_private.recovery_snapshots(owner_id,month_key,operation_id,snapshot_id),
 CHECK((operation_kind='convert')=(snapshot_id IS NOT NULL))
);
ALTER TABLE mmh_budget_b27_private.review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_budget_b27_private.recovery_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE mmh_budget_b27_private.operation_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA mmh_budget_b27_private FROM PUBLIC, anon, authenticated, service_role;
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

-- Real typed, read-only adapter. Not granted/exposed or invoked by this script.
-- Existing-row callers must first hold the budget row lock, matching the old
-- budget-trigger -> configuration lock order. Creation requires separate
-- conflict/deadlock validation, not an assumed safe reversed lock order.
CREATE FUNCTION mmh_budget_b27_private.locked_catalog(p_owner uuid,p_graph jsonb,p_nested jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE current_graph jsonb; current_nested jsonb; tree jsonb;
BEGIN
 IF auth.uid() IS DISTINCT FROM p_owner OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN NULL; END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO current_graph,current_nested
 FROM public.personal_configuration pc WHERE pc.user_id=p_owner FOR SHARE;
 IF NOT FOUND OR current_graph IS DISTINCT FROM p_graph OR current_nested IS DISTINCT FROM p_nested THEN RETURN NULL; END IF;
 tree:=mmh_budget_b27_private.catalog(p_owner,jsonb_build_object('txHierarchyV11',current_graph),current_nested);
 IF tree IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('tree',tree,'categoryRevision',current_nested->'revision');
END $fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_budget_b27_private FROM PUBLIC, anon, authenticated, service_role;
-- Metadata-only assertions. Do not query or change member rows.
DO $checks$
DECLARE schema_oid oid; n int; member_role text;
BEGIN
 SELECT oid INTO schema_oid FROM pg_namespace WHERE nspname='mmh_budget_b27_private';
 IF schema_oid IS NULL THEN RAISE EXCEPTION 'R10 private schema'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.budgets'::regclass AND attname='budget_rollup_mode' AND attnotnull AND atthasdef AND NOT attisdropped) THEN RAISE EXCEPTION 'R10 legacy default'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed' AND contype='c' AND pg_get_constraintdef(oid) LIKE '%budget_rollup_mode = ''legacy''%') THEN RAISE EXCEPTION 'R10 closed check'; END IF;
 IF (SELECT count(*) FROM pg_class WHERE relnamespace=schema_oid AND relkind='r')<>3 THEN RAISE EXCEPTION 'R10 private tables'; END IF;
 IF (SELECT count(*) FROM pg_class WHERE relnamespace=schema_oid AND relkind='r' AND relrowsecurity)<>3 THEN RAISE EXCEPTION 'R10 private RLS'; END IF;
 IF EXISTS(SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace=schema_oid) THEN RAISE EXCEPTION 'R10 unexpected policies'; END IF;
 IF (SELECT count(*) FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid WHERE c.relnamespace=schema_oid AND con.contype='f' AND con.confrelid='auth.users'::regclass AND con.confdeltype='c')<>3 THEN RAISE EXCEPTION 'R10 owner cascade'; END IF;
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=schema_oid AND NOT prosecdef)<>2 THEN RAISE EXCEPTION 'R10 invoker functions'; END IF;
 FOR member_role IN SELECT unnest(ARRAY['anon','authenticated','service_role']) LOOP
  IF has_schema_privilege(member_role,schema_oid,'USAGE') OR has_schema_privilege(member_role,schema_oid,'CREATE') THEN RAISE EXCEPTION 'R10 schema ACL'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace=schema_oid AND c.relkind='r' AND (has_table_privilege(member_role,c.oid,'SELECT') OR has_table_privilege(member_role,c.oid,'INSERT') OR has_table_privilege(member_role,c.oid,'UPDATE') OR has_table_privilege(member_role,c.oid,'DELETE'))) THEN RAISE EXCEPTION 'R10 table ACL'; END IF;
  IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=schema_oid AND has_function_privilege(member_role,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'R10 function ACL'; END IF;
 END LOOP;
 IF md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a'
 OR md5(pg_get_functiondef('public.m004_config_guard()'::regprocedure)) IS DISTINCT FROM 'a27f4cf5c9b324b60a0fad445727c587'
 OR md5(pg_get_functiondef('mmh_m004_r3_security.session_access_ok()'::regprocedure)) IS DISTINCT FROM '9432b9395413d091c6d6a2e0a21fe759' THEN RAISE EXCEPTION 'R10 original guards'; END IF;
END $checks$;
SELECT 'B27 R10 closed storage metadata checks passed' AS result;
ROLLBACK;
