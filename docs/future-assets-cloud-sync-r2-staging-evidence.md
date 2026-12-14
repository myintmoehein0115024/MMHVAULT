# Future Assets Cloud Sync R2 — staging database verification

Base: R1 commit 92a5306962d72d9f4982af8fe7fe88d064b942ea. Date: 2026-12-15 (Asia/Bangkok).

## Executed
Auth-Staging only, using the exact candidate table DDL in the R1 proposal inside a rollback-only PL/pgSQL exception subtransaction. Two freshly generated synthetic auth identities and simulated JWT claims were used. Existing member data was not queried or changed. No additional resources were provisioned. Production was not accessed.

18/18 checks passed:
1. RLS enabled
2. anon read blocked
3. owner insert AAL1
4. same-owner second simulated session read AAL2
5. matching revision update
6. stale revision blocked
7. duplicate first insert blocked
8. owner rewrite blocked
9. invalid plan rejected
10. cross-owner select blocked
11. cross-owner update blocked
12. cross-owner insert blocked
13. owner B separate plan
14. anonymous-auth read blocked
15. anonymous-auth update blocked
16. anonymous-auth insert blocked
17. member delete blocked
18. synthetic account deletion cascades

The intentional rollback was confirmed within the test call: candidate table absent and both synthetic identities absent. Independent readback confirmed table, policies and column grants absent.

## Limits and remaining gates
This verifies PostgreSQL role/RLS behavior and sequential compare-and-swap, not real browser authentication, REST exposure, actual simultaneous requests, or real MFA enrollment/session enforcement. The existing staging policies contain additional MFA/session rules for some modules; the candidate forecast policies must not be activated until production-specific account-access restrictions, MFA compatibility, deletion/export lifecycle and API exposure are reviewed. Production has not been accessed. Existing free-resource quota was not independently verified. The client still requires integration and browser/PWA/cache verification before release. No production change or release approved here.
