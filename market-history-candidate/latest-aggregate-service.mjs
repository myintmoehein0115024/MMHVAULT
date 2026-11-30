// Offline latest-only aggregate service. No runtime routes, credentials, schedule or deployment.
import {normalizeLatestMarketReferences} from './latest-market-reference.mjs';
export const INTERVAL_MS=7200000;
export const MAX_ATTEMPTS=372;
const WINDOW_MS=31*86400000;
const KEY='aggregate-latest-v2104';
const integer=Number.isSafeInteger;
const validClock=n=>integer(n)&&n>0;
const validBudget=(b,now)=>b&&typeof b.id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(b.id)&&integer(b.from)&&integer(b.until)&&b.from>0&&b.from<=now&&now<b.until&&b.until-b.from<=WINDOW_MS&&integer(b.maxAttempts)&&b.maxAttempts>=0&&b.maxAttempts<=MAX_ATTEMPTS;
// Budget is a separately verified, bounded service allocation, not account-wide credit availability.
// One persistent ledger, not reset by changing budget id. No provider quote history.
export async function refreshLatestAggregate({store,fetchMarket,permissions={},budget,now=Date.now(),classifyFailure=()=>null}){
 if(permissions.latest!==true||permissions.cache!==true||permissions.quota!==true||!validClock(now)||!validBudget(budget,now)||typeof fetchMarket!=='function')return {status:'disabled'};
 const slot=Math.floor(now/INTERVAL_MS);
 let claimed;
 try{claimed=await store.transaction(async tx=>{
  const state=await tx.get(KEY);
  if(state!==undefined&&(!state||state.version!==1||!Array.isArray(state.attempts)||state.attempts.length>MAX_ATTEMPTS||typeof state.paused!=='boolean'||state.attempts.some((a,i)=>!a||!integer(a.slot)||a.slot<0||a.slot>slot||!integer(a.at)||a.at<0||a.at>now||Math.floor(a.at/INTERVAL_MS)!==a.slot||(i>0&&a.slot<=state.attempts[i-1].slot))))return 'quota-state-unavailable';
  if(state?.paused)return 'quota-paused';
  const last=state?.attempts.at(-1);
  if(last&&last.slot>=slot)return 'already-attempted';
  const recent=(state?.attempts||[]).filter(a=>a.at>now-WINDOW_MS);
  // Count all attempts in the currently approved interval, even after budget id changes.
  const used=recent.filter(a=>a.at>=budget.from).length;
  if(recent.length>=MAX_ATTEMPTS||used>=budget.maxAttempts)return 'quota-budget-exhausted';
  await tx.put(KEY,{version:1,paused:false,attempts:[...recent,{slot,at:now}],snapshot:state?.snapshot??null});
  return 'claimed';
 })}catch{return {status:'quota-state-unavailable'}}
 if(claimed!=='claimed')return {status:claimed};
 let snap;
 try{snap=normalizeLatestMarketReferences(await fetchMarket(),{now,region:'yangon'})}
 catch(error){
  if(classifyFailure(error)==='rate-limit'){
   try{await store.transaction(async tx=>{const s=await tx.get(KEY);if(s)await tx.put(KEY,{...s,paused:true})})}catch{return {status:'quota-state-unavailable'}}
   return {status:'quota-paused'};
  }
  return {status:'upstream-unavailable'};
 }
 if(!snap)return {status:'invalid-snapshot'};
 try{return await store.transaction(async tx=>{
  const s=await tx.get(KEY);
  if(!s||s.paused||s.attempts.at(-1)?.slot!==slot)return {status:'superseded'};
  if(s.snapshot&&Date.parse(s.snapshot.asOf)>Date.parse(snap.asOf))return {status:'older-snapshot'};
  await tx.put(KEY,{...s,snapshot:snap});return {status:'updated'};
 })}catch{return {status:'cache-write-failed'}}
}
export async function readLatestAggregate({store,permissions={},now=Date.now()}){
 if(permissions.latest!==true||permissions.cache!==true||permissions.publication!==true||!validClock(now))return null;
 try{
  const s=(await store.transaction(tx=>tx.get(KEY)))?.snapshot;
  if(!s||s.version!==1||s.source!=='SetLive'||s.referenceOnly!==true||!Number.isFinite(Date.parse(s.asOf))||!Number.isFinite(Date.parse(s.fetchedAt))||Date.parse(s.asOf)>Date.parse(s.fetchedAt)||Date.parse(s.fetchedAt)>now)return null;
  const stale=now-Date.parse(s.fetchedAt)>=INTERVAL_MS;
  const age=q=>q?{...q,stale:q.stale||stale||now-Date.parse(q.recordedAt)>=INTERVAL_MS}:null;
  const rows=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,age(v)]));
  return {version:1,source:'SetLive',referenceOnly:true,asOf:s.asOf,fetchedAt:s.fetchedAt,stale,currencies:rows(s.currencies),gold:rows(s.gold),worldGold:age(s.worldGold),fuel:{region:s.fuel.region,quotes:rows(s.fuel.quotes)},edibleOil:null};
 }catch{return null}
}
