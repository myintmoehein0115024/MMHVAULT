// V0.2.6: offline synthetic Deno compatibility probe. Not a deployed Edge Function.
// Run only in an approved isolated runtime with verified dependency lock and free quota.
// Fixed test inputs only; no user input, credentials, network requests or database.
import { argon2id } from "npm:hash-wasm@4.12.0";
const expected = "637711ffce2bd91b00c89a23e36be26d7418590bd6ef2eb9f90e462e9de8a838";
const start = performance.now();
const result = await argon2id({
  password: "MMHVAULT-v026-public-fixture",
  salt: "mmh-v026-test-001",
  memorySize: 65536, iterations: 3, parallelism: 1, hashLength: 32,
  outputType: "hex",
});
const elapsedMs = Math.round(performance.now() - start);
const vectorMatched = result === expected;
console.log(JSON.stringify({ syntheticOnly: true, vectorMatched, elapsedMs }));
if (!vectorMatched || elapsedMs > 1000) Deno.exit(1);
