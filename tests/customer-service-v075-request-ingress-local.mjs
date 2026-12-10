import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
// Offline Request/Response contract only. No listener, production identity or storage.
const cap=5*1024*1024;
const origin='https://fixture.invalid';
const routes=new Set(['/fixture/upload','/fixture/receipt']);
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(s);
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Content-Type':'application/json; charset=utf-8'};
const answer=(status,code,more={})=>new Response(JSON.stringify({code,...more}),{status,headers});
const error=code=>Object.assign(new Error(code),{code});
async function bounded(req,max,signal){
 const reader=req.body?.getReader();if(!reader)throw error('invalid');
 const chunks=[];let size=0,done=false;
 const stop=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener('abort',stop,{once:true});
 try{
  if(signal.aborted)throw error('timeout');
  for(;;){const r=await reader.read();if(signal.aborted)throw error('timeout');if(r.done){done=true;break;}if(!(r.value instanceof Uint8Array))throw error('invalid');size+=r.value.byteLength;if(size>max)throw error('too_large');chunks.push(r.value);}
  if(size===0)throw error('invalid');return Buffer.concat(chunks,size);
 }finally{signal.removeEventListener('abort',stop);if(!done)stop();reader.releaseLock();}
}
export function handler({mode='closed',authorize,admit,commit,receipt,timeoutMs=250}={}){
 return async req=>{
  if(mode!=='synthetic-only'||![authorize,admit,commit,receipt].every(f=>typeof f==='function'))return answer(503,'closed');
  const u=new URL(req.url);
  if(u.origin!==origin||u.search||!routes.has(u.pathname))return answer(404,'not_found');
  if(req.method!=='POST')return answer(405,'method');
  if(req.headers.get('origin')!==origin)return answer(403,'denied');
  const thread=req.headers.get('x-fixture-thread'),op=req.headers.get('x-fixture-op');
  if(!id(thread)||!id(op))return answer(400,'invalid');
  const signal=AbortSignal.any([req.signal,AbortSignal.timeout(timeoutMs)]);
  let ctx;try{ctx=await authorize(req,thread,signal);}catch{return answer(403,'denied');}
  if(signal.aborted)return answer(408,'timeout');
  if(!ctx)return answer(403,'denied');
  if(u.pathname==='/fixture/receipt'){
   if(req.body!==null)return answer(400,'invalid');
   try{const r=await receipt(ctx,thread,op,signal);if(signal.aborted)return answer(408,'timeout');return r?.code==='committed'&&Number.isSafeInteger(r.revision)&&r.revision>0?answer(200,'committed',{revision:r.revision}):answer(409,'unknown');}catch{return answer(503,'unavailable');}
  }
  const mime=req.headers.get('content-type'),length=req.headers.get('content-length');
  if(!['image/png','image/jpeg'].includes(mime))return answer(415,'invalid_type');
  if(length!==null&&(!/^[1-9][0-9]{0,7}$/.test(length)||Number(length)>cap))return answer(413,'too_large');
  const max=length===null?cap:Number(length);
  // Reserve worst-case bytes before reading, including failed reads. Fixture only.
  try{if(!await admit(ctx,thread,op,max,signal))return answer(429,'quota');}catch{return answer(503,'unavailable');}
  if(signal.aborted)return answer(408,'timeout');
  try{
   const bytes=await bounded(req,max,signal);
   if(length!==null&&bytes.length!==max)return answer(400,'invalid');
   const current=await authorize(req,thread,signal);
   if(signal.aborted)return answer(408,'timeout');
   if(!current||current.actor!==ctx.actor||current.epoch!==ctx.epoch||current.revision!==ctx.revision)return answer(403,'denied');
   const digest=createHash('sha256').update(bytes).digest('hex');
   // The trusted commit adapter must independently decode, scan, authorize atomically and deduplicate.
   const r=await commit(current,thread,op,{mime,bytes,digest},signal);
   if(signal.aborted)return answer(409,'unknown');
   return r?.code==='committed'&&Number.isSafeInteger(r.revision)&&r.revision>0?answer(200,'committed',{revision:r.revision}):answer(409,'unknown');
  }catch(e){if(e.code==='too_large')return answer(413,'too_large');if(e.code==='invalid')return answer(400,'invalid');if(e.code==='timeout')return answer(408,'timeout');return answer(409,'unknown');}
 };
}
async function run(){
 const checks=[];const check=(name,ok)=>{assert.ok(ok,name);checks.push(name)};
 let admitted=0,commits=0,allowed=true,epoch=1,rev=1,denyQuota=false,throwCommit=false;const records=new Map();
 const authorize=async()=>allowed?{actor:'m1',epoch,revision:rev}:null;
 const admit=async()=>{admitted++;return !denyQuota};
 const commit=async(c,t,o,data)=>{commits++;if(throwCommit)throw Error('private fixture detail');const key=JSON.stringify([c.actor,c.epoch,t,o]),old=records.get(key);if(old)return old.digest===data.digest&&old.mime===data.mime?{code:'committed',revision:old.revision}:{code:'conflict'};const r={digest:data.digest,mime:data.mime,revision:2};records.set(key,r);return {code:'committed',revision:r.revision};};
 const receipt=async(c,t,o)=>{const r=records.get(JSON.stringify([c.actor,c.epoch,t,o]));return r?{code:'committed',revision:r.revision}:{code:'unknown'}};
 const options={mode:'synthetic-only',authorize,admit,commit,receipt,timeoutMs:60};const h=handler(options);
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJklEQVR4nGMUUDBgoCVgoqnpoxaMWjBqwagFoxaMWjBqwagFVAMAS7QAkK7bklAAAAAASUVORK5CYII=','base64');
 const req=(body=png,{path='/fixture/upload',method='POST',head={},signal}={})=>new Request(origin+path,{method,headers:{origin,'x-fixture-thread':'t1','x-fixture-op':'one','content-type':'image/png',...head},...(body===null?{}:{body,duplex:'half'}),signal});
 const call=async(r,fn=h)=>{const res=await fn(r);return {status:res.status,body:await res.json(),headers:res.headers}};
 check('closed by default',(await call(req(),handler())).status===503);
 check('production disabled',(await call(req(),handler({...options,mode:'production'}))).status===503);
 check('unknown route denied',(await call(req(null,{path:'/other'}))).status===404);
 check('query rejected',(await call(req(null,{path:'/fixture/upload?a=1'}))).status===404);
 check('method denied',(await call(req(null,{method:'GET'}))).status===405);
 check('origin denied',(await call(req(png,{head:{origin:'https://other.invalid'}}))).status===403);
 check('invalid operation denied',(await call(req(png,{head:{'x-fixture-op':'../x'}}))).status===400);
 allowed=false;check('unauthorized before admission',(await call(req())).status===403&&admitted===0);allowed=true;
 check('SVG rejected',(await call(req(png,{head:{'content-type':'image/svg+xml'}}))).status===415);
 check('advertised overflow denied',(await call(req(png,{head:{'content-length':String(cap+1)}}))).status===413);
 denyQuota=true;check('quota before commit',(await call(req())).status===429&&commits===0);denyQuota=false;
 check('empty body denied',(await call(req(null))).status===400);
 check('short declared body denied',(await call(req(png,{head:{'content-length':'100'}}))).status===400);
 check('over declared length denied',(await call(req(png,{head:{'content-length':'94'}}))).status===413);
 let cancelled=false;const big=new ReadableStream({start(c){c.enqueue(new Uint8Array(8));},cancel(){cancelled=true;}});
 check('stream overflow cancelled',(await call(req(big,{head:{'content-length':'4'}}))).status===413&&cancelled);
 let hungCancelled=false;const hung=new ReadableStream({cancel(){hungCancelled=true;}});const keep=setInterval(()=>{},10);
 try{check('hung body cancelled on timeout',(await call(req(hung))).status===408&&hungCancelled);}finally{clearInterval(keep)}
 const ac=new AbortController();let abortCancelled=false;const aborting=new ReadableStream({cancel(){abortCancelled=true;}});setTimeout(()=>ac.abort(),5);
 check('client abort cancels stream',(await call(req(aborting,{signal:ac.signal}))).status===408&&abortCancelled);
 const valid=await call(req(png,{head:{'content-length':String(png.length)}}));check('valid fixture committed',valid.status===200&&valid.body.revision===2&&commits===1);
 check('minimal no-store response',Object.keys(valid.body).sort().join()==='code,revision'&&valid.headers.get('cache-control').includes('no-store'));
 check('matching duplicate one record',(await call(req())).status===200&&records.size===1);
 const changed=Buffer.from(png);changed[30]^=1;check('changed digest duplicate denied',(await call(req(changed))).status===409&&records.size===1);
 check('receipt read only',(await call(req(null,{path:'/fixture/receipt'}))).body.code==='committed'&&records.size===1);
 check('receipt with body denied',(await call(req(png,{path:'/fixture/receipt'}))).status===400);
 epoch=2;check('old epoch receipt unknown',(await call(req(null,{path:'/fixture/receipt'}))).body.code==='unknown');epoch=1;
 const stale=new ReadableStream({start(c){c.enqueue(png);rev=2;c.close();}});rev=1;let authCount=0;const staleHandler=handler({...options,authorize:async()=>({actor:'m1',epoch:1,revision:++authCount})});const before=commits;
 check('revision changes before commit',(await call(req(stale),staleHandler)).status===403&&commits===before);
 throwCommit=true;const fail=await call(req());check('ambiguous commit generic unknown',fail.status===409&&fail.body.code==='unknown'&&!JSON.stringify(fail.body).includes('private'));throwCommit=false;
 console.log(JSON.stringify({passed:checks.length,checks,node:process.version}));
}
await run();
