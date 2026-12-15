# MFA Recovery R2 — native interface and SDK compatibility (2026-12-15)

Status: compatibility preflight complete; live authenticated API acceptance BLOCKED. Not approved for production.

## Verified evidence
- R1 record: docs/mfa-recovery-r1-preflight.md.
- Existing hosted MMHVAULT-Auth-Staging project reports ACTIVE_HEALTHY. Read-only catalog query shows neither http nor pg_net is installed. R1 previously recorded recovery-code factor/table existence. Neither database health nor table existence establishes native endpoint enablement.
- Current production source was read only: login.html pins Supabase JS 2.57.4 and retains its AAL2 check. No runtime file changes.
- Supabase JS changelog 2.116.0 (2026-09-07) first introduced the MFA recovery codes API. This is the documented minimum introduction version, NOT a version selected or security-approved for deployment.
- Native JS documentation describes experimental recoveryCodes.generate, verify and regenerate APIs with explicit experimental opt-in. Native verify is documented to upgrade the authenticated session to AAL2 and consume one code. This behavior has NOT yet been verified against our project.
- Community discussion #53493 (2026-11-17, follow-up 2026-11-21) reports a hosted Free project returning mfa_recovery_codes_enroll_not_enabled. This is external evidence, NOT a result from our staging project.
- Direct staging Auth health request from the local runner failed DNS resolution (curl exit 6, HTTP 000). A second web transport could not open the health endpoint. Neither result establishes the server's HTTP status, Auth version, or feature enablement. No real AAL2 test session, generation, redemption, or replay attempt was run. No new extensions or test accounts created.

## Release gates
- Keep the current MFA / AAL2 / RLS checks unchanged.
- If a permitted staging REST transport is available, verify native endpoint availability with a designated synthetic account using the supported pinned SDK and an actual AAL2 session. Keep all credentials and recovery codes out of logs and source control; clean up test-only resources.
- Only if native enrollment and verification pass, proceed to replay, concurrency, lifecycle, identity and authorization tests listed in R1. Do not present a recovery-code entry point before all gates pass.
- If native support is confirmed unavailable, evaluate a separately approved second TOTP authenticator as the zero-extra-cost fallback. Do not delete factors as a login shortcut or create custom AAL2 claims.
- No production SQL, settings, credentials, data, SDK upgrade, paid resources, or deployment. Documentation only.

## References
- https://github.com/supabase/supabase-js/blob/master/CHANGELOG.md
- https://supabase.com/docs/reference/javascript/auth-mfa-recovery-codes-generate
- https://supabase.com/docs/reference/javascript/auth-mfa-recovery-codes-verify
- https://supabase.com/docs/reference/javascript/auth-mfa-recovery-codes-regenerate
- https://github.com/orgs/supabase/discussions/53493
