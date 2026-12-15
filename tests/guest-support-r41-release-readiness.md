# R41 release readiness — HOLD (2026-12-15)
Candidate only; no production or staging writes, credentials, or deployment.
## Evidence
- R35 native Node regression re-executed: 41 checks, 141 mock SQL calls, 48 closes. Actual HTTP primitives, not real network/database.
- R39 local authorization integration re-executed: 37 checks, one deduplicated mock write; actual employee login/MFA not tested.
- R41 real image decode/re-encode: 30 checks, local sharp 0.34.1/libvips 8.16.1. This is not an approved deployment version.
- R40 prior staging transaction: 23 assertions passed, synthetic guest/staff fixtures rolled back. All six guest roles NOLOGIN, no residual fixture rows, existing Cron unchanged. SQL session predicate test used a synthetic AAL2 record, not a real TOTP login; operations used administrative test connection, not restricted runtime connections.
- R31 deployed auth QA remains closed (R32 observed qa_closed). No new deployment verification in R41.
## Blocking release gates
1. Secure official credential provisioning and actual TLS authentication for each dedicated runtime role, exact grants, disconnect and revocation. Do not transfer credentials in chat or source, bypass prior blocked credential action, or substitute a privileged role.
2. Integrate reviewed real employee authentication, session cookie and trusted ingress with R34. Actual employee website is still a closed deployment; verify actual MFA and allowlist.
3. Build isolated runtime bundles with reviewed pinned pg and image decoder dependencies, validated lockfiles and native Netlify image checks. Current guest QA package declares pg only and intentionally hard-closes guest-support endpoint. Browser guest UI auto-mounts disabled by default.
4. Closed staging real browser test: guest session continuity, two-way messages/images, logout, employee authorization. Verify actual browser state, rate limits, abuse prevention, retention and free-plan resource limits. Prior R27 verified temporary Cron execution; no persistent guest purge installed. Physical deletion may lag the 72h access limit.
5. Only after these gates and explicit approval prepare separate production review. Never activate real member data for QA. No additional paid resources.
