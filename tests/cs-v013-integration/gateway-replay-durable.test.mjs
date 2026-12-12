// Local-only SQLite persistence fixture. Not a production adapter or PG acceptance.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createReplayAdmission } from './gateway-replay-adapter.mjs';
const clock=()=>10000*1000;
const makeInput=n=>({nonce:n.toString(16).padStart(32,'0'),expiresAt:10017});
function open(file){
 const db=new DatabaseSync(file);
 db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
 return db;
}
function adapter(db,transform=x=>x){
 const insert=db.prepare('INSERT INTO consumed(nonce,expires_at) VALUES (?,?) ON CONFLICT(nonce) DO NOTHING RETURNING nonce,expires_at');
 return createReplayAdmission({enabled:true,clock,consumeCommitted:async({nonce,expiresAt})=>{
  // Single autocommitted statement, no retry, no deletion or cleanup policy.
  const row=insert.get(nonce,expiresAt);
  return transform({consumed:!!row,nonce:row?.nonce??nonce,expiresAt:row?.expires_at??expiresAt});
 }});
}
if(process.argv[2]==='--child'){
 const db=open(process.argv[3]);try{console.log(JSON.stringify(await adapter(db)(makeInput(Number(process.argv[4])))));}finally{db.close()}
}else{
 const dir=mkdtempSync(join(tmpdir(),'mmh-replay-'));const file=join(dir,'fixture.sqlite');let db;
 let passed=0;const ck=x=>{assert.ok(x);passed++};
 const child=n=>new Promise((resolve,reject)=>{
  const proc=spawn(process.execPath,[fileURLToPath(import.meta.url),'--child',file,String(n)],{stdio:['ignore','pipe','pipe']});let out='',err='';
  proc.stdout.on('data',x=>out+=x);proc.stderr.on('data',x=>err+=x);proc.on('error',reject);
  proc.on('close',code=>{try{if(code!==0)throw Error(err);resolve(JSON.parse(out))}catch(e){reject(e)}});
 });
 try{
  db=open(file);db.exec('CREATE TABLE consumed(nonce TEXT PRIMARY KEY NOT NULL, expires_at INTEGER NOT NULL) STRICT;');
  ck(await adapter(db)(makeInput(1)));ck(!await adapter(db)(makeInput(1)));
  db.close();db=open(file);ck(!await adapter(db)(makeInput(1)));ck(!(await child(1)));
  const race=await Promise.all(Array.from({length:6},()=>child(2)));ck(race.filter(Boolean).length===1);
  ck(race.filter(x=>x===false).length===5);ck(!await adapter(db)(makeInput(2)));
  const different=await Promise.all([child(3),child(4),child(5)]);ck(different.every(x=>x===true));
  let attempts=0;ck(!await adapter(db,()=>{attempts++;throw Error('response lost after commit')})(makeInput(6)));ck(attempts===1);
  db.close();db=open(file);ck(!(await child(6)));ck(!await adapter(db)(makeInput(6)));
  ck(!await adapter(db)({...makeInput(1),expiresAt:10018}));
  ck(!await adapter(db)({...makeInput(7),nonce:'invalid'}));
  ck(db.prepare('SELECT count(*) AS n FROM consumed').get().n===6);
  ck(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok');
  db.close();db=null;
  const closed=await child(8);ck(closed===true);ck((await child(8))===false);
  console.log(JSON.stringify({passed,node:process.version,store:'local file-backed SQLite',concurrentProcesses:6,liveService:false}));
 }finally{if(db)db.close();rmSync(dir,{recursive:true,force:true})}
}
