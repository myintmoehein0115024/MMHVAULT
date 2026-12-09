// Undeployed delivery candidate. Never deploy or activate without exact owner approval.
// Reuses existing class name; separate named object and fixed keys, no migrations.
import {createBoardService,loadBoardSource,createBudgetedBoardReader,createCrossOriginBoardHandler} from '../landing-assets/public-market-board-service-v2112.mjs';
import {validateBoard} from '../landing-assets/public-market-board-v2112.mjs';
const OBJECT='mmh-personal-v2112-delivery-v1',INTERNAL='https://internal.market.invalid';
const KEYS=Object.freeze({quotes:'delivery-v1-quotes',reads:'delivery-v1-reads',crypto:'delivery-v1-crypto-budget',gold:'delivery-v1-gold-budget'});
const closed=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
const unavailable=()=>new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
function limit(value,max){return typeof value==='string'&&/^[1-9][0-9]*$/.test(value)&&Number(value)<=max?Number(value):0}
function policy(env,now){
 const until=Number(env.MARKET_DELIVERY_APPROVED_UNTIL_MS);
 const legacyClosed=['MARKET_PUBLIC_ENABLED','MARKET_REFRESH_ENABLED','MARKET_CRON_TEST_ENABLED','MARKET_TRIGGER_PROBE_ENABLED'].every(k=>env[k]==='0')&&['MARKET_QA_ENABLED','MARKET_QA_CRON_ENABLED','MARKET_QA_REAL_ENABLED'].every(k=>env[k]!=='1');
 const approved=legacyClosed&&env.MARKET_DELIVERY_ENABLED==='1'&&env.MARKET_DELIVERY_DISTRIBUTION_APPROVED==='1'&&env.MARKET_DELIVERY_FREE_VERIFIED==='1'&&Number.isSafeInteger(until)&&until>now&&until-now<=7*86400000;
 const dailyLimit=limit(env.MARKET_DELIVERY_READ_LIMIT,10000);
 const cryptoLimit=limit(env.MARKET_DELIVERY_CRYPTO_LIMIT,288),goldLimit=limit(env.MARKET_DELIVERY_GOLD_LIMIT,144);
 return {approved:approved&&dailyLimit>0,dailyLimit,cryptoLimit,goldLimit,cryptoDisplayApproved:env.MARKET_DELIVERY_CRYPTO_APPROVED==='1'&&cryptoLimit>0,goldDisplayApproved:env.MARKET_DELIVERY_GOLD_APPROVED==='1'&&goldLimit>0,refreshEnabled:env.MARKET_DELIVERY_REFRESH_ENABLED==='1'};
}
function store(storage,key){
 if(!Object.values(KEYS).includes(key)||typeof storage?.transactionSync!=='function'||typeof storage?.sync!=='function'||typeof storage?.kv?.get!=='function'||typeof storage?.kv?.put!=='function')throw Error('SQLite storage required');
 return Object.freeze({
  async read(){return storage.kv.get(key)},
  async mutate(fn){return storage.transactionSync(()=>{const r=fn(storage.kv.get(key));if(!r||typeof r.write!=='boolean')throw Error('Invalid transaction');if(r.write){const json=JSON.stringify(r.state);if(typeof json!=='string'||new TextEncoder().encode(json).length>16384)throw Error('State limit');storage.kv.put(key,r.state)}return r.value})},
  async flush(){await storage.sync()}
 });
}
export class PublicMarketSnapshot{
 constructor(ctx,env){this.storage=ctx.storage;this.env=env}
 async fetch(req){
  const url=new URL(req.url),p=policy(this.env,Date.now());
  if(!p.approved||url.origin!==INTERNAL||url.search||req.headers.has('Cookie')||req.headers.has('Authorization'))return closed();
  const read=url.pathname==='/read'&&req.method==='GET',refresh=url.pathname==='/refresh'&&req.method==='POST';
  if(!read&&!refresh||refresh&&!p.refreshEnabled)return closed();
  try{
   const service=createBoardService({store:store(this.storage,KEYS.quotes),policy:{...p,freeQuotaVerified:true,publicEnabled:true},load:async kind=>{
    if(!policy(this.env,Date.now()).approved||!policy(this.env,Date.now()).refreshEnabled)throw Error('Approval expired');
    const source=createBudgetedBoardReader({store:store(this.storage,KEYS[kind]),dailyLimit:p[kind+'Limit'],service:{read:()=>{const current=policy(this.env,Date.now());if(!current.approved||!current.refreshEnabled||!current[kind+'DisplayApproved'])throw Error('Approval expired before source dispatch');return loadBoardSource(kind,fetch)}}});
    return source.read();
   }});
   if(refresh)return Response.json(await service.refresh(),{headers:{'Cache-Control':'no-store'}});
   const reader=createBudgetedBoardReader({service,store:store(this.storage,KEYS.reads),dailyLimit:p.dailyLimit});
   const board=await reader.read();if(!policy(this.env,Date.now()).approved)return closed();
   return Response.json(board,{headers:{'Cache-Control':'no-store'}});
  }catch{return unavailable()}
 }
}
function stub(env){const binding=env.PUBLIC_MARKET;if(!binding)throw Error('Existing binding required');return binding.get(binding.idFromName(OBJECT))}
export default {
 async fetch(req,env){
  const p=policy(env,Date.now());
  const service={async read(){
   const r=await stub(env).fetch(INTERNAL+'/read',{method:'GET'});
   if(!r.ok||!policy(env,Date.now()).approved)throw Error('Delivery unavailable');
   const board=validateBoard(await r.json(),Date.now());
   if(!board||board.fx!==null)throw Error('Invalid snapshot');
   return board;
  }};
  const response=await createCrossOriginBoardHandler({service,enabled:p.approved,distributionApproved:p.approved})(req);
  // Durable cache remains shared; do not let an intermediary serve past approval expiry.
  const headers=new Headers(response.headers);headers.set('Cache-Control','no-store');
  return new Response(response.body,{status:response.status,headers});
 },
 async scheduled(event,env){
  const now=Date.now(),p=policy(env,now);
  if(!p.approved||!p.refreshEnabled||event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event.scheduledTime)||event.scheduledTime>now||now-event.scheduledTime>=60000||event.scheduledTime%300000!==0)return;
  // Only this internal invocation can refresh, never a public HTTP request.
  const r=await stub(env).fetch(INTERNAL+'/refresh',{method:'POST'});
  if(!r.ok)throw Error('Delivery refresh unavailable');
 }
};
