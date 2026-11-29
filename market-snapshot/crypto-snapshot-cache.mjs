// Offline snapshot orchestration. No provider endpoint, credentials or deployment.
import {claimQuoteRefresh,pauseQuoteRefresh,INTERVAL_MS} from './crypto-budget.mjs';
const KEY='crypto-public-snapshot-v1';
export async function refreshQuoteSnapshot({store,now,verifiedBudget,fetchQuotes,normalize}){
 const claim=await claimQuoteRefresh(store,now,verifiedBudget);
 if(claim!=='claimed')return claim;
 let snapshot;
 try{
  snapshot=normalize(await fetchQuotes(),now);
 }catch(e){
  if(e?.status===429||e?.status===418){await pauseQuoteRefresh(store);return 'paused'}
  return 'upstream-unavailable';
 }
 if(!snapshot||!Number.isSafeInteger(snapshot.asOf)||snapshot.asOf<0||snapshot.asOf>now||!Array.isArray(snapshot.quotes)||!snapshot.quotes.length)return 'invalid-snapshot';
 return store.transaction(async tx=>{
  const budget=await tx.get('crypto-budget-v1');
  if(!budget||budget.version!==1||budget.paused!==false||!Array.isArray(budget.attempts)||budget.attempts.at(-1)!==now)return 'superseded';
  const old=await tx.get(KEY);
  if(old&&old.asOf>=snapshot.asOf)return 'older-snapshot';
  await tx.put(KEY,{version:1,asOf:snapshot.asOf,fetchedAt:now,quotes:snapshot.quotes});
  return 'updated';
 });
}
export async function readQuoteSnapshot(store,now){
 if(!Number.isSafeInteger(now)||now<0)return null;
 const s=await store.transaction(tx=>tx.get(KEY));
 if(!s||s.version!==1||!Number.isSafeInteger(s.asOf)||!Number.isSafeInteger(s.fetchedAt)||s.asOf<0||s.asOf>s.fetchedAt||s.fetchedAt>now||!Array.isArray(s.quotes)||!s.quotes.length)return null;
 return {...s,stale:now-s.asOf>=INTERVAL_MS};
}
