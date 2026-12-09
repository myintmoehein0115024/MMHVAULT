# M004 mobile matrix R1 user acceptance

User-provided screenshots confirm 52/52 checks passed and 4/4 width cases passed in desktop Chrome, dark appearance. Candidate R1 commit b7f639909b42eb6e00623e9dcc9cf3bd0d1a9839, blob 7948e6008ed7939119005c380873d3b0bde10b1f. Screenshot does not independently attest the downloaded file hash.

Observed results:
- Manage/Transactions: 320 x 568 actual 320 x 568, 12/12 PASS.
- Budget/Analyze/Future Assets: 320 x 568 actual 320 x 568, 14/14 PASS.
- Manage/Transactions: 390 x 844 actual 390 x 844, 12/12 PASS.
- Budget/Analyze/Future Assets: 390 x 844 actual 390 x 844, 14/14 PASS.

The second screenshot independently shows the final Budget frame's 14/14 checks at 390 x 844. The previous iframe border-box viewport mismatch is resolved in this run. The initial REVIEW run is superseded, not counted again.

Together with the prior 12 desktop Manage/Transactions checks, 14 desktop Budget/Analyze/Future checks, and 16 targeted local Chromium report checks (with fixture limitations), 94 executed targeted browser assertions are recorded as passing, including repeated assertions at different viewport sizes. These are not 94 unique features or complete production acceptance.

Scope: offline synthetic data and fixed-width sandboxed frames, not an actual iPhone Safari/PWA or complete APP. No independent console/network trace supplied for the user run. No actual member permissions, durable storage, cross-device concurrency or production deployment validated. Production unchanged by this acceptance; no added fees. Release remains held. Stop repeating equivalent offline tests; remaining release-critical work is supported least-privilege authorization, durable storage and real APP integration, followed by actual device acceptance.
