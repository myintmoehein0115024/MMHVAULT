# R87 — Active sessions country integration candidate (review only)

## Current boundary
R84 UI-only candidate baseline: 78f2f138961d93e9ddf469b65abdde9cc10c3b69. R86 installed two read-only IP RPC functions in production; the production frontend and database are not changed by R87. The R44–R85 development history remains on its existing branches; R87 does not merge into main. No region lookup, logout history or single-device revocation is enabled. No deployment, new resource, real-member record access or paid resource purchase.

## What is reused
- R65 public-address filter, source/date validation and country-only resolver, without the standalone synthetic test harness.
- R69 caller-scoped RPC row validator and field allowlist, without the standalone synthetic test harness.
- R75 fixed private asset download, bounded streaming, compressed and raw SHA-256 verification, decompression bound and pinned mmdb-lib 3.0.3. The former admin-only diagnostics endpoint is not modified or reused as a member endpoint.
- Read-only Auth-Staging artifact metadata confirms private bucket and exact 4,166,653-byte compressed file. This is metadata only, not a fresh content checksum or download.

## Candidate constraints
- Staging host locked; server-side feature flag and reader approval flag default off, bounded to the existing R75 QA expiry 2026-12-19T00:00:00Z. No UI or production inclusion.
- Only explicitly designated synthetic staging accounts after Auth user validation; anonymous, missing/invalid auth, query string and request body rejected. No browser CORS integration in this candidate.
- Caller bearer + anon key for Auth and a single R55 call with empty RPC arguments. No service role in either call. The unchanged R55 gate decides MFA, session ownership, account isolation, expiry and account eligibility. No fallback bypass.
- Validate and whitelist session rows first. Only then access the fixed private dataset; service role is confined to that fixed asset fetch. Never send session IPs to a third-party service. No arbitrary IP endpoint, no account/session-ID input, no raw auth records or tokens returned.
- Dataset verification/caching in memory only; session list and responses are never cached. Invalid, stale, private/reserved, missing, or unresolved IP receives null country. Failed asset loading leaves authorized IP list usable. Errors sanitized; no personal-data console logging in candidate source. Hosted platform request logging and privacy/retention still require review.
- Country estimates only, with DB-IP attribution; no city, precise physical location or fabricated fallback.

## Verification performed this round
- Reviewed R65, R68, R69, R70, R75 source/design and actual staging private bucket artifact metadata without real-member data access.
- Node JavaScript module syntax check passed. No run of Deno, live Edge deployment, actual signed user-token REST joint test, or browser/PWA test.
- Existing R75 cloud diagnostic and prior staged checks are evidence for reused parts, not proof of this new endpoint or production readiness.

## Next gate (separate approval)
1. Confirm existing free runtime/storage/egress headroom, exact dependency provenance/SRI and privacy-safe staging logging; do not claim current quota from historic measurements. Do not set reader approval flag until independent dependency review is satisfied.
2. If approved, deploy only a temporary, separate Auth-Staging endpoint with gateway JWT verification enabled and two explicitly synthetic test accounts. If the existing QA deadline has passed, review freshness and explicitly approve a new bounded window rather than silently extending it.
3. Verify actual signed-token calls: own list including current device, cross-account denial, AAL1 denial for enrolled MFA, AAL2 own list, expired/anonymous/non-allowlisted denied, no location lookup before auth succeeds, null country on asset failure, no third-party IP transfer. Record sanitized aggregate outcomes only; disable component and clean up temporary accounts/configuration after QA.
4. Real browser/three-language/theme/mobile/iPhone PWA behavior and production release are independent later gates. No new database functions required by this candidate. Historical sessions and remote single-device revoke remain blocked.

Rollback: do not enable or deploy the candidate; discard the isolated branch or revert its review files. No production rollback is needed.
