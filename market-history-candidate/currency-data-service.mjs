// Offline orchestration only. No Worker entrypoint, real request, endpoint, secret or cron.
import {refreshMarketSnapshot,readMarketSnapshot} from './snapshot-cache.mjs';
import {saveCurrencyHistory,readCurrencyHistory} from './currency-history-store.mjs';
// Entitlements must be confirmed server-side before any future runtime integration.
export async function refreshCurrencyData({store,fetchMarket,now=Date.now(),permissions={},classifyFailure=()=>null}){
 if(permissions.latest!==true||permissions.quota!==true)return {status:'disabled',history:'disabled',recorded:0};
 const latest=await refreshMarketSnapshot({store,fetchMarket,classifyFailure,now});
 if(permissions.retention!==true)return {...latest,history:'disabled',recorded:0};
 // A cached valid snapshot can be retried independently of its provider call.
 // On an already-attempted slot no upstream request is repeated.
 if(!['updated','already-attempted','quota-paused','quota-budget-exhausted','upstream-unavailable','invalid-snapshot'].includes(latest.status))return {...latest,history:'not-attempted',recorded:0};
 const snapshot=await readMarketSnapshot({store,now});
 if(!snapshot||snapshot.stale)return {...latest,history:'no-fresh-snapshot',recorded:0};
 try{
  const result=await saveCurrencyHistory({store,snapshot,now,allowRetention:true});
  return {...latest,history:result.status,recorded:result.recorded};
 }catch(_){return {...latest,history:'retry-cache-only',recorded:0}}
}
export async function readCurrencyData({store,code,range,now=Date.now(),permissions={}}){
 if(permissions.latest!==true||permissions.publication!==true)return null;
 const snapshot=await readMarketSnapshot({store,now});
 if(!snapshot)return null;
 const history=permissions.retention===true?await readCurrencyHistory({store,code,range,now,allowRetention:true}):null;
 // Display current direct MMK quote only, preserve provider status.
 const quote=typeof code==='string'&&/^[A-Z]{3}$/.test(code)&&Object.hasOwn(snapshot.quotes,code)?snapshot.quotes[code]:null;
 return {base:'MMK',asOf:snapshot.asOf,quote:quote?{...quote,stale:quote.stale||snapshot.stale}:null,history};
}
