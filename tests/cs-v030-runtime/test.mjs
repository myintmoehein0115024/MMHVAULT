import assert from 'node:assert/strict';
import {createHandler,fixedProbe} from './handler.mjs';
let now=1000,calls=0,probes=0,available=true,mode='ok',deadline=10000;
const cfg={enabled:true,deadline,publishableKey:'sb_publishable_fixture',now:()=>now,probe:()=>{probes++;return {matched:true,elapsedMs:10}},fetcher:async(url,init)=>{calls++;assert.equal(url,'https://ldivswlhtgmznzwhzsoi.supabase.co/rest/v1/rpc/mmh_cs_v030_consume');assert.equal(init.headers.authorization,'Bearer fixture.test.token');assert.equal(init.headers.apikey,'sb_publishable_fixture');assert.equal(init.redirect,'error');assert.equal(init.body,'{}');if(mode==='error')throw Error('private');if(mode==='expire')now=deadline;if(mode==='wrong')return Response.json({ok:true});const pass=available;available=false;return Response.json(pass)}};
const request=(body='{"operation":"scrypt_fixture"}',extra={})=>new Request('https://fixture.invalid/benchmark',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer fixture.test.token'},body,...extra});
const h=createHandler(cfg);let n=0;async function check(name,actual,expected){assert.equal((await actual).status,expected,name);n++}
await check('default closed',createHandler()(request()),503);await check('no publishable key',createHandler({...cfg,publishableKey:'secret'})(request()),503);await check('invalid long window',createHandler({...cfg,deadline:400000})(request()),503);
await check('no token',h(request(undefined,{headers:{'content-type':'application/json'}})),403);await check('custom input',h(request('{"operation":"scrypt_fixture","password":"x"}')),400);await check('too long',h(request('x'.repeat(9000))),400);assert.equal(calls,0);
await check('first call',h(request()),200);await check('second call',h(request()),403);assert.equal(probes,1);
mode='wrong';await check('nonboolean RPC',h(request()),403);mode='error';const err=await h(request());assert.equal(err.status,503);assert(!JSON.stringify(await err.json()).includes('private'));n++;
mode='expire';available=true;await check('expiry during RPC',h(request()),503);assert.equal(probes,1);now=1000;mode='ok';available=true;
const pair=await Promise.all([h(request()),h(request())]);assert.deepEqual(pair.map(r=>r.status).sort(),[200,403]);n++;
const actual=fixedProbe();assert(actual.matched);n++;
console.log(JSON.stringify({passed:n,total:13,actualProbeMs:actual.elapsedMs,node:process.version,networkCalls:0}));assert.equal(n,13);
