// One-shot test entry. Never invoke with production or administrator credentials.
import pg from "pg";
import {runLiveCacheQa,runSyntheticPreflight} from "../personal-v2112-landing-board-live-qa.mjs";

async function main(){
 const mode=process.argv[2];
 if(mode==="preflight"){
  if(typeof pg.Pool!=="function")throw Error("PostgreSQL dependency missing");
  const r=await runSyntheticPreflight();
  console.log(JSON.stringify({driverLoaded:true,...r}));
  return;
 }
 if(mode!=="live"||process.env.MMH_QA_APPROVED!=="one-shot-synthetic-cache")throw Error("Unapproved execution");
 const config={
  projectRef:process.env.MMH_QA_PROJECT_REF,
  host:process.env.MMH_QA_HOST,
  mode:"session",
  ca:process.env.MMH_QA_CA,
  password:process.env.MMH_QA_PASSWORD
 };
 const r=await runLiveCacheQa({Pool:pg.Pool,config,approved:true,emit:event=>console.log(JSON.stringify({qaDiagnostic:event}))});
 if(!r.overlap||!r.distinctBackends||r.accepted!==1||r.blocked!==1||!r.blankRestored||r.syntheticOnly!==true)throw Error("Live QA evidence incomplete");
 console.log(JSON.stringify({overlap:true,distinctBackends:true,accepted:1,blocked:1,blankRestored:true,syntheticOnly:true}));
}
try{await main()}catch{console.error("Isolated cache QA failed; inspect approved staging state. No automatic retry.");process.exitCode=1}
