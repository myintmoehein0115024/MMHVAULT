-- Exact closed provisioning candidate for a separately approved Auth-Staging test.
-- Do not execute on production. No password, secret, enabled policy or API grant.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF current_database()<>'postgres' OR NOT pg_has_role(current_user,'pg_signal_backend','USAGE')
 OR to_regnamespace('mmh_board_v2112_qa') IS NOT NULL
 OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('mmh_board_v2112_owner','mmh_board_v2112_read','mmh_board_v2112_refresh','mmh_board_v2112_outsider','mmh_board_v2112_read_login_qa','mmh_board_v2112_refresh_login_qa'))
 THEN RAISE EXCEPTION 'closed provisioning preflight failed'; END IF;
END $$;
-- Input qa/personal-v2112-supabase-cache.sql blob e0502a54bd0d3adc474ac29d35e3875d5768eaec
-- V2.0.112 candidate only. No Supabase execution or migration authorized.
-- Apply only in a disposable PostgreSQL test database; no extensions required.
CREATE SCHEMA mmh_board_v2112_qa;
REVOKE ALL ON SCHEMA mmh_board_v2112_qa FROM PUBLIC;
CREATE TABLE mmh_board_v2112_qa.slot (
 kind text PRIMARY KEY CHECK (kind IN ('crypto','gold')),
 enabled boolean NOT NULL DEFAULT false,
 cap integer NOT NULL DEFAULT 0 CHECK (cap >= 0 AND cap <= CASE kind WHEN 'crypto' THEN 288 ELSE 144 END),
 day bigint NOT NULL DEFAULT -1,
 used integer NOT NULL DEFAULT 0 CHECK (used BETWEEN 0 AND 288),
 ticket bigint NOT NULL DEFAULT 0 CHECK (ticket BETWEEN 0 AND 9007199254740991),
 pending boolean NOT NULL DEFAULT false,
 next_at bigint NOT NULL DEFAULT 0,
 last_clock bigint NOT NULL DEFAULT 0,
 high_at bigint NOT NULL DEFAULT 0,
 quote jsonb,
 CHECK (enabled OR cap=0),
 CHECK (quote IS NULL OR jsonb_typeof(quote)='object')
);
INSERT INTO mmh_board_v2112_qa.slot(kind) VALUES ('crypto'),('gold');
REVOKE ALL ON TABLE mmh_board_v2112_qa.slot FROM PUBLIC;

-- Only trusted internal callers supply time; hosted integration must derive it
-- from database clock and must never expose time, ticket or policy to visitors.
CREATE FUNCTION mmh_board_v2112_qa.valid_clock(n bigint) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(n BETWEEN 1 AND 9007199254140991,false)
$$;
CREATE FUNCTION mmh_board_v2112_qa.valid_quote(k text,q jsonb,n bigint) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE a numeric; p numeric; v jsonb; c text;
BEGIN
 IF NOT mmh_board_v2112_qa.valid_clock(n) OR q IS NULL OR jsonb_typeof(q) IS DISTINCT FROM 'object'
 OR NOT (q ?& ARRAY['source','at']) OR jsonb_typeof(q->'at') IS DISTINCT FROM 'number'
 OR jsonb_typeof(q->'source') IS DISTINCT FROM 'string' THEN RETURN false; END IF;
 a:=(q->>'at')::numeric;
 IF a<>trunc(a) OR a<=0 OR a>n OR n-a>=900000 THEN RETURN false; END IF;
 IF k='gold' THEN
  IF q->>'source'<>'Gold API' OR NOT(q ? 'price') OR (SELECT count(*) FROM jsonb_object_keys(q))<>3
  OR jsonb_typeof(q->'price') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  p:=(q->>'price')::numeric; RETURN p>0 AND p<1000000000000;
 ELSIF k='crypto' THEN
  IF q->>'source'<>'CoinXview' OR (SELECT count(*) FROM jsonb_object_keys(q))<>3
  OR jsonb_typeof(q->'quotes') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(q->'quotes'))<>6 THEN RETURN false; END IF;
  FOREACH c IN ARRAY ARRAY['BTC','ETH','BNB','SOL','XRP','DOGE'] LOOP
   v:=q->'quotes'->c;
   IF jsonb_typeof(v) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
   IF (SELECT count(*) FROM jsonb_object_keys(v))<>2 OR NOT(v ?& ARRAY['price','change24h'])
    OR jsonb_typeof(v->'price') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
   p:=(v->>'price')::numeric; IF p<=0 OR p>=1000000000000 THEN RETURN false; END IF;
   IF jsonb_typeof(v->'change24h')='null' THEN CONTINUE; END IF;
   IF jsonb_typeof(v->'change24h') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
   p:=(v->>'change24h')::numeric; IF p< -100 OR p>=1000000 THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
 END IF;
 RETURN false;
END $$;

-- Policy changes are owner-only, off by default. Revocation clears data and
-- pending claim, but retains high-water timestamp, cooldown and usage budget.
CREATE FUNCTION mmh_board_v2112_qa.set_policy(k text, active boolean,lim integer) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF k IS NULL OR k NOT IN ('crypto','gold') OR active IS NULL OR lim IS NULL OR lim<0
 OR lim>(CASE k WHEN 'crypto' THEN 288 ELSE 144 END) OR (NOT active AND lim<>0)
 THEN RAISE EXCEPTION 'invalid policy'; END IF;
 UPDATE mmh_board_v2112_qa.slot SET enabled=active,cap=lim,
 pending=CASE WHEN NOT active THEN false ELSE pending END,
 quote=CASE WHEN NOT active THEN NULL ELSE quote END WHERE kind=k;
END $$;

-- Must commit reservation successfully before any source fetch; no retries or
-- refund on I/O failure. Row lock serializes same-source claims across sessions.
CREATE FUNCTION mmh_board_v2112_qa.reserve(k text,n bigint) RETURNS bigint
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE s mmh_board_v2112_qa.slot%ROWTYPE; d bigint; u integer;
BEGIN
 IF NOT mmh_board_v2112_qa.valid_clock(n) THEN RETURN NULL; END IF;
 SELECT * INTO s FROM mmh_board_v2112_qa.slot WHERE kind=k FOR UPDATE;
 IF NOT FOUND OR NOT s.enabled OR s.cap=0 OR n<s.last_clock OR n<s.next_at
 OR s.ticket>=9007199254740991 THEN RETURN NULL; END IF;
 d:=n/86400000;
 IF d<s.day THEN RETURN NULL; END IF;
 u:=CASE WHEN d=s.day THEN s.used ELSE 0 END;
 IF u>=s.cap THEN RETURN NULL; END IF;
 UPDATE mmh_board_v2112_qa.slot SET day=d,used=u+1,ticket=s.ticket+1,pending=true,
 last_clock=n,next_at=n+(CASE k WHEN 'crypto' THEN 300000 ELSE 600000 END) WHERE kind=k;
 RETURN s.ticket+1;
END $$;

-- One completion per reservation; stale/invalid/equal source timestamps never
-- replace or resurrect a quote. Invalid completion consumes the pending claim.
CREATE FUNCTION mmh_board_v2112_qa.finish(k text,t bigint,n bigint,q jsonb) RETURNS boolean
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE s mmh_board_v2112_qa.slot%ROWTYPE; a bigint;
BEGIN
 IF NOT mmh_board_v2112_qa.valid_clock(n) OR t IS NULL THEN RETURN false; END IF;
 SELECT * INTO s FROM mmh_board_v2112_qa.slot WHERE kind=k FOR UPDATE;
 IF NOT FOUND OR NOT s.enabled OR NOT s.pending OR s.ticket<>t OR n<s.last_clock OR n>=s.next_at THEN RETURN false; END IF;
 UPDATE mmh_board_v2112_qa.slot SET pending=false,last_clock=n WHERE kind=k;
 IF NOT mmh_board_v2112_qa.valid_quote(k,q,n) THEN RETURN false; END IF;
 a:=(q->>'at')::numeric::bigint;
 IF a<=s.high_at THEN RETURN false; END IF;
 UPDATE mmh_board_v2112_qa.slot SET quote=q,high_at=a WHERE kind=k;
 RETURN true;
END $$;

CREATE FUNCTION mmh_board_v2112_qa.board(n bigint) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('version',1,'fx',NULL,'crypto',
  (SELECT CASE WHEN enabled AND n>=last_clock AND mmh_board_v2112_qa.valid_quote(kind,quote,n) THEN quote END FROM mmh_board_v2112_qa.slot WHERE kind='crypto'),
  'gold',(SELECT CASE WHEN enabled AND n>=last_clock AND mmh_board_v2112_qa.valid_quote(kind,quote,n) THEN quote END FROM mmh_board_v2112_qa.slot WHERE kind='gold'))
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_board_v2112_qa FROM PUBLIC;
-- No API role, anon/authenticated, service_role, cron or secret grants.

-- Input qa/personal-v2112-supabase-runtime-roles-r1.sql blob d5f12c7b93664c071843e74fa85f8e244ac789b9
-- Disposable DB role-boundary candidate. NOT a production migration.
-- Run after personal-v2112-supabase-cache.sql inside a transaction.
-- Role names are deliberately unique; collisions must fail, never reuse.
CREATE ROLE mmh_board_v2112_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE mmh_board_v2112_refresh NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE mmh_board_v2112_read NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE mmh_board_v2112_outsider NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- Managed PostgreSQL >=16: role creator has ADMIN, not necessarily SET.
-- These memberships exist ONLY inside this test transaction and target
-- only the four just-created roles. Never grant an existing service role.
GRANT mmh_board_v2112_owner,mmh_board_v2112_refresh,mmh_board_v2112_read,mmh_board_v2112_outsider TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
-- Keep schema ownership with executor, avoid database-wide CREATE grant.
GRANT USAGE,CREATE ON SCHEMA mmh_board_v2112_qa TO mmh_board_v2112_owner;
ALTER TABLE mmh_board_v2112_qa.slot OWNER TO mmh_board_v2112_owner;
ALTER FUNCTION mmh_board_v2112_qa.valid_clock(bigint) OWNER TO mmh_board_v2112_owner;
ALTER FUNCTION mmh_board_v2112_qa.valid_quote(text,jsonb,bigint) OWNER TO mmh_board_v2112_owner;
ALTER FUNCTION mmh_board_v2112_qa.set_policy(text,boolean,integer) OWNER TO mmh_board_v2112_owner;
ALTER FUNCTION mmh_board_v2112_qa.reserve(text,bigint) OWNER TO mmh_board_v2112_owner;
ALTER FUNCTION mmh_board_v2112_qa.finish(text,bigint,bigint,jsonb) OWNER TO mmh_board_v2112_owner;
ALTER FUNCTION mmh_board_v2112_qa.board(bigint) OWNER TO mmh_board_v2112_owner;

SET LOCAL ROLE mmh_board_v2112_owner;
-- No caller clock, policy, raw table access or arbitrary SQL arguments.
CREATE FUNCTION mmh_board_v2112_qa.claim_source(k text) RETURNS bigint
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT mmh_board_v2112_qa.reserve(k,floor(extract(epoch FROM clock_timestamp())*1000)::bigint)
$$;
CREATE FUNCTION mmh_board_v2112_qa.complete_source(k text,t bigint,q jsonb) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT mmh_board_v2112_qa.finish(k,t,floor(extract(epoch FROM clock_timestamp())*1000)::bigint,q)
$$;
CREATE FUNCTION mmh_board_v2112_qa.read_board() RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT mmh_board_v2112_qa.board(floor(extract(epoch FROM clock_timestamp())*1000)::bigint)
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_board_v2112_qa FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mmh_board_v2112_qa.claim_source(text),mmh_board_v2112_qa.complete_source(text,bigint,jsonb) TO mmh_board_v2112_refresh;
GRANT EXECUTE ON FUNCTION mmh_board_v2112_qa.read_board() TO mmh_board_v2112_read;
RESET ROLE;
GRANT USAGE ON SCHEMA mmh_board_v2112_qa TO mmh_board_v2112_refresh,mmh_board_v2112_read;
-- No login, no existing service role membership, no Data API exposure, no cron or external calls.
-- All test memberships and objects MUST roll back together.
-- A future connector must prove COMMIT acknowledgment before any source I/O.

-- Input qa/personal-v2112-hosted-tls-window.sql blob 275dbc608e86b2cead0f20fca5a03d64c3296df7
-- Hosted TLS diagnostic lifecycle candidate only; NOT authorized for execution.
-- Run inside an isolated transaction AFTER exact cache and R1 role scripts.
-- Adds no table, extension, API role or access to existing business objects.
CREATE ROLE mmh_board_v2112_read_login_qa NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1 PASSWORD NULL;
CREATE ROLE mmh_board_v2112_refresh_login_qa NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1 PASSWORD NULL;
GRANT mmh_board_v2112_read TO mmh_board_v2112_read_login_qa WITH INHERIT TRUE, SET FALSE, ADMIN FALSE;
GRANT mmh_board_v2112_refresh TO mmh_board_v2112_refresh_login_qa WITH INHERIT TRUE, SET FALSE, ADMIN FALSE;
-- Executor may manage and terminate only the two new logins; no inherited rights.
GRANT mmh_board_v2112_read_login_qa,mmh_board_v2112_refresh_login_qa TO CURRENT_USER WITH SET FALSE, INHERIT FALSE;
SET LOCAL ROLE mmh_board_v2112_owner;
ALTER TABLE mmh_board_v2112_qa.slot ADD COLUMN qa_from bigint NOT NULL DEFAULT 0;
ALTER TABLE mmh_board_v2112_qa.slot ADD COLUMN qa_until bigint NOT NULL DEFAULT 0;
ALTER TABLE mmh_board_v2112_qa.slot ADD CONSTRAINT qa_window_closed_or_bounded CHECK (
 (qa_from=0 AND qa_until=0) OR
 (kind='gold' AND qa_from>0 AND qa_until>qa_from AND qa_until-qa_from<=300000 AND qa_from/86400000=(qa_until-1)/86400000)
);
-- The database independently enforces the window even on an already open connection.
-- Only actual dedicated login identities may invoke the corresponding wrapper.
CREATE OR REPLACE FUNCTION mmh_board_v2112_qa.claim_source(k text) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE n bigint; s mmh_board_v2112_qa.slot%ROWTYPE;
BEGIN
 IF session_user<>'mmh_board_v2112_refresh_login_qa' OR k IS DISTINCT FROM 'gold' THEN RETURN NULL; END IF;
 SELECT * INTO s FROM mmh_board_v2112_qa.slot WHERE kind='gold' FOR UPDATE;
 n:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 IF NOT FOUND OR NOT s.enabled OR s.cap<>1 OR s.qa_from<=0 OR n<s.qa_from OR n>=s.qa_until THEN RETURN NULL; END IF;
 RETURN mmh_board_v2112_qa.reserve(k,n);
END $$;
CREATE OR REPLACE FUNCTION mmh_board_v2112_qa.complete_source(k text,t bigint,q jsonb) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE n bigint; s mmh_board_v2112_qa.slot%ROWTYPE;
BEGIN
 IF session_user<>'mmh_board_v2112_refresh_login_qa' OR k IS DISTINCT FROM 'gold' THEN RETURN false; END IF;
 SELECT * INTO s FROM mmh_board_v2112_qa.slot WHERE kind='gold' FOR UPDATE;
 n:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 IF NOT FOUND OR NOT s.enabled OR s.cap<>1 OR s.qa_from<=0 OR n<s.qa_from OR n>=s.qa_until THEN RETURN false; END IF;
 RETURN mmh_board_v2112_qa.finish(k,t,n,q);
END $$;
CREATE OR REPLACE FUNCTION mmh_board_v2112_qa.read_board() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE n bigint; s mmh_board_v2112_qa.slot%ROWTYPE;
BEGIN
 SELECT * INTO s FROM mmh_board_v2112_qa.slot WHERE kind='gold';
 n:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 IF session_user<>'mmh_board_v2112_read_login_qa' OR NOT FOUND OR NOT s.enabled OR s.cap<>1 OR s.qa_from<=0 OR n<s.qa_from OR n>=s.qa_until THEN
  RETURN jsonb_build_object('version',1,'fx',NULL,'crypto',NULL,'gold',NULL);
 END IF;
 RETURN jsonb_build_object('version',1,'fx',NULL,'crypto',NULL,'gold',mmh_board_v2112_qa.board(n)->'gold');
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mmh_board_v2112_qa FROM PUBLIC;
RESET ROLE;
-- Default window zero; no login, password, or policy activation.
-- The approved future activation must choose one immutable <=5-minute UTC window,
-- set gold cap=1, grant no other permissions, and set matching password expiry.
-- After a test: NOLOGIN + PASSWORD NULL, terminate ONLY exact new role sessions,
-- remove exact isolated objects/roles, verify absence; no broad REVOKE or CASCADE.

DO $$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['mmh_board_v2112_read_login_qa','mmh_board_v2112_refresh_login_qa'] LOOP
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname=r AND NOT(rolcanlogin OR rolinherit OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls) AND rolconnlimit=1)
   OR EXISTS (SELECT FROM pg_namespace n WHERE n.nspname NOT IN ('pg_catalog','information_schema','mmh_board_v2112_qa') AND n.nspname NOT LIKE 'pg_%' AND has_schema_privilege(r,n.oid,'CREATE'))
   OR EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema','mmh_board_v2112_qa') AND n.nspname NOT LIKE 'pg_%' AND has_schema_privilege(r,n.oid,'USAGE') AND has_function_privilege(r,p.oid,'EXECUTE'))
   OR EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema','mmh_board_v2112_qa') AND n.nspname NOT LIKE 'pg_%' AND has_schema_privilege(r,n.oid,'USAGE') AND ((c.relkind IN ('r','p','v','m','f') AND (has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) OR (c.relkind='S' AND has_sequence_privilege(r,c.oid,'USAGE,SELECT,UPDATE'))))
   OR EXISTS (SELECT FROM pg_auth_members m JOIN pg_roles x ON x.oid=m.member JOIN pg_roles y ON y.oid=m.roleid WHERE x.rolname=r AND (y.rolname<>CASE r WHEN 'mmh_board_v2112_read_login_qa' THEN 'mmh_board_v2112_read' ELSE 'mmh_board_v2112_refresh' END OR NOT m.inherit_option OR m.set_option OR m.admin_option))
   OR (SELECT count(*) FROM pg_auth_members m JOIN pg_roles x ON x.oid=m.member WHERE x.rolname=r)<>1
  THEN RAISE EXCEPTION 'isolated role effective privileges failed'; END IF;
 END LOOP;
END $$;
SET LOCAL ROLE mmh_board_v2112_owner;
DO $$ BEGIN
 IF EXISTS(SELECT FROM mmh_board_v2112_qa.slot WHERE enabled OR cap<>0 OR qa_from<>0 OR qa_until<>0 OR quote IS NOT NULL)
 THEN RAISE EXCEPTION 'gate not closed'; END IF;
END $$;
RESET ROLE;
COMMIT;
SELECT 'closed_provisioning_pass' AS result;
