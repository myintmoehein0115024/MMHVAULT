# R63 — Real DB-IP Country Lite artifact validation

Baseline: R62 d29b3e0. Isolated development only; no deployment or database changes.

## Uploaded artifact
- Filename: dbip-country-lite-2026-12.mmdb.gz
- Compressed bytes: 4,166,653
- Uncompressed bytes: 8,412,283
- Gzip SHA-1: efa0301878d88978444569ba449b194240ab9c2a
- Raw SHA-1: 4b021e5c70e810a04ef3eee0eafe85b4b232dd9c
- Raw SHA-256: 83d74f5ddede7aa8a842e4025318f5428e06db969593a9210b92c80b17c09c1d
- Publisher checksum not obtained. Local hashes identify the tested artifact; they do not authenticate its origin. Gzip decompression and integrity check passed.
- Metadata: DBIP-Country-Lite; build 2026-12-01 02:37:53 UTC; format 2.0; IPv6 tree supporting IPv4; 24-bit node records; 1,393,730 nodes. No city-level data.

## Local read-only tests
Independent minimal inspection decoder (not production reader) successfully traversed the actual tree, decoded metadata and country records, and returned results for public resolver IPv4/IPv6 examples and an IPv4-mapped IPv6 example. Documentation-only, loopback and private example addresses yielded no results. The resolver locations are database results, not verification of physical device locations.
- 2,000 alternating IPv4/IPv6 lookups: 129.19 ms on local execution environment; no network calls.
- Initial decompression, metadata and sample inspection: 77.64 ms.
- Entire process peak RSS: 104,268 KiB (includes interpreter and decompression); not a measurement of incremental reader memory, cold-start or deployed runtime.
- No user IPs, auth records, credentials, or raw database contents committed.

## Deployment gates
1. Obtain the publisher checksum for this exact release and compare it with the corresponding compressed or raw file hash. Do not treat locally computed hashes as source verification.
2. Choose a pinned, reviewed MMDB reader compatible with the existing free runtime and verify memory, artifact loading, request limits and failure behavior. No dependencies installed in R63.
3. Require DB-IP attribution link wherever data is used or displayed: https://db-ip.com (CC BY 4.0; https://db-ip.com/db/lite.php). Store no extra user location information. Country only, approximate, unavailable for unknown addresses; do not imply GPS accuracy.
4. Verify native logout evidence separately with designated synthetic accounts; historical sessions remain disabled until exact event correlation is proven.
5. Existing MFA, RLS, account isolation and remote single-session revocation block remain unchanged. No staging/production changes, deployment or paid resources.

The raw uploaded dataset was inspected locally only. This commit records the validation evidence, not the dataset itself or an application integration.
