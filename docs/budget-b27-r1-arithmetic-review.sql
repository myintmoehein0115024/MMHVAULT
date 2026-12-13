-- B27 R1 REVIEW ONLY: isolated SQL arithmetic kernel, NOT a deployment migration.
-- No public tables, policies, authentication, or existing functions are changed.
-- Do not run against production. Staging execution needs separate approval.
BEGIN;
SET LOCAL statement_timeout = '20s';
CREATE FUNCTION pg_temp.b27_check_totals(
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

DO $test$
DECLARE
  tree jsonb := '[{"id":"d","parent":null,"group":"Expense","name":"Dining","archived":false},{"id":"m","parent":"d","group":"Expense","name":"Meals","archived":false},{"id":"b","parent":"m","group":"Expense","name":"Breakfast","archived":false},{"id":"s","parent":"d","group":"Expense","name":"Snacks","archived":false},{"id":"p","parent":null,"group":"Personal","name":"Other","archived":false}]';
  a jsonb := '{"m":800,"b":800,"s":200}';
BEGIN
 IF pg_temp.b27_check_totals(tree,a,'{"Dining":10}','{"Other":2}',10) IS DISTINCT FROM true THEN RAISE EXCEPTION 'valid rollup'; END IF;
 IF pg_temp.b27_check_totals(tree,a,'{"Dining":11}','{"Other":2}',11) IS DISTINCT FROM false THEN RAISE EXCEPTION 'parent mismatch'; END IF;
 IF pg_temp.b27_check_totals(tree,a,'{"Dining":10}','{"Other":2}',12) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Personal double count'; END IF;
 IF pg_temp.b27_check_totals(tree,'{"m":900,"b":800,"s":200}','{"Dining":11}','{"Other":2}',11) IS DISTINCT FROM false THEN RAISE EXCEPTION 'nested mismatch'; END IF;
 IF pg_temp.b27_check_totals(tree,a||'{"unknown":100}','{"Dining":10}','{"Other":2}',10) IS DISTINCT FROM false THEN RAISE EXCEPTION 'unknown allocation'; END IF;
 IF pg_temp.b27_check_totals(tree,a,'{"Dining":10,"Unknown":1}','{"Other":2}',11) IS DISTINCT FROM false THEN RAISE EXCEPTION 'unknown root'; END IF;
 IF pg_temp.b27_check_totals(tree,a||'{"p":200}','{"Dining":10}','{"Other":2}',10) IS DISTINCT FROM false THEN RAISE EXCEPTION 'root in nested map'; END IF;
 IF pg_temp.b27_check_totals(jsonb_set(tree,'{2,archived}','true'),a,'{"Dining":10}','{"Other":2}',10) IS DISTINCT FROM false THEN RAISE EXCEPTION 'archive'; END IF;
 IF pg_temp.b27_check_totals(tree,'{}','{}','{}',0) IS DISTINCT FROM true THEN RAISE EXCEPTION 'zero'; END IF;
 IF pg_temp.b27_check_totals(jsonb_set(tree,'{0,parent}','"b"'),a,'{"Dining":10}','{"Other":2}',10) IS DISTINCT FROM false THEN RAISE EXCEPTION 'cycle'; END IF;
END $test$;
SELECT 'B27 R1 arithmetic assertions passed; no persistent writes' AS result;
ROLLBACK;
