import assert from 'node:assert/strict';
import handler,{config} from '../netlify/functions/staff-api.mjs';
const paths=['login','mfa','status','logout','threads','history','send','read'].map(p=>'/staff/api/'+p),origin='https://fixture.invalid';
let passed=0;
const ck=(v)=>{assert.ok(v);passed++};
ck(JSON.stringify(config.path)===JSON.stringify(paths));
let calls=0;
globalThis.fetch=()=>{calls++;throw Error('no network allowed')};
for(const path of paths){
 const req=new Request(origin+path,{method:'POST',body:'{"synthetic":true}',headers:{'Content-Type':'application/json'}});
 const res=await handler(req);
 ck(res.status===503);ck((await res.json()).error==='service_unavailable');ck(!req.bodyUsed);
 ck(res.headers.get('Cache-Control')==='no-store'&&res.headers.get('Content-Type')==='application/json; charset=utf-8'&&!res.headers.has('Set-Cookie'));
 ck((await handler(new Request(origin+path))).status===405);
}
for(const path of ['/staff/api/admin','/.netlify/functions/staff-api','/staff/api/login?x=1','/staff/api/login/'])ck((await handler(new Request(origin+path,{method:'POST'}))).status===404);
ck(calls===0);
console.log(JSON.stringify({passed,node:process.version,networkCalls:calls,cloudRuntime:false}));
