# M011 — Custom date submit guard

Baseline 098b799b31bc76441d5fa50ca6fb6c61cce3b8df (M010 main; M008–M010 actual APP acceptance unconfirmed). Release read-only UI now requires the current mounted custom form, active workspace owner, current source owner and non-stale snapshot, no dialog and non-disposed mount before reading and again before committing a date range. Invalid-range feedback also requires the current form. Legacy path and dateRange semantics remain unchanged; no changes to calculation, database or auth.

Executed exact new helper and submit body with mock inputs and actual existing createPeriods source: 13/13 passed: valid, owner change, source owner mismatch, stale source, missing snapshot, detached form, outside root, noncustom, disposed, modal open, owner changes during FormData, invalid range, legacy compatibility. Verified exact source reversal and Function parse after stripping imports/exports (not native module execution). No real DOM/browser, full APP, Report end-to-end, iPhone PWA or online cache test. No paid CI manually dispatched.

Cache chain app.html → release → app-entry → UI: 2.0.99-m011.1. Only four UI files and this record are intended to change. Explicit approval required before main release.
