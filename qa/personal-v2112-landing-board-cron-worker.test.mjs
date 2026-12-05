import assert from 'node:assert/strict';
import {createCronHandler,cronFor,prepareCronWindow} from './personal-v2112-landing-board-cron-worker.mjs';
const at=Date.UTC(2026,11,5,8,30),event={scheduledTime:at,cron:cronFor(at)},token='a'.repeat(64);
const env={MARKET_QA_CRON_ENABLED:'1',MARKET_QA_ENABLED:'1',MARKET_QA_START_MS:String(at),MARKET_QA_UNTIL_MS:String(at+300000),MARKET_QA_INTERNAL_TOKEN:token,MARKET_QA_TOKEN_SHA256:'b'.repeat(64),MARKET_PUBLIC_ENABLED:'0',MARKET_REFRESH_ENABLED:'0',MARKET_CRON_TEST_ENABLED:'0',MARKET_TRIGGER_PROBE_ENABLED:'0'};
const result={tag:'board-qa-20261205-a',syntheticOnly:true,pass:true,stage:'complete',mockProviderCalls:2,consumerReads:2,concurrentRefreshes:8,realProviderCalls:0,cacheCleanup:true,oneShotMarkerRetained:true};
let passed=0,calls=0,now=at+1000,body=result,status=200,throws=false;
const logs=[];
const handler=createCronHandler({clock:()=>now,emit:v=>logs.push(v),invoke:async(req,e)=>{calls++;assert.equal(req.method,'POST');assert.equal(req.url,'https://internal.market.invalid/__mmh-landing-board-qa');assert.equal(req.headers.get('X-MMH-QA-Token'),token);assert.equal(e,env);if(throws)throw Error('private diagnostic');return Response.json({...body,privateDiagnostic:'private diagnostic'},{status})}});
const check=(v,label)=>{assert.ok(v,label);passed++};
check(event.cron==='30 8 5 12 *','exact UTC date');
check(prepareCronWindow({now:at-1200000,at}).enabled===false,'preparation closed');
assert.throws(()=>prepareCronWindow({now:at-900000,at}));passed++;
assert.throws(()=>prepareCronWindow({now:at-3600001,at}));passed++;
assert.throws(()=>cronFor(at+1));passed++;
for(const [e,v,t] of [[event,{...env,MARKET_QA_CRON_ENABLED:'0'},at],[event,{...env,MARKET_QA_ENABLED:'0'},at],[event,{...env,MARKET_PUBLIC_ENABLED:'1'},at],[event,{...env,MARKET_REFRESH_ENABLED:'1'},at],[event,{...env,MARKET_CRON_TEST_ENABLED:'1'},at],[event,{...env,MARKET_TRIGGER_PROBE_ENABLED:'1'},at],[{...event,scheduledTime:at+60000},env,at],[{...event,cron:'* * * * *'},env,at],[event,env,at-1],[event,env,at+300000],[event,{...env,MARKET_QA_UNTIL_MS:String(at+300001)},at],[event,{...env,MARKET_QA_INTERNAL_TOKEN:'bad'},at],[event,{...env,MARKET_QA_TOKEN_SHA256:'bad'},at]]){
 now=t;check((await handler.scheduled(e,v)).invoked===false,'closed gate');
}
for(const [e,v,t,reason] of [
 [event,{...env,MARKET_QA_CRON_ENABLED:'0'},at,'qa-disabled'],
 [event,{...env,MARKET_PUBLIC_ENABLED:'1'},at,'isolation-flags'],
 [event,env,NaN,'invalid-clock'],
 [event,{...env,MARKET_QA_UNTIL_MS:String(at+300001)},at,'invalid-window'],
 [event,env,at+300000,'outside-window'],
 [{...event,scheduledTime:at/1000},env,at,'scheduled-time-mismatch'],
 [{...event,scheduledTime:at-1},env,at,'scheduled-time-mismatch'],
 [{...event,scheduledTime:at+60000},env,at+60000,'scheduled-time-mismatch'],
 [{...event,scheduledTime:at+1},env,at,'scheduled-time-future'],
 [{...event,scheduledTime:at+0.5},env,at+1000,'scheduled-time-mismatch'],
 [{...event,scheduledTime:String(at)},env,at,'scheduled-time-mismatch'],
 [{...event,scheduledTime:NaN},env,at,'scheduled-time-mismatch'],
 [{...event,scheduledTime:Infinity},env,at,'scheduled-time-mismatch'],
 [{...event,scheduledTime:at+86400000},env,at,'scheduled-time-mismatch'],
 [{...event,scheduledTime:Date.UTC(2027,11,5,8,30)},env,at,'scheduled-time-mismatch'],
 [{...event,scheduledTime:at+6351,cron:'* * * * *'},env,at+6351,'cron-expression-mismatch'],
 [{...event,scheduledTime:at+6351},env,at+300000,'outside-window'],
 [{...event,cron:'* * * * *'},env,at,'cron-expression-mismatch'],
 [event,{...env,MARKET_QA_INTERNAL_TOKEN:'private-invalid-token'},at,'internal-token-format'],
 [event,{...env,MARKET_QA_TOKEN_SHA256:'private-invalid-digest'},at,'token-digest-format']
]){
 now=t;const outcome=await handler.scheduled(e,v);
 check(outcome.stage==='cron-gate-closed'&&outcome.reason===reason&&outcome.invoked===false,'sanitized gate reason '+reason);
}
check(!JSON.stringify(logs).includes('private-invalid-token')&&!JSON.stringify(logs).includes('private-invalid-digest'),'diagnostic values not logged');
check(calls===0,'no internal calls when invalid');
check((await handler.fetch(new Request('https://qa.invalid/__mmh-landing-board-qa',{method:'POST',headers:{'X-MMH-QA-Token':token}}),env)).status===404,'HTTP always closed');
now=at+1000;
check((await handler.scheduled(event,env)).pass===true&&calls===1,'valid exact-time call');
for(const [offset,delivery] of [[6351,6351],[59999,59999],[0,299999],[59999,299999]]){
 now=at+delivery;const before=calls;
 const outcome=await handler.scheduled({...event,scheduledTime:at+offset},env);
 check(outcome.pass===true&&calls===before+1,'authorized minute and admission window');
}
body={tag:result.tag,syntheticOnly:true,pass:false,stage:'already-consumed'};status=409;
check((await handler.scheduled(event,env)).stage==='already-consumed','replay rejected by object');
status=200;body={...result,realProviderCalls:1};await assert.rejects(handler.scheduled(event,env),/Isolated Cron QA failed/);passed++;
body={...result,tag:'wrong'};await assert.rejects(handler.scheduled(event,env),/Isolated Cron QA failed/);passed++;
throws=true;await assert.rejects(handler.scheduled(event,env),/Isolated Cron QA failed/);passed++;
check(!JSON.stringify(logs).includes(token)&&!JSON.stringify(logs).includes('private diagnostic'),'no secret or raw error logging');
console.log(JSON.stringify({passed,remoteCalls:0,activeSchedule:false,scope:'Node scheduled handler with mocked internal binding'}));
