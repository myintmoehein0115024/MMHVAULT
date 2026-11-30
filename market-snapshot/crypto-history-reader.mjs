// Offline history reader; storage-only dependency, no upstream, deployment, or credentials.
import {projectQuoteHistory} from './crypto-history-projection.mjs';
const HISTORY_SPANS=Object.freeze({'24H':86400000,'7D':604800000,'30D':2592000000});
export function createQuoteHistoryReader({readSnapshots,allowedSymbols,policy={},clock=Date.now}={}){
 const symbols=new Set(allowedSymbols instanceof Set?allowedSymbols:[]);
 const source=policy.source,maxAge=policy.maxRetentionMs;
 const gate=policy.retentionAllowed===true&&policy.publicationAllowed===true&&typeof source==='string'&&source.trim().length>0&&source.length<=100&&Number.isSafeInteger(maxAge)&&maxAge>0&&maxAge<=HISTORY_SPANS['30D']&&symbols.size>0&&symbols.size<=100&&typeof readSnapshots==='function';
 const projectionPolicy=Object.freeze({source,retentionAllowed:gate,publicationAllowed:gate});
 return Object.freeze({
  async readHistory({symbol,range}={}){
   if(!gate||!symbols.has(symbol)||typeof symbol!=='string'||!/^[A-Z0-9]{2,20}USDT$/.test(symbol)||symbol==='USDTUSDT'||!Object.hasOwn(HISTORY_SPANS,range)||HISTORY_SPANS[range]>maxAge)return null;
   try{
    const now=clock(),span=HISTORY_SPANS[range];
    if(!Number.isSafeInteger(now)||now<span)return null;
    // Trusted storage adapter must enforce retention at write/delete time independently.
    const snapshots=await readSnapshots(Object.freeze({source,symbol,start:now-span,end:now,limit:2976}));
    if(!Array.isArray(snapshots)||snapshots.length>2976)return null;
    return projectQuoteHistory({snapshots,symbol,source,range,now,policy:projectionPolicy});
   }catch{return null}
  }
 });
}
