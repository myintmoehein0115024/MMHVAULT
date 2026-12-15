# MFA Recovery R13 — QA execution and cleanup preflight

Status: BLOCKED for live testing. R12 runner unchanged. No fixture creation, authentication mutation, deployment, or production database access performed.

## New evidence (2026-12-16)
- Existing Node.js v22.16.0 is available in the current execution environment. DNS lookup of the staging host, supabase.com and github.com fails with temporary name-resolution errors. The management connector can read staging catalog metadata; this is not a usable end-user Auth REST transport.
- Organization plan confirmed Free. Remaining actual quota was not verified. Do not invoke metered third-party browsers or add a new hosted resource.
- Staging catalog contains 66 foreign keys referencing auth.users, auth.sessions or auth.mfa_factors: 42 CASCADE, 17 RESTRICT, 6 NO ACTION, 1 SET NULL. No non-internal triggers were returned for those three parent tables in the inspected catalog. This does not prove that all dependencies are covered or that deletion succeeds.
- Official Supabase admin createUser documentation supports email_confirm; it does not prove that the existing reserved example.com fixture addresses will be accepted in this hosted project. Do not change project-wide email confirmation settings, invite a real address, or use a third-party mailbox to work around rejection.

## Execution gate
1. Verify direct connectivity in an already available trusted execution environment; a credential-free HTTP response from the exact staging health endpoint establishes reachability only. If Node is already available there, run the existing R12 runner's preflight. No installation or additional service required for that option. No secrets in browser console, chat, public source, or third-party probe.
2. Independently confirm the Free quota and authorize the bounded two-account run, including creation and cleanup. Create only the previously specified synthetic identities through the supported staging admin interface with server-controlled fixture metadata; no signup emails. If the email domain or provisioning is rejected, stop. Reapprove an alternative controlled test domain before any code change or retry.
3. Record exact newly created fixture identifiers privately, and confirm both are fresh and have no business records, storage ownership, or unrelated roles. Never use prefix-only matching. Confirm ownership against exact UID, confirmed email and fixture metadata before any mutation.
4. Before deletion, inventory relevant references for those exact fixture IDs, including restrictive foreign keys and any non-FK ownership records. Unexpected nonzero business dependencies block further tests; investigate individually, do not relax constraints or delete unrelated rows.
5. Attempt local logout using verified fixture sessions. Use supported admin account deletion only for the exact approved synthetic identities, after verifying session revocation. Check exact user IDs, session/factor IDs, identity/refresh-token dependencies and fixture-owned business/storage records independently after deletion; never return a cleanup pass if evidence is missing. Do not claim that deletion immediately invalidates every previously issued access token.
6. Preserve the R8 disabled release gate. Actual native expiry and distinct-factor concurrent mutations are still unverified; no production merge or deployment.

Official references:
- https://supabase.com/docs/reference/javascript/auth-admin-createuser
- https://supabase.com/docs/guides/auth/managing-user-data
- https://supabase.com/docs/guides/auth/testing-auth-flows
- https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations
