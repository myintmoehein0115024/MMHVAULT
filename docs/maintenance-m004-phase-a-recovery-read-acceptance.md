# M004 Phase A — read-only receipt recovery rollback acceptance

Approved candidate: 24d87423f8e7a1b5d403b0c7d43d3a238ad89939. Exact SQL blob: 41bebd32bcc02bec0d297e30c23e33a190aa080a. Confirmed MMHVAULT-Auth-Staging ACTIVE_HEALTHY and organization plan free. Preflight: schema_absent=true. Source inventory: four tables, eight functions, one trigger, no GRANT, one BEGIN, terminal ROLLBACK, R01–R09.

Executed the approved SQL once. SQL connector returned [] without a reported error. Nine assertion groups completed without a reported exception; notices were not independently returned. Covered absent receipt, exact stored request and receipt, repeated read-only lookup, synthetic owner and invalid input checks, same operation ID for different synthetic owners, historical receipt after source revision change, rollback, synthetic owner cleanup, closed privileges.

Postflight: schema_absent=true, remaining_tables=0, remaining_functions=0, remaining_triggers=0. No production access, permanent test objects, permission expansion, authentication changes, exposed API, deployment or newly provisioned paid resources.

Limitations: synthetic fixture owner separation is not real authenticated member isolation. The receipt query does not prove rollback from an absent receipt, nor establish durable client recovery after APP restart, actual concurrent sessions, real HTTPS transport or complete frontend/backend integration. Existing memory-only recovery latch and SQL candidate remain disabled for production. Release HOLD pending supported least-privilege live authorization and separately authorized staging integration. Do not deploy the rollback fixture as a migration; avoid equivalent fixture loops in place of the remaining release gates.
