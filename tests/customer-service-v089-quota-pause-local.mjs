import assert from 'node:assert/strict';
// Offline candidate. Server admission remains authoritative; no timer or network.
export function createQuotaPause(request,{mode='closed',now=()=>0}={}){
 const routes=new Set(['/list','/history','/read','/receipt','/attachment']);
 let paused=false,active=false,retryAt=0,watermark=0;
 const blocked=()=>({status:429,data:{code:'quota_paused'}});
 const clock=()=>{const t=now();if(!Number.isSafeInteger(t)||t<watermark)return null;watermark=t;return t};
 const state=()=>({paused,active,retryAt});
 async function send(route,args,{manual=false}={}){
  if(mode!=='synthetic-only'||!routes.has(route))return {status:503,data:{code:'closed'}};
  if(active)return {status:409,data:{code:'busy'}};
  const t=clock();if(t===null)return {status:503,data:{code:'clock_error'}};
  if(paused&&(!manual||route!=='/list'||t<retryAt))return blocked();
  const probe=paused;active=true;
  try{
   const result=await request(route,args);
   if(result?.status===429){paused=true;retryAt=(clock()??watermark)+60000;return blocked()}
   if(probe){
    if(result?.status===200&&result.data?.code==='ok'&&Array.isArray(result.data.threads)&&result.data.threads.length<=20){paused=false;retryAt=0;return result}
    retryAt=(clock()??watermark)+60000;return blocked();
   }
   return result;
  }catch{if(probe){retryAt=(clock()??watermark)+60000;return blocked()}return {status:503,data:{code:'unavailable'}}}
  finally{active=false}
 }
 return {state,send};
}
async function test(){
 let time=0,calls=0,next={status:429,data:{code:'quota'}};const checks=[];
 const check=(name,v)=>{assert.ok(v,name);checks.push(name)};
 const req=async()=>{calls++;if(next instanceof Error)throw next;return next};
 const closed=createQuotaPause(req);check('default closed',(await closed.send('/list')).status===503&&calls===0);
 const gate=createQuotaPause(req,{mode:'synthetic-only',now:()=>time});
 check('429 enters pause',(await gate.send('/list',{session:'a'})).status===429&&gate.state().paused&&calls===1);
 for(const route of ['/list','/history','/read','/receipt','/attachment'])assert.equal((await gate.send(route,{session:'b'})).status,429);
 check('all five automatic routes blocked',calls===1);
 check('manual cannot bypass cooldown',(await gate.send('/list',{}, {manual:true})).status===429&&calls===1);
 time=60000;check('time alone never resumes',(await gate.send('/list')).status===429&&calls===1);
 check('manual non-list probe denied',(await gate.send('/history',{}, {manual:true})).status===429&&calls===1);
 check('manual 429 extends cooldown',(await gate.send('/list',{}, {manual:true})).status===429&&gate.state().retryAt===120000&&calls===2);
 time=119999;check('early retry denied',(await gate.send('/list',{}, {manual:true})).status===429&&calls===2);
 time=120000;next=new Error('fixture outage');check('failed probe remains paused',(await gate.send('/list',{}, {manual:true})).status===429&&gate.state().retryAt===180000&&calls===3);
 time=180000;next={status:403,data:{code:'denied'}};check('denied probe remains paused',(await gate.send('/list',{}, {manual:true})).status===429&&gate.state().retryAt===240000&&calls===4);
 time=240000;next={status:200,data:{code:'invalid'}};check('invalid success cannot resume',(await gate.send('/list',{}, {manual:true})).status===429&&gate.state().retryAt===300000&&calls===5);
 time=299999;check('cooldown still active',(await gate.send('/list')).status===429&&calls===5);
 time=100;check('clock regression rejects request',(await gate.send('/list',{}, {manual:true})).status===503&&calls===5);
 time=300000;next={status:200,data:{code:'ok',threads:[]}};check('explicit successful probe resumes',(await gate.send('/list',{}, {manual:true})).status===200&&!gate.state().paused&&calls===6);
 check('normal request allowed again',(await gate.send('/history')).status===200&&calls===7);
 let finish;const delayed=createQuotaPause(()=>new Promise(r=>finish=r),{mode:'synthetic-only',now:()=>time});const first=delayed.send('/list');check('single in-flight probe',(await delayed.send('/history')).status===409);finish({status:429,data:{code:'quota'}});check('delayed 429 latches',(await first).status===429&&delayed.state().paused);
 console.log(JSON.stringify({passed:checks.length,checks,node:process.version}));
}
await test();
