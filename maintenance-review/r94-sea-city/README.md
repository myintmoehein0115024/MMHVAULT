# R94 — Device detail city estimates, candidate only (2026-12-18)

Base: R93 c961425d3d27e2380121e9ce99a70a59d204719c; production main still at R91 9ed403f23251e2d3fbf723434fd18704f6600bd6 at start. No main update, deployment, Supabase access, database changes, real member data, new service, billing or auth configuration changes.

## UI and privacy

- Active sessions' existing owner-scoped detail shows recorded IP and verified global country estimate, plus separate estimated province/state and city. City estimates are **opt-in**: button only for a locally resolved country supported by the existing 11-country Southeast Asia pilot. First download ~1.11 MiB, shared per page thereafter. Outside covered countries, unknown/unsupported/private IP, missing province, no matching interval, or failures show unavailable. No fake translations, coordinates, city inferred from locale/time zone, or real-time location claims.
- English / Chinese / Burmese field labels, loading, retry, limited scope and download notice; original DB-IP place names may be English. Existing country labels and DB-IP attribution continue. Existing dialog width, narrow-screen field wrapping, safe area, light/dark theme variables and focus behavior retained; city action is a full-width wrapped 44px minimum touch target. Pending uses aria-disabled and a guarded handler; on success focus moves to status only if the action had focus. No list changes.
- City result must match the independently verified R90 country and public IP parser; R94 exports the R90 public-address guard and bounded stream reader, without altering their existing behavior. City file bytes are **identical** to R93 d179b62afafe7bd2d588edc3ba742f9b1809bafb. Reader body reused from R93; fixed monthly URL, exact packed/raw sizes and SHA-256, 15s fetch bound, single shared in-memory table, 60s failure cooldown, expiry 2027-02-01 UTC. Note first use may also require the separate already-existing R90 country asset (~2.10 MiB). No persistence of session/IP/location results.
- The data fetch sends only a fixed same-origin static asset URL, omits credentials/referrer, rejects redirect, no query parameters/path derived from IP or country, no request body or caller identifier. The act of requesting a city asset can indicate a user initiated a lookup in the supported region; the request does not reveal which country or session address. Normal website request logs are outside this component's control. No third-party API or additional server endpoint. Clicking attribution is a separate user navigation.
- City action checks the current owner/version/dialog ticket/row/visibility before module import result is used and again before displaying a result. Concurrent action blocked; closing/reopening, hiding, sign-out and changing account scrub state, late completions ignored. A fixed public table download already started can finish and be reused; the old session's result is never shown. Existing R55 and R36 fallback read-only RPC flow, owner/session/MFA/RLS protections, auth handlers, history-disabled and remote single-device sign-out block unchanged.

## Evidence

Syntax checks for runtime scripts and test passed. Exact source comparisons: app.html only one cache version string changed; the security center's preceding MFA/security implementation and list render/load/auth/visibility code after the detail functions are byte-for-byte unchanged. R90 country asset unchanged. The R93 production-independent end-to-end source boundary validation was not repeated.

Offline controlled runtime test ran actual R94 data loader + real R90 and R93 public December binary files under Node v24's VM with fetch controlled (NOT real HTTPS), and actual session-detail controller with synthetic minimal DOM/auth; only public reference/special-use test IP fixtures. 7 loader and 8 detail groups passed; evidence in test-result.json:
- actual IPv4 / mapped IPv4 / IPv6 data, country consistency, invalid/private/outside-scope no city fetch, fixed URL, credential/referrer omission, single-flight cache, date expiry, HTTP/network/corrupt/truncated/oversize recovery and cooldown, same-origin gate;
- no city request by opening detail alone, deliberate click, double-click blocked, EN/ZH/MY labels, real region/city and focus, outside-pilot/private fallback, R36 fallback, history remains hidden;
- old async results ignored after closing and opening a different device, signout, owner switch, hidden page; close before module import finishes means no city fetch; failure leaves existing country and IP intact.

Run from candidate repo root with existing Node (no package install):
```
node --experimental-vm-modules maintenance-review/r94-sea-city/test-r94.mjs .
```

## Release gates

Six runtime paths: app.html (one cache version value, 10.790.7-active-sessions-r94-sea-city); js/mmhvault-n10-a7-83-security-center.js; js/mmhvault-session-country-r90.mjs (additive exports only); js/mmhvault-session-city-r94.mjs; assets/geo/dbip-sea-cities-2026-12.bin; assets/geo/LICENSE-DBIP.md. Select only these six into the latest main after exact compatibility check/explicit release approval. Do not merge R93/R94 review files into live static site. Country and city December 2026 datasets need refresh before 2027-02-01 UTC.

Real Safari/Chrome and iPhone PWA rendering, dynamic module support, online static files/MIME/cache, signed-in owner-scoped live R55 list, account/device behavior and real regional accuracy remain unverified. Current local Chromium wrapper has no underlying browser; no new software installed, no authenticated/production browser test attempted. No exact signed-out history source or single-device revocation enabled. R94 is an isolated candidate, not a release.
