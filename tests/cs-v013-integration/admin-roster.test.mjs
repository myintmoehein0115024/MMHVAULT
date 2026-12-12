import assert from 'node:assert/strict';
import {createAdminRoster} from './admin-roster.mjs';
const adminId='11111111-1111-4111-8111-111111111111',role='cs_v013_admin_worker';
const id=n=>'22222222-2222-4222-8222-'+String(n).padStart(12,'0');
const row=n=>({id:id(n),account:'fixture_'+n,enabled:false,epoch:1,credential_revision:0,reset_pending:false});
const empty=Object.fromEntries(Object.keys(row(1)).map(k=>[k,null]));
let passed=0,connections=0,verifications=0,calls=[],closed=[],mode='',rows=[row(1),row(2),row(3)];
const ck=(a,b)=>{assert.deepEqual(a,b);passed++};
const no={ok:false,error:'admin_roster_unavailable'};
const verifyAdmin=async()=>{verifications++;return {verified:mode!=='unverified'&&!(mode==='revoked'&&verifications===2),active:true,aal:mode==='aal1'?1:2,id:mode==='changed'&&verifications===2?id(9):adminId}};
const connect=async()=>{connections++;return{async query(sql,args){calls.push({sql,args});if(sql.startsWith('BEGIN'))return{command:mode==='begin_bad'?'ROLLBACK':'BEGIN'};if(sql==='COMMIT')return{command:mode==='commit_bad'?'ROLLBACK':'COMMIT'};if(sql.includes('FROM pg_roles'))return{rows:[{role,login:role,restricted:true,isolated:true,tls:mode!=='no_tls'}]};if(sql.startsWith('WITH allowed')){if(mode==='query_error')throw Error('fixture');return{rows}}return{command:sql}},async close(x){closed.push(x);if(mode==='close_error')throw Error('fixture')}}};
const opts={enabled:true,approvedAdmin:true,reviewedIsolation:true,verifyAdmin,connect},input={after:null,limit:2};
const reset=(m='',r=[row(1),row(2),row(3)])=>{mode=m;rows=r;connections=0;verifications=0;calls=[];closed=[]};
for(const flag of ['enabled','approvedAdmin','reviewedIsolation'])ck(await createAdminRoster({...opts,[flag]:false})(input,{}),no);
ck(connections,0);ck(verifications,0);
const list=createAdminRoster(opts);
for(const x of [{after:null,limit:0},{after:null,limit:21},{after:'bad',limit:2},{after:null,limit:2,adminId}])ck(await list(x,{}),no);
ck(connections,0);
for(const m of ['unverified','aal1']){reset(m);ck(await list(input,{}),no);ck(connections,0)}
reset();const r=await list(input,{});ck(r.ok,true);ck(r.items.map(x=>x.id),[id(1),id(2)]);ck(r.next,id(2));ck(r.items[0],{id:id(1),account:'fixture_1',enabled:false,epoch:1,revision:0,resetPending:false});ck(verifications,2);ck(calls[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');ck(calls.find(x=>x.sql.startsWith('WITH allowed')).args,[adminId,null,3]);ck(closed,[{discard:false}]);
reset('',[row(3)]);ck(await list({after:id(2),limit:2},{}),{ok:true,items:[{id:id(3),account:'fixture_3',enabled:false,epoch:1,revision:0,resetPending:false}],next:null});
reset('',[empty]);ck(await list(input,{}),{ok:true,items:[],next:null});
for(const r of [[],[row(2),row(1)],[{...row(1),digest:'not_allowed'}],[{...row(1),epoch:0}],[row(1),row(2),row(3),row(4)]]){reset('',r);ck(await list(input,{}),no);ck(calls.at(-1).sql,'ROLLBACK')}
for(const m of ['begin_bad','no_tls','query_error','commit_bad','close_error','revoked','changed']){reset(m);ck(await list(input,{}),no);ck(connections,1)}
reset('commit_bad');ck(await list(input,{}),no);ck(calls.filter(x=>x.sql==='COMMIT').length,1);ck(calls.some(x=>x.sql==='ROLLBACK'),false);
console.log(JSON.stringify({passed,node:process.version,driver:'mock',adminVerifier:'mock',network:false}));
