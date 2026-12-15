# R11 — isolated native MFA REST test plan (not deployed)

Status: PREPARED ONLY. No Auth users created, no existing QA function altered, no production access. R8 expiry retry remains disabled. A successful test run is not a release authorization.

## Preconditions
- Owner separately approves a bounded run in existing MMHVAULT Auth-Staging, confirms Free quota and available execution channel. No new paid service, no GitHub Actions, no installation required if an existing Node 18+ runtime is available.
- Run --self-test offline first; --preflight probes only the exact staging gateway, without credentials. HTTP 401 proves gateway reachability only. Do not send passwords or keys to a third-party probe.
- An authorized administrator provisions exactly two fresh, confirmed synthetic users at reserved example.com addresses using the documented run ID format; no real email, no emails sent. Set server-managed app_metadata mmh_r11_run and mmh_r11_fixture (a or b). No existing users may be reused. Record exact UUIDs independently. Confirm no factors and no business data attached to either fixture. No change to RLS, JWT settings, MFA settings, triggers or auth tables.
- Supply environment values privately in the selected runtime: MMH_R11_APPROVED=STAGING_SYNTHETIC_ONLY, MMH_R11_RUN_ID (12–32 lowercase letters/digits), MMH_R11_APPROVED_UNTIL (UTC ISO time, at most 20 minutes ahead), MMH_R11_PUBLIC_KEY (staging publishable/anon only), MMH_R11_A_UID, MMH_R11_B_UID, MMH_R11_A_PASSWORD, MMH_R11_B_PASSWORD. Passwords must be distinct and at least 16 characters. Never commit or paste them into chat. No service-role credential in the runner.
- Run only once per fresh pair; do not retry an ambiguous mutation. Two independently issued sessions simulate two devices at API level, not physical Safari/PWA devices.

## Current runner coverage
Parallel enrollment using same reserved name, exact factor readback, TOTP challenge/verify, AAL1 removal rejection, per-account inventory isolation, backup enrollment/verification and removal with primary preserved. Every result sanitized; 60 request cap, 10-second request timeout, 20-minute approval window. AAL2 is required before verified backup removal. No automatic last-factor deletion. A failed or incomplete run never claims pass.

## Separate follow-up cases (not implemented or executed by this runner)
1. Native expiry: separately approve a fresh pending-only fixture and an observation interval consistent with the hosted service's actual expiry policy. Recheck server state and exact name, then use the native enroll API to observe whether the original pending ID disappears without deleting an active/verified factor. Do not change DB timestamps, config or clocks. Do not activate the R8 release gate solely from source review.
2. Concurrent distinct-factor operations: separately approve a synthetic-only test with two AAL2 sessions, check if both can remain valid, then test conflicting operations and post-state. If native service permits concurrent mutations inconsistent with the app's invariant, keep release blocked. Do not characterize duplicate-name uniqueness as an atomic global lock.
3. Physical iPhone PWA and Safari lifecycle remain separate tests. No client lock fallback that weakens security.
4. RLS business-data isolation remains existing protection; this script does not read business records or certify RLS behavior.

## Mandatory cleanup
Runner attempts local logout only, and explicitly reports admin cleanup required. After any run, including abort/timeout, independently identify the two preapproved synthetic users by exact UUID + confirmed email + server metadata; revoke their sessions and delete them through the supported admin interface. Verify exact fixture users, sessions and factors absent; verify no synthetic business rows from any signup trigger, without reading actual members. Never delete by prefix or by unknown factor ID. Do not leave the run open after timeout. If cleanup cannot be confirmed, block further runs and release.
