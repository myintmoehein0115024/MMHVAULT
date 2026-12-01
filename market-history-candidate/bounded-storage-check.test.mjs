import {createScheduledHandler,diagnosticMetadata} from './bounded-aggregate-probe-worker.mjs';
let n=0;const check=(v,m)=>{if(!v)throw Error(m);n++};
const at=Date.UTC(2026,10,30,14,6),cron='6 14 30 11 *';
const env={MARKET_BOUNDED_PROBE_ONCE:'true',MARKET_QUOTA_VERIFIED:'true',MARKET_BOUNDED_AT_MS:String(at),MARKET_BOUNDED_CRON:cron,MARKET_AGGREGATE_PROBE_ONCE:'false',MARKET_MANUAL_PROBE_ONCE:'false',MARKET_PUBLICATION_ALLOWED:'false',MARKET_SCHEDULE_ENABLED:'false',MARKET_PROBE_ONCE:'false',MARKET_PROBE_DIAGNOSTIC_ONCE:'false',MARKET_PROBE_REPAIR_ONCE:'false',MARKET_BOUNDED_DRY_RUN:'true',MARKET_BOUNDED_STORAGE_CHECK:'true'};
const e={cron,scheduledTime:at};let calls=0,logs=[],tasks=[];
const ns={idFromName:n=>n,get:()=>({fetch:async(url,opts)=>{calls++;check(url.endsWith('/internal/aggregate-storage-check-v2104')&&opts.method==='POST','private check only');return {ok:true,json:async()=>({status:'storage-check-claimed',secret:'must not appear'})}}})};
const run=createScheduledHandler({clock:()=>at,log:(...a)=>logs.push(a)}),ctx={waitUntil:p=>tasks.push(p)};
await run(e,{...env,MARKET_SNAPSHOT:ns},ctx);await Promise.all(tasks);
check(calls===1&&logs.some(a=>a[1].includes('storage-check-claimed')),'storage check dispatched');
check(!JSON.stringify(logs).includes('secret'),'sanitized');
await run(e,{...env,MARKET_SNAPSHOT:ns,MARKET_BOUNDED_STORAGE_CHECK:'false'},ctx);
check(calls===1,'explicit check required');
for(const [response,status] of [[{ok:false},'internal-rejected'],[{ok:true,json:async()=>{throw Error('synthetic')}},'internal-response-failed']]){
 await run(e,{...env,MARKET_SNAPSHOT:{idFromName:n=>n,get:()=>({fetch:async()=>response})}},ctx);await Promise.all(tasks);
 check(logs.at(-1)[1].includes(status),status);
}
await run(e,{...env,MARKET_SNAPSHOT:{idFromName:n=>n,get:()=>({fetch:async()=>{throw Error('secret')}})}},ctx);await Promise.all(tasks);
check(logs.at(-1)[1]==='internal-call-failed','transport failure');
check(diagnosticMetadata({status:'network-failed',raw:'private'}).status==='network-failed','upstream stage');
console.log('PASS: '+n+' storage routing assertions');