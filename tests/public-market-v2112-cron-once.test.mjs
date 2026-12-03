import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Miniflare} from 'miniflare';
import {expectedCron,allowed,gateReason} from './public-market-v2112-cron-once.mjs';
const dir=await mkdtemp(join(tmpdir(),'mmh-cron-once-'));
const at=Math.floor(Date.now()/60000)*60000,cron=expectedCron(at);
const setup=(flag='1',time=at,pub='0',refresh='0',until=time+300000)=>new Miniflare({modules:true,modulesRoot:resolve('.'),scriptPath:resolve('tests/public-market-v2112-cron-once-fixture.mjs'),compatibilityDate:'2026-05-01',host:'127.0.0.1',durableObjects:{PUBLIC_MARKET:{className:'PublicMarketSnapshot',useSQLite:true}},durableObjectsPersist:dir,bindings:{MARKET_CRON_TEST_ENABLED:flag,MARKET_TEST_AT_MS:String(time),MARKET_TEST_UNTIL_MS:String(until),MARKET_PUBLIC_ENABLED:pub,MARKET_REFRESH_ENABLED:refresh}});
let mf=setup('0');
const obj=async()=>{const ns=await mf.getDurableObjectNamespace('PUBLIC_MARKET');return ns.get(ns.idFromName('public-market-cloud-test-v1'))};
const count=async()=>Number(await (await (await obj()).fetch('https://internal.market.invalid/fixture-count')).json());
const receipt=async()=>await (await (await obj()).fetch('https://internal.market.invalid/fixture-receipt')).json();
const schedule=async(time=at,expr=cron)=>(await mf.getWorker()).scheduled({scheduledTime:time,cron:expr});
try{
 const env={MARKET_CRON_TEST_ENABLED:'1',MARKET_PUBLIC_ENABLED:'0',MARKET_REFRESH_ENABLED:'0',MARKET_TEST_AT_MS:String(at),MARKET_TEST_UNTIL_MS:String(at+300000)},event={scheduledTime:at,cron};
 assert.equal(allowed(env,event,at-1),false);assert.equal(allowed(env,event,at),true);assert.equal(allowed(env,event,at+299999),true);assert.equal(allowed(env,event,at+300000),false);assert.equal(allowed({...env,MARKET_TEST_UNTIL_MS:String(at+600000)},event,at),false);
 const diagnoses=[
  [{...env,MARKET_CRON_TEST_ENABLED:'0'},event,at,'disabled'],
  [{...env,MARKET_PUBLIC_ENABLED:'1'},event,at,'unsafe-flags'],
  [{...env,MARKET_REFRESH_ENABLED:'1'},event,at,'unsafe-flags'],
  [{...env,MARKET_TEST_AT_MS:'invalid'},event,at,'invalid-window'],
  [{...env,MARKET_TEST_UNTIL_MS:String(at+600000)},event,at,'invalid-window'],
  [env,event,at-1,'outside-window'],[env,event,at+300000,'outside-window'],
  [env,{...event,scheduledTime:at-60000},at,'scheduled-time-mismatch'],
  [env,{...event,cron:'* * * * *'},at,'cron-mismatch'],
  [env,event,at,'accepted'],[env,event,at+299999,'accepted']
 ];
 for(const [e,ev,t,reason] of diagnoses){assert.equal(gateReason(e,ev,t),reason);assert.equal(allowed(e,ev,t),reason==='accepted')}
 console.log('PASS: fixed-label scheduled gate diagnostics, unchanged fail-closed rules');
 await schedule();assert.equal(await count(),0);
 await mf.dispose();mf=setup('1',at-600000);await schedule(at-600000,expectedCron(at-600000));assert.equal(await count(),0);
 await mf.dispose();mf=setup('1',at,'1');await schedule();assert.equal(await count(),0);
 await mf.dispose();mf=setup();
 await schedule(at-60000,cron);await schedule(at,'* * * * *');assert.equal(await count(),0);
 for(const method of ['GET','POST'])for(const path of ['/','/__mmh_market_test_once','/v1/public-market-reference','/cron-once'])assert.equal((await mf.dispatchFetch('https://mmh-test.invalid'+path,{method})).status,404);
 assert.equal(await receipt(),null);
 await Promise.all(Array.from({length:16},()=>schedule()));
 assert.equal(await count(),2);const result=await receipt();assert.equal(result.state,'complete');assert.equal(result.snapshot.fx.quotes.THB,3);assert.equal(result.snapshot.gold.price,2000);assert.equal(Object.hasOwn(result.snapshot.fx.quotes,'MMK'),false);
 await mf.dispose();mf=setup();await schedule();assert.equal(await count(),2);assert.equal((await receipt()).state,'complete');
 console.log('PASS: scheduled-only exact-minute gate, 5-minute expiry, public HTTP denied, 16 concurrent events, durable receipt and restart replay guard; fixture network only');
 const probeDir=await mkdtemp(join(tmpdir(),'mmh-trigger-probe-'));
 const probeAt=Math.floor(Date.now()/60000)*60000,probeCron=expectedCron(probeAt);
 const probeSetup=(flag='1',realFlag='0')=>new Miniflare({modules:true,modulesRoot:resolve('.'),scriptPath:resolve('tests/public-market-v2112-trigger-probe-fixture.mjs'),compatibilityDate:'2026-05-01',host:'127.0.0.1',durableObjects:{PUBLIC_MARKET:{className:'PublicMarketSnapshot',useSQLite:true}},durableObjectsPersist:probeDir,bindings:{MARKET_TRIGGER_PROBE_ENABLED:flag,MARKET_CRON_TEST_ENABLED:realFlag,MARKET_TEST_AT_MS:String(probeAt),MARKET_TEST_UNTIL_MS:String(probeAt+300000),MARKET_PUBLIC_ENABLED:'0',MARKET_REFRESH_ENABLED:'0'}});
 let probe=probeSetup('0');
 const probeReceipt=async()=>{const ns=await probe.getDurableObjectNamespace('PUBLIC_MARKET');return (await ns.get(ns.idFromName('public-market-trigger-probe-v1')).fetch('https://internal.market.invalid/fixture-trigger-receipt')).json()};
 const trigger=async(time=probeAt,cron=probeCron)=>(await probe.getWorker()).scheduled({scheduledTime:time,cron});
 try{
  await trigger();assert.equal(await probeReceipt(),null);
  await probe.dispose();probe=probeSetup('1','1');await trigger();assert.equal(await probeReceipt(),null);
  await probe.dispose();probe=probeSetup();
  await trigger(probeAt-60000);await trigger(probeAt,'* * * * *');assert.equal(await probeReceipt(),null);
  for(const method of ['GET','POST'])for(const path of ['/','/trigger-probe','/fixture-trigger-receipt','/v1/public-market-reference'])assert.equal((await probe.dispatchFetch('https://mmh-test.invalid'+path,{method})).status,404);
  await Promise.all(Array.from({length:16},()=>trigger()));
  assert.deepEqual(await probeReceipt(),{state:'complete',providerRequests:0});
  await probe.dispose();probe=probeSetup();await trigger();
  assert.deepEqual(await probeReceipt(),{state:'complete',providerRequests:0});
  console.log('PASS: provider-free trigger probe, disabled/unsafe/wrong-event gate, public HTTP denial, 16 concurrent triggers and persistent one-shot receipt');
 }finally{await probe.dispose();await rm(probeDir,{recursive:true,force:true})}

}finally{await mf.dispose();await rm(dir,{recursive:true,force:true})}
