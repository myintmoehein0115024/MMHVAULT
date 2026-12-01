import {admission,invokeOnce} from './staging-identity-qa-transport.mjs';
export async function run(){
 let n=0;const eq=(x,y)=>{if(x!==y)throw Error('assertion '+(n+1));n++};
 const at=1800000000000-1800000000000%60000,d=new Date(at),cron=[d.getUTCMinutes(),d.getUTCHours(),d.getUTCDate(),d.getUTCMonth()+1,'*'].join(' ');
 const env={IDENTITY_QA_ENABLED:'true',IDENTITY_QA_AT_MS:String(at),IDENTITY_QA_CONFIGURED_AT_MS:String(at-1500000),IDENTITY_QA_CRON:cron,IDENTITY_QA_RUN_ID:'mmh-market-qa-'+'a'.repeat(32),IDENTITY_QA_CAPABILITY:'b'.repeat(64),IDENTITY_QA_STAGING_ANON:'eyJfixture.fixture.signature'};
 for(const k of ['MARKET_PROBE_ONCE','MARKET_PROBE_DIAGNOSTIC_ONCE','MARKET_PROBE_REPAIR_ONCE','MARKET_AGGREGATE_PROBE_ONCE','MARKET_MANUAL_PROBE_ONCE','MARKET_BOUNDED_PROBE_ONCE','MARKET_BOUNDED_REDIRECT_REPAIR_ONCE','MARKET_CURRENCY_ONLY_PROBE','MARKET_CURRENCY_LATEST_ONLY','MARKET_PUBLICATION_ALLOWED','MARKET_SCHEDULE_ENABLED','QA_ENABLED'])env[k]='false';
 eq(admission({},at),null);eq(admission(env,at).at,at);eq(admission(env,at-1),null);eq(admission(env,at+300000),null);
 eq(admission({...env,MARKET_CURRENCY_API_KEY:'fixture'},at),null);eq(admission({...env,MARKET_PUBLICATION_ALLOWED:'true'},at),null);
 eq(admission({...env,IDENTITY_QA_CONFIGURED_AT_MS:String(at-60000)},at),null);eq(admission({...env,IDENTITY_QA_CRON:'* * * * *'},at),null);
 eq(admission({...env,IDENTITY_QA_CAPABILITY:'bad'},at),null);
 let calls=0,cancels=0,fail=false,status=200,time=at;
 const m=new Map(),store={transaction:async fn=>fn({get:async k=>m.get(k),put:async(k,v)=>m.set(k,v)}),sync:async()=>{if(fail)throw Error('storage')}};
 const request=async(url,init)=>{calls++;eq(url,'https://ldivswlhtgmznzwhzsoi.supabase.co/functions/v1/mmh-personal-market-qa-v2104');eq(init.method,'POST');eq(init.redirect,'manual');eq(init.headers['X-Market-QA-Capability'],env.IDENTITY_QA_CAPABILITY);return {status,body:{cancel:async()=>{cancels++}}}};
 const args={env,store,request,signal:()=>({}),clock:()=>time};
 eq(await invokeOnce(args),'http-200-readback-required');eq(calls,1);eq(cancels,1);eq(await invokeOnce(args),'already-attempted');eq(calls,1);
 m.clear();fail=true;eq(await invokeOnce(args),'claim-failed');eq(calls,1);fail=false;
 m.clear();status=302;eq(await invokeOnce(args),'redirect-denied');eq(calls,2);eq(await invokeOnce(args),'already-attempted');
 m.clear();status=403;eq(await invokeOnce(args),'gateway-denied');eq(calls,3);
 m.clear();time=at+300000;eq(await invokeOnce(args),'closed');eq(calls,3);eq(m.size,0);
 return n;
}
console.log('Staging identity transport assertions:',await run());
