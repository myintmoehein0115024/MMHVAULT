// Local workflow: real gateway, HTTP and staff route handlers; all stores synthetic.
import assert from 'node:assert/strict';
import {createIntegratedGateway} from './gateway-integrated-handler.mjs';
import {makeGatewayProof} from './gateway-proof.mjs';
import {createStaffService} from './staff-service.mjs';
const origin='https://fixture.invalid',key=Buffer.alloc(32,8),time=10000;
const allowed='192.0.2.10',blocked='192.0.2.20',pending='P'.repeat(43),session='S'.repeat(43);
const threadId='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',operationId='00000000-0000-4000-8000-000000000003',messageId='00000000-0000-4000-8000-000000000004';
let passed=0,seq=0,epoch=1,pendingEpoch=0,sessionEpoch=0,deskCalls=0,sends=0,lastIp,allow=allowed;
const ck=(name,value)=>{assert.ok(value,name);passed++};
const used=new Set();
const connectReplay=async()=>{let claim=null;return {async query(sql,args){
 if(sql.includes('FROM pg_roles'))return {rows:[{role:'cs_v013_replay_worker',login:'cs_v013_replay_worker',restricted:true,isolated:true}]};
 if(sql==='SELECT consumed, nonce, expires_at::text AS expires_at FROM cs_v013_replay_private.claim($1::text,$2::bigint)'){const [nonce,expires_at]=args,consumed=!used.has(nonce);if(consumed)claim=nonce;return {rows:[{consumed,nonce,expires_at}]};}
 if(sql==='COMMIT'&&claim)used.add(claim);return {command:sql};
 },async close(){}}};
const valid=(s,ip)=>s===session&&sessionEpoch===epoch&&ip===allow;
const auth={reserve:async x=>{lastIp=x.ipKey;return true},beginPassword:async x=>{if(x.ipKey!==allow||x.password!=='fixture-only')return {ok:false};pendingEpoch=epoch;return {ok:true,stage:'mfa_required',pending}},completeMfa:async x=>{if(x.ipKey!==allow||x.pending!==pending||pendingEpoch!==epoch||x.code!=='123456')return {ok:false};pendingEpoch=0;sessionEpoch=epoch;return {ok:true,aal:2,staffSession:session}},checkSession:async x=>valid(x.session,x.ipKey)?{ok:true,aal:2,realm:'staff'}:{ok:false},revokeSession:async()=>{pendingEpoch=0;sessionEpoch=0;return true}};
const desk={execute:async x=>{deskCalls++;lastIp=x.ipKey;if(!valid(x.session,x.ipKey)||x.params.threadId&&x.params.threadId!==threadId)return {code:'denied'};if(x.action==='list')return {ok:true,threads:[{id:threadId,uid:'0001',nickname:'Fixture',revision:1,unread:0,email:'hidden'}],cursor:null};if(x.action==='history')return {ok:true,threadId,messages:[],cursor:null};if(x.action==='send'){sends++;return {ok:true,threadId,operationId,messageId,revision:2}}return {ok:true,threadId,messageId,read:true}}};
const service=createStaffService({enabled:true,reviewedIsolation:true,approvedRuntime:true,origin,auth,desk,ingress:async x=>x.transport?.trusted===true?{trusted:true,key:x.transport.ipKey}:{trusted:false}});
const run=createIntegratedGateway({enabled:true,approvedRuntime:true,approvedGateway:true,reviewedIsolation:true,origin,key,connectReplay,readProof:async c=>c?.proof,service,clock:()=>time*1000});
const login={account:'demo-agent',password:'fixture-only'},mfa={code:'123456'},list={cursor:null,limit:10},send={threadId,operationId,expectedRevision:1,text:'Fixture reply'};
const pc='__Host-mmh_staff_pending='+pending,sc='__Host-mmh_staff='+session;
async function call(route,body={},cookie='',ip=allowed,extra={}){
 const path='/staff/api/'+route,text=JSON.stringify(body),proof=makeGatewayProof({key,origin,path,ip,nonce:(++seq).toString(16).padStart(32,'0'),time,body:Buffer.from(text),cookie});
 const req=new Request(origin+path,{method:'POST',body:text,headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...extra}});
 const r=await run(req,{proof});return {status:r.status,body:await r.json(),cookies:r.headers.getSetCookie()};
}
ck('blocked login',(await call('login',login,'',blocked,{'X-Forwarded-For':allowed})).status===403&&lastIp===blocked);
const a=await call('login',login);ck('password stage only',a.status===200&&a.body.stage==='mfa_required');ck('secure pending cookie',a.cookies.some(c=>c===pc+'; Path=/; Secure; HttpOnly; SameSite=Strict'));
ck('pending cannot open desk',(await call('threads',list,pc)).status===403&&deskCalls===0);
ck('blocked MFA',(await call('mfa',mfa,pc,blocked)).status===403);
const b=await call('mfa',mfa,pc);ck('MFA stage',b.status===200&&b.body.stage==='authenticated');ck('secure session cookie',b.cookies.some(c=>c===sc+'; Path=/; Secure; HttpOnly; SameSite=Strict'));
ck('status allowed',(await call('status',{},sc)).status===200);
ck('status blocked IP',(await call('status',{},sc,blocked)).status===403);
const l=await call('threads',list,sc);ck('member list projection',l.status===200&&l.body.threads[0].uid==='0001'&&!('email'in l.body.threads[0]));
ck('history allowed',(await call('history',{threadId,cursor:null,limit:10},sc)).status===200);
ck('unassigned history denied',(await call('history',{threadId:other,cursor:null,limit:10},sc)).status===403);
ck('blocked send',(await call('send',send,sc,blocked)).status===403&&sends===0&&lastIp===blocked);
ck('valid send',(await call('send',send,sc)).body.messageId===messageId&&sends===1);
ck('read receipt',(await call('read',{threadId,messageId},sc)).body.read===true);
// Model an already committed Admin policy change: real SQL and Admin endpoint are NOT under test.
epoch++;allow=blocked;
ck('old session denied even at newly allowed IP',(await call('status',{},sc,blocked)).status===403);
ck('old session cannot send',(await call('send',send,sc,blocked)).status===403&&sends===1);
ck('old pending denied',(await call('mfa',mfa,pc,blocked)).status===403);
ck('previous IP denied login',(await call('login',login)).status===403);
ck('new policy permits password step',(await call('login',login,'',blocked)).status===200);
ck('new policy permits MFA',(await call('mfa',mfa,pc,blocked)).status===200);
ck('new session permitted',(await call('status',{},sc,blocked)).status===200);
ck('logout',(await call('logout',{},sc,blocked)).status===200);
ck('logged out session denied',(await call('threads',list,sc,blocked)).status===403);
console.log(JSON.stringify({passed,node:process.version,gateway:'real modules',staffRoutes:'real modules',authDeskReplayStores:'synthetic',adminMutation:'simulated state transition',network:false}));
