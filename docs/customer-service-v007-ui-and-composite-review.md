# Customer Service V0.0.7 — composite receipt candidate and UI release gate

Date: 2026-12-10
SQL candidate commit: ec0fc3ff0a7de4bba40fc3ace12bd3a7e3ee0e11
SQL blob: f4b791ccacbe3277f43886a9154abb31a86627be
UI candidate: admin.html blob 3a11dce9a662b820df0ec2713f930f0bb8a3fc71 (V0.0.3).
Latest main checked: 93f06ab4d6c629839df89ec31f4b3b18c3d6c75c; main admin.html remains original blob d795642e843e912df43493796ddd868ea3afe0c5.

## SQL candidate
42 assertion cases, seven synthetic tables, four invoker functions, seven RLS-enabled tables, private schema, no added grants, explicit rollback and cleanup query. Static checks passed; SQL not executed. The candidate adds composite member/message identity, staff grant expiry/revocation, assignment revocation, shared request ID isolation and deletion isolation. No real auth/permission changes.

## UI gate
Nine inline scripts compile. Nine source comparisons passed: unchanged main admin baseline, unchanged RPC calls, unchanged send function, unchanged storage call list, no bridge import, no fake double ticks, explicit nickname unavailable, unique added control IDs, identical script sources. Re-executed committed V0.0.4 (47/47) and V0.0.6 (28/28) mocks. These 75 are repeat executions, not additional unique test cases. Candidate not merged or deployed. No actual browser/PWA or live authenticated tests.

## Release prerequisites
- For UI-only: explicit release approval and browser acceptance or explicit acceptance of browser limitations; re-check main immediately before release and update only admin.html, preserving other projects. Preserve single check and nickname unavailable until backend verified.
- For database: explicit approval to execute exact V0.0.7 rollback-only fixture on the existing free Auth-Staging project. Seven synthetic tables/four functions only. Confirm schema absent before and after.
- No real member data, auth changes, paid resources or production modifications.
