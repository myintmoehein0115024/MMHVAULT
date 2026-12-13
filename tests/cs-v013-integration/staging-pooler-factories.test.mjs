import assert from 'node:assert/strict';
import {createStagingConnections,createStagingAdminConnection,createStagingCredentialConnection} from './staging-connections.mjs';
import {createStagingReplayConnection} from './staging-replay-connection.mjs';
const projectRef='ldivswlhtgmznzwhzsoi',ca='-----BEGIN CERTIFICATE-----\nTEST FIXTURE ONLY\n-----END CERTIFICATE-----';
let passed=0,opened=0,closed=0,reads=0,queries=0,last,failConnect=false;
const ck=(a,b)=>{assert.deepEqual(a,b);passed++};
const reject=async f=>{await assert.rejects(f);passed++};
class MockClient{constructor(c){opened++;last=c}on(){}async connect(){if(failConnect)throw Error('fixture')}async end(){closed++}async query(sql){queries++;if(sql.includes('pg_stat_ssl'))return {rows:[{role:'cs_v013_replay_worker',login:'cs_v013_replay_worker',restricted:true,isolated:true,tls:true}]};return {command:sql}}}
const options={enabled:true,approvedRuntime:true,Client:MockClient,clock:()=>1000};
const base=()=>{reads++;return {projectRef,ca,start:1000,until:2000}};
const staffConfig=()=>({...base(),passwords:{session:'a'.repeat(32),credential:'b'.repeat(32),chat:'c'.repeat(32),rate:'d'.repeat(32)}});
function factories(mode,approved){const o={...options,connectionMode:mode,approvedSessionPooler:approved};const staff=createStagingConnections({...o,readConfig:staffConfig});return [...['Session','Credential','Chat','Rate'].map(k=>[k.toLowerCase(),staff['connect'+k]]),['admin',createStagingAdminConnection({...o,readConfig:()=>({...base(),passwords:{admin:'e'.repeat(32)}})}).connectAdmin],['credential',createStagingCredentialConnection({...o,readConfig:()=>({...base(),passwords:{credential:'b'.repeat(32)}})}).connectCredential],['replay',createStagingReplayConnection({...o,readConfig:()=>({...base(),password:'f'.repeat(32)})})]]}
for(const mode of ['direct','session_pooler'])for(const [kind,connect] of factories(mode,true)){
 const db=await connect();const host=mode==='direct'?'db.'+projectRef+'.supabase.co':'aws-0-ap-northeast-2.pooler.supabase.com';const role='cs_v013_'+kind+'_worker';
 ck(last.host,host);ck(last.port,5432);ck(last.database,'postgres');ck(last.user,mode==='direct'?role:role+'.'+projectRef);ck(last.ssl,{ca,rejectUnauthorized:true,servername:host,minVersion:'TLSv1.2'});ck((await db.query('BEGIN')).command,'BEGIN');ck((await db.query('COMMIT')).command,'COMMIT');await db.close();ck(opened,closed);
}
for(const mode of ['session_pooler','auto','transaction_pooler'])for(const [,connect] of factories(mode,false)){const before=[reads,opened,queries];await reject(connect);ck([reads,opened,queries],before)}
failConnect=true;for(const [,connect] of factories('session_pooler',true)){const before=opened;await reject(connect);ck(opened,before+1);ck(opened,closed);ck(last.host,'aws-0-ap-northeast-2.pooler.supabase.com')}
console.log(JSON.stringify({passed,opened,closed,node:process.version,driver:'mock',network:false}));
