import assert from 'node:assert/strict';
import {createClosedStaffWorker} from './cloudflare-closed-worker.mjs';
const assets={'support.html':'<!doctype html><title>closed fixture</title>','staff-page.mjs':'export const closed=true;','staff-browser-client.mjs':'export const client=false;'};
let passed=0;const check=(name,value)=>{assert.ok(value,name);passed++};
const worker=createClosedStaffWorker(assets),origin='https://fixture.invalid';
const request=(path,method='GET',headers={})=>worker.fetch(new Request(origin+path,{method,headers,...(method==='POST'?{body:'{}'}:{})}));
const html=await request('/');check('root content',html.status===200&&await html.text()===assets['support.html']);check('html mime',html.headers.get('Content-Type')==='text/html; charset=utf-8');check('no cache',html.headers.get('Cache-Control')==='no-store');check('no indexing',html.headers.get('X-Robots-Tag').includes('noindex'));check('no framing',html.headers.get('Content-Security-Policy').includes("frame-ancestors 'none'"));
for(const name of ['support.html','staff-page.mjs','staff-browser-client.mjs']){const r=await request('/'+name);check('pinned asset '+name,r.status===200&&await r.text()===assets[name]);}
const head=await request('/','HEAD');check('head no body',head.status===200&&await head.text()==='');
for(const route of ['login','mfa','status','logout','threads','history','send','read']){const r=await request('/staff/api/'+route,'POST',{'CF-Connecting-IP':'192.0.2.1','Authorization':'Bearer fixture','Origin':origin});check('closed '+route,r.status===503&&(await r.json()).error==='service_unavailable');}
for(const path of ['/staff/api/admin','/gateway-proof.mjs','/cloudflare-staff-transport.mjs','/support.html?enabled=true','/secret','/staff/api/login?enabled=true'])check('deny '+path,(await request(path)).status===404);
check('GET API denied',(await request('/staff/api/login')).status===405);check('POST page denied',(await request('/','POST')).status===405);check('HTTP denied',(await worker.fetch(new Request('http://fixture.invalid/'))).status===404);
assets['support.html']='changed';check('copy immutable',(await (await request('/')).text()).includes('closed fixture'));
check('missing assets closed',(await createClosedStaffWorker({}).fetch(new Request(origin))).status===503);
console.log(JSON.stringify({passed,node:process.version,realGatewayModules:true,assets:'synthetic',network:false,activation:false}));
