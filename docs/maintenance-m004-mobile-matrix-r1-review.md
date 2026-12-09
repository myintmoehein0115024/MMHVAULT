# M004 mobile matrix R1 review

User screenshots for b1e16083afdf01dd05d12703b5e77bbb2f35d517 show 52/52 underlying checks passed but 4/4 viewport cases marked REVIEW. Last Budget frame reports 388 x 842 instead of 390 x 844. Do not count these as exact-size acceptance.

Source review: global box-sizing:border-box and iframe border 1px reduced the content viewport. Local installed Chromium reproduction with identical sizing rule: 320 x 568 outer produces 318 x 566 content; 390 x 844 produces 388 x 842 content. Explicit iframe box-sizing:content-box yields precisely 320 x 568 and 390 x 844, respectively. This is a targeted container sizing reproduction, not a rerun of the full matrix.

R1 commit b7f639909b42eb6e00623e9dcc9cf3bd0d1a9839, blob 7948e6008ed7939119005c380873d3b0bde10b1f. Corrects iframe sizing and displays reported actual dimensions in every result with a response. Both embedded child pages, all 52 assertions, strict exact viewport equality and sandbox/CSP preserved. Source readback and script parse passed. Full R1 matrix awaits user browser rerun. No actual iPhone/PWA, live authentication, cloud storage, production changes, deployment or added fees.
