// Isolated QA orchestration only. Importing this module never connects.
import {createHash,X509Certificate} from "node:crypto";
import {diagnosticKind,safeDiagnostic} from "./personal-v2112-landing-board-diagnostics.mjs";
import {runDiagnosticFixture} from "./personal-v2112-landing-board-diagnostics.mjs";
import {createQaTlsPool,runQaTlsPoolFixture,warmQaPool,runWarmupFixture} from "./personal-v2112-landing-board-tls-pool.mjs";
import {createQaTransaction,runQaTransactionFixture} from "./personal-v2112-landing-board-transaction-driver.mjs";
import {createConcurrentCacheQa,runConcurrentCacheQaFixture} from "./personal-v2112-landing-board-concurrent-qa.mjs";

const stagingPin="63299e7d9fdb6880a9e482369be100a287898221e5ab8bb972a2fc6720182099";
export async function runSyntheticPreflight(){
 const results=await Promise.all([runQaTlsPoolFixture(),runQaTransactionFixture(),runConcurrentCacheQaFixture(),runWarmupFixture(),runDiagnosticFixture()]);
 if(results.some((r,i)=>r.passed!==[13,17,4,3,11][i]))throw Error("QA preflight failed");
 return {passed:48,syntheticOnly:true};
}

// Call only in an explicitly approved, protected one-shot runner.
// Pool is injected from a reviewed, locked node-postgres dependency.
// The approved flag is an additional fail-closed guard, not an authorization system.
export async function runLiveCacheQa({Pool,config,approved=false,emit}={}){
 if(approved!==true||typeof config?.projectRef!=="string"||createHash("sha256").update(config.projectRef).digest("hex")!==stagingPin)throw Error("Live QA not approved or wrong staging target");
 if(config.mode!=="session"||config.host!=="aws-0-ap-northeast-2.pooler.supabase.com"){safeDiagnostic(emit,"config","invalid");throw Error("Unexpected staging pooler host")}
 try{
  const cert=new X509Certificate(config.ca);
  if(cert.fingerprint256!=="80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA")throw Error("CA fingerprint mismatch");
 }catch{safeDiagnostic(emit,"config","tls");throw Error("Invalid staging CA")}
 await runSyntheticPreflight();
 let pool;try{pool=createQaTlsPool({...config,Pool,emit});safeDiagnostic(emit,"config","ok")}catch(e){safeDiagnostic(emit,"config","invalid");throw e}
 try {
  await warmQaPool(pool,emit);
  const transaction=createQaTransaction({connect:()=>pool.connect(),emit});
  return await createConcurrentCacheQa({transaction,emit})();
 } finally {
  await pool.close();
 }
}
