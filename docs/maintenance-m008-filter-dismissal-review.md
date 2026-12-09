# M008 — Toolbar filter dismissal

Baseline fd47b535aa5cc5f920dc7a1b9dd4c15b40e5ccb5 (M007 user reported normal operation). Scope: existing toolbar dismissal functions only. Escape closes the panel via closeToolbarFilters rather than paint, preserving unsubmitted form DOM; closes nested open details when hiding the panel; ignores Escape while a dialog is active; scopes nested Escape to toolbar controls. No accounting, authentication, data, dependencies or other modules changed.

Executed exact source-extracted baseline/candidate closeToolbarFilters, reconcileToolbar and dismissToolbar in JavaScript with mocked DOM, events and paint. Baseline 11/16, candidate 16/16: panel Escape/draft/focus/aria, two nested picker Escape cases, outside and currency clicks, inside click, report and other modal guards, non-release, disposal, external target, other key, prevented event, closed panel and both M007 Analyze dismissal paths. Draft preservation is modeled by mock paint, not proven in a real browser. No full APP, native DOM or physical iPhone/PWA, actual report/selection integration or production CDN verification performed.

Cache chain app.html -> release -> app-entry -> ui is 2.0.99-m008.1. Independent branch; no production database, deployment or paid CI requested. Explicit UI-only release approval required.
