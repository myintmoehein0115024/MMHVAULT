# B29 R39 — permanent closed RPC installation gate

R38 passed one real production rollback review using commit ac4b8fd9ad64cf8a7045b15ea1776585a788b1bd. Independent readback matched 14/14 existing metadata entries, private fingerprint and empty RPC inventory. R31 private objects are installed and must not be installed again.

## Exact installation (separate explicit approval required)
- Source: docs/budget-b29-r32-closed-rpc-interface-review.sql, blob b0578bddddf167efbcf7d729dfb19a0db4bf7fb4.
- Execute once, changing only the final ROLLBACK to COMMIT. Preserve the transaction, timeouts and all assertions. No application function invocations or data access.
- Before and after, execute unchanged docs/budget-b29-r33-closed-rpc-security-readback.sql, blob 491a301ee5f368851101d219f8455b9449650f3a.
- Before installation require 0 RPCs, 1 private schema, 3 tables, 9 functions, 10 policies, guard hash 3d8c1c3a8978e9e4878f2bd6696b39ff, private fingerprint c33e1ad28b08291cddd4348126e93e79, all 14 R38 existing metadata entries equal.
- After installation require exact same 14 existing entries and private fingerprint; only RPC inventory changes from 0 to 4. For all four require jsonb result, postgres owner, SECURITY INVOKER, empty search_path, exact literal closed body, owner-only ACL and five denied roles (anon, authenticated, authenticator, service_role, mmh_budget_b27_writer).
- Exact signatures and argument names: b29_commit_once(req jsonb), b29_read_receipt(operation uuid), b29_read_budget(p_month date), b29_read_saved_fx(p_month date, p_currency text, p_codes text[]).
- No automatic retry, no automatic compensating DDL. On error or uncertain commit, independently read catalog and stop; on post-commit discrepancy do not activate. No production financial rows, Exchange/Market configuration, RLS, MFA, role memberships or existing RPC changes. No fee or app release.

## Activation gates (not part of this installation)
The four closed functions do not call financial logic. postgres cannot SET the existing NOLOGIN writer role at the R31 baseline. Do not simply switch them to SECURITY DEFINER under postgres or grant app roles direct private schema access. Review an exact temporary owner-transfer mechanism preserving original membership grantor, INHERIT/SET/ADMIN flags and public schema ACL; verify in rollback before any permanent change. A writer-owned callable wrapper must retain verified session identity, MFA and RLS, deny all other callers, and use the existing private functions only. Activation requires separate authorization and real-session fixture tests. Market-only rates and app integration/import/cache behavior remain unverified. Closed installation does not make B29 available to members.
