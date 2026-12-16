# R70 — Auth-Staging R55 and actual offline country data acceptance

Approved scope: isolated Auth-Staging synthetic validation, public test addresses, no production changes or release.

## Executed on Auth-Staging
Re-read the existing R55 public wrapper, private implementation and session_access_ok gate. Confirmed that the private implementation checks existing authorization, scopes rows to auth.uid(), and excludes expired sessions. No function definitions were changed.

Ran a PL/pgSQL nested subtransaction with two random synthetic user IDs, four synthetic sessions, and one synthetic verified TOTP factor. No password, secret, real member row or real login was used. Claims were transaction-local simulated JWT claims under authenticated role, not actual issued JWTs.

Checks passed:
- A's own current and second session only; B's session and expired session excluded.
- B with verified factor denied at AAL1, and returned only its own session at simulated AAL2.
- A with B's session ID denied.
- Anonymous claim denied.
- Intentional subtransaction rollback; verified all inserted user/session/factor IDs absent afterward.

## Actual offline data join
In local Node.js, rechecked both previously uploaded archive hashes against R63/R68. Extracted regular package files into a temporary test directory with path checks. Used the actual Reader with the actual verified December MMDB. The three public fixture IPs returned by the staging RPC were copied to the local test process:
- Linux / Chrome, 8.8.8.8: US
- iPhone / Safari, 2001:4860:4860::8888: CA
- Windows / Firefox, 1.1.1.1: AU

Each output included the source db-ip-country-lite. The result is a country estimate from the dataset, not a physical location. This was a two-stage joint test (real staging SQL, local actual MMDB); not a live hosted RPC-to-MMDB request, nor a real REST login test.

## Remaining deployment blocker
The available Edge deployment action accepts text source files, not direct binary artifact uploads from the local container. Full MMDB asset loading in the hosted runtime has not been proven. Do not replace it with invented lookup data, an external IP lookup service, or a public arbitrary-IP endpoint. Prepare a verified, size-bounded binary asset transport within existing free capacity before enabling the hosted component. No Edge Function deployed, no quota purchase, no schema or production changes, no real member records read. All MFA, RLS, ownership and single-device revocation restrictions retained.

Native logout history and real TOTP/REST/browser acceptance remain separate outstanding gates.
