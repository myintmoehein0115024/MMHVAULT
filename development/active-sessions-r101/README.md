# R101 — real HTTPS session termination evidence (staging only)

R100 Logo loader UI was released separately on main `4dfba3099d9c80a0ed4886652c5ed5b03bc3fae7`. This independent branch retains the R100 guarded termination candidate. **Do not enable the production remote-termination flag or apply any SQL here to production.**

41 real HTTPS assertions passed (20 AAL1/Auth/PostgREST; 13 real TOTP/AAL2; 8 fixture-only Data API pre-request), not mocked JWTs or RLS simulation. The test uses only synthetic credentials / fixture transaction rows on the existing free Auth-Staging project. The HTTP extension exists only inside a rolled-back test transaction. Runtime tokens, passwords, TOTP secrets and publishable key are not recorded here. The evidence JSON contains sanitized check names, status codes and booleans. The test accounts, refresh tokens, MFA factors, temporary policy, public wrappers, test schemas, pre-request config and temporary HTTP extension were confirmed absent by a subsequent readback. Provider audit logs were not altered.

## Reproduction (requires separate authorization; do not repeat by default)
1. Confirm isolated staging (never production), no fixture IDs or schemas in use, no pre-existing HTTP extension or pre-request hook, appropriate existing auth/RLS guards. Stop if any preflight assumption differs.
2. 01-stage-setup.sql creates only synthetic accounts and scoped test infrastructure. These SQL files are QA artifacts, not migrations.
3. Substitute the staging publishable key for the placeholder in tests 02, 03 and 05, exclusively in a secure ephemeral execution context. Run 02 and 03 separately. Each test rolls back temporary HTTP SQL objects; Auth service HTTP effects persist until cleanup.
4. Only in this staging project, run 04-hook-setup.sql after confirming no prior PostgREST pre-request setting. Test 05 validates the fixture-only hook. Do not configure a global production hook from this proof.
5. Regardless of failures, run 06-reset-hook.sql, confirm exact setting removed and allow configuration reload, then 07-cleanup.sql and 08-cleanup-verify.sql. Expected all 11 counts zero. Never delete provider audit logs.
6. Preserve R100 production release gate=false until remaining risks resolved. Already-issued Storage signed URLs are bearer capabilities and may remain valid until expiration; authenticated file paths and Realtime changes (especially DELETE) must be audited, and actual existing authorization/edge functions checked. Physical-browser/PWA and full production compatibility are not covered by this result. Production changes require explicit approval.

No runtime file was changed by this R101 evidence-only commit; no additional paid resources or production database changes were made.
