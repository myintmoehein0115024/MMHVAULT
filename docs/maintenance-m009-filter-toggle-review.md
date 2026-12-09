# M009 — Direct filter toggle without repaint

Baseline cc0e5a1febf596f51c543f4884e9caa265c6ce66 (M008 main verified; real APP acceptance not explicitly confirmed). The direct filter button formerly toggled state then called paint(), replacing the custom date form. For the release read-only toolbar, toggle the existing panel and aria-expanded without paint; use M008 closeToolbarFilters for closing nested details. Guard active dialogs and stale source; retain owner mismatch refresh, legacy non-release behavior and missing-panel fallback.

Executed exact source-extracted click and closeToolbarFilters functions from baseline and candidate in JavaScript with mocked DOM and paint: baseline 3/11, candidate 11/11. Checks: open/close without repaint, draft preservation on open/close, nested details closure, round trip, active Report dialog guard, stale-source refresh, owner mismatch refresh, non-release behavior, missing-panel fallback. Draft preservation is modeled by simulated replacement on paint, not proven with native DOM. No full APP, Report integration, real browser, physical iPhone/PWA or production cache test performed.

Cache chain app.html → release → app-entry → ui: 2.0.99-m009.1. Only front-end UI and cache references changed. No database, authentication, financial logic, deployment, or paid CI requested. Explicit UI-only publication approval required.
