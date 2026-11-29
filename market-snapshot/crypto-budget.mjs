// Offline Personal public quote budget. No network or deployment bindings.
// Requires a durable, serializable transaction store dedicated to this provider.
export const INTERVAL_MS=900000;
export const WINDOW_MS=31*86400000;
export const MAX_ATTEMPTS=2976;
export const DAY_MS=86400000;
export const MAX_DAILY_ATTEMPTS=96;
export async function claimQuoteRefresh(store,now,verifiedBudget){
 const monthly=typeof verifiedBudget==='number'?verifiedBudget:verifiedBudget?.rolling31Days;
 const daily=typeof verifiedBudget==='number'?MAX_DAILY_ATTEMPTS:verifiedBudget?.rolling24Hours;
 if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(monthly)||monthly<1||monthly>MAX_ATTEMPTS||!Number.isSafeInteger(daily)||daily<1||daily>MAX_DAILY_ATTEMPTS)return 'disabled';
 return store.transaction(async tx=>{
  const state=await tx.get('crypto-budget-v1');
  if(!state||state.version!==1||typeof state.paused!=='boolean'||!Array.isArray(state.attempts)||state.attempts.length>MAX_ATTEMPTS||state.attempts.some((t,i)=>!Number.isSafeInteger(t)||t<0||t>now||(i>0&&t-state.attempts[i-1]<INTERVAL_MS)))return 'invalid-state';
  if(state.paused)return 'paused';
  const recent=state.attempts.filter(t=>t>now-WINDOW_MS);
  if(recent.length>=monthly)return 'exhausted';
  if(recent.filter(t=>t>now-DAY_MS).length>=daily)return 'daily-exhausted';
  if(state.attempts.length&&now-state.attempts.at(-1)<INTERVAL_MS)return 'too-soon';
  await tx.put('crypto-budget-v1',{version:1,paused:false,attempts:[...recent,now]});
  return 'claimed';
 });
}
export async function pauseQuoteRefresh(store){
 return store.transaction(async tx=>{
  const state=await tx.get('crypto-budget-v1');
  if(!state||state.version!==1)throw new Error('missing budget state');
  await tx.put('crypto-budget-v1',{...state,paused:true});
 });
}
