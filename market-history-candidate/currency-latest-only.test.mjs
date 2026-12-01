import {createCurrencyLatestOnly,CURRENCY_ENDPOINT} from './currency-latest-only.mjs';
export async function run(){
 let n=0;const eq=(a,b)=>{if(a!==b)throw Error('currency latest assertion '+(n+1));n++};
 const now=1800000000000-(1800000000000%7200000),slot=7200000;
 let time=now,calls=0,auth=true,fail=false,paused=false;
 const data=new Map(),store={transaction:async fn=>fn({get:async k=>data.get(k),put:async(k,v)=>data.set(k,v)}),sync:async()=>{if(fail)throw Error('disk')}};
 const row=(code,kind='currency')=>({series:{kind,code,unit:'unit',quote_type:'two_way',quote_currency:'MMK'},quote:{buy:'100',sell:'110',recorded_at:new Date(time-1000).toISOString(),buy_change:'0'},stale:false});
 const opts={store,permissions:{latest:true,cache:true,publication:true,quota:true,schedule:true},budget:{limit:2,start:now,end:now+slot*4},clock:()=>time,authorizeRead:async()=>({authorized:auth,audience:'personal'}),fetchCurrency:async endpoint=>{calls++;eq(endpoint,CURRENCY_ENDPOINT);if(paused)throw {code:'rate-limit'};return {result:1,data:[row('usd'),row('thb'),row('xxx'),row('xau','world_gold')]}}};
 const service=createCurrencyLatestOnly(opts),event=()=>({cron:'0 */2 * * *',scheduledTime:time}),req={method:'GET',path:'/v1/currencies',search:''};
 eq(await createCurrencyLatestOnly({...opts,permissions:{}}).scheduled(event()),'disabled');
 eq(await service.read(req),null);
 eq(await service.scheduled({...event(),cron:'* * * * *'}),'ignored');
 eq(await service.scheduled(event()),'updated');eq(calls,1);
 const value=await service.read(req);eq(value.referenceOnly,true);eq(Object.keys(value.quotes).sort().join(','),'THB,USD');eq(value.quotes.USD.buyChange,0);
 eq(await service.scheduled(event()),'already-attempted');eq(calls,1);
 auth=false;eq(await service.read(req),null);auth=true;
 eq(await service.read({...req,method:'POST'}),null);
 time+=slot;eq((await service.read(req)).stale,true);
 eq(await service.scheduled(event()),'updated');eq(calls,2);
 time+=slot;eq(await service.scheduled(event()),'budget-exhausted');eq(calls,2);
 data.clear();fail=true;eq(await service.scheduled(event()),'storage-unavailable');eq(calls,2);
 fail=false;data.clear();paused=true;eq(await service.scheduled(event()),'paused');eq(calls,3);
 time+=slot;eq(await service.scheduled(event()),'paused');eq(calls,3);

// Mid-slot approvals must not admit a request before the first eligible scheduled slot.
 data.clear();time=now+1000;paused=false;
 const boundary=createCurrencyLatestOnly({...opts,budget:{limit:1,start:now+500,end:now+slot*3}});
 const priorCalls=calls;
 eq(await boundary.scheduled({...event(),scheduledTime:now}),'outside-budget-slot');
 eq(calls,priorCalls);eq(data.size,0);
 time=now+slot;eq(await boundary.scheduled(event()),'updated');eq(calls,priorCalls+1);
 time=now+slot*2;eq(await boundary.scheduled(event()),'budget-exhausted');eq(calls,priorCalls+1);
 time=now+slot*3;eq(await boundary.scheduled(event()),'disabled');eq(calls,priorCalls+1);
 return n;
}
console.log('Currency latest-only runtime assertions:',await run());
