// Private local relay candidate, intended only for a loopback-bound authenticated
// remote service binding session. Never deploy this relay or expose it on a route.
// The existing remote one-shot Worker remains the authority on token and expiry.
const PATH='/__mmh-landing-board-qa';
const TAG='board-qa-20261205-a';
const DESTINATION='https://internal.market.invalid'+PATH;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const response=(status,data)=>Response.json(data,{status,headers});
const stages=new Set(['closed','storage-unavailable','claim-failed','already-consumed','setup','empty','concurrency','cooldown','consumers','expiry','cleanup-failed','object-version-mismatch','binding-unavailable','complete']);
export function createPrivateQaRelay(){
 let consumed=false;
 return {async fetch(request,env){
  const u=new URL(request.url),token=request.headers.get('X-MMH-QA-Token')||'';
  if(env?.MMH_LOCAL_RELAY_ENABLED!=='1'||request.method!=='POST'||u.pathname!==PATH||u.search||!/^([a-f0-9]{64})$/.test(token)||request.headers.has('Cookie')||request.headers.has('Authorization')||request.body!==null||typeof env?.LANDING_QA?.fetch!=='function')return response(404,{pass:false,stage:'relay-closed'});
  if(consumed)return response(409,{pass:false,stage:'relay-consumed'});
  consumed=true;
  try{
   const r=await env.LANDING_QA.fetch(DESTINATION,{method:'POST',headers:{'X-MMH-QA-Token':token},redirect:'error'});
   const data=await r.json();
   if(data?.tag!==TAG||data.syntheticOnly!==true||!stages.has(data.stage))return response(502,{pass:false,stage:'relay-version-mismatch'});
   if(r.status===200&&data.pass===true&&data.stage==='complete'&&data.mockProviderCalls===2&&data.consumerReads===2&&data.concurrentRefreshes===8&&data.realProviderCalls===0&&data.cacheCleanup===true&&data.oneShotMarkerRetained===true){
    return response(200,{pass:true,stage:'complete',syntheticOnly:true,mockProviderCalls:2,consumerReads:2,concurrentRefreshes:8,realProviderCalls:0,cacheCleanup:true,oneShotMarkerRetained:true});
   }
   return response([404,409,503].includes(r.status)?r.status:502,{pass:false,stage:data.stage});
  }catch{return response(502,{pass:false,stage:'relay-binding-failed'})}
 }};
}
export default createPrivateQaRelay();
