// Default-closed HTTP boundary for the isolated staff service. No listener.
// Trusted platform context must come from a separately reviewed server gateway.
const routes=['login','mfa','status','logout','threads','history','send','read'].map(x=>'/staff/api/'+x);
const authRoutes=new Set(routes.slice(0,4));
const names={'__Host-mmh_staff_pending':'pendingCookie','__Host-mmh_staff':'staffCookie'};
const opaque=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(x);
const out=(status,body,cookies=[])=>({status,body,cookies,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
function parseCookies(raw){
 if(typeof raw!=='string'||raw.length>8192)return null;
 const result={pendingCookie:null,staffCookie:null},seen=new Set();
 for(const part of raw.split(';')){
  const i=part.indexOf('=');if(i<1)continue;
  const name=part.slice(0,i).trim(),value=part.slice(i+1).trim();
  if(!Object.hasOwn(names,name))continue;
  if(seen.has(name)||!opaque(value))return null;
  seen.add(name);result[names[name]]=value;
 }
 return result;
}
function createStaffHttpBoundary({enabled=false,approvedRuntime=false,origin,service,attestTransport,readBody}={}){
 // Restrict candidate to canonical HTTPS DNS origin, without ports or paths.
 const ready=enabled===true&&approvedRuntime===true&&typeof origin==='string'&&origin.length<=260&&/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin)&&[service,attestTransport,readBody].every(x=>typeof x==='function');
 const unavailable=()=>out(503,{error:'service_unavailable'}),denied=()=>out(403,{error:'access_denied'}),invalid=()=>out(400,{error:'invalid_request'});
 return async function handle(req,platformContext){
  if(!ready)return unavailable();
  try{
   if(!req||typeof req.url!=='string'||typeof req.headers?.get!=='function')return invalid();
   const path=routes.find(x=>req.url===origin+x);if(!path)return out(404,{error:'not_found'});
   if(req.method!=='POST'||req.headers.get('Origin')!==origin)return denied();
   if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('Content-Type')||'')||req.headers.get('Content-Encoding'))return invalid();
   const max=authRoutes.has(path)?4096:8192,len=req.headers.get('Content-Length');
   if(len!==null&&(!/^\d{1,6}$/.test(len)||Number(len)>max))return out(413,{error:'invalid_request'});
   const cookies=parseCookies(req.headers.get('Cookie')||'');if(!cookies)return denied();
   // Do not infer client address from forwarding headers or client data.
   const transport=await attestTransport(req,platformContext);
   if(transport?.trusted!==true||typeof transport.ipKey!=='string'||!transport.ipKey||transport.ipKey.length>45||!/^[0-9a-fA-F:.]+$/.test(transport.ipKey))return denied();
   const b=await readBody(req,max,2000);
   if(!b||b.ok!==true||typeof b.text!=='string'||b.text.length>max||!Number.isInteger(b.bytes)||b.bytes<0||b.bytes>max||(len!==null&&Number(len)!==b.bytes))return invalid();
   const res=await service({path,method:'POST',origin,contentType:'application/json',body:b.text,...cookies,transport:Object.freeze({trusted:true,ipKey:transport.ipKey})});
   if(!res||![200,400,403,404,409,429,503].includes(res.status)||!res.body||typeof res.body!=='object'||Array.isArray(res.body))return unavailable();
   const cs=res.cookies??[];
   if(!Array.isArray(cs)||cs.length>2||cs.some(c=>typeof c!=='string'||!/^__Host-mmh_staff(?:_pending)?=(?:[A-Za-z0-9_-]{32,128}; Path=\/; Secure; HttpOnly; SameSite=Strict|; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=0)$/.test(c))||new Set(cs.map(c=>c.split('=')[0])).size!==cs.length||cs.length&&!authRoutes.has(path))return unavailable();
   const json=JSON.stringify(res.body);if(typeof json!=='string'||json.length>180000)return unavailable();
   return out(res.status,JSON.parse(json),cs);
  }catch{return unavailable()}
 };
}
async function readFetchBody(req,max,timeoutMs){
 if(!req?.body||!Number.isInteger(max)||max<1||max>8192||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>2000)return {ok:false};
 let reader,timer,bytes=0,text='';
 try{
  reader=req.body.getReader();const decoder=new TextDecoder('utf-8',{fatal:true});
  const read=async()=>{while(true){const p=await reader.read();if(p.done)return {ok:true,text:text+decoder.decode(),bytes};if(!(p.value instanceof Uint8Array))return {ok:false};bytes+=p.value.byteLength;if(bytes>max)return {ok:false};text+=decoder.decode(p.value,{stream:true})}};
  return await Promise.race([read(),new Promise(resolve=>{timer=setTimeout(()=>resolve({ok:false}),timeoutMs)})]);
 }catch{return {ok:false}}
 finally{clearTimeout(timer);if(reader){try{void reader.cancel().catch(()=>{})}catch{}try{reader.releaseLock()}catch{}}}
}
function toFetchResponse(result){
 const headers=new Headers(result.headers);
 for(const cookie of result.cookies)headers.append('Set-Cookie',cookie);
 return new Response(JSON.stringify(result.body),{status:result.status,headers});
}
export {createStaffHttpBoundary,readFetchBody,toFetchResponse};
