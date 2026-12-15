# MFA Recovery R1 — preflight (not a release)

Status: native recovery-code availability unconfirmed on the existing free hosted Auth-Staging project. Do not merge or enable recovery-code UI on this evidence alone.

## Evidence (2026-12-15)
- The hosted staging database catalog contains the auth recovery_code factor type and the mfa_recovery_codes table. Catalog presence is not proof that enrollment or verification endpoints are enabled.
- Current login.html uses Supabase JS 2.57.4 and verified TOTP challenge/verify followed by the existing AAL2 and identity checks.
- Supabase documents experimental native recovery-code APIs; hosted-project availability must be confirmed independently. Dashboard account recovery is not equivalent to application-user recovery.
- References: https://supabase.com/docs/reference/javascript/auth-mfa ; https://supabase.com/docs/reference/javascript/auth-mfa-recovery-codes-generate ; https://github.com/orgs/supabase/discussions/53493

## Acceptance gates
1. Confirm native hosted feature availability and compatible pinned client version; no paid resources or production configuration changes.
2. Use only a designated staging test account, with a verified TOTP and a real AAL2 session. Never use production credentials or member data. No direct writes to auth tables.
3. Generate recovery codes at AAL2, display once, verify correct code count and server-reported remaining count. Never log or persist plaintext recovery codes in the client or test output.
4. Verify AAL1 rejection for generation and regeneration, wrong-code handling, lockout, concurrent replay rejection, cross-account rejection, invalid/expired sessions and old-code invalidation after regeneration.
5. From a new AAL1 sign-in, redeem one valid code through native Auth and require actual server-issued AAL2, remote user identity and the original application authorization checks. No custom JWT, local bypass, manual MFA deletion, or relaxed RLS.
6. Verify factor lifecycle (including last-factor removal, password reset, sign-out and deletion), existing TOTP and username/email/Google sign-in behavior, and cleanup of test resources.
7. Only after gates pass: add three-language Settings recovery-code management and a same-frame login recovery option; hide until supported. Keep optional MFA for users who have not enabled it. Confirm iPhone PWA, theme and accessibility behavior.
8. If hosted support is unavailable, retain original MFA and propose a separately reviewed second-authenticator option. Do not silently substitute a different security model.

## Current scope
Read-only checks and this development record only. No authentication request with a test identity has been executed. No production database, Auth settings, runtime files or membership changes. No paid resources, no release.
