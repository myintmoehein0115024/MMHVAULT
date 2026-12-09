# Customer Service V0.0.3 — profile and receipt integration review

Status: design only; no database migration, privilege change, API deployment or real member access has been performed. UI candidate: db75520a6cd5a8e4060ffb492400c9ec501d6863.

## Verified source facts
- app.html builds the displayed profile from user_metadata.full_name or user_metadata.name, with a fallback. The fallback must not be described as the member's custom nickname.
- Current admin chat uses mmh_list_feedback (admin mode) and mmh_update_feedback with a revision. Replies are stored in a legacy JSON/text envelope; the frontend parser returns text, files and timestamp, not an independently verified read receipt.
- UI-only candidate shows a single check for persisted replies, never a double check for assumed reads. The local new-message counter is not a cross-device receipt.

## Proposed interface contract (not deployed)
- A restricted support detail endpoint accepts a conversation identifier, validates existing authenticated admin and required MFA/session/assigned scope server-side, resolves the stable member UUID from an authorized conversation, and returns only authorized support UID and explicitly configured nickname (or null). Do not accept an arbitrary user UUID/email as authority. Do not return full auth metadata or financial information. Render values as text and invalidate responses on conversation switch, logout or permission loss.
- New messages need an immutable server-associated message ID. Never derive ownership or ordering authority solely from an email, display UID, client timestamp or list index. Legacy messages without stable identifiers keep unknown read status.
- A member receipt endpoint must validate that the authenticated member owns the conversation and that each referenced message is an existing support reply. Record first read server-side, idempotently and monotonically, only after the appropriate visible message is rendered in the active member chat. Do not mark hidden or unloaded messages read. No inference from a send acknowledgment, polling, online status or elapsed time.
- Admin receipt queries must enforce the same support authorization. Missing or invalid receipts remain unknown; only confirmed receipts enable double checks. Avoid adding write privileges on existing business or auth tables.
- For a new isolated test design, prefer private dedicated tables and narrowly scoped functions. RLS, grants, MFA/session rules, concurrency, retention/deletion, audit and rollback must be reviewed against the actual staging schema before any deployment. No service-role credential in frontend; no production data access.

## Required acceptance before release
1. Nickname exact match, null/unset behavior, nickname update, unauthorized UID lookup, stale response after member switch, permission loss, logout.
2. Read ownership, forged/unknown IDs, non-reply IDs, visible-only acknowledgement, duplicate and concurrent acknowledgements, monotonic first-read timestamp, cross-device confirmed state, denied cross-member and unauthorized agent access.
3. Legacy envelope compatibility, original send/version-conflict/attachment rollback, retention and deletion, cleanup of temporary staging objects, no real member content.
4. Browser dark/light and mobile/PWA viewport, keyboard and independent scrolling; separate actual staging integration tests from mock tests.

All backend deployment, authentication/permission changes, production operations and release require explicit approval. No paid resources, external AI or notification calls are proposed. V0.0.3 history search only scans currently rendered text within the existing visible retention window; custom quick replies are temporary in-memory templates and reset on logout, not shared or persisted.
