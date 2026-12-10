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
