import assert from 'node:assert/strict';
import {createStagingConnections,createStagingAdminConnection,createStagingCredentialConnection} from './staging-connections.mjs';
const projectRef='ldivswlhtgmznzwhzsoi',ca='-----BEGIN CERTIFICATE-----\nFIXTURE ONLY\n-----END CERTIFICATE-----';
const passwords={chat:'a'.repeat(32),credential:'b'.repeat(32),rate:'c'.repeat(32),session:'d'.repeat(32)};
let passed=0,opens=0,closes=0,queries=[],mode='normal';
const ck=(a,b)=>{assert.deepEqual(a,b);passed++};
const rejects=async f=>{await assert.rejects(f,/staff_connection_unavailable/);passed++};
class Client{constructor(){opens++}on(){}async connect(){}async end(){closes++}async query(sql){queries.push(sql);if(mode==='throw')throw Error('fixture');if(mode==='missing')return {};if(mode==='rollback')return {command:'ROLLBACK'};return {command:sql.startsWith('BEGIN')?'BEGIN':sql}}}
const config=p=>()=>({projectRef,ca,passwords:p,start:1000,until:2000});
const opts={enabled:true,approvedRuntime:true,Client,clock:()=>1000,readConfig:config(passwords)};
const staff=createStagingConnections(opts),admin=createStagingAdminConnection({...opts,readConfig:config({admin:'e'.repeat(32)})}),credential=createStagingCredentialConnection({...opts,readConfig:config({credential:'b'.repeat(32)})});
const factories=[staff.connectSession,staff.connectCredential,staff.connectChat,staff.connectRate,admin.connectAdmin,credential.connectCredential];
for(const factory of factories){
 mode='normal';let db=await factory();ck((await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')).command,'BEGIN');ck((await db.query('SELECT 1')).command,'SELECT 1');ck((await db.query('COMMIT')).command,'COMMIT');await db.close();ck(opens,closes);
 for(const bad of ['missing','rollback','throw']){
  mode='normal';db=await factory();await db.query('BEGIN');mode=bad;const before=queries.length;await rejects(()=>db.query('COMMIT'));ck(queries.length,before+1);await rejects(()=>db.query('SELECT 1'));await rejects(()=>db.query('COMMIT'));ck(queries.length,before+1);await db.close();ck(opens,closes);
  mode=bad;db=await factory();const begin=queries.length;await rejects(()=>db.query('BEGIN'));await rejects(()=>db.query('SELECT 1'));ck(queries.length,begin+1);await db.close();ck(opens,closes);
 }
}
console.log(JSON.stringify({passed,opens,closes,driver:'mock',network:false,node:process.version}));
