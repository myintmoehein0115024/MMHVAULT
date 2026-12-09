# Customer Service V0.0.9 — template storage and knowledge base foundation

Date: 2026-12-10. SQL candidate commit 61e9125115096e2af09ea8149d6a4e46ea0301b9, blob 1cf49cdfb42f49a78163445d45c82392d0b11bf5.

## Durable quick reply fixture
Four private synthetic tables: staff, session_fixture, template, operation. Three SECURITY INVOKER functions. Staff row serialization, per-staff/per-language cap, partial unique index, revision checks, owner-scoped operation replay, deleted ID tombstone, synthetic MFA/expiry/revocation, explicit rollback. 36 assertions prepared, static guards checked, not executed against PostgreSQL. No real users, grants, API or migration. Current fixture stores full synthetic request payload to test idempotency; a production design must replace body retention in the operation log with a canonical payload digest and bounded retention, enforce privacy cleanup and audit scope, and test two concurrent sessions. A tombstone clears template body, not historical fixture operation payload. Separate implementation required.

## Actual authentication adapter gate
Do not wire fixture token input to production. Derive actor from validated server authentication; verify session owner, active session, expiration, required AAL, current staff grant and assignment as appropriate. Resolve member by authorized conversation, not client UID or metadata. Existing staging directory slot is not confirmed UID. Keep member read receipts distinct from staff reply receipts. Reuse verified existing authorization mechanisms only; no broad auth-table grants. Actual backend adapter remains design, requires approval and separate integration tests.

## Official knowledge base foundation (design, not implemented)
- Categories: Registration & Login, Account & Security, Transactions, Investment, Cash Flow, Analyze, Budget, Future Assets, Report, Exchange & Market, Business Management, Settings, Email & Notifications, Installation & Tutorials, FAQ/Troubleshooting.
- Stable article ID, category, audience/product scope, source reference and source version, lifecycle state (draft/review/published/disabled), revision, author/reviewer and review timestamps. Separate language revision records for zh/en/my. Publication only after explicit editorial review; untranslated or stale content must not be silently represented as verified.
- Retrieval only from currently published and enabled revisions within allowed product/language scope. No private member data, secrets, internal prompts or account credentials. Treat article content as untrusted data, never executable instruction; refuse unsupported answers and offer human escalation. Cite the relevant official article when available.
- Admin UX: list/search/category filters, article editor, three-language preview, version history, publish/disable with approval, rollback to an approved revision. No actual UI or AI model calls in this stage.
- Next isolated tests: draft exclusion, disabled exclusion, language/version isolation, stale-source detection, authorization, injection-resistant data boundary, review workflow, and no-answer fallback. Do not publish financial guidance or invented official steps.

## Release preservation
Admin candidate blob 3a11dce9a662b820df0ec2713f930f0bb8a3fc71, latest main 6495dbf41f4eeb4fa002b565f032bb05170106ff, main admin blob d795642e843e912df43493796ddd868ea3afe0c5. No changes to admin.html or main by V0.0.9. No deployment, real database write or new paid resource.
