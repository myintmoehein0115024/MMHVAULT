-- V0.13 integration candidate; NOT a production migration.
-- Requires separate approval before execution. Synthetic records only.
BEGIN;
CREATE SCHEMA cs_v013_chat_integration;
REVOKE ALL ON SCHEMA cs_v013_chat_integration FROM PUBLIC,anon,authenticated,service_role;
-- Shape follows inspected mmh_admin metadata. Constraints below are candidate
-- fixture constraints, not a claim to reproduce all existing production CHECKs.
CREATE TABLE cs_v013_chat_integration.feedback(
 id uuid PRIMARY KEY,user_id uuid NOT NULL,request_id uuid NOT NULL,
 category text NOT NULL,title text NOT NULL,body text NOT NULL,status text NOT NULL CHECK(status IN ('new','working','resolved')),
 reply text NOT NULL CHECK(char_length(reply)<=3900),
 created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL,
 revision integer NOT NULL CHECK(revision>=0),rating smallint,photos text[] NOT NULL,
 UNIQUE(user_id,request_id),UNIQUE(id,user_id)
);
CREATE TABLE cs_v013_chat_integration.notices(
 id uuid PRIMARY KEY,recipient uuid NOT NULL,title text NOT NULL,body text NOT NULL,published boolean NOT NULL,created_at timestamptz NOT NULL
);
CREATE TABLE cs_v013_chat_integration.staff(
 id uuid PRIMARY KEY,enabled boolean NOT NULL,epoch integer NOT NULL CHECK(epoch>0),
 credential_revision integer NOT NULL CHECK(credential_revision>0),reset_pending boolean NOT NULL
);
CREATE TABLE cs_v013_chat_integration.session(
 digest bytea PRIMARY KEY CHECK(octet_length(digest)=32),staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,
 epoch integer NOT NULL,credential_revision integer NOT NULL,aal smallint NOT NULL CHECK(aal IN (1,2)),
 expires_at timestamptz NOT NULL,revoked boolean NOT NULL
);
CREATE TABLE cs_v013_chat_integration.ip_rule(
 staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,network cidr NOT NULL,
 effect text NOT NULL CHECK(effect IN ('allow','deny')),PRIMARY KEY(staff_id,network,effect),
 CHECK(NOT (family(network)=6 AND network <<= '::ffff:0:0/96'::cidr))
);
CREATE TABLE cs_v013_chat_integration.assignment(
 id uuid PRIMARY KEY,staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,
 member_id uuid NOT NULL,feedback_id uuid NOT NULL UNIQUE,
 mode text NOT NULL CHECK(mode IN ('waiting','human','closed')),
 FOREIGN KEY(feedback_id,member_id) REFERENCES cs_v013_chat_integration.feedback(id,user_id)
);
CREATE TABLE cs_v013_chat_integration.receipt(
 thread_id uuid NOT NULL REFERENCES cs_v013_chat_integration.assignment,
 staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,epoch integer NOT NULL,
 operation_id uuid NOT NULL,member_id uuid NOT NULL,feedback_id uuid NOT NULL,
 expected_revision integer NOT NULL,revision integer NOT NULL CHECK(revision=expected_revision+1),
 text_digest bytea NOT NULL CHECK(octet_length(text_digest)=32),message_id uuid NOT NULL UNIQUE,
 notice_id uuid NOT NULL UNIQUE REFERENCES cs_v013_chat_integration.notices,
 created_at timestamptz NOT NULL,PRIMARY KEY(thread_id,staff_id,epoch,operation_id)
);
-- Separate global admission switch, empty means disabled.
CREATE TABLE cs_v013_chat_integration.control(singleton boolean PRIMARY KEY CHECK(singleton),enabled boolean NOT NULL);
ALTER TABLE cs_v013_chat_integration.feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.ip_rule ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v013_chat_integration FROM PUBLIC,anon,authenticated,service_role;
-- No roles, grants, policy exceptions, fixture rows, login, RPC or activation.
-- Later dedicated internal worker permission and all admin writers must adopt
-- consistent lock ordering control -> staff -> session -> assignment -> feedback.
COMMIT;
