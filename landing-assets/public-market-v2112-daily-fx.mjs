// Disabled integration draft. No scheduler, storage writes or network on import.
// A future data-only branch adapter must perform atomic compare-and-swap and confirm
// persistence before returning a claim. Never connect this to visitor requests.
import {generateReviewArtifact} from './public-market-v2112-snapshot-artifact.mjs';
import {readStaticFx,parseStaticFx} from './public-market-v2112-static-fx.mjs';
export const DAILY_FX_PLAN=Object.freeze({schedule:'37 16 * * 1-5',timezone:'UTC',maxRequestsPerDay:1,enabled:false});
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const dayOf=now=>new Date(now).toISOString().slice(0,10);
function time(clock){const n=clock();if(!Number.isSafeInteger(n)||n<=0||n>8640000000000000)throw Error('invalid clock');return n}
function state(raw,now){
 if(raw===undefined||raw===null)return {version:1,day:null,snapshot:null};
 if(!exact(raw,['version','day','snapshot'])||raw.version!==1||typeof raw.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(raw.day)||!Number.isFinite(Date.parse(raw.day))||dayOf(Date.parse(raw.day))!==raw.day||raw.day>dayOf(now))throw Error('invalid daily state');
 if(raw.snapshot!==null&&(!Number.isSafeInteger(raw.snapshot?.fetchedAt)||raw.snapshot.fetchedAt>now||!readStaticFx(raw.snapshot,raw.snapshot.fetchedAt)||raw.snapshot.fx.date>raw.day))throw Error('invalid previous data');
 return raw;
}
export function planDailyClaim(raw,now){
 const s=state(raw,now),day=dayOf(now),date=new Date(now),weekday=date.getUTCDay();
 if(weekday===0||weekday===6||date.getUTCHours()<16||(date.getUTCHours()===16&&date.getUTCMinutes()<37))return {claim:false,state:s};
 if(s.day===day)return {claim:false,state:s};
 return {claim:true,state:{version:1,day,snapshot:s.snapshot}};
}
export async function runDailyFx({enabled=false,event,store,fetcher,clock=Date.now}={}){
 if(enabled!==true||event!=='schedule')return {status:'disabled'};
 if(typeof store?.read!=='function'||typeof store?.compareAndSwap!=='function'||typeof fetcher!=='function')throw TypeError('explicit atomic store and fetch adapters required');
 const now=time(clock),raw=await store.read(),claim=planDailyClaim(raw,now);
 if(!claim.claim)return {status:'not-due'};
 // CAS must return true only after confirmed durable persistence. Do not retry ambiguity.
 if(await store.compareAndSwap(raw,claim.state)!==true)return {status:'not-claimed'};
 const confirmed=await store.read();
 if(JSON.stringify(confirmed)!==JSON.stringify(claim.state))return {status:'reservation-unconfirmed'};
 try{
  const result=await generateReviewArtifact({fetcher,clock:()=>now,previous:claim.state.snapshot});
  const snapshot=parseStaticFx(result.text,now);
  if(!snapshot)throw Error('invalid generated snapshot');
  if(!result.changed)return {status:'unchanged',sourceDate:snapshot.fx.date};
  // Do not overwrite a new reservation or a concurrent change.
  const next={...claim.state,snapshot};
  if(await store.compareAndSwap(claim.state,next)!==true)return {status:'not-saved'};
  const saved=await store.read();
  if(JSON.stringify(saved)!==JSON.stringify(next))return {status:'save-unconfirmed'};
  return {status:'saved',sourceDate:snapshot.fx.date};
 }catch{return {status:'failed'};}
}
