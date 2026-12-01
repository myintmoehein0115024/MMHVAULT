import {runStagingIdentityQa} from './staging-identity-qa-runner.mjs';
export async function run(){
 const project='ldivswlhtgmznzwhzsoi',runId='mmh-market-qa-'+ 'a'.repeat(32),id='11111111-1111-4111-8111-111111111111',sid='22222222-2222-4222-8222-222222222222',now=1800000000000;
 let count=0;const eq=(a,b)=>{if(a!==b)throw Error('QA runner assertion '+(count+1));count++};
 const fixture=(fail='')=>{let exists=false,active=false,cleanupCalls=0,createCalls=0;
 const token='fixture.signed.token';
 return {stats:()=>({exists,active,cleanupCalls,createCalls}),adapter:{
 prepare:async()=>fail!=='prepare',
 create:async()=>{createCalls++;exists=true;if(fail==='create')throw Error('ambiguous');return {id}},
 login:async()=>{if(fail==='login')throw Error('login');active=true;return {accessToken:token}},
 getClaims:async t=>({data:{claims:t===token?{iss:'https://'+project+'.supabase.co/auth/v1',aud:'authenticated',role:'authenticated',is_anonymous:false,sub:id,session_id:sid,exp:now/1000+60}:null}}),
 getUser:async()=>({data:{user:{id,is_anonymous:false}}}),
 sessionActive:async()=>active,
 revoke:async()=>{if(fail==='revoke')return false;active=false;return true},
 cleanupExactRun:async()=>{cleanupCalls++;if(fail==='cleanup')throw Error('cleanup');active=false;exists=false},
 verifyAbsent:async()=>!exists&&!active
 }}};
 const go=async f=>runStagingIdentityQa({project,runId,adapter:f.adapter,clock:()=>now});
 let f=fixture(),r=await go(f);eq(r.status,'checks-passed');eq(Object.keys(r.checks).length,10);eq(Object.values(r.checks).every(Boolean),true);eq(r.cleanup.verified,true);eq(f.stats().exists,false);eq(f.stats().active,false);eq(f.stats().cleanupCalls,1);
 for(const fail of ['create','login','revoke']){f=fixture(fail);r=await go(f);eq(r.status,'checks-failed');eq(r.cleanup.verified,true);eq(f.stats().exists,false);eq(f.stats().cleanupCalls,1)}
 f=fixture('cleanup');r=await go(f);eq(r.status,'cleanup-unverified');eq(r.cleanup.verified,false);eq(f.stats().exists,true);
 f=fixture('prepare');r=await go(f);eq(r.status,'not-started');eq(f.stats().createCalls,0);
 f=fixture();r=await runStagingIdentityQa({project:'wrong',runId,adapter:f.adapter});eq(r.status,'not-started');eq(f.stats().createCalls,0);
 r=await runStagingIdentityQa({project,runId:'invalid',adapter:f.adapter});eq(r.status,'not-started');eq(f.stats().createCalls,0);
 return count;
}
console.log('Staging identity QA cleanup orchestration assertions:',await run());
