# B29 R51 production activation gate and APP readiness

R48 actual staging save/quote/receipt/guard checks passed; R50 actual production ACL rollback passed 4 grants, 0 unauthorized grants, 0 calls, 14/14 existing metadata entries restored and identical private fingerprint/RPC inventory.

## Separately authorized production activation only
- Exact tested source docs/budget-b29-r49-authenticated-acl-review.sql blob 080d6e4a34680e77f0498f068a82b497019a061e. Change ONLY terminal ROLLBACK to COMMIT for a single authorized production execution.
- Before/after run unchanged docs/budget-b29-r49-active-acl-security-readback.sql blob 48c02c2105399d599056cd1683ad0c270017f978. Before require the exact R50 closed inventory (4 writer-owned, exact forwarding, no authenticated permission), 14 protected entries and private fingerprint c33e1ad28b08291cddd4348126e93e79. After require all protected entries and private fingerprint unchanged, four exact authenticated EXECUTE grants without grant option, 3 unauthorized roles denied each, inherited admin privilege matches existing membership, no direct private access, writer SET path restored.
- Do not change wrappers, tables, RLS, N10, MFA, authentication, Market/Exchange configuration or member records. No finance RPC invocations. No retries or compensating writes without new authorization. If commit is uncertain, independent metadata readback and stop.
- Granting these permissions would enable direct RPC callers even before APP release. Do not represent that as an APP-only change. APP source gate remains false.
- Actual signed REST login and production N10 combination not verified by R48/R50; approval must explicitly accept this limit. Old clients cannot overwrite B29 sidecar rows. APP release remains separate.

## R51 APP candidate improvements
- page blob 1064018f30926a9b4150d0051597613d12f9fd02, host blob 3dc9aa1b42ff6d9ffb7ce91f3ce519203c016736.
- Same session/member/month/accounting-currency in-memory display selection; restore picker after legacy render. Successful display changes do not call save. Missing display rate retains prior display; missing saved quote retains editable draft and visible warning. Local dirty refresh rejected; cross-scope memory cleared. Verified 10 checks using mock DOM and transport, not browser.
- Remaining gates: HTML/cache version and stylesheet integration against latest main, real browser and mobile QA, actual signed REST and N10, market-only rates (no trusted market rate path), legacy budget and category changes, full-page refresh and cross-page display memory not promised. No actual application release or production changes in R51.
