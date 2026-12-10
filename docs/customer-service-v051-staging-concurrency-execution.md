# V0.5.1 — Auth-Staging independent connection acceptance
Date: 2026-12-10. Approved commit 6e84ea27cba9c92ebb7a2f1478e9597d2c94b820; runbook blob fa37cb9a0582e2b335a71cbb225ed4bc128aa245.
Target MMHVAULT-Auth-Staging PostgreSQL 17.11. Preflight fixture absent; prior V0.4.4 fixture absent. Exact setup succeeded, private schema, two tables and one SECURITY INVOKER function with five-minute expiry.
Four competition requests dispatched as two Promise.allSettled groups, no retries. Actual database evidence (UTC):
- replay a: backend 445136, admitted, 00:56:14.824379–00:56:15.577127, contended=false.
- replay b: backend 445137, denied, 00:56:17.833511–00:56:18.585087, contended=false.
- capacity a: backend 445155, admitted, 00:56:20.553151–00:56:21.305797, contended=false.
- capacity b: backend 445156, capacity, 00:56:23.130849–00:56:23.882406, contended=false.
Independent summary: capacity active_count=3, receipts=2, admitted=1, denied=0, capacity_denials=1, backends=2, contention_observed=false; replay active_count=1, receipts=2, admitted=1, denied=1, capacity_denials=0, backends=2, contention_observed=false. RLS tables=2; callable_by_app_roles=0.
Result: sequential behavior and distinct backend identities confirmed; actual overlapping row-lock contention NOT demonstrated in either group. Transport delivery was sequential in this observation, exact cause unverified. Do not report concurrent acceptance passed. No repeat or extension of authorized request budget.
Exact cleanup transaction succeeded. Independent postflight: schema_removed=true, remaining_relations=0, remaining_functions=0. Pre/post Edge Function inventories each 31, names/IDs/versions/updated_at match. No function invocation, deployment or change, no real identities/passwords/MFA/member records, no production access or release, no new paid resources. Main observed 50febe9d891888988039a30d3260ee438db84b0f; no main write.
Next: choose a genuinely parallel transport or independent database clients in an approved isolated environment, with bounded test operations, least privilege and explicit cleanup. Do not bypass connector permissions or disclose connection credentials. Actual end-to-end staff login and MFA remain separate gates.
