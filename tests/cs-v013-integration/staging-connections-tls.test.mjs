import assert from 'node:assert/strict';
import {createStagingConnections,createStagingAdminConnection} from './staging-connections.mjs';
const projectRef='ldivswlhtgmznzwhzsoi',ca='-----BEGIN CERTIFICATE-----\nFIXTURE ONLY\n-----END CERTIFICATE-----';
const passwords={chat:'a'.repeat(32),credential:'b'.repeat(32),rate:'c'.repeat(32),session:'d'.repeat(32)};
let passed=0,opened=0,closed=0,config,now=1000;
const ck=(a,b)=>{assert.deepEqual(a,b);passed++};
class FakeClient{constructor(c){opened++;config=c}on(){}async connect(){}async query(){return {rows:[]}}async end(){closed++}}
const options={enabled:true,approvedRuntime:true,Client:FakeClient,clock:()=>now,readConfig:()=>({projectRef,ca,passwords:{...passwords},start:1000,until:2000})};
await assert.rejects(()=>createStagingConnections({...options,enabled:false}).connectSession());passed++;ck(opened,0);
const staff=createStagingConnections(options);
for(const kind of ['Session','Credential','Chat','Rate','Admin']){
 const source=kind==='Admin'?createStagingAdminConnection({...options,readConfig:()=>({projectRef,ca,passwords:{admin:'e'.repeat(32)},start:1000,until:2000})}):staff;
 const db=await source['connect'+kind]();
 ck(config.ssl,{ca,rejectUnauthorized:true,servername:'db.'+projectRef+'.supabase.co',minVersion:'TLSv1.2'});ck(config.user,'cs_v013_'+kind.toLowerCase()+'_worker');ck(config.host,'db.'+projectRef+'.supabase.co');ck(config.port,5432);ck(config.database,'postgres');await db.close();ck(opened,closed);
}
now=2000;await assert.rejects(()=>staff.connectSession());passed++;ck(opened,5);
console.log(JSON.stringify({passed,node:process.version,driver:'mock',network:false}));
