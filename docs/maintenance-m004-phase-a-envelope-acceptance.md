# M004 Phase A — snapshot and receipt envelope rollback acceptance

Approved commit 6fc68164a025043d3f90c831db71d1c0ac07e29a; exact SQL blob 27ae4b1df02b3cb1a6ac2a620f4c8b992a3fe6db. Confirmed MMHVAULT-Auth-Staging ACTIVE_HEALTHY, organization plan free. Preflight schema_absent=true. Source inventory: four tables, seven functions, one trigger, no GRANT, one BEGIN, terminal ROLLBACK, E01–E11.

Executed exact approved SQL once. SQL connector returned [] with no reported error. All eleven assertion groups completed without reported exception; notices were not independently returned. Coverage: snapshot shape, committed receipt, independent readback, replay, operation conflict, source revision change, historical receipt provenance, stale source rejection, synthetic owner separation, synthetic owner cleanup, closed permissions.

Postflight: schema_absent=true; remaining_tables=0; remaining_functions=0; remaining_triggers=0. No production access, permanent objects, actual user records, real authentication or MFA, permission expansion, exposed interface, deployment or new paid resources.

Limits: this verifies the closed synthetic SQL wire contract, not a trusted live identity boundary. Owner separation is a fixture check, not real end-user RLS/MFA isolation. No independent concurrent transactions, HTTPS transport, persistent storage or actual APP connection. The existing frontend projection adapter and SQL envelope now have separately reviewed candidate shapes; actual end-to-end integration remains unverified. Do not deploy this fixture as a migration. Release remains HOLD pending supported least-privilege live authorization and separately approved staging integration. Avoid further equivalent fixture loops as a substitute for the remaining release gates.
