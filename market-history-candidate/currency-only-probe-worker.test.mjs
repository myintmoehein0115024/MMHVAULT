import {probeCurrencyOnly,currencyProbeAdmission} from './currency-only-probe-worker.mjs';
export async function run(){
 let n=0;const eq=(a,b)=>{if(a!==b)throw Error('currency probe '+(n+1));n++};
 const at=1800000000000,now=at+1000,env={MARKET_CURRENCY_ONLY_PROBE:'true',MARKET_QUOTA_VERIFIED:'true',MARKET_CURRENCY_ONLY_AT_MS:String(at),MARKET_CURRENCY_ONLY_CRON:[new Date(at).getUTCMinutes(),new Date(at).getUTCHours(),new Date(at).getUTCDate(),new Date(at).getUTCMonth()+1,'*'].join(' ')};
 for(const k of ['MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE','MARKET_AGGREGATE_PROBE_ONCE','MARKET_MANUAL_PROBE_ONCE','MARKET_BOUNDED_PROBE_ONCE','MARKET_BOUNDED_REDIRECT_REPAIR_ONCE','MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED'])env[k]='false';
 const event={cron:env.MARKET_CURRENCY_ONLY_CRON,scheduledTime:at};
 eq(currencyProbeAdmission(event,env,now),true);eq(currencyProbeAdmission(event,{...env,MARKET_PUBLICATION_ALLOWED:'true'},now),false);eq(currencyProbeAdmission(event,env,at+300000),false);eq(currencyProbeAdmission({...event,scheduledTime:at-1},env,now),false);
 const map=new Map();let calls=0,failSync=false,responseStatus=200;
 const store={transaction:async fn=>fn({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)}),sync:async()=>{if(failSync)throw Error('disk')}};
 const payload={result:1,data:[{series:{kind:'currency',code:'usd',unit:'unit',quote_type:'two_way',quote_currency:'MMK'},quote:{recorded_at:new Date(at-1000).toISOString(),buy:'100',sell:'110'},stale:false}]};
 const request=async(url,init)=>{calls++;eq(url.endsWith('/market-prices/currencies'),true);eq(init.redirect,'manual');let read=false;return {status:responseStatus,ok:responseStatus===200,headers:{get:()=> 'application/json'},body:{getReader:()=>({read:async()=>read?{done:true}:(read=true,{done:false,value:new TextEncoder().encode(JSON.stringify(payload))}),cancel:async()=>{},releaseLock:()=>{}})}}};
 const opt={store,request,apiKey:'fixture',makeSignal:()=>({aborted:false}),authorized:true,now};
 eq((await probeCurrencyOnly({...opt,authorized:false})).status,'disabled');eq(calls,0);
 const result=await probeCurrencyOnly(opt);eq(result.status,'validated');eq(result.currencyCount,1);eq(calls,1);eq(JSON.stringify([...map.values()]).includes('"buy"'),false);
 eq((await probeCurrencyOnly(opt)).status,'already-attempted');eq(calls,1);
 map.clear();failSync=true;eq((await probeCurrencyOnly(opt)).status,'claim-storage-failed');eq(calls,1);
 failSync=false;map.clear();responseStatus=302;eq((await probeCurrencyOnly(opt)).status,'redirect');eq(calls,2);eq((await probeCurrencyOnly(opt)).status,'already-attempted');eq(calls,2);
 map.clear();responseStatus=429;eq((await probeCurrencyOnly(opt)).status,'rate-limit');eq(calls,3);eq((await probeCurrencyOnly(opt)).status,'already-attempted');eq(calls,3);
 return n;
}
console.log('Currency-only bounded probe assertions:',await run());
