// Currency-only latest display candidate. No deployment, history or account access.
// SetLive support confirmed 2-hour latest currency cache for mmhvault.com, not other feeds.
import {normalizeCurrencySnapshot,SNAPSHOT_INTERVAL_MS} from './currency-snapshot.mjs';
const SLOT=SNAPSHOT_INTERVAL_MS,MAX=372;
export const CURRENCY_ENDPOINT='https://setlive.myanmarnode.com/api/v1/market-prices/currencies';
const ALLOW=new Set('USD EUR GBP SGD THB CNY MYR JPY KRW AED TWD AUD NZD CAD HKD INR MOP VND LAK KHR PHP'.split(' '));
const PERMS=['latest','cache','publication','quota','schedule'];
function validBudget(b,now){return !!b&&Number.isSafeInteger(b.limit)&&b.limit>0&&b.limit<=MAX&&Number.isSafeInteger(b.start)&&Number.isSafeInteger(b.end)&&b.start<=now&&now<b.end&&b.end-b.start<=31*86400000}
function normalizeOnly(payload,now){
 if(!Array.isArray(payload?.data))return null;
 const snapshot=normalizeCurrencySnapshot(payload,now);
 if(!snapshot||Date.parse(snapshot.asOf)>now)return null;
 const quotes=Object.fromEntries(Object.entries(snapshot.quotes).filter(([code,q])=>ALLOW.has(code)&&Date.parse(q.recordedAt)>0&&Date.parse(q.recordedAt)<=now));
 return Object.keys(quotes).length?{...snapshot,source:'SetLive',referenceOnly:true,quotes}:null;
}
export function createCurrencyLatestOnly({store,permissions={},budget,fetchCurrency,authorizeRead,clock=Date.now}={}){
 const grants=Object.freeze(Object.fromEntries(PERMS.map(k=>[k,permissions[k]===true])));
 const allocation=budget&&Object.freeze({...budget});
 const ready=()=>typeof store?.transaction==='function'&&typeof store?.sync==='function';
 return Object.freeze({
 async scheduled(event){
  const now=clock(),time=event?.scheduledTime,slot=Math.floor(now/SLOT);
  if(!ready()||!['latest','cache','quota','schedule'].every(k=>grants[k])||!validBudget(allocation,now)||typeof fetchCurrency!=='function')return 'disabled';
  if(event?.cron!=='0 */2 * * *'||!Number.isSafeInteger(time)||time>now||now-time>=300000||time%SLOT>=60000||Math.floor(time/SLOT)!==slot)return 'ignored';
  // Admit only scheduled slots beginning within the approved budget window.
  // A mid-slot allocation start must not exclude an admitted slot from its own ledger count.
  if(slot*SLOT<allocation.start)return 'outside-budget-slot';
  let claim;
  try{claim=await store.transaction(async tx=>{
   const ledger=await tx.get('currencyLatestLedgerV1');
   if(ledger?.paused===true)return 'paused';
   if(ledger!==undefined&&(!Array.isArray(ledger.slots)||ledger.slots.length>MAX||ledger.slots.some((x,i)=>!Number.isSafeInteger(x)||x<0||x>slot||(i>0&&x<=ledger.slots[i-1]))))return 'invalid-ledger';
   const slots=(ledger?.slots||[]).filter(s=>s>slot-MAX);
   if(slots.includes(slot))return 'already-attempted';
   const current=slots.filter(s=>s*SLOT>=allocation.start);
   if(slots.length>=MAX||current.length>=allocation.limit)return 'budget-exhausted';
   await tx.put('currencyLatestLedgerV1',{slots:[...slots,slot],paused:false});
   return 'claimed';
  });await store.sync()}catch{return 'storage-unavailable'}
  if(claim!=='claimed')return claim;
  let snapshot;
  try{snapshot=normalizeOnly(await fetchCurrency(CURRENCY_ENDPOINT),clock())}catch(e){
   if(['rate-limit','permission','authentication'].includes(e?.code)){try{await store.transaction(async tx=>{const ledger=await tx.get('currencyLatestLedgerV1');if(ledger)await tx.put('currencyLatestLedgerV1',{...ledger,paused:true})});await store.sync()}catch{}return 'paused'}
   return 'upstream-unavailable';
  }
  if(!snapshot)return 'invalid-snapshot';
  try{const saved=await store.transaction(async tx=>{
   const ledger=await tx.get('currencyLatestLedgerV1');
   if(ledger?.slots?.at(-1)!==slot)return 'superseded';
   const prior=await tx.get('currencyLatestSnapshotV1');
   if(prior&&Date.parse(prior.asOf)>Date.parse(snapshot.asOf))return 'older-snapshot';
   await tx.put('currencyLatestSnapshotV1',snapshot);return 'updated';
  });await store.sync();return saved}catch{return 'storage-unavailable'}
 },
 async read(req){
  if(!ready()||!grants.latest||!grants.cache||!grants.publication||typeof authorizeRead!=='function'||req?.method!=='GET'||req.path!=='/v1/currencies'||req.search)return null;
  try{
   // Preserve the existing trusted authorization requirement. No origin-only substitute.
   const auth=await authorizeRead(req);
   if(auth?.authorized!==true||auth.audience!=='personal')return null;
   const s=await store.transaction(tx=>tx.get('currencyLatestSnapshotV1')),now=clock();
   if(s?.source!=='SetLive'||s.referenceOnly!==true||s.base!=='MMK'||!Number.isFinite(Date.parse(s.fetchedAt))||Date.parse(s.fetchedAt)>now)return null;
   const stale=now-Date.parse(s.fetchedAt)>=SLOT;
   return {version:1,source:'SetLive',referenceOnly:true,base:'MMK',asOf:s.asOf,fetchedAt:s.fetchedAt,stale,quotes:Object.fromEntries(Object.entries(s.quotes).map(([code,q])=>[code,{...q,stale:q.stale||stale||now-Date.parse(q.recordedAt)>=SLOT}]))};
  }catch{return null}
 }
 });
}
