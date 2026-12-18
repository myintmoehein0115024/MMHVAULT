# MMHVAULT Active sessions R99 — exact remote sign-out candidate

Status: **NOT RELEASED — release gate remains false.** Base: R98 live commit 1c1b5e2f8e7211dbec8de55d7de880d74cf9168b.

## Scope
- Other active session only; confirmation, localized visible red action, exact server-provided UUID, no device-name/IP matching.
- Remove the selected row only after an unambiguous successful server result. No history table, retention list, or browser-persisted sign-out history. Preserve provider security auditing; do not delete financial records.
- Keep R98 country/province/city auto-resolution and all existing authentication/MFA protections.
- User-approved Auth-Staging-only investigation; no production DB change, deployment, new paid resources, or real member data.

## New evidence
On MMHVAULT-Auth-Staging, the transaction in `r99-rollback-probe.sql` completed with PASS:
- AAL1 rejected for account with verified MFA; AAL2 allowed for this isolated fixture.
- Self, foreign, null, duplicate targets blocked.
- Target auth.sessions row truly deleted; associated fixture auth.refresh_tokens row removed by FK cascade.
- New inventory omits the target; old R55 inventory count also reduces.
- Existing session_access_ok denies the removed session's synthetic claims; caller, third same-owner session and unrelated account remain authorized; their sessions/tokens remain.
- Post-rollback readback: zero fixture users, sessions, refresh-token rows and factor rows; temporary schema absent.

This is a database rollback probe, not actual GoTrue HTTP token issuance or verification. Fixture IDs and tokens in the probe are non-credentials. Direct auth-schema deletion is a candidate technique, not an established supported native single-remote logout API; provider compatibility, concurrent refresh, existing JWTs, and all cascading relationships require confirmation. Staging references also include business_v21 session-bound records; validate expected cascades before considering production.

Frontend syntax check and focused controller assertions passed: `node --check js/mmhvault-n10-a7-83-security-center.js` and `node development/active-sessions-r99/r99-controller.test.cjs`. The assertions exercise extracted controller code with synthetic UI/auth, not a real browser. Localized copy and responsive visuals have not been accepted on actual Chrome/Safari/iPhone PWA.

## Future API contract — intentionally not provisioned
- `public.mmh_r99_list_login_devices()`: owner-scoped existing R55-shaped results plus session_id UUID. Private candidate in rollback probe.
- `public.mmh_r99_terminate_other_session(p_target uuid)`: true only for one removed active session. Preserve current session and account isolation; private candidate in rollback probe.
- Any future exposed wrappers must be SECURITY INVOKER, with default PUBLIC/anon EXECUTE revoked, and narrowly scoped authenticated access. Retain all existing checks. Do not expose the private schema through PostgREST, publish the wrappers, or flip the frontend gate before the remaining safety criteria pass.
- No fallback to global/others sign-out. Read-only fallback cannot authorize an action.

## Hard stop before release
Supabase access JWTs can remain valid after sign-out. Existing staging policy metadata does not prove session validity checks on all protected financial/private routes, Storage, authenticated RPCs, or active Realtime connections. The successful session-access guard probe does not prove these paths reject stale JWTs. Identify all actually used routes, preserve RLS/MFA, and ensure immediate server denial (or explicitly verified bounded semantics without misrepresenting security). Run authentic multi-device HTTPS/refresh/revoked-JWT, concurrent refresh and cross-account checks in the existing free isolated environment; verify cleanup. Verify target app logout/re-authentication, cached private data handling, and list refresh. No manual user verification is required for this R99 candidate. No history implementation is needed. Only after safety evidence, review the provider-managed auth-table mutation and cascade behavior, prepare deployment separately, and obtain release approval.

Official references:
- https://supabase.com/docs/guides/auth/signout
- https://supabase.com/docs/guides/auth/sessions
- https://supabase.com/docs/reference/javascript/auth-signout
