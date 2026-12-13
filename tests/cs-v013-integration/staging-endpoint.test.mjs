import assert from 'node:assert/strict';
import {selectStagingEndpoint} from './staging-endpoint.mjs';
const project='ldivswlhtgmznzwhzsoi';
const roles=['admin','credential','session','chat','rate','replay'].map(x=>'cs_v013_'+x+'_worker');
let passed=0;
const ck=(a,b)=>{assert.deepEqual(a,b);passed++};
const deny=x=>{assert.throws(()=>selectStagingEndpoint(x),/staging_endpoint_unavailable/);passed++};
for(const role of roles){
 const d=selectStagingEndpoint({role});
 ck(d,{host:'db.'+project+'.supabase.co',port:5432,database:'postgres',user:role,servername:'db.'+project+'.supabase.co'});
 ck(Object.isFrozen(d),true);
 for(const approvedSessionPooler of [false,undefined,1,'true',null])deny({role,mode:'session_pooler',approvedSessionPooler});
 const p=selectStagingEndpoint({role,mode:'session_pooler',approvedSessionPooler:true});
 ck(p,{host:'aws-0-ap-northeast-2.pooler.supabase.com',port:5432,database:'postgres',user:role+'.'+project,servername:'aws-0-ap-northeast-2.pooler.supabase.com'});
 ck(Object.isFrozen(p),true);
 ck(selectStagingEndpoint({role,mode:'direct',approvedSessionPooler:true}),d);
 for(const mode of ['auto','transaction_pooler','session','',null,123])deny({role,mode,approvedSessionPooler:true});
}
for(const role of ['postgres','service_role','authenticated','anon','cs_v013_replay_executor','cs_v013_tls_read_qa','cs_v013_admin_worker.'+project,'CS_V013_ADMIN_WORKER','',undefined,null]){
 deny({role});deny({role,mode:'session_pooler',approvedSessionPooler:true});
}
const injected=selectStagingEndpoint({role:roles[0],mode:'session_pooler',approvedSessionPooler:true,host:'invalid.example',port:6543,user:'postgres',projectRef:'wrong',ssl:false});
ck(injected.host,'aws-0-ap-northeast-2.pooler.supabase.com');ck(injected.port,5432);ck(injected.user,roles[0]+'.'+project);ck(injected.servername,injected.host);ck(Object.keys(injected).sort(),['database','host','port','servername','user']);
console.log(JSON.stringify({passed,node:process.version,network:false}));
