# Future Assets Cloud Sync R4 — isolated RPC and backup verification

Base: R3 commit 10ed714f6c10a6d83c09390f085eccdf44803fc7. Date 2026-12-15 Asia/Bangkok.
Scope: existing Auth-Staging and development branch only. No production connection or production data operations, no new resources, no release.

## Database evidence
The R3 candidate DDL was executed inside a rollback-only PostgreSQL subtransaction. Auth-Staging lacked the production N10 guard schema; a temporary copy of the previously catalog-verified guard logic was created within the same subtransaction, not a replacement of any existing guard. Two freshly generated synthetic auth identities and one synthetic verified factor were used. Session claims were simulated, not issued by actual authentication.

24/24 checks passed: restricted RPC grants; restrictive N10 policy; both RPCs security invoker; anon read/write denied; unenrolled AAL1 empty/read and save receipts; second simulated session read; duplicate first-save conflict; matching revision save; stale revision conflict; newer plan preserved; reused revision denied; invalid version denied; wrong-owner read/save denied; enrolled AAL1 read denied (not empty); enrolled AAL1 save denied; direct table MFA bypass denied; enrolled AAL2 read/save allowed; direct cross-owner read denied; anonymous-auth RPC read/save denied.

Intentional rollback verified absence of table, both RPCs, temporary guard schema, both synthetic auth identities and synthetic factor inside the same call. Independent readback confirmed table, both RPCs, temporary guard schema, policies and column grants absent (6/6).
These are real PostgreSQL calls with simulated roles/claims and sequential CAS, not actual REST authentication or parallel client requests.

## Backup integration
Updated js/mmhvault-forecast-v1.js and app.html. Export includes the confirmed account cloud plan, or explicit null if genuinely absent. Existing local-only plan with no cloud row requires saving first. Older backups without the optional field, or null, leave forecasts unchanged. Import preview verifies account identity and exact normalized V3 shape; restore only creates a missing forecast, using expected_revision=null, never replaces a cloud or existing local plan. A concurrent cloud creation is retained. No changes to existing transaction/budget/Exchange restore semantics.
15/15 mocked adapter checks passed: fixture saved; owner and amount exported; existing cloud kept; old backup absent; null preserves cloud; wrong owner rejected; malformed rejected; legacy local kept; unsynced legacy export blocked; missing preview; CAS create; concurrent creation kept; denied export; denied preview; wrong-owner receipt rejected. JS and both edited app inline scripts parsed.

## Remaining gates
No actual browser/PWA backup UI, live REST login/MFA, true simultaneous requests or production RPC tested. Backup uses confirmed cloud only; unsaved edits are not included. Existing app restore is not atomic across modules; forecast is independently CAS-protected. Current export with new client requires forecast RPC availability, so database activation must precede app publication. Verify full account deletion/reset lifecycle, actual REST exposure, cache/script version and existing app release integration. Existing direct-table grants remain owner/MFA restricted but CAS is enforced by the app RPC path, not all arbitrary owner table writes. No production activation authorized.
