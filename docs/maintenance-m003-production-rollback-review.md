# M003 production transaction attempt: safely rolled back

Approved candidate: 7d38b25639cb9a526506661e183677fe7e14f453. The production catalog-only preflight matched the prior reviewed metadata; the transaction obtained the Budget lock and reached the post-DDL check. The postcheck failed with SQLSTATE 42702: an unqualified SQL alias p conflicted with a PL/pgSQL loop variable p. The commit did not run. No second production write attempted.

Independent catalog read after the failure confirmed original seven columns, five constraints, five policies (including MFA), original triggers, 53-currency constraint, original table ACL and RLS, no new guard schema and no competing locks. No direct financial field DML, no real account deletion, no APP release. Transactional DDL rolled back. No real financial rows were read for verification.

## Correction and next gate
Rename the PL/pgSQL loop variable p to v_privilege throughout the postcheck (declaration, FOREACH and privilege checks), leaving the SQL catalog aliases independent. Use distinct v_ prefixes for all procedural variables in new validation blocks. A read-only Auth-Staging transaction ran the corrected formerly ambiguous catalog query and eight privilege lookups successfully; it did not run DDL or the full production wrapper.

Before any new production write, execute the complete corrected transaction wrapper against an isolated synthetic staging fixture with both pre/post fingerprints and rollback, including the actual catalog checks and all object/privilege postconditions. Confirm cleanup independently. Re-capture the production catalog fingerprint and compare the previously reviewed structure. If separately authorized, perform one production attempt only after the full wrapper passes; any exception aborts, with independent catalog verification and no retry. The underlying additive DDL and safety scope remain unchanged. No destructive changes, real account operations, new paid resources or APP publication.

Public record omits live fingerprints, operational role topology and private function definitions. Main not modified; the later Admin CSS-only release must be preserved at eventual APP publication.
