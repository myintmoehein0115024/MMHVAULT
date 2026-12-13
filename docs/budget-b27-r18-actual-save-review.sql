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

-- R12 typed save candidate. No privilege grant, no trigger replacement.
-- Hard closed by both the original CHECK and an independent code gate.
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
 -- Do not allow archived or unmapped old allocations to disappear during conversion.
 FOR k IN SELECT x FROM jsonb_object_keys(old_alloc) j(x) LOOP
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(tree) j(x) WHERE x->>'id'=k AND x->>'parent' IS NOT NULL AND x->'archived'='false'::jsonb)
  OR jsonb_typeof(old_alloc->k) IS DISTINCT FROM 'number' OR old_alloc->>k !~ '^[1-9][0-9]{0,15}$'
  OR (old_alloc->>k)::numeric>9007199254740991 THEN RETURN false; END IF;
 END LOOP;
 FOR grp IN SELECT x FROM unnest(ARRAY['Expense','Personal']) j(x) LOOP
  old_map:=CASE grp WHEN 'Expense' THEN old_row->'category_budgets' ELSE old_row->'personal_category_budgets' END;
  FOR label IN SELECT x FROM jsonb_object_keys(old_map) j(x) LOOP
   IF jsonb_typeof(old_map->label) IS DISTINCT FROM 'number' OR (old_map->>label)::numeric<0
   OR (old_map->>label)::numeric*100<>trunc((old_map->>label)::numeric*100)
   OR (old_map->>label)::numeric*100>9007199254740991 THEN RETURN false; END IF;
   IF (old_map->>label)::numeric>0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(tree) j(x)
    WHERE x->>'name'=label AND x->>'group'=grp AND x->>'parent' IS NULL AND x->'archived'='false'::jsonb) THEN RETURN false; END IF;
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
 o:=auth.uid();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true
 OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR (p_request->>'owner') IS DISTINCT FROM o::text
 OR p_request->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(p_request->'expected') IS DISTINCT FROM 'object'
 OR jsonb_typeof(p_request->'patch') IS DISTINCT FROM 'object'
 OR (p_request->>'month' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$') IS DISTINCT FROM true THEN RETURN jsonb_build_object('status','denied'); END IF;
 m:=(p_request->>'month'||'-01')::date; kind:=p_request->>'kind'; cur:=p_request->>'currency';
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
 o:=auth.uid();
 IF o IS NULL OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN NULL; END IF;
 SELECT * INTO r FROM mmh_budget_b27_private.operation_receipts x WHERE x.owner_id=o AND x.operation_id=p_operation;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO current_row FROM public.budgets b WHERE b.user_id=o AND b.budget_month=r.month_key;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('receipt',jsonb_build_object('status','committed','operationId',r.operation_id,'receiptId',r.receipt_id,'owner',o,
 'month',to_char(r.month_key,'YYYY-MM'),'currency',r.currency,'kind',r.operation_kind,'nextToken',r.next_token,'categoryRevision',r.category_revision,
 'snapshotId',r.snapshot_id,'snapshotCaptured',r.snapshot_id IS NOT NULL),'row',to_jsonb(current_row),'currentMatches',to_jsonb(current_row)=r.result_values);
END $read$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_budget_b27_private FROM PUBLIC, anon, authenticated, service_role;
DO $r12_checks$
DECLARE s oid; member_role text;
BEGIN
 SELECT oid INTO s FROM pg_namespace WHERE nspname='mmh_budget_b27_private';
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=s AND NOT prosecdef)<>6 THEN RAISE EXCEPTION 'R12 invoker count'; END IF;
 IF mmh_budget_b27_private.commit_candidate(NULL,NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb THEN RAISE EXCEPTION 'R12 write closed'; END IF;
 IF mmh_budget_b27_private.read_candidate_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb THEN RAISE EXCEPTION 'R12 receipt closed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed') THEN RAISE EXCEPTION 'R12 mode closed'; END IF;
 FOR member_role IN SELECT unnest(ARRAY['anon','authenticated','service_role']) LOOP
  IF EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=s AND has_function_privilege(member_role,p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'R12 function ACL'; END IF;
 END LOOP;
 IF md5(pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure)) IS DISTINCT FROM 'b86383d425575c3df878229e392b822f'
 OR md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a' THEN RAISE EXCEPTION 'R12 legacy guards unchanged'; END IF;
END $r12_checks$;
SELECT 'B27 R12 closed typed interface checks passed' AS result;

-- R14: candidate trigger dispatch; role is deliberately NOT created/granted here.
CREATE FUNCTION mmh_budget_b27_private.route_mode(p_op text,p_role text,p_old text,p_new text)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $route$
 SELECT CASE
 WHEN p_op='INSERT' AND p_old IS NULL AND p_new='legacy' AND p_role<>'mmh_budget_b27_writer' THEN 'legacy'
 WHEN p_op='UPDATE' AND p_old='legacy' AND p_new='legacy' AND p_role<>'mmh_budget_b27_writer' THEN 'legacy'
 WHEN p_op='INSERT' AND p_old IS NULL AND p_new='leaf-rollup-v1' AND p_role='mmh_budget_b27_writer' THEN 'rollup'
 WHEN p_op='UPDATE' AND p_old IN ('legacy','leaf-rollup-v1') AND p_new='leaf-rollup-v1' AND p_role='mmh_budget_b27_writer' THEN 'rollup'
 ELSE 'deny' END
$route$;
CREATE FUNCTION mmh_budget_b27_private.validate_write(p_old jsonb,p_new jsonb,p_kind text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $validate$
DECLARE
 o uuid; meta jsonb; cfg jsonb; nested jsonb; graph jsonb; tree jsonb; rev bigint;
 old_clean jsonb; new_clean jsonb; total numeric; v_month_key date; next_token uuid;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR mmh_m004_r3_security.session_access_ok() IS DISTINCT FROM true THEN RETURN false; END IF;
 o:=auth.uid();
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
-- No public execute grants. Legacy callers need only route_mode's pure
-- dispatch; calling it never authorizes a write by itself. To avoid widening
-- their schema access, the trigger embeds the identical dispatch below.
REVOKE ALL ON FUNCTION mmh_budget_b27_private.route_mode(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION mmh_budget_b27_private.validate_write(jsonb,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;

-- Exact staging legacy trigger body with a closed, dedicated-role dispatch prefix.
CREATE OR REPLACE FUNCTION m003_budget_guard_private.m004_child_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v jsonb; oldv jsonb; cfg jsonb; nested jsonb; graph jsonb;
 part jsonb; ids jsonb; t jsonb; q jsonb; c jsonb; n jsonb; a jsonb;
 catalog jsonb:='{}'::jsonb; caps jsonb:='{}'::jsonb; sums jsonb:='{}'::jsonb;
 k text; pk text; rootkey text; bucket text; grp text; label text; value jsonb;
 val numeric; prior numeric; total numeric; cap numeric; depth int; cnt int:=0; matches int;
 archived boolean; ancestor text; root_archived boolean; financial_changed boolean;
BEGIN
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
 IF TG_OP='DELETE' THEN
  IF OLD.m004_child_budget IS NOT NULL THEN
   IF current_user='postgres' AND pg_trigger_depth()>1 THEN
    IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=OLD.user_id) THEN RETURN OLD; END IF;
   END IF;
   RAISE EXCEPTION 'M004 protected budget delete' USING ERRCODE='23514';
  END IF;
  RETURN OLD;
 END IF;
 v:=NEW.m004_child_budget;
 IF TG_OP='INSERT' THEN
  IF v IS NOT NULL THEN RAISE EXCEPTION 'M004 save parent first' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 oldv:=OLD.m004_child_budget;
 IF v IS NULL THEN
  IF oldv IS NOT NULL THEN RAISE EXCEPTION 'M004 allocation reset refused' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF current_user<>'authenticated' OR auth.uid() IS DISTINCT FROM NEW.user_id
 OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated' OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2'
 THEN RAISE EXCEPTION 'M004 owner/MFA required' USING ERRCODE='42501'; END IF;
 IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.budget_month IS DISTINCT FROM OLD.budget_month
 OR NEW.budget_expected_token IS DISTINCT FROM OLD.budget_write_token
 OR NEW.budget_write_token IS NOT DISTINCT FROM OLD.budget_write_token
 OR NEW.budget_write_token='00000000-0000-0000-0000-000000000000'::uuid
 OR NEW.currency IS DISTINCT FROM OLD.currency
 THEN RAISE EXCEPTION 'M004 parent version/currency conflict' USING ERRCODE='23514'; END IF;
 IF (jsonb_typeof(v)='object' AND v ?& ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations']
 AND (v-ARRAY['version','owner','month','currency','parentToken','categoryRevision','revision','allocations'])='{}'::jsonb
 AND v->'version'='1'::jsonb AND v->>'owner'=NEW.user_id::text
 AND v->>'month'=to_char(NEW.budget_month,'YYYY-MM') AND extract(day FROM NEW.budget_month)=1
 AND v->>'currency'=NEW.currency AND v->>'parentToken'=NEW.budget_write_token::text
 AND jsonb_typeof(v->'revision')='number' AND v->>'revision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(v->'categoryRevision')='number' AND v->>'categoryRevision'~'^[1-9][0-9]{0,15}$'
 AND jsonb_typeof(v->'allocations')='object' AND octet_length(v::text)<=500000) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'M004 budget metadata invalid' USING ERRCODE='23514'; END IF;
 IF (v->>'revision')::numeric>9007199254740991 OR (v->>'categoryRevision')::numeric>9007199254740991
 OR (SELECT count(*) FROM jsonb_object_keys(v->'allocations'))>2000
 OR (v->>'revision')::numeric IS DISTINCT FROM coalesce((oldv->>'revision')::numeric,0)+1
 THEN RAISE EXCEPTION 'M004 budget revision/capacity invalid' USING ERRCODE='23514'; END IF;
 IF oldv IS NOT NULL AND (oldv->>'parentToken' IS DISTINCT FROM OLD.budget_write_token::text
 OR (oldv->>'categoryRevision')::numeric>(v->>'categoryRevision')::numeric)
 THEN RAISE EXCEPTION 'M004 stale category rebase' USING ERRCODE='23514'; END IF;
 financial_changed:=(NEW.monthly_amount,NEW.category_budgets,NEW.personal_category_budgets) IS DISTINCT FROM (OLD.monthly_amount,OLD.category_budgets,OLD.personal_category_budgets);
 -- Category-only reconciliation: identical allocation map and financial fields.
 -- The configuration guard separately pins the historical canonical root and ancestry.
 IF oldv IS NOT NULL AND oldv->'categoryRevision' IS DISTINCT FROM v->'categoryRevision'
 AND (financial_changed OR v->'allocations' IS DISTINCT FROM oldv->'allocations')
 THEN RAISE EXCEPTION 'M004 category rebase must preserve amounts' USING ERRCODE='23514'; END IF;
 IF financial_changed AND (oldv IS NULL OR v->'allocations' IS DISTINCT FROM oldv->'allocations')
 THEN RAISE EXCEPTION 'M004 parent change must retain child allocations' USING ERRCODE='23514'; END IF;
 IF jsonb_typeof(NEW.category_budgets) IS DISTINCT FROM 'object' OR jsonb_typeof(NEW.personal_category_budgets) IS DISTINCT FROM 'object'
 OR EXISTS(SELECT 1 FROM jsonb_each(NEW.category_budgets||'{}'::jsonb) j WHERE CASE WHEN jsonb_typeof(j.value)='number' THEN (j.value::text)::numeric<0 ELSE true END)
 OR EXISTS(SELECT 1 FROM jsonb_each(NEW.personal_category_budgets) j WHERE CASE WHEN jsonb_typeof(j.value)='number' THEN (j.value::text)::numeric<0 ELSE true END)
 THEN RAISE EXCEPTION 'M004 invalid parent maps' USING ERRCODE='23514'; END IF;
 SELECT pc.config,pc.subcategories_m004 INTO cfg,nested FROM public.personal_configuration pc WHERE pc.user_id=NEW.user_id FOR SHARE;
 IF NOT FOUND OR (jsonb_typeof(nested)='object' AND nested->'version'='1'::jsonb AND nested->>'owner'=NEW.user_id::text
 AND nested->'revision'=v->'categoryRevision' AND jsonb_typeof(nested->'roots')='array' AND nested->'links'='[]'::jsonb) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'M004 cloud category changed' USING ERRCODE='23514'; END IF;
 graph:=cfg->'txHierarchyV11';
 IF (jsonb_typeof(graph)='object' AND graph->'version'='1'::jsonb AND graph->>'ownerId'=NEW.user_id::text
 AND jsonb_typeof(graph->'types')='array' AND jsonb_typeof(graph->'transactions')='array' AND jsonb_typeof(graph->'categories')='array'
 AND jsonb_array_length(nested->'roots')<=1024 AND octet_length(nested::text)<=5000000 AND octet_length(graph::text)<=5000000) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'M004 category graph unavailable' USING ERRCODE='23514'; END IF;
 FOR part IN SELECT x FROM jsonb_array_elements(nested->'roots') j(x) LOOP
  ids:=part->'ids';
  SELECT count(*) INTO matches FROM jsonb_array_elements(graph->'types') j(x) WHERE x->>'id'=ids->>'type';
  IF matches<>1 THEN RAISE EXCEPTION 'M004 type ambiguous' USING ERRCODE='23514'; END IF;
  SELECT x INTO t FROM jsonb_array_elements(graph->'types') j(x) WHERE x->>'id'=ids->>'type';
  SELECT count(*) INTO matches FROM jsonb_array_elements(graph->'transactions') j(x) WHERE x->>'id'=ids->>'transaction';
  IF matches<>1 THEN RAISE EXCEPTION 'M004 transaction ambiguous' USING ERRCODE='23514'; END IF;
  SELECT x INTO q FROM jsonb_array_elements(graph->'transactions') j(x) WHERE x->>'id'=ids->>'transaction';
  SELECT count(*) INTO matches FROM jsonb_array_elements(graph->'categories') j(x) WHERE x->>'id'=ids->>'category';
  IF matches<>1 THEN RAISE EXCEPTION 'M004 category ambiguous' USING ERRCODE='23514'; END IF;
  SELECT x INTO c FROM jsonb_array_elements(graph->'categories') j(x) WHERE x->>'id'=ids->>'category';
  IF q->>'kindId' NOT IN ('Expense|Expense','Expense|Personal') THEN CONTINUE; END IF;
  grp:=CASE q->>'kindId' WHEN 'Expense|Expense' THEN 'Expense' ELSE 'Personal' END;
  label:=c->>'label';
  IF (t->>'ledgerType'='Expense' AND q->>'parentId'=t->>'id' AND c->>'parentId'=q->>'id'
  AND c->>'ledgerGroup'=grp AND label IS NOT NULL AND length(label) BETWEEN 1 AND 100
  AND jsonb_typeof(part#>'{tree,nodes}')='array'
  AND part#>>'{tree,owner}'=NEW.user_id::text) IS DISTINCT FROM true
  THEN RAISE EXCEPTION 'M004 root invalid' USING ERRCODE='23514'; END IF;
  -- Count matching category labels across the whole graph, not just partitions.
  SELECT count(*) INTO matches FROM jsonb_array_elements(graph->'categories') j(x)
   WHERE x->>'ledgerGroup'=grp AND x->>'label'=label;
  IF matches<>1 THEN CONTINUE; END IF;
  -- Compact JSON key parity with JSON.stringify; never use jsonb array::text
  -- (which inserts spaces). Exact keys with unsupported encodings fail closed.
  rootkey:='['||to_jsonb(ids->>'type')::text||','||to_jsonb(ids->>'transaction')::text||','||to_jsonb(ids->>'category')::text;
  IF caps ? rootkey THEN RAISE EXCEPTION 'M004 duplicate root' USING ERRCODE='23514'; END IF;
  value:=CASE grp WHEN 'Expense' THEN NEW.category_budgets->label ELSE NEW.personal_category_budgets->label END;
  cap:=coalesce((value::text)::numeric,0)*100;
  IF cap<0 OR cap<>trunc(cap) OR cap>9007199254740991 THEN RAISE EXCEPTION 'M004 cap precision invalid' USING ERRCODE='23514'; END IF;
  caps:=jsonb_set(caps,ARRAY[rootkey],to_jsonb(cap),true);
  root_archived:=coalesce((t->>'archived')::boolean,true) OR coalesce((q->>'archived')::boolean,true) OR coalesce((c->>'archived')::boolean,true);
  FOR n IN SELECT x FROM jsonb_array_elements(part#>'{tree,nodes}') j(x) LOOP
   cnt:=cnt+1;
   IF cnt>2000 OR n->>'id' IS NULL OR n->>'owner' IS DISTINCT FROM NEW.user_id::text THEN RAISE EXCEPTION 'M004 node capacity/owner' USING ERRCODE='23514'; END IF;
   k:=rootkey||','||to_jsonb(n->>'id')::text||']';
   IF catalog ? k THEN RAISE EXCEPTION 'M004 duplicate node' USING ERRCODE='23514'; END IF;
   ancestor:=n->>'parent';depth:=0;archived:=root_archived OR coalesce((n->>'archived')::boolean,true);
   WHILE ancestor IS NOT NULL LOOP
    depth:=depth+1;
    IF depth>63 THEN RAISE EXCEPTION 'M004 ancestry depth' USING ERRCODE='23514'; END IF;
    SELECT x INTO a FROM jsonb_array_elements(part#>'{tree,nodes}') j(x) WHERE x->>'id'=ancestor;
    IF NOT FOUND THEN RAISE EXCEPTION 'M004 missing ancestor' USING ERRCODE='23514'; END IF;
    archived:=archived OR coalesce((a->>'archived')::boolean,true);
    ancestor:=a->>'parent';
   END LOOP;
   pk:=CASE WHEN n->>'parent' IS NULL THEN NULL ELSE rootkey||','||to_jsonb(n->>'parent')::text||']' END;
   catalog:=jsonb_set(catalog,ARRAY[k],jsonb_build_object('root',rootkey,'parent',pk,'archived',archived),true);
  END LOOP;
 END LOOP;
 FOR k,value IN SELECT key,x.value FROM jsonb_each(v->'allocations') x LOOP
  IF NOT(catalog ? k) OR jsonb_typeof(value) IS DISTINCT FROM 'number' OR value::text !~ '^[1-9][0-9]{0,15}$'
  THEN RAISE EXCEPTION 'M004 unknown allocation' USING ERRCODE='23514'; END IF;
  val:=value::text::numeric;prior:=coalesce((oldv->'allocations'->>k)::numeric,0);
  IF val>9007199254740991 OR ((catalog->k->>'archived')::boolean AND val>prior)
  THEN RAISE EXCEPTION 'M004 allocation amount/archive invalid' USING ERRCODE='23514'; END IF;
  pk:=catalog->k->>'parent';depth:=0;
  WHILE pk IS NOT NULL AND NOT(v->'allocations' ? pk) LOOP
   depth:=depth+1;IF depth>63 OR NOT(catalog ? pk) THEN RAISE EXCEPTION 'M004 allocation ancestry invalid' USING ERRCODE='23514'; END IF;
   pk:=catalog->pk->>'parent';
  END LOOP;
  IF pk IS NULL THEN rootkey:=catalog->k->>'root';bucket:='root:'||rootkey;cap:=(caps->>rootkey)::numeric;
  ELSE bucket:='node:'||pk;cap:=(v->'allocations'->>pk)::numeric;END IF;
  total:=coalesce((sums->>bucket)::numeric,0)+val;
  IF cap IS NULL OR total>cap THEN RAISE EXCEPTION 'M004 parent allocation exceeded' USING ERRCODE='23514'; END IF;
  sums:=jsonb_set(sums,ARRAY[bucket],to_jsonb(total),true);
 END LOOP;
 -- Do not consume expected token here. Existing m003_budget_guard does so.
 RETURN NEW;
END $function$
;
DO $r14_checks$
DECLARE schema_oid oid; def text;
BEGIN
 IF mmh_budget_b27_private.route_mode('INSERT','authenticated',NULL,'legacy') IS DISTINCT FROM 'legacy' THEN RAISE EXCEPTION 'R14 legacy insert'; END IF;
 IF mmh_budget_b27_private.route_mode('UPDATE','authenticated','legacy','legacy') IS DISTINCT FROM 'legacy' THEN RAISE EXCEPTION 'R14 legacy edit'; END IF;
 IF mmh_budget_b27_private.route_mode('INSERT','authenticated',NULL,'leaf-rollup-v1') IS DISTINCT FROM 'deny' THEN RAISE EXCEPTION 'R14 reject direct create'; END IF;
 IF mmh_budget_b27_private.route_mode('UPDATE','authenticated','legacy','leaf-rollup-v1') IS DISTINCT FROM 'deny' THEN RAISE EXCEPTION 'R14 reject direct conversion'; END IF;
 IF mmh_budget_b27_private.route_mode('UPDATE','authenticated','leaf-rollup-v1','leaf-rollup-v1') IS DISTINCT FROM 'deny' THEN RAISE EXCEPTION 'R14 reject old client edit'; END IF;
 IF mmh_budget_b27_private.route_mode('UPDATE','authenticated','leaf-rollup-v1','legacy') IS DISTINCT FROM 'deny' THEN RAISE EXCEPTION 'R14 reject downgrade'; END IF;
 IF mmh_budget_b27_private.route_mode('INSERT','mmh_budget_b27_writer',NULL,'leaf-rollup-v1') IS DISTINCT FROM 'rollup' THEN RAISE EXCEPTION 'R14 writer create route'; END IF;
 IF mmh_budget_b27_private.route_mode('UPDATE','mmh_budget_b27_writer','legacy','leaf-rollup-v1') IS DISTINCT FROM 'rollup' THEN RAISE EXCEPTION 'R14 writer convert route'; END IF;
 IF mmh_budget_b27_private.route_mode('UPDATE','mmh_budget_b27_writer','leaf-rollup-v1','leaf-rollup-v1') IS DISTINCT FROM 'rollup' THEN RAISE EXCEPTION 'R14 writer edit route'; END IF;
 IF mmh_budget_b27_private.route_mode('UPDATE','mmh_budget_b27_writer','leaf-rollup-v1','legacy') IS DISTINCT FROM 'deny' THEN RAISE EXCEPTION 'R14 writer downgrade refused'; END IF;
 IF mmh_budget_b27_private.validate_write(NULL,NULL,'create') IS DISTINCT FROM false THEN RAISE EXCEPTION 'R14 validation closed for current role'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mmh_budget_b27_writer') THEN RAISE EXCEPTION 'R14 writer must not exist'; END IF;
 IF mmh_budget_b27_private.commit_candidate(NULL,NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb THEN RAISE EXCEPTION 'R14 interface closed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed') THEN RAISE EXCEPTION 'R14 constraint closed'; END IF;
 IF md5(pg_get_functiondef('m003_budget_guard_private.guard()'::regprocedure)) IS DISTINCT FROM '83fb337b38ded00e8c04c2c345dbd20a' THEN RAISE EXCEPTION 'R14 parent guard unchanged'; END IF;
 def:=pg_get_functiondef('m003_budget_guard_private.m004_child_guard()'::regprocedure);
 IF position('B27 protected mode transition' IN def)=0 OR position('M004 parent change must retain child allocations' IN def)=0 THEN RAISE EXCEPTION 'R14 both branches present'; END IF;
 IF (SELECT proacl::text FROM pg_proc WHERE oid='m003_budget_guard_private.m004_child_guard()'::regprocedure) IS DISTINCT FROM '{postgres=X/postgres}' THEN RAISE EXCEPTION 'R14 original trigger ACL'; END IF;
END $r14_checks$;
SELECT 'B27 R14 closed trigger compatibility checks passed' AS result;


-- R16 closed least-privilege role candidate (Auth-Staging only).
-- Existing role/policies remain unchanged. No RPC, no membership for app roles.
-- postgres lacks GRANT OPTION on auth schema: use a narrow verified identity bridge.
CREATE ROLE mmh_budget_b27_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE FUNCTION mmh_budget_b27_private.session_owner()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $owner$
 SELECT CASE WHEN mmh_m004_r3_security.session_access_ok()
 AND auth.uid() IN ('4a4cbd51-4121-433f-8880-d0e1020be389'::uuid,'b254cca5-af95-4a0e-abe2-9e7f1e3899c7'::uuid)
 AND mmh_v2_qa_security.is_new_qa_identity() IS FALSE
 THEN auth.uid() ELSE NULL::uuid END
$owner$;
-- Fixed search path, no arguments, no table changes, no raw auth data returned.
REVOKE ALL ON FUNCTION mmh_budget_b27_private.session_owner() FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA mmh_budget_b27_private TO mmh_budget_b27_writer;
GRANT USAGE ON SCHEMA mmh_m004_r3_security TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_m004_r3_security.session_access_ok() TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.session_owner() TO mmh_budget_b27_writer;
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.catalog(uuid,jsonb,jsonb),mmh_budget_b27_private.locked_catalog(uuid,jsonb,jsonb),mmh_budget_b27_private.check_totals(jsonb,jsonb,jsonb,jsonb,numeric),mmh_budget_b27_private.check_transition(jsonb,jsonb,jsonb,uuid,bigint,text,jsonb,jsonb),mmh_budget_b27_private.commit_candidate(jsonb,jsonb,jsonb,uuid),mmh_budget_b27_private.read_candidate_receipt(uuid),mmh_budget_b27_private.validate_write(jsonb,jsonb,text) TO mmh_budget_b27_writer;
GRANT SELECT ON public.budgets TO mmh_budget_b27_writer;
GRANT INSERT(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode) ON public.budgets TO mmh_budget_b27_writer;
GRANT UPDATE(monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,budget_rollup_mode) ON public.budgets TO mmh_budget_b27_writer;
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
-- Adapt only the four private candidate functions that otherwise need auth schema access.
-- Original authenticated trigger branch and auth functions remain unchanged.
CREATE OR REPLACE FUNCTION mmh_budget_b27_private.locked_catalog(p_owner uuid,p_graph jsonb,p_nested jsonb)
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
CREATE OR REPLACE FUNCTION mmh_budget_b27_private.read_candidate_receipt(p_operation uuid)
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
CREATE OR REPLACE FUNCTION mmh_budget_b27_private.validate_write(p_old jsonb,p_new jsonb,p_kind text)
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
REVOKE ALL ON FUNCTION mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION mmh_budget_b27_private.prepare_review_candidate(jsonb,jsonb,jsonb) TO mmh_budget_b27_writer;
DO $r16_checks$
DECLARE r oid; s oid; name text;
BEGIN
 SELECT oid INTO r FROM pg_roles WHERE rolname='mmh_budget_b27_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls;
 IF r IS NULL THEN RAISE EXCEPTION 'R16 least privilege role'; END IF;
 IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles x ON x.oid=m.member WHERE m.roleid=r AND x.rolname IN ('authenticated','anon','service_role','authenticator')) THEN RAISE EXCEPTION 'R16 no app membership'; END IF;
 IF EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r) THEN RAISE EXCEPTION 'R16 no inherited roles'; END IF;
 IF has_schema_privilege('mmh_budget_b27_writer','auth','USAGE') OR has_table_privilege('mmh_budget_b27_writer','auth.users','SELECT') OR has_table_privilege('mmh_budget_b27_writer','auth.sessions','SELECT') THEN RAISE EXCEPTION 'R16 no auth table access'; END IF;
 IF NOT has_function_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.session_owner()','EXECUTE') THEN RAISE EXCEPTION 'R16 verified identity bridge'; END IF;
 FOR name IN SELECT unnest(ARRAY['authenticated','anon','service_role','authenticator']) LOOP
  IF has_function_privilege(name,'mmh_budget_b27_private.session_owner()','EXECUTE') THEN RAISE EXCEPTION 'R16 bridge private'; END IF;
 END LOOP;
 IF has_table_privilege('mmh_budget_b27_writer','public.budgets','DELETE') OR has_column_privilege('mmh_budget_b27_writer','public.budgets','user_id','UPDATE') OR has_column_privilege('mmh_budget_b27_writer','public.budgets','budget_month','UPDATE') OR has_column_privilege('mmh_budget_b27_writer','public.budgets','currency','UPDATE') THEN RAISE EXCEPTION 'R16 budget identity immutable'; END IF;
 IF has_column_privilege('mmh_budget_b27_writer','public.personal_configuration','config','UPDATE') OR has_column_privilege('mmh_budget_b27_writer','public.personal_configuration','subcategories_m004','UPDATE') OR has_table_privilege('mmh_budget_b27_writer','public.personal_configuration','DELETE') THEN RAISE EXCEPTION 'R16 config read lock only'; END IF;
 IF (SELECT count(*) FROM pg_policy WHERE polname LIKE 'b27_writer_%' AND polroles=ARRAY[r])<>12 THEN RAISE EXCEPTION 'R16 scoped RLS policies'; END IF;
 IF has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.recovery_snapshots','UPDATE') OR has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.recovery_snapshots','DELETE') OR has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.operation_receipts','UPDATE') OR has_table_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.operation_receipts','DELETE') THEN RAISE EXCEPTION 'R16 immutable receipts snapshots'; END IF;
 IF has_column_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.review_receipts','prior_values','UPDATE') OR NOT has_column_privilege('mmh_budget_b27_writer','mmh_budget_b27_private.review_receipts','consumed_at','UPDATE') THEN RAISE EXCEPTION 'R16 review consume only'; END IF;
 IF mmh_budget_b27_private.prepare_review_candidate(NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb THEN RAISE EXCEPTION 'R16 review closed'; END IF;
 IF mmh_budget_b27_private.commit_candidate(NULL,NULL,NULL,NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb OR mmh_budget_b27_private.read_candidate_receipt(NULL) IS DISTINCT FROM '{"status":"closed"}'::jsonb THEN RAISE EXCEPTION 'R16 save and read closed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.budgets'::regclass AND conname='b27_rollup_closed') THEN RAISE EXCEPTION 'R16 mode closed'; END IF;
END $r16_checks$;
SELECT 'B27 R16 closed writer role and review interface checks passed' AS result;


-- B27 R18: actual typed writes on TWO unused staging-only months.
-- This is a rollback-only review, never a migration. No public RPC.
-- No auth user/session/factor writes: transaction-local simulated claims
-- reference an existing valid session of the allowlisted non-MFA test user.
-- The second allowlisted MFA test user is used ONLY for missing-session denial.
ALTER TABLE public.budgets DROP CONSTRAINT b27_rollup_closed;
ALTER TABLE public.budgets ADD CONSTRAINT b27_rollup_r18_test CHECK (budget_rollup_mode IN ('legacy','leaf-rollup-v1')) NOT VALID;
-- postgres alone may SET the disposable NOLOGIN role for this review.
GRANT mmh_budget_b27_writer TO postgres WITH SET TRUE, INHERIT FALSE;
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
 -- R18: open only inside this staging rollback transaction.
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
CREATE OR REPLACE FUNCTION mmh_budget_b27_private.read_candidate_receipt(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $read$
DECLARE o uuid; r mmh_budget_b27_private.operation_receipts%ROWTYPE; current_row public.budgets%ROWTYPE;
BEGIN
 -- R18: open only inside this staging rollback transaction.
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
DECLARE o uuid; m date; prior public.budgets%ROWTYPE; locked jsonb; old_values jsonb; proposed jsonb; patch jsonb; rid uuid; rev bigint;
BEGIN
 -- R18: open only inside this staging rollback transaction.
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
 'categories','[{"id":"d","parentId":"x","ledgerGroup":"Expense","label":"Dining","archived":false},{"id":"s","parentId":"x","ledgerGroup":"Expense","label":"Shopping","archived":false},{"id":"r","parentId":"p","ledgerGroup":"Personal","label":"Other","archived":false}]'::jsonb);
 n:=jsonb_build_object('version',1,'owner',o::text,'revision',1,'links','[]'::jsonb,'roots',jsonb_build_array(jsonb_build_object('ids','{"type":"e","transaction":"x","category":"d"}'::jsonb,'tree',jsonb_build_object('owner',o::text,'nodes',jsonb_build_array(
 jsonb_build_object('owner',o::text,'id','m','parent',NULL,'root','{"type":"Expense","transaction":"Nested","category":"Root"}'::jsonb,'name','Meals','archived',false,'order',0),
 jsonb_build_object('owner',o::text,'id','b','parent','m','root','{"type":"Expense","transaction":"Nested","category":"Root"}'::jsonb,'name','Breakfast','archived',false,'order',1))))));
 UPDATE public.personal_configuration pc SET config=jsonb_set(pc.config,'{txHierarchyV11}',g,true),subcategories_m004=n,updated_at=greatest(clock_timestamp(),pc.updated_at+interval '1 microsecond') WHERE pc.user_id=o AND pc.subcategories_m004 IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'R18 fixture config'; END IF;
 -- Old-client legacy row; no existing financial data overwritten.
 INSERT INTO public.budgets(user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token)
 VALUES(o,'2099-11-01','THB',25,'{"Dining":20,"Shopping":5}'::jsonb,'{"Other":2}'::jsonb,'11111111-1111-4111-8111-111111111111');
END $r18_fixture$;
SET LOCAL ROLE mmh_budget_b27_writer;
DO $r18_test$
DECLARE
 o uuid:='4a4cbd51-4121-433f-8880-d0e1020be389'; other uuid:='b254cca5-af95-4a0e-abe2-9e7f1e3899c7';
 t1 uuid:='22222222-2222-4222-8222-222222222222';t2 uuid:='33333333-3333-4333-8333-333333333333';t3 uuid:='44444444-4444-4444-8444-444444444444';t4 uuid:='55555555-5555-4555-8555-555555555555';
 op1 uuid:='66666666-6666-4666-8666-666666666666';op2 uuid:='77777777-7777-4777-8777-777777777777';op3 uuid:='88888888-8888-4888-8888-888888888888';op4 uuid:='99999999-9999-4999-8999-999999999999';
 oldtok uuid:='11111111-1111-4111-8111-111111111111';
 g jsonb;n jsonb;meta jsonb;patch jsonb;req jsonb;edit_req jsonb;conv jsonb;bad jsonb;result jsonb;receipt jsonb;review jsonb;rid uuid;
 claims jsonb; denied boolean:=false;
BEGIN
 IF current_user<>'mmh_budget_b27_writer' OR mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RAISE EXCEPTION 'R18 writer identity'; END IF;
 SELECT pc.config->'txHierarchyV11',pc.subcategories_m004 INTO g,n FROM public.personal_configuration pc WHERE pc.user_id=o;
 IF NOT FOUND OR jsonb_array_length(mmh_budget_b27_private.catalog(o,jsonb_build_object('txHierarchyV11',g),n)) IS DISTINCT FROM 5 THEN RAISE EXCEPTION 'R18 locked catalog fixture'; END IF;
 IF mmh_budget_b27_private.locked_catalog(o,g,n) IS NULL THEN RAISE EXCEPTION 'R18 actual config lock'; END IF;
 IF mmh_budget_b27_private.locked_catalog(o,jsonb_set(g,'{version}','2'),n) IS NOT NULL THEN RAISE EXCEPTION 'R18 stale full graph'; END IF;
 meta:=jsonb_build_object('version',1,'owner',o::text,'month','2099-12','currency','THB','parentToken',t1::text,'categoryRevision',1,'revision',1,'allocations',jsonb_build_object('["e","x","d","m"]',800,'["e","x","d","b"]',800));
 patch:=jsonb_build_object('budget_rollup_mode','leaf-rollup-v1','monthly_amount',8,'category_budgets','{"Dining":8}'::jsonb,'personal_category_budgets','{"Other":2}'::jsonb,'budget_expected_token',NULL,'budget_write_token',t1::text,'m004_child_budget',meta);
 req:=jsonb_build_object('version',1,'kind','create','owner',o::text,'month','2099-12','currency','THB','operationId',op1::text,'expected',jsonb_build_object('owner',o::text,'month','2099-12','currency','THB','categoryRevision',1,'rowAbsent',true),'patch',patch);
 bad:=jsonb_set(req,'{patch,monthly_amount}','9');
 IF mmh_budget_b27_private.commit_candidate(bad,g,n,NULL)->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'R18 reject false total'; END IF;
 IF EXISTS(SELECT 1 FROM public.budgets b WHERE b.user_id=o AND b.budget_month='2099-12-01') THEN RAISE EXCEPTION 'R18 invalid create no row'; END IF;
 result:=mmh_budget_b27_private.commit_candidate(req,g,n,NULL);
 IF result->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R18 create failed: %',result; END IF;
 receipt:=mmh_budget_b27_private.read_candidate_receipt(op1);
 IF (receipt->'currentMatches'='true'::jsonb AND receipt#>>'{row,budget_write_token}'=t1::text AND receipt#>'{row,budget_expected_token}'='null'::jsonb AND receipt#>'{row,monthly_amount}'='8'::jsonb AND receipt#>'{row,personal_category_budgets,Other}'='2'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R18 actual create receipt'; END IF;
 IF mmh_budget_b27_private.commit_candidate(req,g,n,NULL)->>'status' IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'R18 duplicate first create'; END IF;
 edit_req:=req||jsonb_build_object('kind','edit','operationId',op2::text,'expected',((req->'expected')-'rowAbsent'::text)||jsonb_build_object('token',t1::text,'revision',1),
 'patch',patch||jsonb_build_object('monthly_amount',10,'category_budgets','{"Dining":10}'::jsonb,'budget_expected_token',t1::text,'budget_write_token',t2::text,'m004_child_budget',meta||jsonb_build_object('parentToken',t2::text,'revision',2,'allocations',jsonb_build_object('["e","x","d","m"]',1000,'["e","x","d","b"]',1000))));
 result:=mmh_budget_b27_private.commit_candidate(edit_req,g,n,NULL);
 IF result->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R18 edit failed: %',result; END IF;
 receipt:=mmh_budget_b27_private.read_candidate_receipt(op2);
 IF (receipt->'currentMatches'='true'::jsonb AND receipt#>'{row,monthly_amount}'='10'::jsonb AND receipt#>>'{row,budget_write_token}'=t2::text AND receipt#>'{row,budget_expected_token}'='null'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R18 actual edit receipt'; END IF;
 IF (mmh_budget_b27_private.read_candidate_receipt(op1)->'currentMatches') IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'R18 historical receipt not current'; END IF;
 IF mmh_budget_b27_private.commit_candidate(edit_req||jsonb_build_object('operationId',op4::text),g,n,NULL)->>'status' IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'R18 stale CAS'; END IF;
 conv:=req||jsonb_build_object('kind','convert','month','2099-11','operationId',op3::text,'expected',((req->'expected')-'rowAbsent'::text)||jsonb_build_object('month','2099-11','token',oldtok::text,'revision',0),'reviewConfirmation','{"confirm":true}'::jsonb,
 'patch',patch||jsonb_build_object('monthly_amount',5,'category_budgets','{"Shopping":5}'::jsonb,'budget_expected_token',oldtok::text,'budget_write_token',t3::text,'m004_child_budget',meta||jsonb_build_object('month','2099-11','parentToken',t3::text,'revision',1,'allocations','{}'::jsonb)));
 IF mmh_budget_b27_private.commit_candidate(conv,g,n,NULL)->>'status' IS DISTINCT FROM 'review-required' THEN RAISE EXCEPTION 'R18 missing conversion confirmation'; END IF;
 review:=mmh_budget_b27_private.prepare_review_candidate(conv,g,n);
 IF review->>'status' IS DISTINCT FROM 'review-ready' OR review#>'{before,monthly_amount}' IS DISTINCT FROM '25'::jsonb OR review#>'{after,monthly_amount}' IS DISTINCT FROM '5'::jsonb THEN RAISE EXCEPTION 'R18 exact conversion review'; END IF;
 rid:=(review->>'reviewId')::uuid;
 bad:=jsonb_set(conv,'{patch,monthly_amount}','6');
 IF mmh_budget_b27_private.commit_candidate(bad,g,n,rid)->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'R18 tampered conversion'; END IF;
 IF (SELECT consumed_at FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o AND r.review_id=rid) IS NOT NULL THEN RAISE EXCEPTION 'R18 failed conversion not consumed'; END IF;
 result:=mmh_budget_b27_private.commit_candidate(conv,g,n,rid);
 IF result->>'status' IS DISTINCT FROM 'committed' THEN RAISE EXCEPTION 'R18 conversion failed: %',result; END IF;
 receipt:=mmh_budget_b27_private.read_candidate_receipt(op3);
 IF (receipt->'currentMatches'='true'::jsonb AND receipt#>'{receipt,snapshotCaptured}'='true'::jsonb AND receipt#>'{row,monthly_amount}'='5'::jsonb) IS DISTINCT FROM true THEN RAISE EXCEPTION 'R18 conversion receipt'; END IF;
 IF NOT EXISTS(SELECT 1 FROM mmh_budget_b27_private.recovery_snapshots s WHERE s.owner_id=o AND s.operation_id=op3 AND s.prior_values->'monthly_amount'='25'::jsonb AND s.prior_values->'personal_category_budgets'='{"Other":2}'::jsonb AND s.config_graph=g AND s.config_nested=n) THEN RAISE EXCEPTION 'R18 durable exact snapshot'; END IF;
 IF (SELECT consumed_at FROM mmh_budget_b27_private.review_receipts r WHERE r.owner_id=o AND r.review_id=rid) IS NULL THEN RAISE EXCEPTION 'R18 review consumption'; END IF;
 IF mmh_budget_b27_private.commit_candidate(conv,g,n,rid)->>'status' IS DISTINCT FROM 'review-required' THEN RAISE EXCEPTION 'R18 replay blocked'; END IF;
 BEGIN
  UPDATE public.personal_configuration pc SET updated_at=clock_timestamp() WHERE pc.user_id=o;
  IF FOUND THEN RAISE EXCEPTION 'R18 unexpected config write'; END IF;
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'R18 config write policy'; END IF;
 -- Only transaction-local test claims, not a real login or signed token.
 claims:=current_setting('request.jwt.claims')::jsonb;
 bad:=jsonb_build_object('sub',other::text,'role','authenticated','aal','aal2','is_anonymous',false);
 PERFORM set_config('request.jwt.claims',bad::text,true);PERFORM set_config('request.jwt.claim',bad::text,true);PERFORM set_config('request.jwt.claim.sub',other::text,true);
 IF mmh_budget_b27_private.session_owner() IS NOT NULL OR mmh_budget_b27_private.read_candidate_receipt(op3) IS NOT NULL OR EXISTS(SELECT 1 FROM public.budgets b WHERE b.user_id=o) THEN RAISE EXCEPTION 'R18 invalid session and cross-owner denial'; END IF;
 PERFORM set_config('request.jwt.claims',claims::text,true);PERFORM set_config('request.jwt.claim',claims::text,true);PERFORM set_config('request.jwt.claim.sub',o::text,true);
 IF mmh_budget_b27_private.session_owner() IS DISTINCT FROM o THEN RAISE EXCEPTION 'R18 valid test context restored'; END IF;
END $r18_test$;
RESET ROLE;
DO $r18_old_client$
DECLARE o uuid:='4a4cbd51-4121-433f-8880-d0e1020be389'; blocked boolean:=false;
BEGIN
 -- Even an administrative direct update cannot use the converted route.
 BEGIN
  UPDATE public.budgets b SET monthly_amount=999 WHERE b.user_id=o AND b.budget_month='2099-12-01';
 EXCEPTION WHEN insufficient_privilege THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'R18 direct old-route edit denied'; END IF;
 blocked:=false;
 BEGIN
  UPDATE public.budgets b SET budget_rollup_mode='legacy' WHERE b.user_id=o AND b.budget_month='2099-12-01';
 EXCEPTION WHEN insufficient_privilege THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'R18 direct downgrade denied'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.budgets b WHERE b.user_id=o AND b.budget_month='2099-12-01' AND b.monthly_amount=10 AND b.budget_rollup_mode='leaf-rollup-v1') THEN RAISE EXCEPTION 'R18 saved row unchanged'; END IF;
END $r18_old_client$;
SELECT 'B27 R18 actual staging budget transaction assertions passed' AS result;
ROLLBACK;
