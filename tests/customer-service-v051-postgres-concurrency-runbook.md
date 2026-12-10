# V0.5.1 — bounded independent PostgreSQL concurrency acceptance candidate
Status: prepared, NOT executed. Only approved Auth-Staging project; no actual credentials, MFA, users, IPs, business tables or live endpoints.
Two groups of two independent connector calls, four calls total. Require distinct pg_backend_pid and actual row-lock contention in EACH group, otherwise mark concurrency inconclusive (connector may serialize calls). No retries, no privilege grants, no extension, no persistent deployment. Setup creates only private schema, two tables, one SECURITY INVOKER function; cleanup is explicit and independently verified. This fixture tests real PostgreSQL locking for shared-challenge consumption and last session seat, not the entire authentication implementation. Maximum window 5 minutes; after expiry function refuses admission but objects still require cleanup. Never run on production. If cleanup is blocked, report remaining objects; do not bypass access controls.

## 1. Preflight (read-only)
```sql
SELECT to_regnamespace('cs_v051_race') IS NULL AS fixture_absent;
```
## 2. Setup — one transaction
```sql
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
CREATE SCHEMA cs_v051_race;
REVOKE ALL ON SCHEMA cs_v051_race FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v051_race.gate(
 test_case text PRIMARY KEY CHECK(test_case IN ('replay','capacity')),
 used boolean NOT NULL DEFAULT false,
 active_count integer NOT NULL CHECK(active_count BETWEEN 0 AND 3),
 expires timestamptz NOT NULL
);
CREATE TABLE cs_v051_race.receipt(
 test_case text NOT NULL REFERENCES cs_v051_race.gate,
 worker text NOT NULL CHECK(worker IN ('a','b')),
 status text NOT NULL CHECK(status IN ('admitted','denied','capacity')),
 backend integer NOT NULL,
 contended boolean NOT NULL,
 started timestamptz NOT NULL,
 finished timestamptz NOT NULL,
 PRIMARY KEY(test_case,worker)
);
ALTER TABLE cs_v051_race.gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v051_race.receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v051_race FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO cs_v051_race.gate(test_case,active_count,expires) VALUES
 ('replay',0,clock_timestamp()+interval '5 minutes'),
 ('capacity',2,clock_timestamp()+interval '5 minutes');
CREATE FUNCTION cs_v051_race.run(p_case text,p_worker text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE g cs_v051_race.gate%ROWTYPE; waited boolean:=false; outcome text; t0 timestamptz:=clock_timestamp(); t1 timestamptz;
BEGIN
 IF p_case IS NULL OR p_case NOT IN ('replay','capacity') OR p_worker IS NULL OR p_worker NOT IN ('a','b') THEN RETURN jsonb_build_object('error','invalid'); END IF;
 BEGIN
  SELECT * INTO STRICT g FROM cs_v051_race.gate WHERE test_case=p_case FOR UPDATE NOWAIT;
 EXCEPTION WHEN lock_not_available THEN
  waited:=true;
  SELECT * INTO STRICT g FROM cs_v051_race.gate WHERE test_case=p_case FOR UPDATE;
 END;
 IF g.expires<=clock_timestamp() THEN RETURN jsonb_build_object('error','expired'); END IF;
 IF EXISTS(SELECT 1 FROM cs_v051_race.receipt WHERE test_case=p_case AND worker=p_worker) THEN RETURN jsonb_build_object('error','repeat'); END IF;
 -- Hold the isolated row briefly to allow another independent backend to observe contention.
 PERFORM pg_sleep(0.75);
 IF g.expires<=clock_timestamp() THEN RETURN jsonb_build_object('error','expired'); END IF;
 IF p_case='replay' AND g.used THEN outcome:='denied';
 ELSIF g.active_count>=3 THEN outcome:='capacity';
 ELSE
  UPDATE cs_v051_race.gate SET used=true,active_count=active_count+1 WHERE test_case=p_case;
  outcome:='admitted';
 END IF;
 t1:=clock_timestamp();
 INSERT INTO cs_v051_race.receipt VALUES(p_case,p_worker,outcome,pg_backend_pid(),waited,t0,t1);
 RETURN jsonb_build_object('case',p_case,'worker',p_worker,'status',outcome,'backend',pg_backend_pid(),'contended',waited,'started',t0,'finished',t1);
END $$;
REVOKE ALL ON FUNCTION cs_v051_race.run(text,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
```
## 3. Race requests — exact four calls, separate transactions
Dispatch replay a and b concurrently; wait for both results before capacity a and b. Each call uses the same SQL with only the documented pair substituted. No repeated calls. Stop on error and proceed to cleanup. Do not claim overlap based solely on parallel dispatch. Each SQL request:
```sql
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='6s';
SELECT cs_v051_race.run('replay','a') AS result;
COMMIT;
```
Other pairs: ('replay','b'), ('capacity','a'), ('capacity','b').

## 4. Acceptance read-only (before cleanup)
```sql
SELECT g.test_case,g.active_count,count(r.worker) AS receipts,
 count(*) FILTER(WHERE r.status='admitted') AS admitted,
 count(*) FILTER(WHERE r.status='denied') AS denied,
 count(*) FILTER(WHERE r.status='capacity') AS capacity_denials,
 count(DISTINCT r.backend) AS backends,
 coalesce(bool_or(r.contended),false) AS contention_observed
FROM cs_v051_race.gate g LEFT JOIN cs_v051_race.receipt r USING(test_case)
GROUP BY g.test_case,g.active_count ORDER BY g.test_case;
SELECT count(*) FILTER(WHERE c.relrowsecurity) AS rls_tables FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v051_race' AND c.relkind='r';
SELECT count(*) AS callable_by_app_roles FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v051_race' AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE'));
```
Required: replay active_count 1, receipts 2, admitted 1, denied 1; capacity active_count 3, receipts 2, admitted 1, capacity_denials 1; both groups backends 2 AND contention_observed true. Two RLS tables; callable_by_app_roles 0. If transport does not provide separate result sets, use separate read-only queries. Missing or failed evidence is not a pass.

## 5. Cleanup (always, after all requests have finished)
```sql
BEGIN;
SET LOCAL lock_timeout='3s';
DROP FUNCTION cs_v051_race.run(text,text);
DROP TABLE cs_v051_race.receipt;
DROP TABLE cs_v051_race.gate;
DROP SCHEMA cs_v051_race;
COMMIT;
```
If setup transaction failed and schema absent, skip drop. Never drop an unexpected preexisting schema.
Independent read-only postflight:
```sql
SELECT to_regnamespace('cs_v051_race') IS NULL AS schema_removed,
 (SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v051_race') AS remaining_relations,
 (SELECT count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='cs_v051_race') AS remaining_functions;
```
## Runtime integration review
Candidate TOTP library otplib 13.x, not selected for deployment or installed. Official security policy lists current 13.x; release page lists 13.5.0. Official docs describe afterTimeStep, and explicitly warn it does not prevent concurrent verification races. Require maintained version, artifact integrity, frozen lockfile, actual Deno test vectors, atomic last accepted step per enrolled factor, secret encryption and safe enrollment/recovery. No real seed, password or code processed. Do not use synthetic MFA flag in production.
Sources: https://github.com/yeojz/otplib/blob/main/SECURITY.md ; https://github.com/yeojz/otplib/releases ; https://otplib.yeojz.dev/guide/advanced-usage ; https://supabase.com/docs/guides/database/connecting-to-postgres ; https://supabase.com/docs/guides/functions/connect-to-postgres .
Supabase docs recommend shared transaction pooler for edge/serverless clients. Future service needs private narrowly scoped DB role; do not use administrative connection or service-role credentials as general live adapter. Trusted ingress IP, independently verified admin context, cookie delivery and authentication gateway remain unresolved. No gateway weakening or actual credentials approved. Local container has Node 22.16.0, no Deno/psql/PostgreSQL installation, no psycopg/asyncpg/pyotp/fido2; no dependency installed. Existing hosted fixed-vector scrypt proof does not establish live credential service suitability. Current staging quota not freshly verified for deployment; no deployment proposed for this concurrency fixture.
Main observed 50febe9d891888988039a30d3260ee438db84b0f; branch pre-work eefaa8e5b583699bd43b8f2d645916f4d591d571. No main write or remote DB execution in this preparation turn.
