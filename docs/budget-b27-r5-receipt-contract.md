# Budget B27 R5 — future atomic save and recovery protocol (review only)

Status: isolated client candidate. No live RPC, production import, database change or migration.

## Single transaction contract
The server derives the owner from the active authenticated session and reuses the verified conditional MFA helper. It must lock the owner configuration and the monthly row using the existing shared lock order. The client request is not trusted to supply identity, hierarchy, stored values or authorization. Validate the complete request, currency, stable graph IDs, current category revision and expected UUID before applying a patch.

- create: require absence at the owner/month unique key under the same lock; rederive the zero budget and all leaf changes; insert the final computed row with expected token NULL, revision 1. Never insert an intermediate zero row and never overwrite a competing first save. A uniqueness conflict must return conflict, not trigger an upsert or automatic retry.
- convert: require an exact, fresh, owner-bound one-time server review receipt, verify B27 R3 transition, preserve the original authoritative row in a private recovery snapshot, apply patch, consume review receipt and record the operation receipt in the same transaction. Conversion cannot discard archived/unmapped money or change leaf values.
- edit: check current leaf-rollup mode, expected UUID and graph revision, recompute parent and monthly values from locked hierarchy, and reject all old client paths that bypass the new transition. Reuse B27 R3 and R2 arithmetic checks.
- all: server-generated receipt identifies owner, month, currency, operation, next UUID, category revision, receipt ID and snapshot ID (conversion only). A unique operation identifier is required. Store the authoritative resulting financial values or digest to enable exact recovery. No success before commit. Read-back must match financial fields and the receipt. Never blindly repeat a write on connection failure.

## Snapshot and recovery
Snapshot is captured server-side from locked OLD, not a request payload. Keep private ownership-scoped access and a validated reference to the conversion receipt; deny direct client changes, prohibit stale restoration after subsequent writes, and handle account deletion with existing privacy and cleanup controls. Recovery lookup is owner/session scoped and read-only. A receipt absent or financial mismatch is unknown, not permission to retry. Durable recovery and retention must be separately tested; the R5 module only simulates in-memory pending state and cannot survive a page reload.

## Required further validation
Actual B24/B27/R5 module integration, true null-row projection, first insert and two-client race, authenticated member isolation, conditional MFA, server receipt and snapshot atomicity, stale restore rejection, historical category changes, legacy clients, RLS and rollback. Real server implementation and approval required before any deployment. Source currency only; no conversion of financial data. No production dispatch.
