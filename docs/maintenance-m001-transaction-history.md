# Maintenance M001 — Transaction History currency

Base: 8f4b2a2cf926a5a930a99e660149980b94af4f6c (Personal V2.0.118 main app baseline).

- Remove duplicate reference currency toolbar from Transactions only; preserve the existing Calendar-side picker and original-amount wrapping.
- Use one history currency for monthly summaries and existing FX-reference calculations. First use follows Settings display currency; subsequent choices are stored locally per signed-in account. Existing exchange provider, original ledger values and Settings storage are not modified. The obsolete independent reference-currency preference is no longer read.
- No production SQL, authentication, API keys, Market, Landing, Admin, Business or deployment changes.
- 13 isolated checks passed against the exact candidate blob in a simulated browser-storage environment: Settings default, save, selector sync, Settings unchanged, reload, Settings change after selection, account isolation, invalid currency, unselected-account default, guest write rejection, account switch, duplicate-toolbar removal, FX-provider preservation.
- Not yet tested with actual browser rendering, iPhone PWA, custom picker integration, or authenticated test account. No CI run or formal deployment authorized. Verify those before release. Investment has a separate reference toolbar; intentionally out of scope until its expected behavior is confirmed.
- Candidate app blob: b72359173e2ff34ad275053efac80ddb392bbb10.
