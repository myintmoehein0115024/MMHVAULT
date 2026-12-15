# MFA Recovery R16 — offline mock audit and staging prerequisites

Status: LIVE AUTH BLOCKED. R15 browser source unchanged (blob 87cf87b1c2d697a3ca86e1702deb467c7a486441). R14 browser connectivity evidence retained. No new accounts, real Auth calls, migrations, production access, or deployment.

## Actual offline tests
The inline script was fetched from the R15 branch and executed in an isolated JavaScript harness with mocked DOM, Auth REST, WebCrypto and browser APIs. No actual browser or cryptographic implementation was verified. The harness injected fake fixture identities and mock API responses; the live manifest remained null in repository code.

18/18 assertions passed:
- Default manifest locks all credential inputs and Start.
- Wrong project, unconfirmed quota, unconfirmed cleanup, expired approval, approval longer than 20 minutes, duplicate UID and secret key are rejected (7).
- Normal mocked run: same-name competition, two verification operations, negative AAL1 removal probe and successful backup removal; primary remains; exit code 3 indicates independent cleanup still required.
- Wrong identity blocks enrollment and logout.
- Ambiguous race network failure blocks verification.
- Incorrect race error code blocks verification.
- Unexpected AAL1 removal success blocks further testing.
- Changed session ID after verify blocks further testing.
- Backup removal failure blocks the suite.
- Logout failure explicitly requires administrator cleanup.
- Admin API route blocked before transport.
- Stop blocks subsequent fetch before transport.

These assertions test control flow, not native Supabase enforcement. No new RLS, physical-device, WebCrypto or full Chromium end-to-end test was performed. The mock logout failure returns 3 with a cleanup warning, not an all-clear. The existing client-side time/request limit does not constrain server-side access tokens. Closing/stopping can leave in-flight operations or sessions requiring admin cleanup. A real suite must not run until that cleanup is assured.

## Read-only staging preflight
- Project status ACTIVE_HEALTHY; organization plan free / tier_free. Actual remaining quota not exposed by the connected tools, not confirmed.
- Catalog permission check returned SELECT and DELETE table privileges for current SQL role postgres on auth.users, auth.sessions, auth.mfa_factors, auth.identities, auth.refresh_tokens, auth.mfa_challenges, auth.mfa_amr_claims and storage.objects. This only establishes SQL privileges, not authorization for the supported Auth Admin API or permission to directly mutate those tables. No member rows queried.
- R13 restrictive references and fixture cleanup gates remain mandatory. Confirm exact synthetic UID + verified email + server-owned metadata, inspect business and storage dependencies and revoke sessions before supported admin deletion. Independent exact-ID readback after deletion; no prefix-only delete, no direct auth-table writes.
- No available connected Supabase tool for native Auth admin user create/delete or remaining usage was found in the tool discovery. Actual fixture provisioning, reserved email compatibility, administrator cleanup authority, quota and live REST authentication are unverified. No use of service-role secrets in browser or chat.

## Next gate
Verify remaining quota and supported staging admin creation/deletion capability before creating the two new synthetic accounts. Do not disable project-wide security or open the live manifest. Preserve R8 expiry retry disabled. A separate authorization and executable cleanup route are required; no repeated version increments merely to rerun these checks.
