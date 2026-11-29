// Disabled-by-default service core; no route, deployment, network or credentials.
// A trusted scheduler supplies a provider reader and an atomic durable store.
import {MAX_ATTEMPTS,MAX_DAILY_ATTEMPTS,INTERVAL_MS} from './crypto-budget.mjs';
import {refreshQuoteSnapshot,readQuoteSnapshot} from './crypto-snapshot-cache.mjs';
import {normalizePublicQuotes} from './crypto-quote-normalize.mjs';
// Credit mode is conservative: allowance is the verified net dedicated budget after other usage;
// maxCreditsPerRefresh bounds ALL charges (including retries) for every attempt in the rolling window,
// including prior attempts. No mid-window reduction of the ceiling unless historical costs are verified.
// The atomic attempt ledger then enforces the derived cap. Never infer a provider's actual credit cost.
export function resolveQuoteAttemptLimit(policy={}){
 const cap=policy.verifiedBudget;
 if(!Number.isSafeInteger(cap)||cap<1||cap>MAX_ATTEMPTS)return 0;
 const hasCredits=['verifiedCreditAllowance','maxCreditsPerRefresh','creditCeilingVerified','verifiedDailyCreditAllowance'].some(key=>Object.prototype.hasOwnProperty.call(policy,key));
 if(policy.quotaUnit===undefined||policy.quotaUnit==='attempts')return hasCredits?0:cap;
 if(policy.quotaUnit!=='credits'||policy.creditCeilingVerified!==true)return 0;
 const allowance=policy.verifiedCreditAllowance,cost=policy.maxCreditsPerRefresh;
 if(!Number.isSafeInteger(allowance)||allowance<1||!Number.isSafeInteger(cost)||cost<1)return 0;
 return Math.min(cap,Math.floor(allowance/cost));
}
// A rolling 24-hour cap is conservative relative to UTC-day quotas. Both net allowances must be verified.
export function resolveQuoteDailyAttemptLimit(policy={}){
 if(policy.quotaUnit===undefined||policy.quotaUnit==='attempts')return MAX_DAILY_ATTEMPTS;
 if(policy.quotaUnit!=='credits'||policy.creditCeilingVerified!==true)return 0;
 const daily=policy.verifiedDailyCreditAllowance,cost=policy.maxCreditsPerRefresh;
 if(!Number.isSafeInteger(daily)||daily<1||!Number.isSafeInteger(cost)||cost<1)return 0;
 return Math.min(MAX_DAILY_ATTEMPTS,Math.floor(daily/cost));
}
export function createQuoteCacheService({store,fetchQuotes,allowedSymbols,policy={},clock=Date.now}={}){
 const symbols=new Set(allowedSymbols instanceof Set?allowedSymbols:[]);
 const limit=resolveQuoteAttemptLimit(policy);
 const dailyLimit=resolveQuoteDailyAttemptLimit(policy);
 const enabled=policy.publicationAllowed===true&&policy.quotaVerified===true&&policy.scheduleEnabled===true&&Number.isSafeInteger(limit)&&limit>0&&limit<=MAX_ATTEMPTS&&dailyLimit>0&&symbols.size>0&&symbols.size<=100&&typeof store?.transaction==='function'&&typeof fetchQuotes==='function';
 return Object.freeze({
  async refreshScheduled(){
   if(!enabled)return 'disabled';
   return refreshQuoteSnapshot({store,now:clock(),verifiedBudget:{rolling31Days:limit,rolling24Hours:dailyLimit},fetchQuotes,clock,normalize:(rows,at)=>normalizePublicQuotes(rows,at,symbols)});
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
