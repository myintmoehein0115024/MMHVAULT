# MFA Recovery R3 — REST transport and backup authenticator assessment (2026-12-15)

Status: staging REST connectivity still blocked from this runner. No production release or runtime change.

## New evidence
- Direct HTTPS staging Auth health request returned curl exit 6, HTTP 000 (DNS resolution failure).
- A no-credential read-only transport probe checked health, settings and factors/recovery-codes: all three returned curl exit 6, HTTP 000. The probe passed shell syntax checking. These are transport failures, not an Auth server rejection. No enrollment, redemption or authenticated test took place.
- Official Auth OpenAPI documents POST /factors/recovery-codes, including the server-side mfa_recovery_codes_enroll_not_enabled error. The hosted Free report in discussion #53493 is external evidence, not our project's response.
- Official Auth MFA reference documents multiple TOTP factors (up to 10); TOTP API is free. Recovery-code support remains experimental and must be verified on the actual hosted server.
- Current production login.html blob 225e283d9806f7126e0a686cbe60098319b13612, lines 579–584: selects only the first verified TOTP, challenges/verifies that factor, then checks AAL2.
- Current production js/mmhvault-n10-a7-83-security-center.js blob 318a40bc9abd8abbc32ba32fb94674cee41f00db, lines 143–155, 236–240 and 275–278: uses a single verified factor, rejects additional enrollment when any verified TOTP exists, and removes by the selected factor ID. Backup support therefore needs both sign-in and Security Center changes.

## Free backup authenticator candidate (not implemented)
- Keep native TOTP and existing AAL2/RLS authorization. Allow a second independently enrolled authenticator after verified AAL2; require successful verification before listing as usable. Do not replace the primary factor.
- Select a specific currently verified TOTP factor at login, challenge/verify only that factor, then retain all existing identity/AAL2 checks. Do not try a code against multiple factors automatically.
- Display factor management with explicit selected-factor removal, reauthentication and last-factor policy safeguards. Preserve pending enrollment cleanup and background timeouts; never store setup secrets in logs or persistent client storage.
- Acceptance: independent devices, invalid codes, user/session change, stale factors, AAL1 enrollment rejection, concurrent factor operations, removing backup vs primary, session revocation behavior, existing single-factor and no-MFA flows. Use only disposable staging test accounts. Backup must be enrolled before original access is lost.

## Next action
Use a network-capable local browser or terminal to reach the existing staging Auth health endpoint. A successful HTTP response (even 401) confirms transport only. Native generation needs a designated synthetic AAL2 session and an explicit actual API result; no token or recovery code should be sent to chat or committed. Do not enable recovery-code UI before the R1 acceptance gates pass. If native support is unavailable, prefer separately reviewed backup TOTP development.

References:
- https://supabase.com/docs/guides/auth/auth-mfa/totp
- https://supabase.com/docs/reference/javascript/auth-mfa
- https://github.com/supabase/auth/blob/master/openapi.yaml
- https://github.com/orgs/supabase/discussions/53493

No production database, authentication configuration, runtime files, real member records or additional paid resources changed. No formal deployment.
