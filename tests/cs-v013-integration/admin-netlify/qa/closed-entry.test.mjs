// Test the exact closed entry in isolation; the imported runtime is a test double.
// No network, database, credentials, MFA enrollment or live service is exercised.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
let passed=0,invocations=0,mode='closed';
const ck=(a,b)=>{assert.deepEqual(a,b);passed++};
const context=vm.createContext({Request,Response,URL,JSON,Object});
const mock=new vm.SyntheticModule(['createStagingAdminRuntimeCandidate'],function(){
 this.setExport('createStagingAdminRuntimeCandidate',options=>{
  ck(Object.keys(options).length,7);ck(Object.values(options).every(x=>x===false),true);
  return async request=>{invocations++;ck(request.bodyUsed,false);if(mode==='throw')throw Error('test');return new Response('ignored',{status:mode==='wrong'?200:503,headers:{'X-Test-Internal':'ignored'}})};
 });
},{context});
const source=await readFile(new URL('../functions/admin-api.mjs',import.meta.url),'utf8');
const mod=new vm.SourceTextModule(source,{context});
await mod.link(specifier=>{ck(specifier,'../../staging-admin-runtime.mjs');return mock});await mod.evaluate();
const handler=mod.namespace.default,paths=Array.from(mod.namespace.config.path);
ck(paths,['/staff/admin/roster','/staff/admin/account','/staff/admin/mfa']);
const origin='https://mmhvault-cs-admin-staging.netlify.app';
for(const p of paths){
 const req=new Request(origin+p,{method:'POST',body:'{}'});const r=await handler(req);
 ck(r.status,503);ck(await r.json(),{ok:false,error:'admin_service_unavailable'});ck(req.bodyUsed,false);ck(r.headers.get('Cache-Control'),'no-store');ck(r.headers.has('X-Test-Internal'),false);ck(r.headers.has('Set-Cookie'),false);ck(r.headers.has('Access-Control-Allow-Origin'),false);ck(r.headers.get('X-Frame-Options'),'DENY');ck((await handler(new Request(origin+p))).status,405);
}
ck(invocations,3);
for(const url of [origin+'/unknown',origin+paths[0]+'?x=1',origin+paths[0]+'#x','https://wrong.invalid'+paths[0]])ck((await handler(new Request(url,{method:'POST',body:'{}'}))).status,404);
ck(invocations,3);
for(const m of ['wrong','throw']){mode=m;const r=await handler(new Request(origin+paths[0],{method:'POST',body:'{}'}));ck(r.status,500);ck(await r.json(),{ok:false,error:'closed_check_failed'});ck(r.headers.has('X-Test-Internal'),false)}
ck(invocations,5);
const page=await readFile(new URL('../public/index.html',import.meta.url),'utf8');ck(/<(?:form|input|button|script)\b/i.test(page),false);ck(page.includes('Do not enter credentials.'),true);
console.log(JSON.stringify({passed,node:process.version,runtime:'mock',network:false}));
