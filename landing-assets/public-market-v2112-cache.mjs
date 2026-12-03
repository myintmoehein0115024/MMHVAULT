// Unbound draft; no Worker creation, scheduled jobs or network on import.
import {validateSnapshot,fetchPublicSource} from './public-market-v2112.mjs';
export const PERIOD=Object.freeze({fx:3600000,gold:300000});
const KEY='public-market-v2112-state', GOLD_KEY='public-market-v2112-gold-only-state', kinds=['fx','gold'];
export const GOLD_ONLY_PERIOD=600000;
const empty=()=>({version:1,seq:0,fx:{nextAt:0,ticket:0,quote:null},gold:{nextAt:0,ticket:0,quote:null}});
function stateOf(raw){
 if(raw===undefined)return empty();
 if(!raw||raw.version!==1||!Number.isSafeInteger(raw.seq)||raw.seq<0||!kinds.every(k=>raw[k]&&Number.isSafeInteger(raw[k].nextAt)&&raw[k].nextAt>=0&&Number.isSafeInteger(raw[k].ticket)&&raw[k].ticket>=0&&raw[k].ticket<=raw.seq&&Object.hasOwn(raw[k],'quote')))throw Error('invalid durable state');
 return raw;
}
export function durableStorageAdapter(storage,{goldOnly=false}={}){
 if(typeof goldOnly!=='boolean')throw TypeError('explicit boolean storage policy');const key=goldOnly?GOLD_KEY:KEY;
 if(typeof storage?.transactionSync!=='function'||typeof storage?.kv?.get!=='function'||typeof storage?.kv?.put!=='function'||typeof storage?.sync!=='function')throw TypeError('SQLite durable storage required');
 return {read:()=>storage.kv.get(key),mutate:fn=>storage.transactionSync(()=>{const r=fn(storage.kv.get(key));if(r.write)storage.kv.put(key,r.state);return r.value}),flush:()=>storage.sync()};
}
export function createDurablePublicMarket({store,fetcher,clock=Date.now,dailyFxOnly=false,goldOnly=false}={}){
 if(typeof dailyFxOnly!=='boolean'||typeof goldOnly!=='boolean'||dailyFxOnly&&goldOnly)throw TypeError('invalid source policy');
 if(typeof store?.read!=='function'||typeof store?.mutate!=='function'||typeof store?.flush!=='function'||typeof fetcher!=='function')throw TypeError('explicit adapters required');
 const now=()=>{const n=clock();if(!Number.isSafeInteger(n)||n<=0||n>Number.MAX_SAFE_INTEGER-3600000)throw Error('invalid clock');return n};
 async function read(){const t=now(),s=stateOf(await store.read());return validateSnapshot({version:1,fetchedAt:t,fx:goldOnly?null:s.fx.quote,gold:dailyFxOnly?null:s.gold.quote},t)}
 async function reserve(){
  const t=now();
  const claims=await store.mutate(raw=>{
   const s=stateOf(raw),due=[];
   const date=new Date(t),dayStart=Math.floor(t/86400000)*86400000;
   if(dailyFxOnly&&(!Number.isFinite(date.getTime())||date.getUTCDay()===0||date.getUTCDay()===6||t-dayStart<(16*60+37)*60000))return {state:s,value:due,write:false};
   for(const name of goldOnly?['gold']:dailyFxOnly?['fx']:kinds){const slot=s[name];if(t<slot.nextAt)continue;if(s.seq===Number.MAX_SAFE_INTEGER)throw Error('ticket overflow');slot.ticket=++s.seq;slot.nextAt=dailyFxOnly?dayStart+86400000:t+(goldOnly?GOLD_ONLY_PERIOD:PERIOD[name]);due.push({name,ticket:slot.ticket})}
   return {state:s,value:due,write:due.length>0};
  });
  if(claims.length)await store.flush(); // confirm durable reservation BEFORE upstream I/O
  return claims;
 }
 async function publish(name,ticket,quote){
  if(!quote)return;
  const t=now(),safe=validateSnapshot({version:1,fetchedAt:t,fx:name==='fx'?quote:null,gold:name==='gold'?quote:null},t)?.[name];
  if(!safe)return;
  await store.mutate(raw=>{
   const s=stateOf(raw),slot=s[name],prev=slot.quote;
   if(slot.ticket!==ticket||(prev&&(name==='fx'?prev.date>safe.date:prev.at>safe.at)))return {state:s,value:false,write:false};
   slot.quote=safe;return {state:s,value:true,write:true};
  });
  await store.flush();
 }
 // Scheduler-only. A visitor request must never invoke refresh.
 async function refresh(){const claims=await reserve();await Promise.all(claims.map(async({name,ticket})=>publish(name,ticket,await fetchPublicSource(name,fetcher,clock))));return read()}
 return {read,refresh};
}
export async function servePublicSnapshot(request,reader,clock=Date.now){
 const u=new URL(request.url);
 if(u.pathname!=='/v1/public-market-reference'||u.search||request.method!=='GET')return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
 if(request.headers.has('Authorization')||request.headers.has('Cookie'))return new Response(null,{status:400,headers:{'Cache-Control':'no-store'}});
 try{const snapshot=await reader(),safe=validateSnapshot(snapshot,clock());if(!safe)throw Error('invalid snapshot');return Response.json(safe,{headers:{'Cache-Control':'public, max-age=30, s-maxage=30','X-Content-Type-Options':'nosniff'}})}
 catch{return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}})}
}
