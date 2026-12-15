# Log Optimization R7 — release gate (read-only review)

Status: conditional release candidate, awaiting separate explicit production approval. No production changes made.

## Verified baseline
- Main: c8f4e61f1ec82f7b338c6345c409fd92a1bade47. R4 QA: 8bcb68f2d8e58eb306fa34ad8ad60e152de1cae4.
- R3 admin.html blob 0c531c5937a5f0457f6cacc238559feb7275d992; base blob 23c07c540c6d85c673e19302edd4995e57a2ac45. Only 10 added / 4 removed lines in runtime file. Two existing update RPC callsites, no new callsites. Inbox script parses successfully; handles both 40001 and PT409, blocks rejected revision until fresh revision; no automatic write replay.
- Live production function definition compared exactly against candidate after replacing only two conflict-code literals. Original body hash ceca118a96785e5cbd8cd52821f1f3a2. Signature, SECURITY DEFINER, empty search_path, owner and existing ACL must be preserved. Public wrapper stays SECURITY INVOKER. Anon EXECUTE denied; authenticated EXECUTE retained, with existing admin check. Service role has wrapper execute but not direct internal function execute. feedback/notices RLS enabled, one policy each, no anon SELECT/UPDATE or authenticated direct UPDATE.
- Latest default 24h aggregate: 86,288 original conflict events, zero PT409 conflict events. Point-in-time pg_stat_activity matching RPC count zero; does not prove no live retries at other times.
- R6 user screenshot and server readback: 2026-12-15 21:56:39.142–39.985 UTC, HTTP 409, PT409, matching marker, 843 ms. Window 21:46–21:57 UTC: 1 matching POST, 1 OPTIONS, 1 marked PT409 event, 0 marked 40001. R5/R6 temporary functions and cleanup jobs independently confirmed absent. R6 was a synthetic RPC, not full customer support authentication.
- R4 independent transactions did not overlap; actual simultaneous concurrency remains unverified. Existing actual admin/MFA/RLS and browser attachment flows not end-to-end tested.

## Proposed production sequence (not executed)
1. Obtain explicit authorization covering only admin.html and two conflict-code substitutions in existing internal function. No new permissions, functions, tables, migrations of member data or logging changes. Check current main, exact live definition, function owner/config/ACL, wrapper and admin predicate hashes, and table policy baseline again. Abort on unexpected drift; never overwrite newer main changes.
2. Publish only reviewed admin.html change via existing free deployment route; verify served page/version and dual error-code support. If cannot verify deployed version, stop before DB change. Cached clients may display generic failure rather than new conflict text.
3. Capture exact original definition and metadata in current authorized execution context. Apply guarded CREATE OR REPLACE atomically with short lock/statement timeout; guard full definition and metadata, not only body hash. Verify definition equals prior definition with exactly two intended replacements and same owner, ACL, security, settings and dependency signatures before commit. Any mismatch => rollback. Do not modify wrapper, admin predicate or RLS. No test calls using real member records.
4. Independent catalog readback after commit. Inspect aggregate old conflict/new conflict logs in a bounded interval and compare rates after ingestion lag. Do not declare billing-byte savings or existing retry termination without evidence. If an old transaction continues retrying, investigate through official support/authorized diagnostic path; do not terminate sessions or restart production without separate approval.
5. User verifies ordinary admin feedback/chat UI in actual use. No automated production synthetic fixture in this scope.

## Rollback
- Before DB commit: transaction rollback, leave original function intact.
- Frontend-only problem: revert only R3 changes using exact reviewed diff on current branch, retain PT409 if DB already changed. Avoid reverting unrelated commits. Old UI may show generic error for PT409, but server protects revision.
- DB-specific regression: separate explicit rollback approval; restore captured original definition atomically only after matching deployed candidate baseline and permissions; confirm exact readback. Reintroducing 40001 may revive log storm, so prefer forward correction where possible. Do not perform broad database restore, alter RLS, disable logging, or kill sessions.
- Deployment path, real concurrent HTTP writes, logged byte savings, and old retry termination remain release/after-release checks, not passed tests.
