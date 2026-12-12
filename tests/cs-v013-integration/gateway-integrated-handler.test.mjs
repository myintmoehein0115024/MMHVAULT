import assert from 'node:assert/strict';
import {createIntegratedGateway} from './gateway-integrated-handler.mjs';
import {makeGatewayProof} from './gateway-proof.mjs';
const origin='https://fixture.invalid',key=Buffer.alloc(32,9),time=10000;
let now=time,passed=0,opened=0,served=0,sequence=0,fault='',last;
const used=new Set();
const ck=(name,value)=>{assert.ok(value,name);passed++;};
// PostgreSQL driver double only. Actual crypto, request bytes and HTTP boundary.
const connectReplay=async()=>{opened++;let pending=null;return {async query(sql,args){
 if(sql.includes('FROM pg_roles'))return {rows:[{role:'cs_v013_replay_worker',login:'cs_v013_replay_worker',restricted:fault!=='role',isolated:true}]};
 if(sql==='SELECT consumed, nonce, expires_at::text AS expires_at FROM cs_v013_replay_private.claim($1::text,$2::bigint)'){const [nonce,expires_at]=args;const consumed=!used.has(nonce);if(consumed)pending=nonce;return {rows:[{consumed,nonce,expires_at}]};}
 if(sql==='COMMIT'){if(pending)used.add(pending);if(fault==='commit')throw Error('fixture response lost');return {command:'COMMIT'};}
 return {command:sql};
 },async close(){}};};
const service=async req=>{served++;last=req;return {status:req.transport.ipKey==='192.0.2.99'?403:200,body:{ok:req.transport.ipKey!=='192.0.2.99'}};};
const opts={enabled:true,approvedRuntime:true,approvedGateway:true,reviewedIsolation:true,origin,key,connectReplay,readProof:async c=>c?.proof,service,clock:()=>now*1000};
const run=createIntegratedGateway(opts);
function signed({body='{}',cookie='',path='/staff/api/login',ip='192.0.2.10',at=now}={}){
 return makeGatewayProof({key,origin,path,ip,nonce:(++sequence).toString(16).padStart(32,'0'),time:at,body:Buffer.from(body),cookie});
}
function req({body='{}',cookie='',path='/staff/api/login',headers={}}={}){return new Request(origin+path,{method:'POST',body,headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...headers}});}
for(const flag of ['enabled','approvedRuntime','approvedGateway','reviewedIsolation'])ck('closed '+flag,(await createIntegratedGateway({...opts,[flag]:false})(req(),{proof:signed()})).status===503);
ck('no database or service before approval',opened===0&&served===0);
const body='{"account":"demo","password":"fixture-only"}',cookie='__Host-mmh_staff='+ 'A'.repeat(43);
const proof=signed({body,cookie});const ok=await run(req({body,cookie}),{proof});
ck('signed login',ok.status===200);ck('request body exact',last.body===body);ck('cookie parsed',last.staffCookie==='A'.repeat(43));ck('trusted IP',last.transport.ipKey==='192.0.2.10');ck('no-store response',ok.headers.get('Cache-Control')==='no-store');
ck('replay denied',(await run(req({body,cookie}),{proof})).status===403);ck('replay not served',served===1);
let before=opened;
ck('altered body',(await run(req({body:'{"x":1}'}),{proof:signed()})).status===403);
ck('altered cookie',(await run(req({cookie}),{proof:signed()})).status===403);
ck('altered route',(await run(req({path:'/staff/api/send'}),{proof:signed()})).status===403);
ck('forwarding header alone',(await run(req({headers:{'X-Forwarded-For':'192.0.2.10'}}),{})).status===403);
ck('bad MAC',(await run(req(),{proof:{...signed(),mac:'00'.repeat(32)}})).status===403);
ck('expired proof',(await run(req(),{proof:signed({at:now-16})})).status===403);
ck('future proof',(await run(req(),{proof:signed({at:now+3})})).status===403);
ck('bad origin',(await run(req({headers:{Origin:'https://other.invalid'}}),{proof:signed()})).status===403);
ck('bad content type',(await run(req({headers:{'Content-Type':'text/plain'}}),{proof:signed()})).status===400);
ck('duplicate cookies',(await run(req({cookie:cookie+'; '+cookie}),{proof:signed({cookie:cookie+'; '+cookie})})).status===403);
ck('bad proofs do not reach storage',opened===before);
ck('canonical IPv6',(await run(req(),{proof:signed({ip:'2001:0DB8:0:0:0:0:0:1'})})).status===200&&last.transport.ipKey==='2001:db8::1');
ck('service policy denial propagated',(await run(req(),{proof:signed({ip:'192.0.2.99'})})).status===403);
ck('service used trusted IP',last.transport.ipKey==='192.0.2.99');
const sent=served;fault='role';ck('wrong role denied',(await run(req(),{proof:signed()})).status===403);fault='';
const lost=signed();fault='commit';ck('lost commit denied',(await run(req(),{proof:lost})).status===403);fault='';ck('lost commit replay denied',(await run(req(),{proof:lost})).status===403);ck('no service after storage failures',served===sent);
ck('valid independent request',(await run(req(),{proof:signed()})).status===200);
console.log(JSON.stringify({passed,node:process.version,crypto:'real',httpBoundary:'real',driver:'mock',staffService:'mock',network:false}));
