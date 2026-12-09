# M004 Phase A — persisted legacy alias acceptance

Approved commit a3945ff4023d6b4042d89a617295de4309d038ba and exact SQL blob f77713040cdbd51fa4d2f44f7e1e90c0b4e7f2c5. Existing MMHVAULT-Auth-Staging confirmed ACTIVE_HEALTHY and Free. Preflight schema_absent=true.

Executed the complete approved rollback fixture once without modification. SQL connector returned [] without reported error; all A01-A12 assertion groups completed without reported exception. Notices were not independently returned. Groups cover existing persisted legacy graph, two independent alias partitions, stable-ID distinction for the same label, timezone-only update, legacy rename, nonboolean marker rejection, marker removal rejection, fabricated marker rejection, ordinary duplicate rejection, failed-write and second-owner fixture isolation, and ordinary category addition.

Postflight confirmed schema_absent=true, remaining_tables=0, remaining_functions=0, remaining_triggers=0. Three isolated fixture tables, five functions and one trigger used within the rollback transaction. No grants added, no public endpoints, no production access, no existing business tables or auth mechanism changed.

Limitations: this verifies already-persisted synthetic legacy graphs, not bootstrap of derived unpersisted graphs. Owner fixture separation is not real RLS/MFA verification. SQL lower() and JavaScript locale folding are not proven equivalent for all Unicode. Real account deletion lifecycle, concurrent independent sessions, least-privilege live access and source integration remain unverified. No durable cloud storage or APP release activated.

Next gates: account lifecycle compatibility and real least-privilege authorization; avoid repetition of equivalent fixture tests.
