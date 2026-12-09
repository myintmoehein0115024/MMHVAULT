# M004 Phase A — cloud contract gap review

Baseline 78170f57da26364c44e969e45e4ade4bf141d56f; compare at review shows zero commits behind main 4c648e12c6f96be0270f42af6e793262d52877d8. Desktop and mobile-width offline acceptance remains recorded. No actual cloud activation.

Exact source reviewed: storage adapter blob 752c5641a3a010259c7e884e00270b011a49aac3; closed rollback fixture blob baf7bebe2f19b481cefcd4bbe770a09e7ada8e32; source guard and Manage controller in same branch. The SQL fixture is SECURITY INVOKER, accepts only synthetic owner text, and all application roles are revoked. It is not a production RPC.

Concrete integration gaps:
1. Identity: synthetic fixture owner and client workspace flags are not authenticated identity. No real caller is authorized; server must derive owner from verified current session, never accept client-supplied owner as authority.
2. Receipt: apply_manage returns bare {status,operationId,revision:string,replayed}; adapter expects outer {owner,syntheticOnly,sourceRevision:string,result}. The outer envelope requires authoritative same-transaction provenance, not client wrapping or echoing a requested revision. The fixture does not establish it.
3. Snapshot: adapter requires owner, graph, config, tree and source revisions; fixture stores state but exposes no authorized snapshot entrypoint. Both reads and mutations must use the same reviewed admission/identity boundary.
4. Source projection: SQL source accepts graph.links={} only. projectManageSource strips ledger links and requires persisted stable IDs. Existing adapter normalizes and compares entire graph; blindly passing an existing live graph with historical links conflicts with the projected storage boundary. Establish server-derived projected source and atomic bootstrap; do not copy historical links or whole configuration into Phase A.
5. Operation identity: controller accepts arbitrary safe identifier strings, storage contract requires UUID strings, SQL uses UUID. Production operation factory and unknown-outcome recovery must be agreed before any retry; current adapter requires independent readback and controller performs another read. Account for both reads in shared admission; no automatic retry.
6. Source update: SQL fixture protects the isolated legacy_fixture through its own trigger; this is not evidence of actual personal_configuration write path protection or actual account lifecycle. Do not install this trigger on real tables or use test SQL as migration.
7. Version safety: current client uses safe JS integer revisions and decimal-string transport; fixture explicitly limits revisions. Keep exact limits, owner-bound CAS, independent readback and closed behavior on conflict; do not introduce a timestamp-only fallback.

Decision: HOLD. No code activation, new runtime, SQL, auth grants or endpoint deployment. Current official sessions documentation confirms session ID lookup for sensitive operations and caveat that row existence alone does not prove lifetime validity (https://supabase.com/docs/guides/auth/sessions). Discussion #54979 unavailable via web retrieval at review; reply status unknown. Existing monitoring remains the appropriate follow-up.

Next executable checkpoint requires supported least-privilege active session verification and separately authorized staging transport; resolve the contract gaps above inside that trusted boundary. No more equivalent offline or SQL fixture loops as substitutes for it. No new tests counted, no production changes or added fees.
