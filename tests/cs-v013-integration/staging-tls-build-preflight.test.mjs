import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {runBuildPreflight} from './staging-tls-build-preflight.mjs';
const ca=await readFile(process.argv[2]);
const digest=createHash('sha256').update(ca).digest('hex');
const env={NETLIFY:'true',SITE_ID:'8008d8b7-28a9-4047-8823-60aaaacb90f3',BRANCH:'customer-service/v013-r22-direct-tls-build',CONTEXT:'production',COMMIT_REF:'a'.repeat(40),MMH_CS_TLS_APPROVED_COMMIT:'a'.repeat(40),MMH_CS_TLS_CA_SHA256:digest};
let reads=0,calls=0,checks=0;
const ck=(a,b)=>{assert.deepEqual(a,b);checks++};
const readCa=async()=>{reads++;return ca};
const createProbe=o=>{calls++;ck(o.approved,true);ck(o.ca,ca.toString('utf8'));return async()=>({ok:true,stage:'tls_verified'})};
for(const k of Object.keys(env)){const e={...env};delete e[k];ck(await runBuildPreflight({env:e,readCa,createProbe}),{ok:false,stage:'closed'});ck([reads,calls],[0,0]);}
for(const [k,v] of [['SITE_ID','other'],['BRANCH','main'],['CONTEXT','deploy-preview'],['MMH_CS_TLS_APPROVED_COMMIT','b'.repeat(40)]]){ck(await runBuildPreflight({env:{...env,[k]:v},readCa,createProbe}),{ok:false,stage:'closed'});ck([reads,calls],[0,0]);}
ck(await runBuildPreflight({env:{...env,MMH_CS_TLS_CA_SHA256:'0'.repeat(64)},readCa,createProbe}),{ok:false,stage:'closed'});ck([reads,calls],[1,0]);
ck(await runBuildPreflight({env,readCa,createProbe,clock:()=>0}),{ok:false,stage:'closed'});ck([reads,calls],[2,0]);
ck(await runBuildPreflight({env,readCa,createProbe}),{ok:true,stage:'tls_verified'});ck([reads,calls],[3,1]);
ck(await runBuildPreflight({env,readCa,createProbe:()=>async()=>({ok:false,stage:'tcp_failed'})}),{ok:false,stage:'tcp_failed'});
ck(await runBuildPreflight({env,readCa,createProbe:()=>async()=>({ok:true,stage:'arbitrary'})}),{ok:false,stage:'closed'});
const proc=spawnSync(process.execPath,[new URL('./staging-tls-build-preflight.mjs',import.meta.url).pathname],{env:{},encoding:'utf8'});ck(proc.status,1);ck(proc.stdout.trim(),'MMH_CS_TLS_PREFLIGHT {"ok":false,"stage":"closed"}');
console.log(JSON.stringify({checks,realNetwork:false,certificateParsing:'real',probe:'mock'}));
