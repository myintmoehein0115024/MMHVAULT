// Preparation only. No SDK import, credentials, network, deploy or active workflow.
const TARGET='mmhvault-landing-v2112-isolated';
const ACCOUNT='c864cb8b24ed8eb2def1dfcef2b588ca';
const ORIGINAL='5813a186-0e8a-430f-9106-f3bc608f9c99';
const GATES=['MARKET_PUBLIC_ENABLED','MARKET_REFRESH_ENABLED','MARKET_CRON_TEST_ENABLED','MARKET_TRIGGER_PROBE_ENABLED'];
export const requiredPolicy=Object.freeze({account:ACCOUNT,worker:TARGET,role:'Individual Workers Editor',accountWide:false,expiresWithinMinutes:15});
export function validateScope(p){
 return !!p&&p.account===ACCOUNT&&p.worker===TARGET&&p.role==='Individual Workers Editor'&&p.accountWide===false&&Number.isInteger(p.expiresWithinMinutes)&&p.expiresWithinMinutes>0&&p.expiresWithinMinutes<=15;
}
export function validateBaseline(s){
 return !!s&&s.worker===TARGET&&s.version===ORIGINAL&&s.percentage===100&&s.publicUrl===false&&s.previews===false&&s.schedules===0&&s.routesVerifiedAbsent===true&&s.binding==='PublicMarketSnapshot'&&GATES.every(k=>s.gates?.[k]==='0');
}
// Dry-plan only. Callers must not treat the descriptor as authentication evidence.
export function preparePrivateProbe({policy,baseline,approval=false}={}){
 if(approval!==true||!validateScope(policy)||!validateBaseline(baseline))throw Error('QA preparation gate closed');
 return Object.freeze({target:TARGET,mode:'closed-worker-probe',remoteDeployment:false,method:'GET',path:'/__mmh-landing-board-qa',expectedStatus:404,attemptLimit:1,config:{name:'mmh-landing-private-relay-local',compatibility_date:'2026-05-01',account_id:ACCOUNT,workers_dev:false,preview_urls:false,services:[{binding:'LANDING_QA',service:TARGET,remote:true}]},stopOnPermissionDenied:true});
}
export function classifyProbe({status,transportError,cleanupConfirmed}={}){
 if(cleanupConfirmed!==true)return 'cleanup-unverified';
 if(transportError===true)return 'remote-transport-unverified';
 if(status===401||status===403)return 'permission-denied-stop';
 if(status===404)return 'closed-response-observed';
 return 'unexpected-response-stop';
}
export function runPreparationFixtures(){
 const s={worker:TARGET,version:ORIGINAL,percentage:100,publicUrl:false,previews:false,schedules:0,routesVerifiedAbsent:true,binding:'PublicMarketSnapshot',gates:Object.fromEntries(GATES.map(k=>[k,'0']))};
 const p=requiredPolicy;let passed=0;
 const check=v=>{if(!v)throw Error('Preparation fixture failed');passed++};
 const denied=(input)=>{try{preparePrivateProbe(input);return false}catch{return true}};
 const safe={policy:p,baseline:s,approval:true};
 check(denied({...safe,approval:false}));
 check(denied({...safe,policy:{...p,accountWide:true}}));
 check(denied({...safe,policy:{...p,role:'Workers Admin'}}));
 check(denied({...safe,policy:{...p,worker:'other'}}));
 check(denied({...safe,policy:{...p,expiresWithinMinutes:60}}));
 check(denied({...safe,baseline:{...s,routesVerifiedAbsent:false}}));
 check(denied({...safe,baseline:{...s,version:'changed'}}));
 check(denied({...safe,baseline:{...s,publicUrl:true}}));
 check(denied({...safe,baseline:{...s,schedules:1}}));
 check(denied({...safe,baseline:{...s,gates:{...s.gates,MARKET_REFRESH_ENABLED:'1'}}}));
 const plan=preparePrivateProbe(safe);
 check(plan.remoteDeployment===false&&plan.method==='GET'&&plan.expectedStatus===404&&plan.attemptLimit===1&&plan.config.services.length===1&&plan.config.services[0].service===TARGET&&plan.config.services[0].remote===true);
 check(classifyProbe({status:403,cleanupConfirmed:true})==='permission-denied-stop');
 check(classifyProbe({status:404,cleanupConfirmed:false})==='cleanup-unverified');
 check(classifyProbe({status:404,cleanupConfirmed:true})==='closed-response-observed');
 check(classifyProbe({status:200,cleanupConfirmed:true})==='unexpected-response-stop');
 return {passed,remoteRequests:0,credentialsUsed:false,remoteDeployment:false};
}
