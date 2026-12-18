# R89 — Resume Active sessions real HTTPS acceptance

## Baseline
- R88 b3307f2 and R87 88ddd59 evidence remains in the original branch. Latest production baseline 2ac3423 contains Future Assets R3. R89 adds review-only code to that production baseline, without merging earlier runtime files.
- Existing Auth-Staging project remains ACTIVE_HEALTHY. No quota dashboard information was obtained: the organization Usage page requested sign-in. No credential was requested in chat. The connector can retrieve and deploy Edge Function source but does not expose organization usage, secret configuration, or Auth administrative account creation/deletion. Existing R75 remains unchanged.
- R87 country candidate is reused verbatim. R88 independently verified its pinned mmdb-lib package integrity. No duplicate MMDB tests or real member records were read.

## New executable acceptance
The review-only runner uses native Node fetch and has no installed dependencies. It fixes the host to Auth-Staging, pins the isolated temporary function path, disallows redirects and arbitrary outbound destinations, caps requests and response sizes, checks the original R87 deadline, and stops before network requests if explicit QA activation or synthetic fixture identity is missing. It only consumes short-lived signed tokens and a public project key from a secure execution environment. No service role, token logging, account creation, signout, SQL writes or deployment. Use two verified synthetic identities and a pre-enrolled MFA fixture; optional independently verified synthetic non-allowlisted and expired-token fixtures complete additional negative checks. A partial result returns a distinct exit code.

The runner compares the actual caller-scoped R55 rows with the actual temporary endpoint rows, checks an eligible AAL1 and an enrolled AAL2 caller, verifies AAL1 denial for enrolled MFA, anonymous denial, arbitrary IP and session body rejection, exact field allowlist, cache headers, country attribution and at least one real country resolution. It does not prove no asset fetch before authorization or asset-failure fallback: confirm those using controlled hosted observations, without reading raw member logs. Account and function cleanup must be confirmed independently. No actual signed-token requests have run.

## Remaining work
1. Confirm existing free organization headroom using Usage (read-only) once signed in. No upgrade or new resource.
2. Verify the way to safely provision and clean up the two designated existing/synthetic test users, configure the R87 flags and allowlist, and disable/delete the temporary function. Use fixed name mmh-r89-session-country-qa, verify_jwt=true, existing private asset and original deadline. R87 defaults remain disabled. Do not silently extend the deadline.
3. Run the HTTPS runner using real short-lived test credentials securely. Record aggregate pass/pending only. If required negative cases or cleanup cannot be established, keep region disabled.
4. Once genuine acceptance is available, integrate into the latest main in a new candidate with staging CORS / frontend ownership validation and explicit release review. Current UI, IP RPC, authentication protection, history and remote revoke guards remain unchanged.

## Current checks
Node syntax, --describe and missing-activation / missing-key early exits checked. No live endpoint, browser/PWA or production database validation occurred in R89.
