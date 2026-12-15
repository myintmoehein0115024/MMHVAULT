# Log Optimization R4 — staging evidence
Status: partial acceptance; no production deployment authorized.

R3 base: 1b781811627941d011832da44eb91bb8335c3bfb. R3 runtime files unchanged.
Supabase's published remedy: https://supabase.com/kb/troubleshooting/high-cpu-and-infinite-transaction-retries-when-using-custom-error-codes-in-rpc-functions-77326b
PostgREST error mapping: https://docs.postgrest.org/en/v14/references/errors.html

## Actual staging results
The R3 SQL candidate was read from GitHub and its function copied to a private, synthetic-only schema in MMHVAULT-Auth-Staging. The fixture replaced the administrator predicate with a SQL executor check and used SECURITY INVOKER. It is not a test of live admin authentication or production RLS.
Two independent transactions submitted revision 1. Transaction 5533 succeeded, starting 2026-12-15T21:11:34.067036Z and finishing 21:11:35.078085Z. Transaction 5535 returned PT409, starting 21:11:37.132902Z and finishing 21:11:37.134675Z. These transactions did not overlap; no true concurrent-lock or simultaneous HTTP acceptance claim is made.
Independent fixture readback: exactly one revision-2 record, one notification matching the saved reply, anon/authenticated schema usage denied. Fixture schema dropped; subsequent independent readback confirmed absence.
No actual member records accessed. No production DB changes, logging settings changes, extensions installed, new paid resources, or deployment.

## HTTP blocker and next test
Current local execution environment cannot resolve the Auth-Staging domain. Staging has pg_cron but neither pg_net nor http installed. Do not enable extensions or deploy a paid relay to work around this.
R14 MFA browser preflight previously demonstrated gateway reachability only; REST RPC HTTP status and server-side retry suppression still require actual verification. Before any production approval, use the existing trusted browser to test a separately authorized, time-limited, synthetic-only staging probe. It must access no existing tables, have no elevated privileges, use a dedicated name, and be removed immediately after the test. Use a staging publishable key only, never an admin key. Make one bounded PT409 request, verify HTTP 409 and JSON code PT409, then compare matching server event count within the exact time window. Do not reproduce an unbounded 40001 retry loop. Independently confirm probe removal. A simultaneous transaction race requires a transport with observed overlapping execution windows.
Production compatibility requires exact baseline hash and permission/config preservation; R3 candidate retains the original function signature and contains two PT409 substitutions. Real browser admin flow, attachment lifecycle, production request termination and log-volume reduction remain unverified.
