import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash, randomBytes} from 'node:crypto';
import {mkdtempSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
// Local synthetic integration only. No HTTP listener, real authentication, or Storage API.
const origin='https://fixture.invalid', digest=v=>createHash('sha256').update(v).digest('hex');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJklEQVR4nGMUUDBgoCVgoqnpoxaMWjBqwagFoxaMWjBqwagFVAMAS7QAkK7bklAAAAAASUVORK5CYII=','base64');
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff'};
const out=(status,code,extra={})=>new Response(JSON.stringify({code,...extra}),{status,headers:{...headers,'Content-Type':'application/json'}});
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
function open(path,mode='closed'){
 const db=new DatabaseSync(path);db.exec('PRAGMA foreign_keys=ON');
 const get=(s,...a)=>db.prepare(s).get(...a),all=(s,...a)=>db.prepare(s).all(...a),run=(s,...a)=>db.prepare(s).run(...a);
 function tx(f){db.exec('BEGIN IMMEDIATE');try{const r=f();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
 function setup(){db.exec(`CREATE TABLE actor(id TEXT PRIMARY KEY,role TEXT NOT NULL,epoch INTEGER NOT NULL,active INTEGER NOT NULL);
 CREATE TABLE session(digest TEXT PRIMARY KEY,actor TEXT NOT NULL REFERENCES actor(id),epoch INTEGER NOT NULL,expires INTEGER NOT NULL,revoked INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE thread(id TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES actor(id),staff TEXT REFERENCES actor(id),rev INTEGER NOT NULL,active INTEGER NOT NULL);
 CREATE TABLE message(thread TEXT NOT NULL REFERENCES thread(id),seq INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES actor(id),kind TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(thread,seq));
 CREATE TABLE receipt(actor TEXT NOT NULL,epoch INTEGER NOT NULL,thread TEXT NOT NULL,op TEXT NOT NULL,hash TEXT NOT NULL,seq INTEGER NOT NULL,PRIMARY KEY(actor,epoch,thread,op));
 CREATE TABLE audit(thread TEXT NOT NULL,seq INTEGER NOT NULL,actor TEXT NOT NULL,PRIMARY KEY(thread,seq));
 CREATE TABLE quota(period TEXT NOT NULL,subject TEXT NOT NULL,used INTEGER NOT NULL CHECK(used>=0 AND used<=190),PRIMARY KEY(period,subject));
 CREATE TABLE pending(actor TEXT NOT NULL,epoch INTEGER NOT NULL,thread TEXT NOT NULL,op TEXT NOT NULL,hash TEXT NOT NULL,seq INTEGER NOT NULL,PRIMARY KEY(actor,thread));
 INSERT INTO actor VALUES('m1','member',1,1),('m2','member',1,1),('s1','staff',1,1),('s2','staff',1,1);
 INSERT INTO thread VALUES('t1','m1','s1',1,1),('t2','m2','s2',1,1);`)}
 // Test harness issuance only: represents already-admitted fixture actors; NOT an MFA verifier.
 function fixtureSession(actor,expires=1100){if(mode!=='synthetic-only')throw Error('closed');const a=get('SELECT epoch FROM actor WHERE id=? AND active=1',actor);if(!a)throw Error('fixture');const token=randomBytes(32).toString('hex');run('INSERT INTO session(digest,actor,epoch,expires) VALUES(?,?,?,?)',digest(token),actor,a.epoch,expires);return token}
 function authorize(req,thread,now){const token=req.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];if(!token)return null;return get(`SELECT a.id,a.role,a.epoch,t.rev FROM session s JOIN actor a ON a.id=s.actor JOIN thread t ON t.id=? WHERE s.digest=? AND s.epoch=a.epoch AND s.revoked=0 AND s.expires>? AND a.active=1 AND t.active=1 AND ((a.role='member' AND t.member=a.id) OR (a.role='staff' AND t.staff=a.id))`,thread,digest(token),now)}
 async function handle(req,{now=1000,failAudit=false,loseAck=false}={}){
  if(mode!=='synthetic-only')return out(503,'closed');const u=new URL(req.url);
  if(u.origin!==origin||u.search||!['/history','/send','/receipt','/attachment'].includes(u.pathname))return out(404,'not_found');
  if(req.method!=='POST'||req.headers.get('origin')!==origin)return out(403,'denied');
  const t=req.headers.get('x-fixture-thread');if(!validId(t))return out(400,'invalid');
  if(!authorize(req,t,now))return out(403,'denied');
  let b=null;if(u.pathname==='/send'){if(req.headers.get('content-type')!=='application/json'||!req.body)return out(400,'invalid');const rd=req.body.getReader();const chunks=[];let size=0;try{for(;;){const r=await rd.read();if(r.done)break;size+=r.value.byteLength;if(size>2048){await rd.cancel();return out(413,'too_large')}chunks.push(Buffer.from(r.value))}b=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return out(400,'invalid')}finally{rd.releaseLock()}}
  else if(req.body!==null)return out(400,'invalid');
  try{return tx(()=>{
   const a=authorize(req,t,now);if(!a)return out(403,'denied');
   if(u.pathname==='/history')return out(200,'ok',{revision:a.rev,messages:all('SELECT seq,kind,body FROM message WHERE thread=? ORDER BY seq DESC LIMIT 20',t).reverse()});
   if(u.pathname==='/attachment'){const seq=req.headers.get('x-fixture-seq');if(!/^[1-9][0-9]{0,8}$/.test(seq??''))return out(400,'invalid');const row=get("SELECT seq FROM message WHERE thread=? AND seq=? AND kind='image'",t,Number(seq));return row?new Response(new Uint8Array(png),{headers:{...headers,'Content-Type':'image/png','Content-Length':String(png.length)}}):out(404,'not_found')}
   if(u.pathname==='/receipt'){const op=req.headers.get('x-fixture-op');if(!validId(op))return out(400,'invalid');const r=get('SELECT seq FROM receipt WHERE actor=? AND epoch=? AND thread=? AND op=?',a.id,a.epoch,t,op);if(!r)return out(409,'unknown');run('DELETE FROM pending WHERE actor=? AND epoch=? AND thread=? AND op=? AND seq=?',a.id,a.epoch,t,op,r.seq);return out(200,'committed',{seq:r.seq})}
   if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).sort().join()!=='body,kind,op,rev'||!validId(b.op)||!Number.isSafeInteger(b.rev)||!['text','image'].includes(b.kind)||typeof b.body!=='string'||(b.kind==='text'?(!b.body.trim()||b.body.length>500):b.body!=='fixture-png'))return out(400,'invalid');
   const hash=digest(JSON.stringify([b.kind,b.kind==='image'?digest(png):b.body]));const old=get('SELECT hash,seq FROM receipt WHERE actor=? AND epoch=? AND thread=? AND op=?',a.id,a.epoch,t,b.op);
   const pending=get('SELECT epoch,op,hash,seq FROM pending WHERE actor=? AND thread=?',a.id,t);
   if(pending)return out(409,'receipt_required');
   if(old)return old.hash===hash?out(200,'committed',{seq:old.seq}):out(409,'conflict');
   if(b.rev!==a.rev)return out(409,'conflict');const seq=a.rev+1;
   if(b.kind==='image'){
    // Fixed trusted fixture month and caps; charge synthetic stored bytes, not provider billing.
    const period='2026-12',bytes=png.length;
    const used=subject=>get('SELECT used FROM quota WHERE period=? AND subject=?',period,subject)?.used??0;
    if(used('global')+bytes>190||used(a.id)+bytes>95)return out(429,'quota');
    for(const subject of ['global',a.id])run('INSERT INTO quota VALUES(?,?,?) ON CONFLICT(period,subject) DO UPDATE SET used=used+excluded.used',period,subject,bytes);
   }
   run('INSERT INTO message VALUES(?,?,?,?,?)',t,seq,a.id,b.kind,b.kind==='image'?'[synthetic image]':b.body);
   run('INSERT INTO receipt VALUES(?,?,?,?,?,?)',a.id,a.epoch,t,b.op,hash,seq);run('UPDATE thread SET rev=? WHERE id=?',seq,t);
   if(failAudit)throw Error('private audit failure');run('INSERT INTO audit VALUES(?,?,?)',t,seq,a.id);
   if(loseAck)run('INSERT INTO pending VALUES(?,?,?,?,?,?)',a.id,a.epoch,t,b.op,hash,seq);
   return loseAck?out(409,'unknown'):out(200,'committed',{seq});
  })}catch{return out(409,'unknown')}
 }
 return {db,setup,fixtureSession,handle,get,run,close:()=>db.close()};
}
const probe=new DatabaseSync(':memory:');const sqliteVersion=probe.prepare('SELECT sqlite_version() AS version').get().version;probe.close();
async function test(){const checks=[],check=(n,v)=>{assert.ok(v,n);checks.push(n)};const dir=mkdtempSync(join(tmpdir(),'mmh-v081-')),path=join(dir,'db.sqlite');let f=open(path,'synthetic-only');try{f.setup();const m=f.fixtureSession('m1'),other=f.fixtureSession('m2'),staff=f.fixtureSession('s1'),unassigned=f.fixtureSession('s2'),expired=f.fixtureSession('m1',1000);
 const req=(token,route,thread='t1',body=null,extra={})=>new Request(origin+route,{method:'POST',headers:{origin,'x-fixture-thread':thread,...(token?{authorization:'Bearer '+token}:{}),...(body!==null?{'content-type':'application/json'}:{}),...extra},...(body!==null?{body:JSON.stringify(body)}:{})});
 const call=async(...a)=>{const r=await f.handle(req(...a));return {status:r.status,data:await r.json()}};const msg=(op,rev,kind='text',body='synthetic message')=>({op,rev,kind,body});
 const closed=open(path);check('default closed',(await closed.handle(req(m,'/history'))).status===503);closed.close();
 check('random opaque token digest only',m.length===64&&f.get('SELECT digest FROM session WHERE digest=?',digest(m)).digest===digest(m)&&!f.get('SELECT digest FROM session WHERE digest=?',m));
 check('missing token denied',(await call(null,'/history')).status===403);check('expired token denied',(await call(expired,'/history')).status===403);
 check('wrong origin denied',(await call(m,'/history','t1',null,{origin:'https://other.invalid'})).status===403);
 check('cross member denied',(await call(other,'/history')).status===403);check('unassigned staff denied',(await call(unassigned,'/history')).status===403);
 check('assigned staff reads',(await call(staff,'/history')).status===200);
 check('unexpected body field denied',(await call(m,'/send','t1',{...msg('x',1),actor:'s1'})).status===400);
 check('stale revision denied',(await call(m,'/send','t1',msg('x',2))).status===409);
 check('member send',(await call(m,'/send','t1',msg('one',1))).data.seq===2);
 check('same op idempotent',(await call(m,'/send','t1',msg('one',1))).data.seq===2&&f.get('SELECT count(*) n FROM message').n===1);
 check('cross kind collision denied',(await call(m,'/send','t1',msg('one',2,'image','fixture-png'))).status===409);
 check('staff reply',(await call(staff,'/send','t1',msg('reply',2))).data.seq===3);
 check('audit failure unknown',(await f.handle(req(m,'/send','t1',msg('audit',3)),{failAudit:true})).status===409);
 check('audit failure rolled back',f.get('SELECT rev FROM thread WHERE id=?','t1').rev===3&&f.get('SELECT count(*) n FROM receipt').n===2);
 check('image committed with lost ack',(await f.handle(req(m,'/send','t1',msg('image',3,'image','fixture-png')),{loseAck:true})).status===409&&f.get('SELECT count(*) n FROM message').n===3);
 f.close();f=open(path,'synthetic-only');check('pending survives reopen',(await call(m,'/send','t1',msg('new',4))).data.code==='receipt_required');
 check('duplicate pending cannot bypass',(await call(m,'/send','t1',msg('image',3,'image','fixture-png'))).data.code==='receipt_required');
 check('other receipt cannot clear pending',(await call(staff,'/receipt','t1',null,{'x-fixture-op':'image'})).status===409&&f.get('SELECT count(*) n FROM pending').n===1);
 check('receipt survives reopen',(await call(m,'/receipt','t1',null,{'x-fixture-op':'image'})).data.seq===4);
 check('receipt clears only own pending',f.get('SELECT count(*) n FROM pending').n===0);
 check('stored byte charge',f.get("SELECT used FROM quota WHERE subject='global'").used===95&&f.get("SELECT used FROM quota WHERE subject='m1'").used===95);
 check('duplicate image no extra charge',(await call(m,'/send','t1',msg('image',3,'image','fixture-png'))).data.seq===4&&f.get("SELECT used FROM quota WHERE subject='global'").used===95);
 check('actor cap blocks fresh image',(await call(m,'/send','t1',msg('more',4,'image','fixture-png'))).status===429);
 check('image audit failure rolls charge back',(await f.handle(req(staff,'/send','t1',msg('bad-image',4,'image','fixture-png')),{failAudit:true})).status===409&&f.get("SELECT used FROM quota WHERE subject='global'").used===95&&!f.get("SELECT used FROM quota WHERE subject='s1'"));
 check('other actor permitted image',(await f.handle(req(other,'/send','t2',msg('other-image',1,'image','fixture-png')),{loseAck:true})).status===409&&f.get("SELECT used FROM quota WHERE subject='global'").used===190);
 check('global cap blocks staff image',(await call(staff,'/send','t1',msg('staff-image',4,'image','fixture-png'))).status===429);
 check('wrong op cannot clear gate',(await call(other,'/receipt','t2',null,{'x-fixture-op':'missing'})).status===409&&f.get('SELECT count(*) n FROM pending').n===1);
 f.run('UPDATE actor SET epoch=epoch+1 WHERE id=?','m2');const newerOther=f.fixtureSession('m2');
 check('new epoch does not bypass gate',(await call(newerOther,'/send','t2',msg('fresh',2))).data.code==='receipt_required');
 check('new epoch cannot recover old receipt',(await call(newerOther,'/receipt','t2',null,{'x-fixture-op':'other-image'})).status===409&&f.get('SELECT count(*) n FROM pending').n===1);
 check('other actor receipt unknown',(await call(staff,'/receipt','t1',null,{'x-fixture-op':'image'})).status===409);
 const img=await f.handle(req(staff,'/attachment','t1',null,{'x-fixture-seq':'4'}));check('actual fixture PNG bytes and no-store',img.status===200&&img.headers.get('cache-control').includes('no-store')&&digest(Buffer.from(await img.arrayBuffer()))===digest(png));
 check('other member image denied',(await call(other,'/attachment','t1',null,{'x-fixture-seq':'4'})).status===403);
 check('text not attachment',(await call(m,'/attachment','t1',null,{'x-fixture-seq':'2'})).status===404);
 f.run('UPDATE thread SET staff=?,rev=rev+1 WHERE id=?','s2','t1');check('old staff revoked by reassignment',(await call(staff,'/history')).status===403);check('new staff assigned',(await call(unassigned,'/history')).status===200);
 f.run('UPDATE actor SET epoch=epoch+1 WHERE id=?','m1');check('old epoch rejected',(await call(m,'/receipt','t1',null,{'x-fixture-op':'image'})).status===403);
 const fresh=f.fixtureSession('m1');check('new epoch cannot read old receipt',(await call(fresh,'/receipt','t1',null,{'x-fixture-op':'image'})).status===409);
 f.run('UPDATE session SET revoked=1 WHERE digest=?',digest(fresh));check('session logout denied',(await call(fresh,'/history')).status===403);
 check('other thread intact',(await call(newerOther,'/history','t2')).data.messages.length===1);
 check('audit exactly one per committed message',f.get('SELECT count(*) n FROM audit').n===4);
 }finally{f.close();rmSync(dir,{recursive:true,force:true})}check('temporary database removed',!existsSync(dir));console.log(JSON.stringify({passed:checks.length,checks,node:process.version,sqlite:DatabaseSync?sqliteVersion:'unknown'}));}
await test();
