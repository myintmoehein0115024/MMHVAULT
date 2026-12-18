import test from 'node:test';
import assert from 'node:assert/strict';
import {makePrivateFileHandler} from './proxy-core.mjs';
const jwt='Bearer abc.def.ghi';
const request=(body,token=jwt,origin='https://mmhvault.com')=>new Request('https://test.example/edge',{method:'POST',headers:{Authorization:token,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
const fixture={bucket:'receipts',path:'fake-owner/qa.pdf'};
const fixtureEnv=(decisions,opts={})=>{
 const calls=[];const handler=makePrivateFileHandler({baseUrl:'https://test.example/',publishableKey:'test-public',serviceRoleKey:'test-server-only',nonce:()=> 'fixture-nonce',fetchImpl:async(url,init)=>{
  calls.push({url:String(url),init});
  if(String(url).includes('/rpc/'))return new Response(JSON.stringify(decisions.shift()??false),{status:200});
  return new Response(new Uint8Array([1,2,3]),{status:200,headers:opts.headers??{}});
 }});return {handler,calls};
};
test('denied before privileged download',async()=>{const {handler,calls}=fixtureEnv([false]);const r=await handler(request(fixture));assert.equal(r.status,403);assert.equal(calls.length,1);assert.equal(calls[0].init.headers.Authorization,jwt);});
test('authorized before and after, no-store and no secret/URL in output',async()=>{const {handler,calls}=fixtureEnv([true,true]);const r=await handler(request(fixture));assert.equal(r.status,200);assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[1,2,3]);assert.equal(calls.length,3);assert.match(r.headers.get('cache-control'),/no-store/);assert.equal(r.headers.get('content-type'),'application/pdf');assert.equal(calls[1].init.headers.Authorization,'Bearer test-server-only');assert.match(calls[1].url,/r102nonce=fixture-nonce/);assert.equal(calls[2].init.headers.Authorization,jwt);assert.equal(r.headers.get('location'),null);});
test('revoked during fetch denies all output bytes',async()=>{const {handler,calls}=fixtureEnv([true,false]);const r=await handler(request(fixture));assert.equal(r.status,403);assert.equal((await r.arrayBuffer()).byteLength,0);assert.equal(calls.length,3);});
test('invalid path/other bucket/HTML rejected without network',async()=>{const {handler,calls}=fixtureEnv([true,true]);for(const payload of [{...fixture,path:'a/../b.pdf'},{...fixture,path:'a\\b.pdf'},{...fixture,path:'a/file.html'},{...fixture,bucket:'unknown'},{...fixture,path:'a//b.pdf'}])assert.equal((await handler(request(payload))).status,400);assert.equal(calls.length,0);});
test('unexpected origin or missing JWT denied without network',async()=>{const {handler,calls}=fixtureEnv([true]);assert.equal((await handler(request(fixture,jwt,'https://evil.example'))).status,403);assert.equal((await handler(request(fixture,''))).status,401);assert.equal(calls.length,0);});
test('upstream size limit fail closed',async()=>{const {handler,calls}=fixtureEnv([true,true],{headers:{'Content-Length':'10485761'}});const r=await handler(request(fixture));assert.equal(r.status,403);assert.equal(calls.length,2);});
