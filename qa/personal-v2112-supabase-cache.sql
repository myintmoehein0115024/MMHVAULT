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
