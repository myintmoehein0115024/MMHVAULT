# R68 — Actual offline MMDB reader acceptance

Baseline R66: 9e21a5d99d2373ffbc927bc9e7cefbbd6ad4f2a6. R67 was blocked by DNS; the user supplied the candidate reader archive. No staging or production deployment.

## Artifacts and execution
- Uploaded mmdb-lib-3.0.3.tgz: 10,700 bytes; 19 regular files; 34,242 bytes extracted; declared package version 3.0.3, MIT license, no runtime dependencies. Archive paths checked; JavaScript inspected before isolated execution. No package lifecycle scripts or npm install executed.
- Archive SHA-256: 6c8c5e986f86497a138a34d1d52d777f0332d76a1d0ae129a67330e1757a98dc.
- Archive SRI (locally calculated): sha512-xQPoBXcNjjHiOvOraFBKtA++uNWF6aCVHL9dRKFXEov8eI3QJwtgiw3qApsonFT5SpoqsEVISUTg3HIDs2DiXw==
- Registry verification unavailable due to DNS; locally calculated SRI is not independent publisher authentication. Keep deployment gate blocked.
- User-provided DB-IP Country Lite 2026-12: raw bytes 8,412,283; SHA-1 4b021e5c70e810a04ef3eee0eafe85b4b232dd9c, MD5 7e1ded689363cdb717d68a6fa678accb, SHA-256 83d74f5ddede7aa8a842e4025318f5428e06db969593a9210b92c80b17c09c1d; match R66 pinned values.
- Node.js 22.16.0, isolated temporary directory, reduced process environment, no account or database access.

## Actual reader
Reader metadata: DBIP-Country-Lite, format 2.0, build 2026-12-01T02:37:53Z, 1,393,730 nodes, IPv6 tree, 24-bit node records.
Fixed public test inputs: 8.8.8.8 -> US, 1.1.1.1 -> AU, 2001:4860:4860::8888 -> CA, 2606:4700:4700::1111 -> CA, ::ffff:8.8.8.8 -> US. These are dataset outputs, not verified physical locations. Private, loopback and documentation examples had no match.
Reader initialization 1.63 ms; 2,000 queries 40.52 ms; process RSS 49,446,912 bytes. These are single local measurements, not hosted performance.

## R65 adapter + actual reader
Locally reproduced R65 adapter functions from the GitHub source and exercised them with the actual reader, a test-only manifest and fixed public/synthetic IPs.
- 19 integration assertions passed, covering five public addresses, invalid/private/reserved inputs, no reader invocation on rejected addresses, unverified artifact/reader and expired manifest rejection.
- 2,000 adapter lookups: 84.28 ms; process RSS 50,864,128 bytes.
- Test-only manifest flags do not constitute deployment approval. The full original R66 repository harness was not executed verbatim; the equivalent artifact checks and adapter integration were executed locally.
- No real member IP, credentials, auth records or raw artifact added to repository.

## Remaining gates
1. Independently verify exact reader package SRI from npm or trusted upstream distribution metadata; finish dependency/security review.
2. Select and validate existing free hosted runtime, asset loading and capacity. Keep the resolver server-only, after existing ownership/MFA authorization; no arbitrary public IP lookup route, additional network lookups or persistent IP logs.
3. Integrate only after approval, test synthetic accounts and UI fallback, three languages, mobile/PWA, DB-IP attribution and approximate country explanation.
4. Native sign-out history remains separate and blocked until authoritative session evidence is verified. Preserve MFA, RLS, account isolation and remote single-device revocation block.
