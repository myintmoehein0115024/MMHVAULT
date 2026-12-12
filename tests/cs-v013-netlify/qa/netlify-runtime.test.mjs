import assert from 'node:assert/strict';
import {createNetlifyRuntime} from '../server/netlify-runtime.mjs';
import {createGatewayVerifier} from '../server/gateway-proof.mjs';
const origin='https://mmhvault-customer-service.netlify.app',project='ldivswlhtgmznzwhzsoi',deployId='a'.repeat(24);
const scope={deployId,start:10000000,until:10010000},key=Buffer.alloc(32,9);
const ctx={site:{id:'b29ecd6e-f057-48ad-a6b2-ee55f6f34eaf',url:origin},account:{id:'6893ef78153a1ece47ba0a7e'},deploy:{id:deployId,context:'production',published:true},ip:'192.0.2.10'};
const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const jwt=(role='anon',ref=project,exp=10020)=>enc({alg:'HS256'})+'.'+enc({role,ref,exp})+'.fixture';
const valid={...scope,projectRef:project,origin,gatewayKey:key.toString('hex'),publicJwt:jwt()};
let now=scope.start,reads=0,calls=0,passed=0,mode='',raw=JSON.stringify(valid),last;
const clock=()=>now,ck=(a,b)=>{assert.deepEqual(a,b);passed++};
const seen=new Set();const verify=createGatewayVerifier({enabled:true,approvedGateway:true,key,origin,clock,consumeNonce:async({nonce})=>{if(seen.has(nonce))return false;seen.add(nonce);return true}});
const options={enabled:true,approvedRuntime:true,reviewedPlatformIp:true,approvedScope:scope,clock,readSecret:()=>{reads++;if(mode==='readError')throw Error('fixture');if(mode==='readExpired')now=scope.until;return raw},fetcher:async(url,init)=>{calls++;last={url,init};if(mode==='networkError')throw Error('fixture');const proof=JSON.parse(init.headers.get('X-MMH-Gateway-Proof'));const v=await verify({proof,path:proof.path,body:Buffer.from(init.body),cookie:init.headers.get('Cookie')||''});if(mode==='late')now=scope.until;return new Response(JSON.stringify({verified:v.trusted}),{status:v.trusted?200:403,headers:{'Content-Type':'application/json'}})}};
const req=(headers={},path='/staff/api/status')=>new Request(origin+path,{method:'POST',body:'{}',headers:{Origin:origin,'Content-Type':'application/json',...headers}});
const reset=()=>{now=scope.start;reads=0;calls=0;mode='';raw=JSON.stringify(valid);last=null};
const denied=async(h,r=req(),c=ctx)=>{const res=await h(r,c);ck(res.status,503);ck(await res.json(),{error:'service_unavailable'});ck(res.headers.get('Cache-Control'),'no-store');ck(res.headers.has('Set-Cookie'),false)};
for(const o of [{enabled:false},{approvedRuntime:false},{reviewedPlatformIp:false},{approvedScope:null},{approvedScope:{...scope,until:scope.start+300001}},{approvedScope:{...scope,deployId:'bad'}}]){reset();const r=req();await denied(createNetlifyRuntime({...options,...o}),r);ck([reads,calls,r.bodyUsed],[0,0,false])}
const run=createNetlifyRuntime(options);
for(const t of [scope.start-1,scope.until,NaN]){reset();now=t;await denied(run);ck([reads,calls],[0,0])}
for(const c of [{...ctx,ip:'bad'},{...ctx,deploy:{...ctx.deploy,published:false}},{...ctx,site:{...ctx.site,id:'wrong'}},null]){reset();await denied(run,req(),c);ck([reads,calls],[0,0])}
reset();await denied(run,req({Origin:'https://wrong.invalid'}));ck([reads,calls],[0,0]);
for(const x of [null,[],{...valid,extra:true},{...valid,projectRef:'wrong'},{...valid,origin:'https://wrong.invalid'},{...valid,deployId:'b'.repeat(24)},{...valid,until:scope.until+1},{...valid,gatewayKey:'bad'},{...valid,publicJwt:'x'.repeat(4097)}]){reset();raw=JSON.stringify(x);await denied(run);ck([reads,calls],[1,0])}
for(const m of ['readError','readExpired']){reset();mode=m;await denied(run);ck([reads,calls],[1,0])}
for(const token of [jwt('service_role'),jwt('anon','wrong'),jwt('anon',project,9999)]){reset();raw=JSON.stringify({...valid,publicJwt:token});await denied(run);ck(calls,0)}
reset();const res=await run(req({'X-Forwarded-For':'198.51.100.1'}),ctx);ck(res.status,200);ck(await res.json(),{verified:true});ck([reads,calls],[1,1]);ck(last.url,'https://'+project+'.supabase.co/functions/v1/mmh-cs-v013-staff-qa');ck(JSON.parse(last.init.headers.get('X-MMH-Gateway-Proof')).ip,ctx.ip);ck(last.init.headers.has('X-Forwarded-For'),false);ck(res.headers.get('X-Robots-Tag'),'noindex, nofollow, noarchive');
for(const m of ['networkError','late']){reset();mode=m;await denied(run);ck(calls,1)}
console.log(JSON.stringify({passed,node:process.version,crypto:'real',platform:'mock',secret:'synthetic',network:'mock'}));
