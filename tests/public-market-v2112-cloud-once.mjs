// TEMPORARY ISOLATED TEST ENTRYPOINT ONLY. Never deploy to the formal website.
import {PublicMarketSnapshot as Base} from '../landing-assets/public-market-v2112-worker.mjs';
const ORIGIN='https://internal.market.invalid',PATH='/__mmh_market_test_once',MARK='cloud-once-v1',NAME='public-market-cloud-test-v1',MAX_WINDOW=20*60*1000;
const no=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function enabled(env,now=Date.now()){
 const until=Number(env.MARKET_TEST_UNTIL_MS);
 return env.MARKET_TEST_ENABLED==='1'&&env.MARKET_PUBLIC_ENABLED==='0'&&env.MARKET_REFRESH_ENABLED==='0'&&Number.isSafeInteger(until)&&until>now&&until-now<=MAX_WINDOW;
}
function authorized(req,env){
 const expected=env.MARKET_TEST_TOKEN,actual=req.headers.get('X-MMH-Test');
 if(typeof expected!=='string'||expected.length<32||expected.length>128||typeof actual!=='string'||actual.length!==expected.length)return false;
 let mismatch=0;for(let i=0;i<expected.length;i++)mismatch|=expected.charCodeAt(i)^actual.charCodeAt(i);
 return mismatch===0;
}
// workerd may represent an empty POST as a zero-byte stream rather than null.
async function emptyPost(req){
 const length=req.headers.get('Content-Length');
 if(length!==null&&length!=='0')return false;
 if(req.body===null)return true;
 const reader=req.body.getReader();
 let timer;
 try{
  const limit=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000)});
  for(let i=0;i<8;i++){
   const part=await Promise.race([reader.read(),limit]);
   if(!part)return false;
   if(part.done)return true;
   if(part.value?.byteLength!==0)return false;
  }
  return false;
 }catch{return false}finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
}
export class PublicMarketSnapshot extends Base {
 constructor(ctx,env){super(ctx,env);this.storage=ctx.storage}
 async fetch(request){
  const u=new URL(request.url);
  if(u.origin!==ORIGIN||u.search||!enabled(this.env))return no(404);
  if(request.method==='GET'&&u.pathname==='/once-read')return json({claimed:this.storage.kv.get(MARK)===true,snapshot:await this.market.read()});
  if(request.method!=='POST'||u.pathname!=='/once-run')return no(404);
  const claimed=this.storage.transactionSync(()=>{if(this.storage.kv.get(MARK)!==undefined)return false;this.storage.kv.put(MARK,true);return true});
  if(!claimed)return no(409);
  try{
   await this.storage.sync(); // Burn the single-use admission before any network call.
   if(!enabled(this.env))return no(410);
   const snapshot=await this.market.refresh();
   return json({claimed:true,snapshot},snapshot?.fx&&snapshot?.gold?200:503);
  }catch{return no(503)}
 }
}
export default {
 async fetch(request,env){
  const u=new URL(request.url);
  if(u.pathname!==PATH||u.search||!enabled(env)||!['GET','POST'].includes(request.method))return no(404);
  if(request.headers.has('Authorization')||request.headers.has('Cookie')||!authorized(request,env))return no(403);
  if(request.method==='POST'&&!(await emptyPost(request)))return no(400);
  if(!enabled(env))return no(404);
  try{const stub=env.PUBLIC_MARKET.get(env.PUBLIC_MARKET.idFromName(NAME));
   return await stub.fetch(ORIGIN+(request.method==='POST'?'/once-run':'/once-read'),{method:request.method});
  }catch{return no(503)}
 }
}; // No scheduled handler.
