# R97 automatic city detail (2026-12-19)

User's R96 UI feedback: show province/city automatically in the opened session details; remove the Estimate city button. Runtime-only candidate 1c1b5e2f8e7211dbec8de55d7de880d74cf9168b, directly based on production R96 8fde95c6118359fb035159f6e4bcaf9c51dec9fc. This review-only branch must not be published.

- Two runtime changes: app.html (cache value only, 10.790.8-active-sessions-r97-auto-city), existing security-center JS (detail UI and auto trigger only). Remove city action/old translation/style/retry; keep the localized estimate/status fields and compact scope note. On a verified eligible country, city estimation starts once automatically in the currently open authorized detail. No startup/list fetch or automatic background retry. Closing/reopening an eligible detail may retry after the existing cooldown.
- Same 11-country scope, static same-origin country/city dataset and modules, versioned import URLs, asset integrity, one shared download/cache, 60s failure cooldown, no cookies/referrer/recorded IP entered into the data asset request. The first eligible detail now automatically downloads roughly 1.11 MiB if not cached, rather than waiting for a separate click; the request can indicate an eligible detail was opened but not the specific region/session IP. Normal site logs remain outside this component. State/province and city are estimates; names can be English.
- Session ticket/owner/row/visibility checks before and after dynamic import/result retained. Late results never render into another detail. No auth/RLS/RPC/database or other project changes; history and remote single-device revoke still disabled.
- Ten new offline integration groups passed, using exact unchanged public December data and controlled fetch in Node VM with synthetic DOM/auth. The source data boundary tests and full R94 transport tests were not repeated. Exact app cache-only diff and unchanged prior security/list/RPC/auth code checked. Actual signed-in Safari/Chrome/iPhone PWA rendering and production deployment remain unverified.

Run from review branch repository root:
```
node --experimental-vm-modules maintenance-review/r97-auto-city/test-r97.mjs .
```

Publish only the runtime candidate commit (not this review commit) with explicit approval.
