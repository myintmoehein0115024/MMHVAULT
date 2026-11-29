// Disabled-by-default service core; no route, deployment, network or credentials.
// A trusted scheduler supplies a provider reader and an atomic durable store.
import {MAX_ATTEMPTS,INTERVAL_MS} from './crypto-budget.mjs';
import {refreshQuoteSnapshot,readQuoteSnapshot} from './crypto-snapshot-cache.mjs';
import {normalizePublicQuotes} from './crypto-quote-normalize.mjs';
export function createQuoteCacheService({store,fetchQuotes,allowedSymbols,policy={},clock=Date.now}={}){
 const symbols=new Set(allowedSymbols instanceof Set?allowedSymbols:[]);
 const limit=policy.verifiedBudget;
 const enabled=policy.publicationAllowed===true&&policy.quotaVerified===true&&policy.scheduleEnabled===true&&Number.isSafeInteger(limit)&&limit>0&&limit<=MAX_ATTEMPTS&&symbols.size>0&&symbols.size<=100&&typeof store?.transaction==='function'&&typeof fetchQuotes==='function';
 return Object.freeze({
  async refreshScheduled(){
   if(!enabled)return 'disabled';
   return refreshQuoteSnapshot({store,now:clock(),verifiedBudget:limit,fetchQuotes,clock,normalize:(rows,at)=>normalizePublicQuotes(rows,at,symbols)});
  },
  async readPublic(){
   if(!enabled)return null;
   const now=clock(),s=await readQuoteSnapshot(store,now);
   if(!s||s.quotes.length>symbols.size)return null;
   const seen=new Set(),quotes=[];
   for(const q of s.quotes){
    if(!q||!symbols.has(q.symbol)||!/^[A-Z0-9]{2,20}USDT$/.test(q.symbol)||q.symbol==='USDTUSDT'||seen.has(q.symbol)||q.unit!=='USDT'||!Number.isFinite(q.price)||q.price<=0||!Number.isFinite(q.change24h)||q.change24h< -100||!Number.isSafeInteger(q.at)||q.at<0||q.at>s.asOf||s.fetchedAt-q.at>INTERVAL_MS)return null;
    seen.add(q.symbol);
    quotes.push({symbol:q.symbol,unit:q.unit,price:q.price,change24h:q.change24h,at:q.at,stale:now-q.at>=INTERVAL_MS});
   }
   if(Math.max(...quotes.map(q=>q.at))!==s.asOf)return null;
   return {version:1,asOf:s.asOf,fetchedAt:s.fetchedAt,stale:s.stale,quotes};
  }
 });
}
