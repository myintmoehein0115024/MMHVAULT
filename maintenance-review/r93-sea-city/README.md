# R93 — Southeast Asia city pilot, review only (2026-12-18)

Base: R91 production commit 9ed403f23251e2d3fbf723434fd18704f6600bd6. No runtime, production database, staging database, hosted service, permissions, MFA/RLS, sign-out, real-member data, or release change. The R90 global country estimator is unchanged.

## Actual source and size

DB-IP City Lite December 2026: https://db-ip.com/db/download/ip-to-city-lite
CSV format: https://db-ip.com/db/format/ip-to-city-lite/csv.html
Public download: https://download.db-ip.com/free/dbip-city-lite-2026-12.csv.gz
DB-IP's page lists 7,524,275 rows, 635.3 MB CSV and 119.5 MB MMDB. Direct HTTPS HEAD/content download returned 84,542,583 compressed bytes; compressed SHA-256 2abbd3e236894e0ac2e4c618da9a9eb107409a9a672dc6cdb23537bb08882584. The publisher's uncompressed MD5 and SHA-1 matched; independent SHA-256 and exact sizes in manifest.json. An additional generation using single-pass source digest validation produced byte-identical output.

**IP Geolocation by DB-IP** — https://db-ip.com/
DB-IP Lite is distributed under Creative Commons Attribution 4.0 International (https://creativecommons.org/licenses/by/4.0/).
Transformation: keep only BN ID KH LA MM MY PH SG TH TL VN and the original country/state/city values; remove latitude, longitude, continent and all other countries; merge only adjacent intervals having identical location values, encode to a sparse explicit-boundary binary table, gzip compress. The derived binary is distributed under CC BY 4.0 with attribution. The CSV source provides English city/state names, not authoritative multilingual labels. No precise location or claim of residency.

The eleven-country scope is a proposed pilot, not a user-approved scope or a worldwide city service. Country remains worldwide. Outside the pilot, mismatched city/country, absent interval, unknown/private/reserved address, expired dataset, unsupported browser, and failed integrity: city unavailable. Do not infer from neighboring ranges, IP registrant, time zone or device locale.

Compressed 1,162,094 bytes (about 1.11 MiB), raw 3,765,771 bytes, 8,125 unique provider location values, 97,664 IPv4 + 64,141 IPv6 sparse ranges. Hard design caps: 4 MiB compressed / 16 MiB raw. No full City Lite asset in the repository. Candidate expires 2027-02-01 UTC, like R90. Update with an independently reviewed fresh month. No live asset request or application integration in R93.

## Actual offline evidence

- Tested the real compressed December 2026 artifact, not fabricated geolocation results.
- Independently streamed the publisher CSV to check **168,575** selected source intervals, **337,150** boundary lookups, **59,014** gap endpoints (each against all eleven expected countries), 168,575 country-mismatch denials.
- Validated dictionary uniqueness, sizes, ordered/nonoverlapping explicit ranges and exact packed/raw SHA-256. Corrupt/truncated file rejected, typed invalid inputs and expiry boundaries passed. Node syntax passed. Byte-identical regeneration confirmed.
- Pure review reader has no network, browser storage, authentication, account data or UI code. It takes a numeric public-address key and an independently obtained country; it is NOT a public IP parser or a stand-alone arbitrary IP endpoint. It is safe for future use only behind R90's existing public-address filter and verified owner-scoped R55/session-detail gate. See test-result.json. The tests do not establish browser/PWA execution, live owner-scoped RPC, user-specific accuracy, or deployed performance.

Reproduce using Python 3 and Node (no dependency install), after obtaining the exact official gzip file:
```
python3 build-sea-cities.py dbip-city-lite-2026-12.csv.gz pilot.bin
python3 check-real-source.py dbip-city-lite-2026-12.csv.gz > boundaries.ndjson
node test-city-reader.mjs pilot.bin boundaries.ndjson
```

## R94 integration gates (not included)

Obtain scope approval. Share the existing R90 address parser/filter without duplicating validation, and obtain the already authorized country estimate first. The city asset must have one fixed same-origin HTTPS versioned path, omitted credentials and referrer, no query/fragment/account/IP/scope-derived filename, and be explicitly user-initiated (one download max/shared cache). Do not call any third-party location API, persist IP-to-city results or collect member IPs. On every display enforce unchanged owner, selected row, session/detail ticket, visibility and verified country; abort/ignore stale results. Keep country and IP visible on unavailable city. Use localized field labels, source attribution and a clear estimate/limited coverage notice; preserve provider names, no fake translations. Only display state/city, not coordinates or location precision. Integration code, failure/async safety, release cache, Safari/Chrome/iPhone PWA and authenticated owner acceptance remain separate; obtain release approval. No new hosting resource is needed by this candidate, but real bandwidth and usage must be kept within existing capacity.

## Exact signed-out device history

No implementation resumed. R82/R83 require new authoritative evidence or an explicitly approved isolated real-auth channel. Reviewed current official Supabase https://supabase.com/docs/guides/auth/sessions and https://supabase.com/docs/guides/auth/audit-logs. Documentation distinguishes session identifiers in JWT / auth.sessions and audit logout events; audit database storage is optional, example event schema does not document exact session-ID receipt, and IP is generally empty for login/logout/token events. No new evidence to safely attribute a logout to a particular historical device. Account audit activity is narrower and not identical to signed-out session history. Keep existing history source and single-device revocation gate disabled; no extra mock test, real auth request, audit data access, triggers or production modifications.
