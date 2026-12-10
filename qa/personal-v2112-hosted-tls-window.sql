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
