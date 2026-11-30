// Provider-neutral market cache. No network endpoint or deployed resources.
// store.transaction(fn) MUST atomically serialize across all instances.
import {normalizeCurrencySnapshot,SNAPSHOT_INTERVAL_MS} from './currency-snapshot.mjs';
// Budget is for this independent service only, not a claim about account-wide remaining credits.
export const MAX_ROLLING_ATTEMPTS=372;
const WINDOW_SLOTS=31*24/2;
export async function refreshMarketSnapshot({store,fetchMarket,classifyFailure=()=>null,now=Date.now()}){
 if(!Number.isSafeInteger(now)||now<0)throw new TypeError('invalid clock');
 const slot=Math.floor(now/SNAPSHOT_INTERVAL_MS);
 const claimed=await store.transaction(async tx=>{
  if(await tx.get('quotaPaused'))return 'quota-paused';
  const last=await tx.get('lastAttempt');
  if(Number.isSafeInteger(last)&&last>=slot)return 'already-attempted';
  const recorded=await tx.get('attemptSlots');
  // Count failed requests too; never clear or silently repair an invalid existing ledger.
  if(recorded===undefined&&last!==undefined)return 'quota-state-unavailable';
  if(recorded!==undefined&&(!Array.isArray(recorded)||recorded.length>MAX_ROLLING_ATTEMPTS||recorded.some((v,i)=>!Number.isSafeInteger(v)||v<0||v>slot||(i>0&&v<=recorded[i-1]))))return 'quota-state-unavailable';
  if(recorded!==undefined&&recorded.at(-1)!==last)return 'quota-state-unavailable';
  const recent=(recorded||[]).filter(v=>v>slot-WINDOW_SLOTS);
  if(recent.length>=MAX_ROLLING_ATTEMPTS)return 'quota-budget-exhausted';
  await tx.put('attemptSlots',[...recent,slot]);
  await tx.put('lastAttempt',slot);return 'claimed';
 });
 if(claimed!=='claimed')return {status:claimed};
 let snapshot;
 try{snapshot=normalizeCurrencySnapshot(await fetchMarket(),now)}catch(error){
  if(classifyFailure(error)==='rate-limit'){
   await store.transaction(tx=>tx.put('quotaPaused',true));
   return {status:'quota-paused'};
  }
  return {status:'upstream-unavailable'};
 }
 if(!snapshot)return {status:'invalid-snapshot'};
 return store.transaction(async tx=>{
  if(await tx.get('lastAttempt')!==slot)return {status:'superseded'};
  const old=await tx.get('snapshot');
  if(old&&Date.parse(old.asOf)>Date.parse(snapshot.asOf))return {status:'older-snapshot'};
  await tx.put('snapshot',snapshot);return {status:'updated'};
 });
}
export async function readMarketSnapshot({store,now=Date.now()}){
 const s=await store.transaction(tx=>tx.get('snapshot'));
 if(!s||s.version!==1||s.base!=='MMK'||!Number.isFinite(Date.parse(s.fetchedAt))||Date.parse(s.fetchedAt)>now+300000)return null;
 return {version:s.version,base:s.base,asOf:s.asOf,fetchedAt:s.fetchedAt,stale:now-Date.parse(s.fetchedAt)>=SNAPSHOT_INTERVAL_MS,quotes:s.quotes};
}
