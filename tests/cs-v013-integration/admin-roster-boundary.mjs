// Isolated Admin roster HTTP candidate, not registered as a live route.
// Must receive a same-origin request and a separately approved staging-only roster service.
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const jwt=x=>typeof x==='string'&&x.length<=8199&&/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
const shape=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys;
const page=x=>shape(x,'after,limit')&&(x.after===null||uuid(x.after))&&Number.isInteger(x.limit)&&x.limit>=1&&x.limit<=20;
const validItem=x=>shape(x,'account,enabled,epoch,id,resetPending,revision')&&uuid(x.id)&&typeof x.account==='string'&&/^[a-z0-9][a-z0-9_-]{1,31}$/.test(x.account)&&typeof x.enabled==='boolean'&&Number.isSafeInteger(x.epoch)&&x.epoch>0&&x.epoch<2147483647&&Number.isSafeInteger(x.revision)&&x.revision>=0&&x.revision<2147483647&&typeof x.resetPending==='boolean';
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive'}});
const fail=(status=503)=>response(status,{ok:false,error:status===404?'not_found':status===405?'method_not_allowed':status===400?'invalid_request':status===403?'admin_roster_denied':'admin_roster_unavailable'});
const MAX=256;
async function readPage(request){
 const len=request.headers.get('Content-Length');if(len!==null&&(!/^\d{1,3}$/.test(len)||Number(len)>MAX))throw Error('size');
 if(!request.body||request.bodyUsed)throw Error('body');
 const reader=request.body.getReader(),buf=new Uint8Array(MAX);let size=0,timer;
 try{
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),2000)});
  while(true){const r=await Promise.race([reader.read(),deadline]);if(r.done)break;if(!(r.value instanceof Uint8Array)||size+r.value.length>MAX)throw Error('size');buf.set(r.value,size);size+=r.value.length}
  if(len!==null&&Number(len)!==size)throw Error('size');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,size)));
 }finally{clearTimeout(timer);buf.fill(0);void reader.cancel().catch(()=>{});reader.releaseLock()}
}
export function createAdminRosterBoundary({enabled=false,approvedRuntime=false,reviewedIsolation=false,approvedAdmin=false,origin,list}={}){
 const ready=enabled===true&&approvedRuntime===true&&reviewedIsolation===true&&approvedAdmin===true&&typeof origin==='string'&&/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin)&&typeof list==='function';
 return async function handle(req){
  if(!ready)return fail();
  try{
   if(!(req instanceof Request)||req.url!==origin+'/staff/admin/roster')return fail(404);
   if(req.method!=='POST')return fail(405);
   if(req.headers.get('Origin')!==origin)return fail(403);
   if(req.headers.has('Content-Encoding')||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('Content-Type')||''))return fail(400);
   const auth=req.headers.get('Authorization');if(!jwt(auth))return fail(403);
   let input;try{input=await readPage(req)}catch{return fail(400)}
   if(!page(input))return fail(400);
   const result=await list(Object.freeze({after:input.after,limit:input.limit}),Object.freeze({trustedBoundary:true,accessToken:auth.slice(7)}));
   if(result?.ok!==true)return fail(403);
   if(!shape(result,'items,next,ok')||!Array.isArray(result.items)||result.items.length>input.limit)return fail();
   let last=input.after;const items=[];
   for(const item of result.items){if(!validItem(item)||(last!==null&&item.id<=last))return fail();last=item.id;items.push({id:item.id,account:item.account,enabled:item.enabled,epoch:item.epoch,revision:item.revision,resetPending:item.resetPending})}
   if(result.next!==null&&(!uuid(result.next)||items.length!==input.limit||result.next!==last))return fail();
   return response(200,{ok:true,items,next:result.next});
  }catch{return fail()}
 };
}
