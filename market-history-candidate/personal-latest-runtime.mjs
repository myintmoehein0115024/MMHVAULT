// Private, dependency-injected runtime contract. No entrypoint or deployed route.
// Browser reads may never refresh upstream; server auth is required, not inferred from Origin.
import {refreshLatestAggregate,readLatestAggregate,INTERVAL_MS} from './latest-aggregate-service.mjs';
import {createAggregateTransport,classifyAggregateFailure} from './latest-aggregate-transport.mjs';
const CRON='0 */2 * * *';
const ROUTE='https://mmhvault.com/v1/market-reference';
const reply=(status,body)=>({status,body,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Authorization, Cookie'}});
// Keep the existing atomic async transaction interface; wait for confirmed durability
// before the service can send upstream. Do not fall back after a failed transaction.
export function createAggregateStorageAdapter(storage){
 if(typeof storage?.transaction!=='function'||typeof storage.sync!=='function')return null;
 return Object.freeze({async transaction(fn){const value=await storage.transaction(fn);await storage.sync();return value}});
}
export function validAggregateSchedule(event,now){
 const t=event?.scheduledTime;
 return event?.cron===CRON&&Number.isSafeInteger(now)&&now>0&&Number.isSafeInteger(t)&&t>0&&t<=now&&now-t<300000&&Math.floor(t/INTERVAL_MS)===Math.floor(now/INTERVAL_MS)&&t%INTERVAL_MS<60000;
}
export function createPersonalLatestRuntime({store,permissions={},budget,request,apiKey,makeSignal,authorizeRead,clock=Date.now}={}){
 const grants=Object.freeze(Object.fromEntries(['latest','cache','quota','publication','schedule'].map(k=>[k,permissions[k]===true])));
 const allocation=budget&&Object.freeze({...budget});
 const fetchMarket=createAggregateTransport({request,apiKey,makeSignal});
 return Object.freeze({
  async scheduled(event){
   const now=clock();if(!grants.schedule||!grants.latest||!grants.cache||!grants.quota||!store||!fetchMarket)return {status:'disabled'};
   if(!validAggregateSchedule(event,now))return {status:'ignored'};
   return refreshLatestAggregate({store,fetchMarket,permissions:grants,budget:allocation,now,classifyFailure:classifyAggregateFailure});
  },
  async read(req){
   if(req?.method!=='GET'||req.url!==ROUTE)return reply(404,{status:'not-found'});
   if(!grants.latest||!grants.cache||!grants.publication||!store||typeof authorizeRead!=='function')return reply(503,{status:'unavailable'});
   let auth;try{auth=await authorizeRead(req)}catch{return reply(403,{status:'forbidden'})}
   if(auth?.authorized!==true||auth.audience!=='personal')return reply(403,{status:'forbidden'});
   const value=await readLatestAggregate({store,permissions:grants,now:clock()});
   return value?reply(200,value):reply(503,{status:'unavailable'});
  }
 });
}
