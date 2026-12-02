// TEST ONLY. No provider adapters or public HTTP ingress.
const ORIGIN='https://internal.market.invalid',NAME='public-market-trigger-probe-v1',KEY='trigger-probe-once-v1';
const no=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
const log=stage=>console.log('MMH_TRIGGER_PROBE '+stage);
export function expectedCron(at){const d=new Date(at);return [d.getUTCMinutes(),d.getUTCHours(),d.getUTCDate(),d.getUTCMonth()+1,'*'].join(' ')}
export function reason(env,event,now=Date.now()){
 const at=Number(env.MARKET_TEST_AT_MS),until=Number(env.MARKET_TEST_UNTIL_MS);
 if(env.MARKET_TRIGGER_PROBE_ENABLED!=='1')return 'disabled';
 if(env.MARKET_PUBLIC_ENABLED!=='0'||env.MARKET_REFRESH_ENABLED!=='0'||env.MARKET_CRON_TEST_ENABLED!=='0')return 'unsafe-flags';
 if(!Number.isSafeInteger(at)||at<=0||at%60000!==0||!Number.isSafeInteger(until)||until!==at+300000)return 'invalid-window';
 if(!(now>=at&&now<until))return 'outside-window';
 if(event?.scheduledTime!==at)return 'scheduled-time-mismatch';
 if(event?.cron!==expectedCron(at))return 'cron-mismatch';
 return 'accepted';
}
export class PublicMarketSnapshot{
 constructor(ctx,env){this.storage=ctx.storage;this.env=env}
 async fetch(req){
  const u=new URL(req.url);if(u.origin!==ORIGIN||u.pathname!=='/trigger-probe'||u.search||req.method!=='POST')return no(404);
  const event={scheduledTime:Number(req.headers.get('X-MMH-Scheduled-Time')),cron:req.headers.get('X-MMH-Cron')};
  const why=reason(this.env,event);log('object:'+why);if(why!=='accepted')return no(404);
  try{
   const claimed=this.storage.transactionSync(()=>{
    if(this.storage.kv.get(KEY)!==undefined)return false;
    this.storage.kv.put(KEY,true);
    this.storage.sql.exec('CREATE TABLE IF NOT EXISTS isolated_trigger_probe_receipt (id INTEGER PRIMARY KEY CHECK (id=1), payload TEXT NOT NULL)');
    this.storage.sql.exec('INSERT INTO isolated_trigger_probe_receipt (id,payload) VALUES (1,?)',JSON.stringify({state:'claimed',providerRequests:0}));
    return true;
   });
   if(!claimed){log('replay');return no(409)}
   await this.storage.sync();log('claim-flushed');
   if(reason(this.env,event)!=='accepted'){log('expired');return no(410)}
   this.storage.sql.exec('UPDATE isolated_trigger_probe_receipt SET payload=? WHERE id=1',JSON.stringify({state:'complete',providerRequests:0}));
   await this.storage.sync();log('receipt-flushed');return no(204);
  }catch{log('storage-error');return no(503)}
 }
}
export default {
 fetch(){return no(404)},
 async scheduled(event,env){
  event.noRetry?.();const why=reason(env,event);log('scheduled:'+why);if(why!=='accepted')return;
  try{
   const stub=env.PUBLIC_MARKET.get(env.PUBLIC_MARKET.idFromName(NAME));
   const r=await stub.fetch(ORIGIN+'/trigger-probe',{method:'POST',headers:{'X-MMH-Scheduled-Time':String(event.scheduledTime),'X-MMH-Cron':event.cron}});
   log('dispatch:'+([204,404,409,410,503].includes(r.status)?r.status:'other'));
   if(r.status!==204&&r.status!==409)throw Error('trigger probe incomplete');
  }catch{log('dispatch-error');throw Error('trigger probe incomplete')}
 }
};
