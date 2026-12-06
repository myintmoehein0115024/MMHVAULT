// Private real-data trial Cron wrapper. No HTTP trigger, no automatic activation.
// At most one read-only request per approved source, no public delivery or history.
import boardWorker,{PublicMarketSnapshot,TRIAL_ID} from './personal-v2112-landing-board-real-worker.mjs';
import {safeSourceStage} from './personal-v2112-landing-board-real-source-diagnostics.mjs';
export {PublicMarketSnapshot};
const TAG='landing-real-cron-qa-'+TRIAL_ID;
const MAX_WINDOW=300000,MIN_LEAD=1200000;
const flags=['MARKET_PUBLIC_ENABLED','MARKET_REFRESH_ENABLED','MARKET_CRON_TEST_ENABLED','MARKET_TRIGGER_PROBE_ENABLED'];
const fixedStages=new Set(['closed','storage-unavailable','claim-failed','already-consumed','setup','empty','concurrency','cooldown','source-validation','consumers','expiry','cleanup-failed','object-version-mismatch','binding-unavailable','complete']);
export function cronFor(at){
 if(!Number.isSafeInteger(at)||at<=0||at%60000!==0||at>8640000000000000)throw Error('Invalid exact UTC minute');
 const d=new Date(at);
 return [d.getUTCMinutes(),d.getUTCHours(),d.getUTCDate(),d.getUTCMonth()+1,'*'].join(' ');
}
export function prepareCronWindow({now,at}={}){
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(at)||at-now<MIN_LEAD||at-now>3600000)throw Error('Propagation lead invalid');
 return Object.freeze({cron:cronFor(at),scheduledTime:at,until:at+MAX_WINDOW,leadMinutes:(at-now)/60000,enabled:false});
}
// Bounded UTC-minute compatibility; all other isolation requirements are unchanged.
function gateFailure(event,env,now){
 try{
  const at=Number(env.MARKET_QA_START_MS),until=Number(env.MARKET_QA_UNTIL_MS);
  if(env.MARKET_QA_TRIAL_ID!==TRIAL_ID||env.MARKET_QA_CRON_ENABLED!=='1'||env.MARKET_QA_ENABLED!=='1'||env.MARKET_QA_REAL_ENABLED!=='1'||env.MARKET_QA_FREE_VERIFIED!=='1')return 'qa-disabled';
  if(!flags.every(k=>env[k]==='0'))return 'isolation-flags';
  if(!Number.isSafeInteger(now))return 'invalid-clock';
  if(until!==at+MAX_WINDOW)return 'invalid-window';
  if(!(now>=at&&now<until))return 'outside-window';
  // Accept only an epoch-millisecond event in the authorized UTC minute.
  // A delayed delivery must never expand the authorized date or admission window.
  const scheduled=event?.scheduledTime;
  if(!Number.isSafeInteger(scheduled)||scheduled<at||scheduled>=at+60000)return 'scheduled-time-mismatch';
  if(scheduled>now)return 'scheduled-time-future';
  if(event.cron!==cronFor(at))return 'cron-expression-mismatch';
  if(!/^[a-f0-9]{64}$/.test(env.MARKET_QA_INTERNAL_TOKEN||''))return 'internal-token-format';
  if(!/^[a-f0-9]{64}$/.test(env.MARKET_QA_TOKEN_SHA256||''))return 'token-digest-format';
  return null;
 }catch{return 'invalid-gate-input'}
}
export function createCronHandler({invoke=(req,env)=>boardWorker.fetch(req,env),clock=Date.now,emit=record=>console.log(JSON.stringify(record))}={}){
 const record=(result)=>{const safe=Object.freeze({tag:TAG,privateRealTrial:true,...result});emit(safe);return safe};
 return {
  async fetch(){return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}})},
  async scheduled(event,env){
   const reason=gateFailure(event,env,clock());
   if(reason!==null)return record({pass:false,stage:'cron-gate-closed',reason,invoked:false});
   let r,data;
   try{
    r=await invoke(new Request('https://internal.market.invalid/__mmh-landing-real-board-qa',{method:'POST',headers:{'X-MMH-QA-Token':env.MARKET_QA_INTERNAL_TOKEN}}),env);
    data=await r.json();
   }catch{record({pass:false,stage:'cron-invoke-failed',invoked:true});throw Error('Isolated Cron QA failed')}
   if(data?.tag!=='real-board-qa-'+TRIAL_ID||data.privateRealTrial!==true||!fixedStages.has(data.stage)){
    record({pass:false,stage:'cron-version-mismatch',invoked:true});throw Error('Isolated Cron QA failed');
   }
   const sourceStages={crypto:safeSourceStage(data.sourceStages?.crypto),gold:safeSourceStage(data.sourceStages?.gold)};
   if(r.status===409&&data.stage==='already-consumed')return record({pass:false,stage:'already-consumed',invoked:true});
   if(r.status===200&&data.pass===true&&data.stage==='complete'&&sourceStages.crypto==='valid'&&sourceStages.gold==='valid'&&data.realProviderCalls===2&&data.cryptoRequests===1&&data.goldRequests===1&&data.consumerReads===2&&data.concurrentRefreshes===8&&data.cacheCleanup===true&&data.oneShotMarkerRetained===true){
    return record({pass:true,stage:'complete',invoked:true,realProviderCalls:2,cryptoRequests:1,goldRequests:1,sourceStages,consumerReads:2,concurrentRefreshes:8,cacheCleanup:true,oneShotMarkerRetained:true});
   }
   const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=1?v:null;
   const total=Number.isSafeInteger(data.realProviderCalls)&&data.realProviderCalls>=0&&data.realProviderCalls<=2?data.realProviderCalls:null;
   record({pass:false,stage:data.stage==='complete'?'cron-invalid-result':data.stage,invoked:true,realProviderCalls:total,cryptoRequests:count(data.cryptoRequests),goldRequests:count(data.goldRequests),sourceStages,cacheCleanup:data.cacheCleanup===true,oneShotMarkerRetained:data.oneShotMarkerRetained===true});throw Error('Isolated Cron QA failed');
  }
 };
}
export default createCronHandler();
