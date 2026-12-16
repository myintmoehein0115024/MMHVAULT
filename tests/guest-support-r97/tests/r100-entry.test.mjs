import test from 'node:test';
import assert from 'node:assert/strict';
import {createReviewedEntry} from '../runtime/r100-entry.mjs';
import {RELEASE_REVIEW} from '../runtime/r100-release-review.mjs';
import deployedEntry from '../netlify/functions/guest-support.mjs';
const endpoint='https://support.mmhvault.com/api/guest-support/history';
const req=(url=endpoint,method='POST',extra={})=>new Request(url,{method,headers:{origin:'https://mmhvault.com','sec-fetch-site':'same-site',...extra}});
const clock=()=>Date.parse('2026-12-16T00:00:00Z');
const context={site:{id:'fixture-site'},deploy:{context:'production',published:true}};
const reviewed={approved:true,reviewedIsolation:true,reviewedCredentials:true,reviewedTurnstile:true,reviewedLock:true,nativeTestPassed:true,securityReviewed:true,expectedSiteId:'fixture-site',expectedProjectRef:'abcdefghijklmnopqrst'};
const vars={MMH_GUEST_RUNTIME_ENABLED:'true',MMH_GUEST_PROJECT_REF:'abcdefghijklmnopqrst',MMH_GUEST_PUBLISHABLE_KEY:'sb_publishable_fixture_only_not_real',MMH_GUEST_CAPABILITY:'a'.repeat(64),MMH_GUEST_RATE_KEY:'b'.repeat(64),MMH_GUEST_TURNSTILE_SECRET:'fixture_not_real',MMH_GUEST_CAPABILITY_EXPIRES_AT:'2026-12-16T01:00:00Z'};
test('source closed, no env or native module access',async()=>{
 let calls=0;const handler=createReviewedEntry({review:RELEASE_REVIEW,read:()=>{calls++;throw Error('fixture')},loadSharp:()=>{calls++;throw Error('fixture')}});
 const response=await handler(req(),context);
 assert.equal(response.status,503);assert.equal(calls,0);assert.equal(response.headers.get('access-control-allow-origin'),'https://mmhvault.com');
 assert.deepEqual(await response.json(),{ok:false,error:'guest_support_unavailable'});
 assert.equal((await deployedEntry(req(),context)).status,503);
});
test('strict routing and preflight before secret reads',async()=>{
 let calls=0;const handler=createReviewedEntry({review:reviewed,read:()=>{calls++}});
 assert.equal((await handler(req(endpoint+'?x=1'),context)).status,404);
 assert.equal((await handler(req(endpoint.replace('history','purge')),context)).status,404);
 assert.equal((await handler(req(endpoint,'POST',{origin:'https://bad.invalid'}),context)).status,403);
 assert.equal((await handler(req(endpoint,'GET'),context)).status,405);
 assert.equal((await handler(req(endpoint,'OPTIONS',{'access-control-request-method':'POST','access-control-request-headers':'content-type, accept'}),context)).status,204);
 assert.equal((await handler(req(endpoint,'OPTIONS',{'access-control-request-method':'POST','access-control-request-headers':'authorization'}),context)).status,403);
 assert.equal(calls,0);
});
test('each source review flag independently closes before secrets',async()=>{
 for(const k of ['approved','reviewedIsolation','reviewedCredentials','reviewedTurnstile','reviewedLock','nativeTestPassed','securityReviewed']){
  let calls=0;const handler=createReviewedEntry({review:{...reviewed,[k]:false},read:()=>{calls++}});
  assert.equal((await handler(req(),context)).status,503);assert.equal(calls,0);
 }
});
test('preview rejected; log contains fixed fields only',async()=>{
 let reads=0;const events=[];const handler=createReviewedEntry({review:reviewed,read:k=>{reads++;return vars[k]},writeLog:x=>events.push(JSON.parse(x)),clock});
 assert.equal((await handler(req(),{...context,deploy:{context:'branch-deploy',published:true}})).status,503);assert.equal(reads,0);
 assert.deepEqual(events,[{component:'guest-support',event:'config_unavailable'}]);
});
test('native load failure never discloses exception, no provider fetch',async()=>{
 const events=[];let fetches=0;const handler=createReviewedEntry({review:reviewed,read:k=>vars[k],clock,loadSharp:async()=>{throw Error('fixture-secret-not-for-log')},fetcher:async()=>{fetches++;throw Error('fixture')},writeLog:x=>events.push(JSON.parse(x))});
 const result=await handler(req(),context);assert.equal(result.status,503);assert.equal(fetches,0);
 assert.deepEqual(events,[{component:'guest-support',event:'image_unavailable'}]);
 assert.deepEqual(await result.json(),{ok:false,error:'guest_support_unavailable'});
});
test('expiry checked after asynchronous native loading',async()=>{
 let now=clock(),fetches=0;const events=[];const handler=createReviewedEntry({review:reviewed,read:k=>vars[k],clock:()=>now,loadSharp:async()=>{now+=3600000;return ()=>{}},fetcher:async()=>{fetches++;throw Error('fixture')},writeLog:x=>events.push(JSON.parse(x))});
 assert.equal((await handler(req(),context)).status,503);assert.equal(fetches,0);
 assert.deepEqual(events,[{component:'guest-support',event:'config_unavailable'}]);
});
