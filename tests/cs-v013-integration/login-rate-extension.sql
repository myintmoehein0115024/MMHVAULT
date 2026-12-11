-- Isolated fixture only. Apply after desk-read-extension.sql.
-- No real accounts, IPs, secrets, grants or automatic activation.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
CREATE TABLE cs_v013_chat_integration.login_rate_gate(
 singleton boolean PRIMARY KEY CHECK(singleton), bucket bigint NOT NULL CHECK(bucket>=0)
);
CREATE TABLE cs_v013_chat_integration.login_rate(
 bucket bigint NOT NULL CHECK(bucket>=0),
 kind text NOT NULL CHECK(kind IN ('global','ip','account','pending')),
 key_digest bytea NOT NULL CHECK(octet_length(key_digest)=32),
 attempts integer NOT NULL CHECK(attempts BETWEEN 1 AND 100),
 PRIMARY KEY(bucket,kind,key_digest)
);
ALTER TABLE cs_v013_chat_integration.login_rate_gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.login_rate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cs_v013_chat_integration.login_rate_gate,cs_v013_chat_integration.login_rate FROM PUBLIC,anon,authenticated,service_role;
-- One global admission gate; charge attempts before account lookup or MFA claim.
-- Limits are candidate settings, shared across instances: 100/min globally,
-- 10/min per IP, 5/min per account or pending token. No automatic retry.
-- Keys are domain-separated HMAC digests supplied by trusted server only.
CREATE FUNCTION cs_v013_chat_integration.reserve_login(p_stage text,p_ip bytea,p_subject bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE prior_bucket bigint; current_bucket bigint; subject_kind text;
 global_key bytea:=decode(repeat('00',32),'hex');
BEGIN
 IF p_stage IS NULL OR p_stage NOT IN ('password','mfa') OR p_ip IS NULL OR p_subject IS NULL OR octet_length(p_ip)<>32 OR octet_length(p_subject)<>32 THEN RETURN false; END IF;
 PERFORM 1 FROM cs_v013_chat_integration.control WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT bucket INTO prior_bucket FROM cs_v013_chat_integration.login_rate_gate WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 current_bucket:=floor(extract(epoch FROM clock_timestamp())/60)::bigint;
 IF current_bucket<prior_bucket THEN RETURN false; END IF;
 IF current_bucket>prior_bucket THEN
  DELETE FROM cs_v013_chat_integration.login_rate WHERE bucket<current_bucket;
  UPDATE cs_v013_chat_integration.login_rate_gate SET bucket=current_bucket WHERE singleton;
 END IF;
 subject_kind:=CASE WHEN p_stage='password' THEN 'account' ELSE 'pending' END;
 IF EXISTS(SELECT 1 FROM cs_v013_chat_integration.login_rate WHERE bucket=current_bucket AND kind='global' AND key_digest=global_key AND attempts>=100)
 OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.login_rate WHERE bucket=current_bucket AND kind='ip' AND key_digest=p_ip AND attempts>=10)
 OR EXISTS(SELECT 1 FROM cs_v013_chat_integration.login_rate WHERE bucket=current_bucket AND kind=subject_kind AND key_digest=p_subject AND attempts>=5) THEN RETURN false; END IF;
 -- At most 201 rows in the active minute: global + 100 IPs + 100 subjects.
 INSERT INTO cs_v013_chat_integration.login_rate(bucket,kind,key_digest,attempts)
 VALUES(current_bucket,'global',global_key,1),(current_bucket,'ip',p_ip,1),(current_bucket,subject_kind,p_subject,1)
 ON CONFLICT(bucket,kind,key_digest) DO UPDATE SET attempts=login_rate.attempts+1;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION cs_v013_chat_integration.reserve_login(text,bytea,bytea) FROM PUBLIC,anon,authenticated,service_role;
-- Gate intentionally empty; no public RPC, role, permission exception or cron.
COMMIT;
