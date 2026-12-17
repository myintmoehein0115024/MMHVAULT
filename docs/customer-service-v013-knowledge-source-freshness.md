# V0.13 knowledge source freshness — 2026-12-17

Independent branch based on exact formal main `94f79bac145e5df152ccaa16144003d1ea270f3d`. No runtime file changed. The formal Admin currently embeds 24 historical, unpublished drafts (72 language versions) and a session-only editor. Source pins all point to `50febe9d891888988039a30d3260ee438db84b0f`. Do not replace the session editor with browser storage or imply server persistence.

## Actual evidence

Read current `admin.html` and all eight distinct source files at the exact main SHA through the GitHub connector. For changed blobs, separately read the historical source at its pinned source commit; the reported historical blob IDs match the catalog for every source. Compared entire original line ranges (CRLF normalized only) and recorded the result in `knowledge-drafts/customer-service-v013-source-freshness-94f79ba.json` using the same audit function as `tests/customer-service-v013-source-freshness.mjs`.

| Result | Articles | Language versions |
| --- | ---: | ---: |
| Same source blob | 7 | 21 |
| Exactly matching excerpt located once in changed blob | 15 | 45 |
| Changed excerpt, must re-review | 2 | 6 |
| Ambiguous exact match | 0 | 0 |
| Total | 24 | 72 |

Changed-source priorities:
- `personal-budget`: original range no longer matches. Current app.html includes an old "Individual Expense only" line near 11135 but also B28 candidate CSS at line 38327 that hides old Budget markup when the new shell is active. Reconcile active merged Expense/Personal Budget, leaf vs parent editing, archive and currency rules against current runtime before publishing guidance. Do not infer current behavior from the legacy HTML.
- `access-two-step`: original dialog range no longer matches. Current login.html lines 325–334 show a login-frame section, current six-digit code and "Back to sign in", rather than the old "Use another account / Sign out" text. Do not include unreleased MFA-recovery features or suggest sharing verification codes. Actual authentication remains untested in this round.

All 24 output rows have `publicationAllowed:false`, `reviewRequired:true`, `semanticVerified:false`. Exact source anchors/lines do **not** prove visible UI, current override behavior, language accuracy, safety or functional correctness. This report is an advisory source drift queue, not an approved knowledge catalog and not an authorization or publication gate.

## Tests and reproducibility

- Actual connector source comparison: 24/24 identifiable historical records with all source blob IDs matching; 8 distinct files. In-process comparison used the returned source text and SHA metadata (not a local clone or deployed UI).
- Node v24.24.0 syntax check passed; 20/20 synthetic assertions passed, including draft restrictions, wrong source/revision pins, missing and ambiguous evidence, no automatic publication, CRLF handling, and refusal of inconsistent blobs.
- Separate disposable local Git repository CLI check passed: 24 synthetic changed excerpts even when anchors exist, correct null ranges and blocked publication. Test fixture directory removed. Not a live repository checkout or cloud test.
- Offline reproduction in a checkout containing both commits: `node tests/customer-service-v013-source-freshness.mjs 94f79bac145e5df152ccaa16144003d1ea270f3d`; `node tests/customer-service-v013-source-freshness.mjs --self-test`. Tool fails on missing historical or current Git evidence. Fixed 24-article scope and one historical commit per source path; intentionally fail closed for catalog expansion or mixed history until upgraded.
- No automatic synchronization, article content editing or DB migration in this round.

## Preserve and continue

Earlier `customer-service/v01024-trusted-boundary` at `4287e83` has the durable operation, review and role-boundary candidate; `customer-service/v013-versioned-save-bridge` at `2cb0c0b` has an offline V0.12 catalog versioned-save and append-only restore bridge. Both remain unchanged and neither is a deployed authorization boundary. V0.13 direct TLS candidate `b9e3708` and other authentication/staff work remain on their original branches. All branch histories have substantial divergence from main: do not merge wholesale.

Next: reuse existing bridge/trusted boundary, prioritizing source reconciliation and current Admin-safe, default-closed transport for durable save/review/history. No localStorage pseudo-persistence. Obtain explicit authorization before actual database permission or auth changes, integrating real private transport or cloud installation. No member search or AI retrieval; keep all 24 drafts unpublished. UI-only release of the audit is not proposed.

No real account, member data, authentication, Supabase connection or permission operation, AI call, paid resource, deployment, or formal release. Rollback: discard this independent branch; main and existing runtime are untouched.
