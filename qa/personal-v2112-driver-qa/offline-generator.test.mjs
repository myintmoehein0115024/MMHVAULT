// Disposable PostgreSQL CI only. Never emit fixture credentials or SQL text.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {webcrypto} from 'node:crypto';
if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto});
const html=readFileSync(new URL('../personal-v2112-tls-offline-generator.html',import.meta.url),'utf8');
const core=html.split('<script>\n')[1]?.split('// UI only.')[0];
assert.ok(core&&html.includes("connect-src 'none'"));
const {generate,activation}=await import('data:text/javascript;base64,'+Buffer.from(core+'\nexport {generate,activation};').toString('base64'));
const pem='-----BEGIN CERTIFICATE-----\nU1lOVEhFVElDLU9OTFk=\n-----END CERTIFICATE-----';
let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
const reject=async f=>{await assert.rejects(f);checks++};
const epoch=Date.now();
const pack=await generate(pem,epoch-120000);
const {config,proof,sql}=pack;
eq(config.until-config.start,300000);
eq(config.start,epoch);
eq(new Set([config.readPassword,config.refreshPassword,proof]).size,3);
eq([config.readPassword,config.refreshPassword,proof].every(p=>/^[a-f0-9]{64}$/.test(p)),true);
eq(sql.includes(config.readPassword)||sql.includes(config.refreshPassword)||sql.includes(proof),false);
eq(Object.hasOwn(config,'proof'),false);
eq(Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof))).toString('hex'),config.proofSha256);
eq((sql.match(/SCRAM-SHA-256\$4096:/g)||[]).length,2);
await reject(()=>generate('not a certificate',epoch));
await reject(()=>generate(pem,Date.UTC(2026,11,10,23,57)));
assert.throws(()=>activation(config.start,config.until+1,'invalid','invalid'));checks++;
const common=['-X','-qAt','-v','ON_ERROR_STOP=1','-d','postgres'];
function admin(input){
 const r=spawnSync('sudo',['-u','postgres','psql',...common,'-c','SET SESSION AUTHORIZATION mmh_v2112_lifecycle_executor','-f','-'],{input,encoding:'utf8',timeout:25000});
 return {status:r.status,output:r.stdout?.trim()??''};
}
function login(kind,password,query){
 const r=spawnSync('psql',[...common,'-h','127.0.0.1','-p',process.env.MMH_QA_PORT,'-U','mmh_board_v2112_'+kind+'_login_qa','-c',query],{env:{...process.env,PGPASSWORD:password,PGCONNECT_TIMEOUT:'3'},encoding:'utf8',timeout:10000});
 return {status:r.status,output:r.stdout?.trim()??''};
}
const early=await generate(pem,Date.now()+60000);
eq(admin(early.sql).status!==0,true);
eq(login('read',early.config.readPassword,'SELECT 1').status!==0,true);
const stale=await generate(pem,epoch-720000);
eq(admin(stale.sql).status!==0,true);
eq(login('read',config.readPassword,'SELECT 1').status!==0,true);
const done=admin(sql);
eq(done.status,0);eq(done.output,'one_shot_qa_activation_committed');
eq(admin(sql).status!==0,true);
eq(login('read','0'.repeat(64),'SELECT 1').status!==0,true);
eq(login('read',config.refreshPassword,'SELECT 1').status!==0,true);
eq(login('read',config.readPassword,'SELECT session_user').output,'mmh_board_v2112_read_login_qa');
eq(login('refresh',config.refreshPassword,'SELECT session_user').output,'mmh_board_v2112_refresh_login_qa');
eq(login('read',config.readPassword,"SELECT mmh_board_v2112_qa.claim_source('gold')").status!==0,true);
eq(login('refresh',config.refreshPassword,'SELECT mmh_board_v2112_qa.read_board()').status!==0,true);
eq(login('read',config.readPassword,'SELECT * FROM mmh_board_v2112_qa.slot').status!==0,true);
eq(login('refresh',config.refreshPassword,"SELECT mmh_board_v2112_qa.claim_source('crypto')").output,'');
eq(login('refresh',config.refreshPassword,"SELECT mmh_board_v2112_qa.claim_source('gold')").output,'1');
eq(login('refresh',config.refreshPassword,"SELECT mmh_board_v2112_qa.claim_source('gold')").output,'');
console.log(JSON.stringify({checks,scope:'exact offline HTML core, actual disposable SCRAM logins, stale and replay rejection; no hosted credentials or requests'}));
