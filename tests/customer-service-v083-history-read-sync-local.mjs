import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash, randomBytes, createHmac, timingSafeEqual} from 'node:crypto';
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
 const db=new DatabaseSync(path);db.exec('PRAGMA foreign_keys=ON');const cursorKey=randomBytes(32);
 const get=(s,...a)=>db.prepare(s).get(...a),all=(s,...a)=>db.prepare(s).all(...a),run=(s,...a)=>db.prepare(s).run(...a);
 function tx(f){db.exec('BEGIN IMMEDIATE');try{const r=f();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
 function setup(){db.exec(`CREATE TABLE actor(id TEXT PRIMARY KEY,role TEXT NOT NULL,epoch INTEGER NOT NULL,active INTEGER NOT NULL);
 CREATE TABLE session(digest TEXT PRIMARY KEY,actor TEXT NOT NULL REFERENCES actor(id),epoch INTEGER NOT NULL,expires INTEGER NOT NULL,revoked INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE thread(id TEXT PRIMARY KEY,member TEXT NOT NULL REFERENCES actor(id),staff TEXT REFERENCES actor(id),rev INTEGER NOT NULL,active INTEGER NOT NULL);
 CREATE TABLE message(thread TEXT NOT NULL REFERENCES thread(id),seq INTEGER NOT NULL,actor TEXT NOT NULL REFERENCES actor(id),kind TEXT NOT NULL,body TEXT NOT NULL,epoch INTEGER NOT NULL,op TEXT NOT NULL,PRIMARY KEY(thread,seq),UNIQUE(actor,epoch,thread,op));
 CREATE TABLE receipt(actor TEXT NOT NULL,epoch INTEGER NOT NULL,thread TEXT NOT NULL,op TEXT NOT NULL,hash TEXT NOT NULL,seq INTEGER NOT NULL,PRIMARY KEY(actor,epoch,thread,op));
 CREATE TABLE audit(thread TEXT NOT NULL,seq INTEGER NOT NULL,actor TEXT NOT NULL,PRIMARY KEY(thread,seq));
 CREATE TABLE quota(period TEXT NOT NULL,subject TEXT NOT NULL,used INTEGER NOT NULL CHECK(used>=0 AND used<=190),PRIMARY KEY(period,subject));
 CREATE TABLE pending(actor TEXT NOT NULL,epoch INTEGER NOT NULL,thread TEXT NOT NULL,op TEXT NOT NULL,hash TEXT NOT NULL,seq INTEGER NOT NULL,PRIMARY KEY(actor,thread));
 CREATE TABLE intent(actor TEXT NOT NULL,epoch INTEGER NOT NULL,thread TEXT NOT NULL,op TEXT NOT NULL,hash TEXT NOT NULL,rev INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN ('prepared','committed','aborted')),PRIMARY KEY(actor,thread,op));
 CREATE UNIQUE INDEX intent_active ON intent(actor,thread) WHERE state='prepared';
 CREATE TABLE read_position(actor TEXT NOT NULL REFERENCES actor(id),epoch INTEGER NOT NULL,thread TEXT NOT NULL REFERENCES thread(id),seq INTEGER NOT NULL CHECK(seq>0),PRIMARY KEY(actor,epoch,thread));
 INSERT INTO actor VALUES('m1','member',1,1),('m2','member',1,1),('s1','staff',1,1),('s2','staff',1,1);
 INSERT INTO thread VALUES('t1','m1','s1',1,1),('t2','m2','s2',1,1);`)}
 // Test harness issuance only: represents already-admitted fixture actors; NOT an MFA verifier.
 function fixtureSession(actor,expires=1100){if(mode!=='synthetic-only')throw Error('closed');const a=get('SELECT epoch FROM actor WHERE id=? AND active=1',actor);if(!a)throw Error('fixture');const token=randomBytes(32).toString('hex');run('INSERT INTO session(digest,actor,epoch,expires) VALUES(?,?,?,?)',digest(token),actor,a.epoch,expires);return token}
 function authorize(req,thread,now){const token=req.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];if(!token)return null;return get(`SELECT a.id,a.role,a.epoch,t.rev FROM session s JOIN actor a ON a.id=s.actor JOIN thread t ON t.id=? WHERE s.digest=? AND s.epoch=a.epoch AND s.revoked=0 AND s.expires>? AND a.active=1 AND t.active=1 AND ((a.role='member' AND t.member=a.id) OR (a.role='staff' AND t.staff=a.id))`,thread,digest(token),now)}
 // Cursors are local runtime capabilities, not identities; auth is rechecked for every request.
 const cursorMac=payload=>createHmac('sha256',cursorKey).update(payload).digest('base64url');
 function cursor(req,a,t,before,limit){const payload=Buffer.from(JSON.stringify([digest(req.headers.get('authorization')),a.id,a.epoch,t,a.rev,before,limit])).toString('base64url');return payload+'.'+cursorMac(payload)}
 function decodeCursor(value,req,a,t,limit){
  if(typeof value!=='string'||value.length>1024||!/^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.test(value))return null;
  try{const [payload,mac]=value.split('.');if(!timingSafeEqual(Buffer.from(mac),Buffer.from(cursorMac(payload))))return null;
   const x=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
   if(!Array.isArray(x)||x.length!==7||x[0]!==digest(req.headers.get('authorization'))||x[1]!==a.id||x[2]!==a.epoch||x[3]!==t||x[4]!==a.rev||!Number.isSafeInteger(x[5])||x[5]<2||x[6]!==limit)return null;
   return x[5];
  }catch{return null}
 }
 function readStatus(a,t){const seq=get('SELECT seq FROM read_position WHERE actor=? AND epoch=? AND thread=?',a.id,a.epoch,t)?.seq??0;const unread=get('SELECT count(*) n FROM message m JOIN actor author ON author.id=m.actor WHERE m.thread=? AND m.seq>? AND author.role<>?',t,seq,a.role).n;return {readThrough:seq,unread}}
 function history(req,a,t){
  const raw=req.headers.get('x-fixture-limit')??'20',token=req.headers.get('x-fixture-cursor');
  if(!/^(?:[1-9]|[1-4][0-9]|50)$/.test(raw))return out(400,'invalid');const limit=Number(raw);
  const before=token===null?null:decodeCursor(token,req,a,t,limit);
  if(token!==null&&before===null)return out(409,'stale_cursor');
  const rows=before===null?all('SELECT m.seq,m.kind,m.body,author.role AS authorRole FROM message m JOIN actor author ON author.id=m.actor WHERE m.thread=? ORDER BY m.seq DESC LIMIT ?',t,limit+1):all('SELECT m.seq,m.kind,m.body,author.role AS authorRole FROM message m JOIN actor author ON author.id=m.actor WHERE m.thread=? AND m.seq<? ORDER BY m.seq DESC LIMIT ?',t,before,limit+1);
  const more=rows.length>limit,messages=rows.slice(0,limit).reverse();
  return out(200,'ok',{revision:a.rev,messages,nextCursor:more?cursor(req,a,t,messages[0].seq,limit):null,...readStatus(a,t)});
 }
 function markRead(req,a,t){
  const seq=req.headers.get('x-fixture-seq'),rev=req.headers.get('x-fixture-revision');
  if(!/^[1-9][0-9]{0,8}$/.test(seq??'')||!/^[1-9][0-9]{0,8}$/.test(rev??''))return out(400,'invalid');
  if(Number(rev)!==a.rev)return out(409,'conflict');
  if(!get('SELECT 1 FROM message WHERE thread=? AND seq=?',t,Number(seq)))return out(400,'invalid');
  run('INSERT INTO read_position VALUES(?,?,?,?) ON CONFLICT(actor,epoch,thread) DO UPDATE SET seq=max(seq,excluded.seq)',a.id,a.epoch,t,Number(seq));
  return out(200,'ok',{revision:a.rev,...readStatus(a,t)});
 }
 function verifiedCommit(i){
  if(!i||i.state!=='committed')return null;
  const r=get('SELECT hash,seq FROM receipt WHERE actor=? AND epoch=? AND thread=? AND op=?',i.actor,i.epoch,i.thread,i.op);
  const m=get('SELECT seq,kind,body FROM message WHERE actor=? AND epoch=? AND thread=? AND op=?',i.actor,i.epoch,i.thread,i.op);
  if(!r||!m||r.hash!==i.hash||r.seq!==m.seq||digest(JSON.stringify([m.kind,m.kind==='image'?digest(png):m.body]))!==i.hash||!get('SELECT 1 FROM audit WHERE thread=? AND seq=? AND actor=?',i.thread,m.seq,i.actor))return null;
  return r;
 }
 // Trusted local worker only, no public route. All writers use the same SQLite transaction.
 function fixtureReconcile(actor,t,op){
  if(mode!=='synthetic-only')return 'denied';
  return tx(()=>{
   const i=get('SELECT * FROM intent WHERE actor=? AND thread=? AND op=?',actor,t,op);
   if(!i)return 'missing';
   const r=get('SELECT hash,seq FROM receipt WHERE actor=? AND epoch=? AND thread=? AND op=?',actor,i.epoch,t,op);
   const m=get('SELECT seq,kind,body FROM message WHERE actor=? AND epoch=? AND thread=? AND op=?',actor,i.epoch,t,op);
   const p=get('SELECT * FROM pending WHERE actor=? AND thread=? AND op=?',actor,t,op);
   if(i.state==='committed'){
    if(!verifiedCommit(i))return 'inconsistent';
    if(p&&(p.epoch!==i.epoch||p.hash!==i.hash||p.seq!==r.seq))return 'inconsistent';
    run('DELETE FROM pending WHERE actor=? AND epoch=? AND thread=? AND op=? AND hash=? AND seq=?',actor,i.epoch,t,op,i.hash,r.seq);return 'committed';
   }
   if(r||m||p)return 'inconsistent';
   if(i.state==='aborted')return 'aborted';
   // No external writes exist in this fixture. A real Storage worker needs independent terminal evidence.
   run("UPDATE intent SET state='aborted' WHERE actor=? AND thread=? AND op=? AND state='prepared'",actor,t,op);return 'aborted';
  });
 }
 async function handle(req,{now=1000,failAudit=false,loseAck=false,stopAfterPrepare=false}={}){
  if(mode!=='synthetic-only')return out(503,'closed');const u=new URL(req.url);
  if(u.origin!==origin||u.search||!['/history','/send','/receipt','/attachment','/read'].includes(u.pathname))return out(404,'not_found');
  if(req.method!=='POST'||req.headers.get('origin')!==origin)return out(403,'denied');
  const t=req.headers.get('x-fixture-thread');if(!validId(t))return out(400,'invalid');
  if(!authorize(req,t,now))return out(403,'denied');
  let b=null;if(u.pathname==='/send'){if(req.headers.get('content-type')!=='application/json'||!req.body)return out(400,'invalid');const rd=req.body.getReader();const chunks=[];let size=0;try{for(;;){const r=await rd.read();if(r.done)break;size+=r.value.byteLength;if(size>2048){await rd.cancel();return out(413,'too_large')}chunks.push(Buffer.from(r.value))}b=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return out(400,'invalid')}finally{rd.releaseLock()}}
  else if(req.body!==null)return out(400,'invalid');
  let intentHash=null;
  if(u.pathname==='/send'){
   if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).sort().join()!=='body,kind,op,rev'||!validId(b.op)||!Number.isSafeInteger(b.rev)||!['text','image'].includes(b.kind)||typeof b.body!=='string'||(b.kind==='text'?(!b.body.trim()||b.body.length>500):b.body!=='fixture-png'))return out(400,'invalid');
   intentHash=digest(JSON.stringify([b.kind,b.kind==='image'?digest(png):b.body]));
   try{const prepared=tx(()=>{
    const a=authorize(req,t,now);if(!a)return out(403,'denied');
    if(get('SELECT 1 FROM pending WHERE actor=? AND thread=?',a.id,t)||get("SELECT 1 FROM intent WHERE actor=? AND thread=? AND state='prepared'",a.id,t))return out(409,'receipt_required');
    const prior=get('SELECT * FROM intent WHERE actor=? AND thread=? AND op=?',a.id,t,b.op);
    if(prior){if(prior.epoch!==a.epoch||prior.hash!==intentHash)return out(409,'conflict');if(prior.state==='aborted')return out(409,'aborted');const r=verifiedCommit(prior);return r?out(200,'committed',{seq:r.seq}):out(409,'unknown');}
    if(b.rev!==a.rev)return out(409,'conflict');
    if(b.kind==='image'){
     const used=subject=>get('SELECT used FROM quota WHERE period=? AND subject=?','2026-12',subject)?.used??0;
     if(used('global')+png.length>190||used(a.id)+png.length>95)return out(429,'quota');
    }
    run("INSERT INTO intent VALUES(?,?,?,?,?,?,'prepared')",a.id,a.epoch,t,b.op,intentHash,b.rev);return true;
   });if(prepared!==true)return prepared;}catch{return out(409,'unknown')}
   if(stopAfterPrepare)return out(409,'unknown');
  }
  try{return tx(()=>{
   const a=authorize(req,t,now);if(!a)return out(403,'denied');
   if(u.pathname==='/history')return history(req,a,t);
   if(u.pathname==='/read')return markRead(req,a,t);
   if(u.pathname==='/attachment'){const seq=req.headers.get('x-fixture-seq');if(!/^[1-9][0-9]{0,8}$/.test(seq??''))return out(400,'invalid');const row=get("SELECT seq FROM message WHERE thread=? AND seq=? AND kind='image'",t,Number(seq));return row?new Response(new Uint8Array(png),{headers:{...headers,'Content-Type':'image/png','Content-Length':String(png.length)}}):out(404,'not_found')}
   if(u.pathname==='/receipt'){const op=req.headers.get('x-fixture-op');if(!validId(op))return out(400,'invalid');const i=get('SELECT * FROM intent WHERE actor=? AND epoch=? AND thread=? AND op=?',a.id,a.epoch,t,op),r=verifiedCommit(i);if(!r)return out(409,'unknown');const p=get('SELECT * FROM pending WHERE actor=? AND thread=? AND op=?',a.id,t,op);if(p&&(p.epoch!==a.epoch||p.hash!==i.hash||p.seq!==r.seq))return out(409,'unknown');run('DELETE FROM pending WHERE actor=? AND epoch=? AND thread=? AND op=? AND hash=? AND seq=?',a.id,a.epoch,t,op,i.hash,r.seq);return out(200,'committed',{seq:r.seq})}

   const hash=digest(JSON.stringify([b.kind,b.kind==='image'?digest(png):b.body]));const old=get('SELECT hash,seq FROM receipt WHERE actor=? AND epoch=? AND thread=? AND op=?',a.id,a.epoch,t,b.op);
   const prepared=get("SELECT * FROM intent WHERE actor=? AND thread=? AND op=? AND state='prepared'",a.id,t,b.op);
   if(!prepared||prepared.epoch!==a.epoch||prepared.hash!==hash||prepared.rev!==a.rev)return out(409,'receipt_required');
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
   run('INSERT INTO message VALUES(?,?,?,?,?,?,?)',t,seq,a.id,b.kind,b.kind==='image'?'[synthetic image]':b.body,a.epoch,b.op);
   run('INSERT INTO receipt VALUES(?,?,?,?,?,?)',a.id,a.epoch,t,b.op,hash,seq);run('UPDATE thread SET rev=? WHERE id=?',seq,t);
   if(failAudit)throw Error('private audit failure');run('INSERT INTO audit VALUES(?,?,?)',t,seq,a.id);
   run("UPDATE intent SET state='committed' WHERE actor=? AND thread=? AND op=? AND state='prepared'",a.id,t,b.op);
   if(loseAck)run('INSERT INTO pending VALUES(?,?,?,?,?,?)',a.id,a.epoch,t,b.op,hash,seq);
   return loseAck?out(409,'unknown'):out(200,'committed',{seq});
  })}catch{return out(409,'unknown')}
 }
 return {db,setup,fixtureSession,fixtureReconcile,handle,get,run,close:()=>db.close()};
}
const probe=new DatabaseSync(':memory:');const sqliteVersion=probe.prepare('SELECT sqlite_version() AS version').get().version;probe.close();
async function test(){const checks=[],check=(n,v)=>{assert.ok(v,n);checks.push(n)};const dir=mkdtempSync(join(tmpdir(),'mmh-v083-')),path=join(dir,'db.sqlite');let f=open(path,'synthetic-only');try{f.setup();const m=f.fixtureSession('m1'),other=f.fixtureSession('m2'),staff=f.fixtureSession('s1'),unassigned=f.fixtureSession('s2'),expired=f.fixtureSession('m1',1000);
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
 check('failed audit leaves durable intent',f.get("SELECT state FROM intent WHERE op='audit'").state==='prepared');
 check('failed intent blocks next send',(await call(m,'/send','t1',msg('new',3))).data.code==='receipt_required');
 f.close();f=open(path,'synthetic-only');
 check('prepared intent survives reopen',f.get("SELECT state FROM intent WHERE op='audit'").state==='prepared');
 check('trusted recovery aborts only absent write',f.fixtureReconcile('m1','t1','audit')==='aborted');
 check('aborted operation cannot resend',(await call(m,'/send','t1',msg('audit',3))).data.code==='aborted');
 check('repeat recovery idempotent',f.fixtureReconcile('m1','t1','audit')==='aborted');
 check('image committed with lost ack',(await f.handle(req(m,'/send','t1',msg('image',3,'image','fixture-png')),{loseAck:true})).status===409&&f.get('SELECT count(*) n FROM message').n===3);
 f.close();f=open(path,'synthetic-only');check('pending survives reopen',(await call(m,'/send','t1',msg('new',4))).data.code==='receipt_required');
 check('duplicate pending cannot bypass',(await call(m,'/send','t1',msg('image',3,'image','fixture-png'))).data.code==='receipt_required');
 check('other receipt cannot clear pending',(await call(staff,'/receipt','t1',null,{'x-fixture-op':'image'})).status===409&&f.get('SELECT count(*) n FROM pending').n===1);
 check('receipt with inconsistent pending digest blocked',(()=>{f.run("UPDATE pending SET hash='bad' WHERE op='image'");return true})()&&(await call(m,'/receipt','t1',null,{'x-fixture-op':'image'})).status===409&&f.get('SELECT count(*) n FROM pending').n===1);
 f.run("UPDATE pending SET hash=(SELECT hash FROM intent WHERE op='image') WHERE op='image'");
 check('receipt survives reopen',(await call(m,'/receipt','t1',null,{'x-fixture-op':'image'})).data.seq===4);
 check('receipt clears only own pending',f.get('SELECT count(*) n FROM pending').n===0);
 check('stored byte charge',f.get("SELECT used FROM quota WHERE subject='global'").used===95&&f.get("SELECT used FROM quota WHERE subject='m1'").used===95);
 check('duplicate image no extra charge',(await call(m,'/send','t1',msg('image',3,'image','fixture-png'))).data.seq===4&&f.get("SELECT used FROM quota WHERE subject='global'").used===95);
 check('actor cap blocks fresh image',(await call(m,'/send','t1',msg('more',4,'image','fixture-png'))).status===429);
 check('image audit failure rolls charge back',(await f.handle(req(staff,'/send','t1',msg('bad-image',4,'image','fixture-png')),{failAudit:true})).status===409&&f.get("SELECT used FROM quota WHERE subject='global'").used===95&&!f.get("SELECT used FROM quota WHERE subject='s1'"));
 check('failed image intent recoverable without charge',f.fixtureReconcile('s1','t1','bad-image')==='aborted'&&f.get("SELECT used FROM quota WHERE subject='global'").used===95);
 check('other actor permitted image',(await f.handle(req(other,'/send','t2',msg('other-image',1,'image','fixture-png')),{loseAck:true})).status===409&&f.get("SELECT used FROM quota WHERE subject='global'").used===190);
 check('global cap blocks staff image',(await call(staff,'/send','t1',msg('staff-image',4,'image','fixture-png'))).status===429);
 check('wrong op cannot clear gate',(await call(other,'/receipt','t2',null,{'x-fixture-op':'missing'})).status===409&&f.get('SELECT count(*) n FROM pending').n===1);
 f.run('UPDATE actor SET epoch=epoch+1 WHERE id=?','m2');const newerOther=f.fixtureSession('m2');
 check('new epoch does not bypass gate',(await call(newerOther,'/send','t2',msg('fresh',2))).data.code==='receipt_required');
 check('new epoch cannot recover old receipt',(await call(newerOther,'/receipt','t2',null,{'x-fixture-op':'other-image'})).status===409&&f.get('SELECT count(*) n FROM pending').n===1);
 check('wrong owner recovery denied by scope',f.fixtureReconcile('m1','t2','other-image')==='missing');
 check('old epoch committed intent reconciled by worker',f.fixtureReconcile('m2','t2','other-image')==='committed'&&f.get('SELECT count(*) n FROM pending').n===0);
 check('old operation cannot be replayed in new epoch',(await call(newerOther,'/send','t2',msg('other-image',2,'image','fixture-png'))).data.code==='conflict');
 check('new epoch text after safe reconciliation',(await call(newerOther,'/send','t2',msg('fresh',2))).data.seq===3);
 check('other actor receipt unknown',(await call(staff,'/receipt','t1',null,{'x-fixture-op':'image'})).status===409);
 const img=await f.handle(req(staff,'/attachment','t1',null,{'x-fixture-seq':'4'}));check('actual fixture PNG bytes and no-store',img.status===200&&img.headers.get('cache-control').includes('no-store')&&digest(Buffer.from(await img.arrayBuffer()))===digest(png));
 check('other member image denied',(await call(other,'/attachment','t1',null,{'x-fixture-seq':'4'})).status===403);
 check('text not attachment',(await call(m,'/attachment','t1',null,{'x-fixture-seq':'2'})).status===404);
 f.run('UPDATE thread SET staff=?,rev=rev+1 WHERE id=?','s2','t1');check('old staff revoked by reassignment',(await call(staff,'/history')).status===403);check('new staff assigned',(await call(unassigned,'/history')).status===200);
 f.run('UPDATE actor SET epoch=epoch+1 WHERE id=?','m1');check('old epoch rejected',(await call(m,'/receipt','t1',null,{'x-fixture-op':'image'})).status===403);
 const fresh=f.fixtureSession('m1');check('new epoch cannot read old receipt',(await call(fresh,'/receipt','t1',null,{'x-fixture-op':'image'})).status===409);
 f.run('UPDATE session SET revoked=1 WHERE digest=?',digest(fresh));check('session logout denied',(await call(fresh,'/history')).status===403);
 check('other thread intact',(await call(newerOther,'/history','t2')).data.messages.length===2);
 check('interruption after intent',(await f.handle(req(newerOther,'/send','t2',msg('interrupted',3)),{stopAfterPrepare:true})).status===409);
 check('no message from interrupted intent',!f.get("SELECT seq FROM message WHERE op='interrupted'"));
 f.close();f=open(path,'synthetic-only');
 check('restart pending intent blocks send',(await call(newerOther,'/send','t2',msg('next',3))).data.code==='receipt_required');
 check('trusted local abort',f.fixtureReconcile('m2','t2','interrupted')==='aborted');
 check('no late replay',(await call(newerOther,'/send','t2',msg('interrupted',3))).data.code==='aborted');
 check('new operation after abort',(await call(newerOther,'/send','t2',msg('next',3))).data.seq===4);
 f.run("UPDATE intent SET hash='bad' WHERE op='other-image'");
 check('mismatched committed evidence blocked',f.fixtureReconcile('m2','t2','other-image')==='inconsistent');
 check('corrupted evidence cannot satisfy duplicate',(await call(newerOther,'/send','t2',msg('other-image',1,'image','fixture-png'))).status===409);
 f.run("UPDATE intent SET hash='bad' WHERE op='next'");
 check('corrupted current receipt denied',(await call(newerOther,'/receipt','t2',null,{'x-fixture-op':'next'})).status===409);
 check('audit exactly one per committed message',f.get('SELECT count(*) n FROM audit').n===6);
 // Isolated new thread; actual sends through the same local handler.
 f.run("INSERT INTO thread VALUES('t3','m2','s2',1,1)");
 for(let i=0;i<55;i++){const r=await call(i%2?unassigned:newerOther,'/send','t3',msg('page-'+i,i+1,'text','fixture '+i));assert.equal(r.status,200);}
 const first=(await call(newerOther,'/history','t3')).data;
 check('latest 20 ascending',first.messages.length===20&&first.messages[0].seq===37&&first.messages.at(-1).seq===56&&first.revision===56&&!!first.nextCursor);
 check('minimal role projection',first.messages.every(x=>Object.keys(x).sort().join()==='authorRole,body,kind,seq'&&['member','staff'].includes(x.authorRole)));
 const older=(await call(newerOther,'/history','t3',null,{'x-fixture-cursor':first.nextCursor})).data;
 const oldest=(await call(newerOther,'/history','t3',null,{'x-fixture-cursor':older.nextCursor})).data;
 check('55 messages across pages no gap or duplicate',[...oldest.messages,...older.messages,...first.messages].every((x,i)=>x.seq===i+2)&&oldest.messages.length===15&&oldest.nextCursor===null);
 const max=(await call(newerOther,'/history','t3',null,{'x-fixture-limit':'50'})).data;
 check('maximum page bounded',max.messages.length===50&&!!max.nextCursor);
 check('invalid page size denied',(await call(newerOther,'/history','t3',null,{'x-fixture-limit':'51'})).status===400);
 const cursorHeader={'x-fixture-cursor':first.nextCursor};
 check('tampered cursor denied',(await call(newerOther,'/history','t3',null,{'x-fixture-cursor':first.nextCursor.replace(/.$/,c=>c==='A'?'B':'A')})).data.code==='stale_cursor');
 check('changed page limit denied',(await call(newerOther,'/history','t3',null,{...cursorHeader,'x-fixture-limit':'10'})).status===409);
 check('cross thread cursor denied',(await call(newerOther,'/history','t2',null,cursorHeader)).status===409);
 check('other authorized actor cursor denied',(await call(unassigned,'/history','t3',null,cursorHeader)).status===409);
 const device=f.fixtureSession('m2');
 check('other session cursor denied',(await call(device,'/history','t3',null,cursorHeader)).status===409);
 check('initial unread opposite role',first.unread===27&&first.readThrough===0);
 const read=(token,seq,rev=56)=>call(token,'/read','t3',null,{'x-fixture-seq':String(seq),'x-fixture-revision':String(rev)});
 check('mark read actual sequence',(await read(newerOther,40)).data.readThrough===40);
 check('other device same epoch sync',(await call(device,'/history','t3')).data.readThrough===40);
 check('read position monotonic',(await read(device,20)).data.readThrough===40);
 check('future sequence denied',(await read(device,57)).status===400);
 check('stale read revision denied',(await read(device,56,55)).status===409);
 check('other actor read position independent',(await call(unassigned,'/history','t3')).data.readThrough===0);
 check('unread recomputed after marking',(await call(device,'/history','t3')).data.unread===8);
 check('new message invalidates cursor',(await call(unassigned,'/send','t3',msg('page-new',56))).status===200&&(await call(newerOther,'/history','t3',null,cursorHeader)).status===409);
 const after=(await call(device,'/history','t3')).data;
 f.close();f=open(path,'synthetic-only');
 check('read position survives reopen',(await call(device,'/history','t3')).data.readThrough===40);
 check('runtime key rotation invalidates old cursor',(await call(device,'/history','t3',null,{'x-fixture-cursor':after.nextCursor})).status===409);
 f.run("UPDATE thread SET staff='s1',rev=rev+1 WHERE id='t3'");
 check('reassigned staff loses history and read access',(await call(unassigned,'/history','t3')).status===403&&(await read(unassigned,40,58)).status===403);
 f.run("UPDATE actor SET epoch=epoch+1 WHERE id='m2'");const reset=f.fixtureSession('m2');
 check('revoked device cannot mark read',(await read(device,56,58)).status===403);
 check('new epoch begins separate read position',(await call(reset,'/history','t3')).data.readThrough===0);
 }finally{f.close();rmSync(dir,{recursive:true,force:true})}check('temporary database removed',!existsSync(dir));console.log(JSON.stringify({passed:checks.length,checks,node:process.version,sqlite:DatabaseSync?sqliteVersion:'unknown'}));}
await test();
