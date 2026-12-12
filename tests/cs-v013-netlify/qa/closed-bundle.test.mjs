import assert from 'node:assert/strict';
import handler,{config} from '../netlify/functions/staff-api.mjs';
import {createNetlifyStaffGateway} from '../server/netlify-gateway.mjs';
let passed=0,network=0,reads=0;
const ck=(a,b)=>{assert.deepEqual(a,b);passed++};
const origin='https://mmhvault-customer-service.netlify.app';
const ctx=new Proxy({}, {get(){reads++;throw Error('closed context must not be read')}});
globalThis.fetch=()=>{network++;throw Error('closed network must not be used')};
for(const route of config.path){
 const req=new Request(origin+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Authorization':'Bearer synthetic.fixture.only','X-Forwarded-For':'192.0.2.1'},body:'{"synthetic":true}'});
 const r=await handler(req,ctx);
 ck(r.status,503);ck(await r.json(),{error:'service_unavailable'});ck(req.bodyUsed,false);ck(r.headers.get('X-Robots-Tag'),'noindex, nofollow, noarchive');ck(r.headers.has('Set-Cookie'),false);
}
const gate=createNetlifyStaffGateway({enabled:false,approvedRuntime:false,reviewedPlatformIp:false});
const req=new Request(origin+'/staff/api/status',{method:'POST',body:'{}'});
ck((await gate(req,ctx)).status,503);ck(req.bodyUsed,false);ck(reads,0);ck(network,0);
console.log(JSON.stringify({passed,node:process.version,networkCalls:network,contextReads:reads,cloudRuntime:false}));
