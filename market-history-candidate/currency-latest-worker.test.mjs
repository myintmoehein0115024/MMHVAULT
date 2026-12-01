import {currencyWorkerPermissions,authorizeCurrencyRead,currencyService} from './currency-latest-worker.mjs';
export async function run(){
 let n=0;const eq=(a,b)=>{if(a!==b)throw Error('currency worker assertion '+(n+1));n++};
 const at=1800000000000-(1800000000000%7200000),now=at+1000;
 const env={MARKET_CURRENCY_LATEST_ONLY:'true',MARKET_LATEST_ALLOWED:'true',MARKET_CACHE_ALLOWED:'true',MARKET_QUOTA_VERIFIED:'true',MARKET_PUBLICATION_ALLOWED:'true',MARKET_SCHEDULE_ENABLED:'true',MARKET_LATEST_BUDGET:JSON.stringify({start:at,end:at+7200000*2,limit:1}),MARKET_CURRENCY_API_KEY:'fixture'};
 for(const k of ['MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE','MARKET_AGGREGATE_PROBE_ONCE','MARKET_MANUAL_PROBE_ONCE','MARKET_BOUNDED_PROBE_ONCE','MARKET_BOUNDED_REDIRECT_REPAIR_ONCE','MARKET_CURRENCY_ONLY_PROBE'])env[k]='false';
 eq(currencyWorkerPermissions({}).latest,false);eq(currencyWorkerPermissions({...env,MARKET_CURRENCY_ONLY_PROBE:'true'}).schedule,false);eq(currencyWorkerPermissions(env).schedule,true);
 const req={headers:{get:k=>k==='Authorization'?'Bearer fixture.signed.token':null}},verify=(audience,authorized=true)=>({fetch:async(url,init)=>{eq(url,'https://internal.invalid/verify-personal-market');eq(init.headers.Authorization,'Bearer fixture.signed.token');return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({authorized,audience})}}});
 eq((await authorizeCurrencyRead(req,{})).authorized,false);eq((await authorizeCurrencyRead(req,{PERSONAL_MARKET_AUTH:verify('business')})).authorized,false);eq((await authorizeCurrencyRead(req,{PERSONAL_MARKET_AUTH:verify('personal',false)})).authorized,false);eq((await authorizeCurrencyRead(req,{PERSONAL_MARKET_AUTH:verify('personal')})).authorized,true);
 const map=new Map(),store={transaction:async fn=>fn({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)}),sync:async()=>{}};
 let calls=0;const data={result:1,data:[{series:{kind:'currency',code:'usd',unit:'unit',quote_type:'two_way',quote_currency:'MMK'},quote:{recorded_at:new Date(at).toISOString(),buy:'100',sell:'110'},stale:false}]};
 const request=async(url,init)=>{calls++;eq(url,'https://setlive.myanmarnode.com/api/v1/market-prices/currencies');eq(init.redirect,'manual');let sent=false;return {ok:true,status:200,headers:{get:()=> 'application/json'},body:{getReader:()=>({read:async()=>sent?{done:true}:(sent=true,{done:false,value:new TextEncoder().encode(JSON.stringify(data))}),cancel:async()=>{},releaseLock:()=>{}})}}};
 const service=currencyService({store,env,request,makeSignal:()=>({aborted:false}),authorizeRead:async()=>({authorized:true,audience:'personal'}),clock:()=>now}),read={method:'GET',path:'/v1/currencies',search:''},e={cron:'0 */2 * * *',scheduledTime:at};
 eq(await service.read(read),null);eq(await service.scheduled(e),'updated');eq(calls,1);
 for(let i=0;i<20;i++){const v=await service.read(read);eq(v.quotes.USD.buy,100)}
 eq(calls,1);eq(await service.scheduled(e),'already-attempted');eq(calls,1);eq(await service.read({...read,path:'/v1/market-reference'}),null);
 eq([...map.keys()].sort().join(','),'currencyLatestLedgerV1,currencyLatestSnapshotV1');
 return n;
}
console.log('Currency-only Worker integration assertions:',await run());
