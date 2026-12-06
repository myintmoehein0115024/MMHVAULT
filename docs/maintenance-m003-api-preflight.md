# M003 bounded API preflight and test runner design
Base dba3e9713e8a6be9d9dd1a0639572348c7e466e0. No endpoint deployed.

## Verified staging preflight
- Existing Auth-Staging project ACTIVE_HEALTHY, organization plan Free, database approximately 22.3 MB; no extra resources created. This is not a full network/compute quota audit.
- Existing public.budgets RLS enabled, zero permissive write policies. Keep these unchanged.
- Both previously specified QA identities exist, but only one has a verified MFA factor. Do not grant the second write privileges, weaken AAL2, reset MFA or create identities without explicit approval.
- No dblink; proposed independent fixture public.m003_budget_api_qa absent.
- No passwords, keys, tokens or account rows exported. Only aggregated account/factor state and masked labels checked.

## Currency checks executed offline
Reviewed exact conversion functions at base (details module blob d2f3250541f63e93c849f64da46f817305fcd6be, link module blob 0a22d2b6186b767a142ef2ba4df1f7ed64d8ba7a). Ran copied function bodies with synthetic USD=1, THB=35, JPY=150, missing MMK rate. 12/12 checks: USD total 428.57, Expense Shared=100, Personal Shared=200 and Family=100, JPY group amounts, missing/zero rate, negative Personal, tiny positive rounding loss, missing map, unknown currency, same-currency no change and original draft unchanged. This is offline arithmetic, not HTTP or live FX.

## Prepared acceptance protocol (not executed)
- Keep the approved two-MFA-identity gate unless owner explicitly approves a narrower acceptance scope. With one verified identity, two independent AAL2 sessions of the same identity can exercise the CAS race; a synthetic second owner can check negative RLS access, but cannot replace a positive two-user HTTPS test. Record that limitation.
- Test-only table name public.m003_budget_api_qa; no existing table write. Use exact copied defaults, constraints, key, synthetic parent FK and integrated guard from prior QA. Use a private allowlist and fixed expiry; only approved verified MFA identities, owner match and valid session required. Revoke default grants before explicit least-privilege grant. No anonymous access; no broad API config or auth table grant. Keep the fixture name hard-coded in test runner; never fall back to budgets. Setup transaction and cleanup must be separately verified. No automatic retries.
- Browser runner receives already authenticated test clients, does not request or print credentials or tokens. Confirm staging URL, user identity and AAL2 before requests. Use isolated synthetic month; insert exact maps and readback; two independent client requests with same prior UUID via Promise.allSettled, assert exactly one success, final row equals winner and expected UUID null; duplicate insert race; stale conditional write returns no match; legacy default upsert rejects protected Personal; new clear succeeds; legacy save after clear rotates token; wrong-owner SELECT/UPDATE/DELETE and unauthenticated requests denied; missing rates are handled offline. Do not use a production URL.
- Limit lifetime and test rows; revoke access and drop only independently named fixture objects after run; independently query catalog for absence and original public.budgets write policy count unchanged. Do not delete real QA or other accounts. Auth deletion remains a separate gate.
- The two-identity preflight failed; therefore no database/API object created, no HTTPS request or two-session race executed, and no live deployment. Actual authenticated browser sessions must be supplied by the user through the normal login interface, never via chat credentials. No release.
