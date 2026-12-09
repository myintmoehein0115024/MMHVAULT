# M004 Phase A R1 — source/tree shared-lock acceptance

Approved R1 commit 1102c5a1a57e23b4a4fd32af5dfa1554ad9cefa7; exact SQL blob d8c1c1cb8f23fb6da1216c8ae140d27dcb4176b3. Compared against eff022273d015138626a78159e7d0325b311f0f6: only CASE expression parentheses changed. Existing MMHVAULT-Auth-Staging confirmed ACTIVE_HEALTHY, Free. Preflight schema_absent=true.

Executed the approved complete rollback fixture once. SQL tool returned [] without error; all S01-S16 assertion groups completed without reported exception. Notices were not independently returned by the connector. Postflight schema_absent=true, remaining_tables=0, remaining_functions=0. Two synthetic test tables and four functions only; no application grants or public endpoint, no production connection, no real member or financial data.

The fixture validates stable source identity, both revision conflicts, archive/restore, source mapping protection, owner fixture separation, and rollback of source/tree/receipt changes. Both commands lock the same fixture row, but this run was sequential; simultaneous independent database sessions and production legacy write-path integration remain unverified. It is not an end-user RLS/MFA or live HTTPS acceptance. No durable storage or release activated.

Next gate: establish a reviewed real owner/session authorization path and atomic guard for existing source changes; do not open access or bypass the existing security boundary. Preserve prior work and avoid repetition of identical fixture checks.
