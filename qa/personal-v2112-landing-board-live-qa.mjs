// Isolated QA orchestration only. Importing this module never connects.
import {createHash} from "node:crypto";
import {createQaTlsPool,runQaTlsPoolFixture} from "./personal-v2112-landing-board-tls-pool.mjs";
import {createQaTransaction,runQaTransactionFixture} from "./personal-v2112-landing-board-transaction-driver.mjs";
import {createConcurrentCacheQa,runConcurrentCacheQaFixture} from "./personal-v2112-landing-board-concurrent-qa.mjs";

const stagingPin="63299e7d9fdb6880a9e482369be100a287898221e5ab8bb972a2fc6720182099";
export async function runSyntheticPreflight(){
 const results=await Promise.all([runQaTlsPoolFixture(),runQaTransactionFixture(),runConcurrentCacheQaFixture()]);
 if(results.some((r,i)=>r.passed!==[13,17,4][i]))throw Error("QA preflight failed");
 return {passed:34,syntheticOnly:true};
}

// Call only in an explicitly approved, protected one-shot runner.
// Pool is injected from a reviewed, locked node-postgres dependency.
// The approved flag is an additional fail-closed guard, not an authorization system.
export async function runLiveCacheQa({Pool,config,approved=false}={}){
 if(approved!==true||typeof config?.projectRef!=="string"||createHash("sha256").update(config.projectRef).digest("hex")!==stagingPin)throw Error("Live QA not approved or wrong staging target");
 await runSyntheticPreflight();
 const pool=createQaTlsPool({...config,Pool});
 try {
  const transaction=createQaTransaction({connect:()=>pool.connect()});
  return await createConcurrentCacheQa({transaction})();
 } finally {
  await pool.close();
 }
}
