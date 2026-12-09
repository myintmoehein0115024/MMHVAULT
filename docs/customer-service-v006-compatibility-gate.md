# Customer Service V0.0.6 — staging compatibility gate

Date: 2026-12-10. Bridge candidate: 322a3b4d7d82b59e6cf1b1554af83415035c883d.
Read-only catalog metadata inspection of MMHVAULT-Auth-Staging, no row reads or writes.

Observed:
- Current legacy admin uses mmh_list_feedback and mmh_update_feedback; neither was returned by the exact-name catalog query in staging.
- Staging has public.mmh_v2_qa_support_threads with (id,user_id) unique, and public.mmh_v2_qa_support_messages with (user_id,request_id) primary key and a composite FK (thread_id,user_id). sender is constrained to member/support. request_id alone is not a globally unique message identity.
- Existing private mmh_support_staff_qa_v003 contains staff_grants, assignments, reply_receipts and reply_audit; all four have RLS enabled. Existing reply_receipts records staff operations and revisions, not member reading.
- Staging mmh_is_admin is SECURITY DEFINER, authenticated execute allowed, anon denied. These metadata facts do not establish real MFA or endpoint authorization.
- No legacy endpoint was executed. No authentication records or member records accessed.

Candidate bridge defaults disabled. It validates scoped thread/owner identity, rejects stale asynchronous replies, keeps legacy and unknown receipt states at single check, only accepts scoped receipt results, gates member acknowledgment on active foreground rendered visible support replies. 28 synthetic tests passed, re-executed from committed source. No runtime import or endpoint calls.

Next stage: prepare a separate rollback-only staging candidate using synthetic copies of the observed composite-key structure, distinct member read receipts (not staff operation receipts), and simulated active grant/assignment and session gates. Actual authenticated adapter requires a verified existing auth/session contract and explicit approval. Keep legacy send, history, attachment behavior and main untouched. No assumed equivalence of staging/production schemas; no migration, privilege changes or real member testing authorized by this record.

If UI-only release is chosen first, retain single check and nickname unavailable label; actual browser/PWA acceptance and explicit release approval are still required.
