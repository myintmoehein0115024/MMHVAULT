-- B29 R4: isolated PostgreSQL arithmetic/transition candidate.
-- NOT A MIGRATION. Do not run in production. Temporary function, synthetic data only.
-- The real caller must derive owner/month/token/category revision, currency allowlist,
-- active leaf IDs, old accounting values and FX rates from locked server state.
-- No client-supplied trust inputs, no table/role/policy/grant changes, no exposed RPC.
BEGIN;
SET LOCAL statement_timeout='15s';

CREATE FUNCTION pg_temp.b29_project_originals(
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

DO $tests$
DECLARE
  b jsonb:='{"owner":"11111111-1111-4111-8111-111111111111","month":"2099-12","token":"22222222-2222-4222-8222-222222222222","categoryRevision":4,"accountingCurrency":"THB"}';
  a jsonb:='{"breakfast":100000,"dinner":50000,"snacks":10000}';
  fx jsonb:='{"THB":35,"MMK":3500}';
  codes text[]:=ARRAY['THB','MMK','USD'];
  nxt uuid:='33333333-3333-4333-8333-333333333333';
  nxt2 uuid:='44444444-4444-4444-8444-444444444444';
  r jsonb; q jsonb; ed jsonb:='[{"id":"dinner","amountMinor":5000000,"currency":"MMK"}]';
BEGIN
  r:=pg_temp.b29_project_originals(b,a,NULL,ed,codes,fx,nxt);
  IF r IS NULL OR r->'accountingMinorByLeaf'<>a OR r#>>'{leaves,dinner,currency}'<>'MMK'
    OR r#>>'{binding,token}'<>nxt::text THEN RAISE EXCEPTION 'B29 original-only change'; END IF;
  q:=pg_temp.b29_project_originals(r->'binding',a,r,'[{"id":"snacks","amountMinor":10000,"currency":"USD"}]',codes,fx,nxt2);
  IF q IS NULL OR q#>>'{accountingMinorByLeaf,snacks}'<>'350000' OR q#>>'{leaves,dinner,amountMinor}'<>'5000000' THEN RAISE EXCEPTION 'B29 mixed currency'; END IF;
  q:=pg_temp.b29_project_originals(r->'binding',a,r,'[{"id":"snacks","amountMinor":20000,"currency":"THB"}]',codes,'{"THB":40,"MMK":5000}',nxt2);
  IF q IS NULL OR q#>>'{accountingMinorByLeaf,dinner}'<>'50000' THEN RAISE EXCEPTION 'B29 untouched FX drift'; END IF;
  IF pg_temp.b29_project_originals(b,a,NULL,ed,codes,'{}',nxt) IS NOT NULL THEN RAISE EXCEPTION 'B29 missing trusted FX'; END IF;
  IF pg_temp.b29_project_originals(b,a,NULL,'[{"id":"archive","amountMinor":1,"currency":"THB"}]',codes,fx,nxt) IS NOT NULL THEN RAISE EXCEPTION 'B29 non-leaf'; END IF;
  IF pg_temp.b29_project_originals(b,a,NULL,ed||ed,codes,fx,nxt) IS NOT NULL THEN RAISE EXCEPTION 'B29 duplicate'; END IF;
  IF pg_temp.b29_project_originals(b,a,NULL,'[{"id":"dinner","amountMinor":50000,"currency":"THB"}]',codes,fx,nxt) IS NOT NULL THEN RAISE EXCEPTION 'B29 no-op'; END IF;
  IF pg_temp.b29_project_originals(b,a,NULL,'[{"id":"dinner","amountMinor":-1,"currency":"THB"}]',codes,fx,nxt) IS NOT NULL THEN RAISE EXCEPTION 'B29 negative'; END IF;
  IF pg_temp.b29_project_originals(b,a,NULL,'[{"id":"dinner","amountMinor":1,"currency":"XXX"}]',codes,fx,nxt) IS NOT NULL THEN RAISE EXCEPTION 'B29 invalid code'; END IF;
  IF pg_temp.b29_project_originals(b,a,r,ed,codes,fx,nxt2) IS NOT NULL THEN RAISE EXCEPTION 'B29 stale binding'; END IF;
  IF pg_temp.b29_project_originals(r->'binding',a||'{"dinner":1}',r,ed,codes,fx,nxt2) IS NOT NULL THEN RAISE EXCEPTION 'B29 altered accounting'; END IF;
  IF pg_temp.b29_project_originals(b,a,NULL,'[{"id":"dinner","amountMinor":1,"currency":"MMK"}]',codes,fx,nxt) IS NOT NULL THEN RAISE EXCEPTION 'B29 accounting underflow'; END IF;
  RAISE NOTICE 'B29 R4: 12 synthetic assertion positions completed';
END $tests$;
ROLLBACK;
