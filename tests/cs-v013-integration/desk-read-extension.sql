-- Isolated fixture extension ONLY; apply after unified-session-extension.sql.
-- Not a production migration. No actual member profile data, grants or seed rows.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
CREATE TABLE cs_v013_chat_integration.member_label(
 member_id uuid PRIMARY KEY,
 uid text NOT NULL CHECK(char_length(uid) BETWEEN 1 AND 40),
 nickname text NOT NULL CHECK(char_length(nickname)<=100)
);
-- A member submission read by an employee, not a member reading a staff reply.
-- Bind to source body digest so an edited body never inherits an old receipt.
CREATE TABLE cs_v013_chat_integration.staff_read(
 thread_id uuid NOT NULL REFERENCES cs_v013_chat_integration.assignment,
 staff_id uuid NOT NULL REFERENCES cs_v013_chat_integration.staff,
 epoch integer NOT NULL CHECK(epoch>0),
 body_digest bytea NOT NULL CHECK(octet_length(body_digest)=32),
 read_at timestamptz NOT NULL,
 PRIMARY KEY(thread_id,staff_id,epoch,body_digest)
);
ALTER TABLE cs_v013_chat_integration.member_label ENABLE ROW LEVEL SECURITY;
ALTER TABLE cs_v013_chat_integration.staff_read ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cs_v013_chat_integration.member_label,cs_v013_chat_integration.staff_read FROM PUBLIC,anon,authenticated,service_role;
-- No member read receipt is inferred from notice_reads. No attachment paths exposed.
-- All assignment / IP / staff writers must lock the corresponding staff rows
-- before any modification; reassignment locks both staff rows in UUID order.
COMMIT;
