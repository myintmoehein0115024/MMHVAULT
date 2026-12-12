# V0.13 R9 integrated staging acceptance gate

Status: preparation only; no runtime activation or deployment authorized by this document.

## Verified baseline (2026-12-13 Asia/Bangkok)
- R8 source `6f4e62712bae8db2167a8bca17cfa92e43d5e6b7`; Netlify published deploy `6b1db8d330a1d281b55a02a4`, eight staff routes registered, Node.js 24.x. Owner confirmed four browser UI checks.
- Auth-Staging only: `ldivswlhtgmznzwhzsoi`. Existing staff Edge Function `mmh-cs-v013-staff-qa` ACTIVE v1, verify_jwt=true.
- Metadata readback: seven service roles NOLOGIN, separate TLS probe role NOLOGIN; zero TLS probe connections; control gate closed; authenticated execution of self-authority RPC denied.
- Existing TLS diagnostic ACTIVE v1 with JWT validation. Keep it unarmed. Prior deferral document at 22b7bce, docs/customer-service-v013-diagnostic-deferral.md, remains authoritative: do not repeat Alpha login, reset credentials, activate or invoke standalone probe.
- One attempt to POST empty JSON to the already approved closed R8 status route from the current execution environment failed DNS resolution before reaching Netlify. No live HTTP status or TLS claim.
- Latest main observed `3bfb8778ab3129458903f19077cf168774eba4ce`. Do not modify it.

## Combined acceptance prerequisites (not completed)
1. Confirm free-plan build/function/invocation budgets immediately before any cloud operation; no paid upgrade, add-on, agent run, retries, or external metered automation.
2. Use only a dedicated synthetic Auth-Staging administrator with a valid official Auth session and actual AAL2, through official Auth interfaces. No production token, no old Alpha reset, no direct mutation of auth tables, no token/password/OTP in chat or repository. Creation/enrollment of a new synthetic identity requires explicit scoped approval if needed.
3. Review current exact source of admin roster/account boundaries, self-bound authority RPC, staff signed handler, private ingress, and connection adapters. Real runtime assembly, pinned driver loading, authorized fixed origin and published deploy binding, trusted provider Context IP semantics, and exact path matching need verification. The R8 entry points remain hard closed; merely setting an environment flag cannot activate them.
4. Select an isolated secret delivery mechanism. Shared Supabase project environment secrets are project-wide; no credential injection into a shared project until reviewed and expressly approved. No real service-role key, public client secret or production database connection. Separate per-role credentials, bounded window, strict certificate and hostname validation, exact permitted test role/database, no fallback to privileged role.
5. Prepare one explicitly approved fixture-only activation scope, including exact objects, roles, test identity, network request budget, expiry and cleanup. No activation of replay executor as a login role. No real members, accounts, messages, or financial data. Do not grant ordinary members access to Admin RPC. Retain MFA and live identity checks.
6. Validate closed public R8 HTTP responses from an authorized browser or free runner without entering credentials; observed DNS blocker is not a failing application response. Keep this separate from enabling the service.

## Acceptance sequence after prerequisites and specific approvals
- Verify actual Netlify HTTPS request and provider IP context; deny spoofed forwarding headers. No IP values in public output.
- Verify signed request integrity, fixed staging target, gateway JWT, durable nonce admission and no automatic retries.
- Verify actual TLS with restricted service login identity, exact certificate/hostname, isolation and synthetic-only database operations. On unexpected identity, access or network error stop.
- Verify current AAL2 Admin authority and bounded roster; create only a synthetic staff account, set synthetic password through Admin, verify epoch and credential revision, explicit enable, IP allow/deny and revocation. No real password or credential displayed. Verify MFA enrollment if required; do not bypass.
- Verify isolated staff login, assigned synthetic conversations, two-way messages, read receipt, logout/revocation, cross-account denial, cleanup.
- At end or earliest failure/expiry: close gates first, revoke temporary credentials and sessions, restore NOLOGIN, remove approved temporary config/fixture data, verify no active connections and no residual access. Retain R8 closed deployment and R1 rollback pointer. Do not publish production.

A single integrated acceptance is the target; do not imply these steps have been executed. Any database/authorization/secret/deploy changes require exact additional approval. If an official provider tool cannot perform an action, record that limitation and use only authorized console assistance; never work around it with production credentials.
