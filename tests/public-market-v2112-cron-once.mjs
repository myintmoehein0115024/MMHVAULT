// TEST ONLY. No HTTP ingress. Never deploy to the formal website.
import {PublicMarketSnapshot as Base} from '../landing-assets/public-market-v2112-worker.mjs';
const ORIGIN='https://internal.market.invalid',NAME='public-market-cloud-test-v1',MARK='cloud-once-v1',WINDOW=300000;
const no=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
export function expectedCron(at){
 const d=new Date(at);return [d.getUTCMinutes(),d.getUTCHours(),d.getUTCDate(),d.getUTCMonth()+1,'*'].join(' ');
}
// Fixed labels only: never log binding values, request headers, quotes or identifiers.
function trace(stage){console.log('MMH_LANDING_CRON_TEST '+stage)}
export function gateReason(env,event,now=Date.now()){
 const at=Number(env.MARKET_TEST_AT_MS),until=Number(env.MARKET_TEST_UNTIL_MS);
 if(env.MARKET_CRON_TEST_ENABLED!=='1')return 'disabled';
 if(env.MARKET_PUBLIC_ENABLED!=='0'||env.MARKET_REFRESH_ENABLED!=='0')return 'unsafe-flags';
 if(!Number.isSafeInteger(at)||at<=0||at%60000!==0||!Number.isSafeInteger(until)||until!==at+WINDOW)return 'invalid-window';
 if(!(now>=at&&now<until))return 'outside-window';
 if(event?.scheduledTime!==at)return 'scheduled-time-mismatch';
 if(event?.cron!==expectedCron(at))return 'cron-mismatch';
 return 'accepted';
}
export function allowed(env,event,now=Date.now()){return gateReason(env,event,now)==='accepted'}
export class PublicMarketSnapshot extends Base{
 constructor(ctx,env){super(ctx,env);this.storage=ctx.storage}
 async fetch(req){
  const u=new URL(req.url);
  if(u.origin!==ORIGIN||u.pathname!=='/cron-once'||u.search||req.method!=='POST')return no(404);
  const at=Number(req.headers.get('X-MMH-Scheduled-Time')),cron=req.headers.get('X-MMH-Cron'),event={scheduledTime:at,cron};
  const reason=gateReason(this.env,event);trace('object-gate:'+reason);if(reason!=='accepted')return no(404);
  trace('claim-start');const claim=this.storage.transactionSync(()=>{if(this.storage.kv.get(MARK)!==undefined)return false;this.storage.kv.put(MARK,true);this.storage.sql.exec('CREATE TABLE IF NOT EXISTS isolated_market_test_receipt (id INTEGER PRIMARY KEY CHECK (id=1), payload TEXT NOT NULL)');this.storage.sql.exec('INSERT INTO isolated_market_test_receipt (id,payload) VALUES (1,?)',JSON.stringify({state:'claimed',at}));return true});
  if(!claim){trace('replay');return no(409)}
  let phase='claim-flush';
  try{
   await this.storage.sync();trace('claim-flushed');if(!allowed(this.env,event)){trace('expired-before-refresh');return no(410)}
   phase='refresh';trace('refresh-start');const snapshot=await this.market.refresh(),receipt={state:snapshot?.fx&&snapshot?.gold?'complete':'partial',at,snapshot};
   phase='receipt-write';this.storage.sql.exec('UPDATE isolated_market_test_receipt SET payload=? WHERE id=1',JSON.stringify(receipt));await this.storage.sync();
   trace('receipt-flushed:'+receipt.state);return json(receipt,receipt.state==='complete'?200:503);
  }catch{trace('failed:'+phase);return no(503)}
 }
}
export default {
 fetch(){return no(404)},
 async scheduled(event,env){
  event.noRetry?.();const reason=gateReason(env,event);trace('scheduled-gate:'+reason);if(reason!=='accepted')return;
  let response;
  try{
   trace('dispatch-start');const stub=env.PUBLIC_MARKET.get(env.PUBLIC_MARKET.idFromName(NAME));
   response=await stub.fetch(ORIGIN+'/cron-once',{method:'POST',headers:{'X-MMH-Scheduled-Time':String(event.scheduledTime),'X-MMH-Cron':event.cron}});
  }catch(error){trace('dispatch-error');throw error}
  trace('dispatch-result:'+([200,404,409,410,503].includes(response.status)?response.status:'other'));
  if(response.status===409)return;if(!response.ok)throw Error('isolated one-shot test did not complete');
 }
};
