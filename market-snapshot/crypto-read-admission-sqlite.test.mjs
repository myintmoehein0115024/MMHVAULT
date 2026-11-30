// Local disposable SQLite persistence fixture; no cloud, real quotes or production bindings.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAtomicReadStore} from './crypto-atomic-store.mjs';
import {createReadAdmission} from './crypto-read-admission.mjs';
import {createQuoteReadInterface} from './crypto-read-interface.mjs';
const dir=mkdtempSync(join(tmpdir(),'mmh-read-admission-'));
const day=86400000,key='crypto-read-budget-v1';
let now=60*day,gets=0,puts=0,queries=0,latest=0,db,queue;
const policy={verified:true,dailyReadLimit:4,dailyHistoryRows:20,maxHistoryRowsPerRead:10};
function open(){
 db=new DatabaseSync(join(dir,'fixture.sqlite'));
 db.exec('CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL); CREATE TABLE IF NOT EXISTS fixture_history(at INTEGER PRIMARY KEY,price REAL NOT NULL)');
 queue=Promise.resolve();
 const store=createAtomicReadStore({transaction(fn){const task=queue.then(async()=>{
  db.exec('BEGIN IMMEDIATE');
  try{const result=await fn({get:async k=>{gets++;const row=db.prepare('SELECT v FROM kv WHERE k=?').get(k);return row?JSON.parse(row.v):undefined},put:async(k,v)=>{puts++;db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,JSON.stringify(v))}});db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}
 });queue=task.catch(()=>{});return task}});
 const admitRead=createReadAdmission({store,policy,clock:()=>now});
 return createQuoteReadInterface({admitRead,publicationVerified:true,historyPublicationVerified:true,service:{readPublic:async()=>{latest++;return {version:1}}},historyReader:{readHistory:async({symbol,range})=>{queries++;return {symbol,range,unit:'USDT',observations:db.prepare('SELECT at AS time,price FROM fixture_history ORDER BY at LIMIT 10').all()}}}});
}
const hist=()=>new Request('https://fixture.invalid/v1/crypto-reference/history/TESTUSDT/24H');
const req=()=>new Request('https://fixture.invalid/v1/crypto-reference');
try{
 let handle=open();
 assert.equal((await handle(hist())).status,503);
 assert.equal(queries,0);assert.equal(puts,0);
 db.prepare('INSERT INTO kv(k,v) VALUES(?,?)').run(key,JSON.stringify({version:1,day:60,lastAt:now,reads:0,historyRows:0}));
 db.prepare('INSERT INTO fixture_history(at,price) VALUES(?,?)').run(now,1);
 const before=gets;
 const burst=await Promise.all(Array.from({length:30},()=>handle(hist())));
 assert.equal(burst.filter(r=>r.status===200).length,2);
 assert.equal(burst.filter(r=>r.status===503).length,28);
 assert.equal(queries,2);assert.equal(puts,2);assert.equal(gets-before,2);
 assert.deepEqual((await burst.find(r=>r.status===200).json()).observations,[{time:now,price:1}]);
 db.close();db=null;handle=open();
 assert.equal((await handle(hist())).status,503);assert.equal(queries,2);
 assert.equal((await handle(req())).status,200);
 assert.equal((await handle(req())).status,200);
 assert.equal((await handle(req())).status,503);assert.equal(latest,2);
 db.close();db=null;handle=open();
 assert.equal((await handle(req())).status,503);
 now+=day;
 assert.equal((await handle(hist())).status,200);assert.equal(queries,3);
 const ledger=JSON.parse(db.prepare('SELECT v FROM kv WHERE k=?').get(key).v);
 assert.deepEqual(ledger,{version:1,day:61,lastAt:now,reads:1,historyRows:10});
 assert.equal(puts,5);assert.equal(gets,8);
 console.log(JSON.stringify({fixture:'local SQLite',admissionSelects:gets,admissionUpserts:puts,historyQueries:queries,latestFixtureReads:latest,burstDenied:28,cloudUsageMeasured:false}));
}finally{db?.close();rmSync(dir,{recursive:true,force:true})}
