import {shouldDispatch,diagnoseScheduledEvent,createScheduledHandler} from './bounded-aggregate-probe-worker.mjs';
let n=0;const check=(v,m)=>{if(!v)throw Error(m);n++};
const at=Date.UTC(2026,10,30,14,6),cron='6 14 30 11 *';
const env={MARKET_BOUNDED_PROBE_ONCE:'true',MARKET_QUOTA_VERIFIED:'true',MARKET_BOUNDED_AT_MS:String(at),MARKET_BOUNDED_CRON:cron,MARKET_AGGREGATE_PROBE_ONCE:'false',MARKET_MANUAL_PROBE_ONCE:'false',MARKET_PUBLICATION_ALLOWED:'false',MARKET_SCHEDULE_ENABLED:'false',MARKET_PROBE_ONCE:'false',MARKET_PROBE_DIAGNOSTIC_ONCE:'false',MARKET_PROBE_REPAIR_ONCE:'false',MARKET_BOUNDED_DRY_RUN:'true',MARKET_SNAPSHOT:{}};
const e={cron,scheduledTime:at};
for(const offset of [0,1,1000,56979,59999]){const event={...e,scheduledTime:at+offset};check(shouldDispatch(event,env,at+offset),'same minute accepted');check(diagnoseScheduledEvent(event,env,at+offset)==='dry-run-ready','same minute dry only')}
for(const value of [at-1,at+60000,at+300000,undefined,null,String(at),NaN,at+0.5]){check(!shouldDispatch({...e,scheduledTime:value},env,at+60000),'reject other minute or invalid');}
check(!shouldDispatch({...e,scheduledTime:at+1},env,at),'future event denied');
check(!shouldDispatch(e,env,at-1),'early handler denied');
check(!shouldDispatch(e,env,at+300000),'expired handler denied');
check(shouldDispatch({...e,scheduledTime:at+59999},env,at+299999),'late delivery within existing window');
check(!shouldDispatch({...e,cron:'* * * * *'},env,at+1000),'wrong cron denied');
let calls=0,logs=[];const run=createScheduledHandler({clock:()=>at+56979,log:(...a)=>logs.push(a)});
await run({...e,scheduledTime:at+56979},env,{waitUntil(){calls++}});
check(calls===0&&logs[0][1]==='dry-run-ready','zero upstream');
check(diagnoseScheduledEvent({...e,scheduledTime:at+56979},{...env,MARKET_BOUNDED_DRY_RUN:'false'},at+56979)==='ready','explicit live only');
console.log('PASS: '+n+' scheduled minute assertions');