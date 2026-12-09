'use strict';
// No live auth or credentials. Reservation must be global for this operation, not per session. Fixed public test vector only.
const VECTOR=Object.freeze({password:'MMHVAULT-v026-public-fixture',salt:'mmh-v026-test-001',memorySize:65536,iterations:3,parallelism:1,hashLength:32,outputType:'hex'});
const EXPECTED='637711ffce2bd91b00c89a23e36be26d7418590bd6ef2eb9f90e462e9de8a838';
function createRuntimeGate({enabled=false,verify,reserve,hash,clock=()=>Date.now(),expiresAt=0,origin='',maxElapsedMs=1000}={}){
 const reply=(status,body)=>({status,body,headers:{'Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'}});
 return async req=>{
  if(!enabled||!Number.isFinite(expiresAt)||clock()>=expiresAt||!origin.startsWith('https://')||[verify,reserve,hash].some(x=>typeof x!=='function'))return reply(503,{error:'closed'});
  if(!req||req.method!=='POST'||req.origin!==origin||req.route!=='/benchmark'||req.body!=='{"operation":"argon2id_fixture"}')return reply(400,{error:'invalid_request'});
  if(typeof req.authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(req.authorization))return reply(403,{error:'denied'});
  try {
   const v=await verify(req.authorization.slice(7));
   if(!v||v.verified!==true||v.role!=='admin'||v.aal!==2||v.syntheticOnly!==true||typeof v.sessionId!=='string'||!v.sessionId||!Number.isFinite(v.expiresAt)||v.expiresAt<=clock())return reply(403,{error:'denied'});
   if(clock()>=expiresAt||clock()>=v.expiresAt)return reply(503,{error:'closed'});
   // Durable shared reservation must be atomic, consume before computation, never refund.
   if(await reserve({sessionId:v.sessionId,operation:'v027-fixed-vector-global',expiresAt})!==true)return reply(429,{error:'limit'});
   if(clock()>=expiresAt||clock()>=v.expiresAt)return reply(503,{error:'closed'});
   const start=clock(),value=await hash({...VECTOR}),elapsed=clock()-start;
   if(value!==EXPECTED||!Number.isFinite(elapsed)||elapsed<0||elapsed>maxElapsedMs||clock()>=expiresAt||clock()>=v.expiresAt)return reply(503,{error:'runtime_not_accepted'});
   return reply(200,{ok:true,syntheticOnly:true,vectorMatched:true,elapsedMs:elapsed});
  } catch(_){return reply(503,{error:'runtime_not_accepted'})}
 };
}
async function runV027(){
 const results=[],check=(name,pass)=>results.push({name,pass:!!pass});
 let time=1000,calls=0,reserved=0,available=true,valid=true,output=EXPECTED,elapsed=10;
 const options={enabled:true,origin:'https://fixture.invalid',expiresAt:2000,clock:()=>time,verify:async()=>valid?{verified:true,role:'admin',aal:2,syntheticOnly:true,sessionId:'fixture-admin',expiresAt:1900}:null,reserve:async()=>{reserved++;if(!available)return false;available=false;return true},hash:async input=>{calls++;if(JSON.stringify(input)!==JSON.stringify(VECTOR))throw Error('wrong vector');time+=elapsed;return output}};
 const req={method:'POST',origin:options.origin,route:'/benchmark',authorization:'Bearer fixture-only',body:'{"operation":"argon2id_fixture"}'},h=createRuntimeGate(options),call=async(extra={})=>h({...req,...extra});
 check('closed by default',(await createRuntimeGate()(req)).status===503);
 check('missing adapter closed',(await createRuntimeGate({...options,hash:null})(req)).status===503);
 check('GET rejected',(await call({method:'GET'})).status===400);
 check('wrong origin rejected',(await call({origin:'https://other.invalid'})).status===400);
 check('login route absent',(await call({route:'/login'})).status===400);
 check('custom password denied',(await call({body:'{"operation":"argon2id_fixture","password":"x"}'})).status===400);
 check('missing bearer denied',(await call({authorization:''})).status===403);
 valid=false;check('unverified denied',(await call()).status===403);valid=true;
 const denied=(props)=>createRuntimeGate({...options,verify:async()=>({verified:true,role:'admin',aal:2,syntheticOnly:true,sessionId:'fixture',expiresAt:1900,...props})})(req);
 check('staff denied',(await denied({role:'staff'})).status===403);
 check('MFA required',(await denied({aal:1})).status===403);
 check('nonfixture denied',(await denied({syntheticOnly:false})).status===403);
 check('expired admin denied',(await denied({expiresAt:999})).status===403);
 check('no work on denied requests',calls===0&&reserved===0);
 const pass=await call();check('fixed-vector acceptance',pass.status===200&&pass.body.vectorMatched===true&&pass.body.elapsedMs===10);
 check('minimal response',!JSON.stringify(pass).includes(VECTOR.password)&&!JSON.stringify(pass).includes(EXPECTED)&&pass.headers['Cache-Control']==='no-store');
 check('second invocation denied',(await call()).status===429&&calls===1);
 available=true;output='wrong';check('vector mismatch fails closed',(await call()).status===503);
 check('failed attempt not refunded',(await call()).status===429);
 available=true;output=EXPECTED;elapsed=1500;check('runtime time threshold fails closed',(await createRuntimeGate({...options,expiresAt:5000})(req)).status===503);
 time=5000;check('expired gate closed',(await call()).status===503);
 time=1000;available=true;elapsed=10;const fail=createRuntimeGate({...options,hash:async()=>{throw Error('private detail')}});
 const err=await fail(req);check('internal errors redacted',err.status===503&&!JSON.stringify(err).includes('private detail'));
 check('no retry after exception',(await fail(req)).status===429);
 time=1000;available=true;const expiryDuringReserve=createRuntimeGate({...options,reserve:async()=>{time=1900;return true}});const before=calls;check('admin expiry during reservation blocks computation',(await expiryDuringReserve(req)).status===503&&calls===before);
 time=1000;available=true;output=EXPECTED;elapsed=900;check('admin expiry during hash blocks acceptance',(await createRuntimeGate({...options,expiresAt:5000})(req)).status===503);
 time=1000;available=true;elapsed=10;const pair=await Promise.all([call(),call()]);check('one shared reservation across two concurrent requests',pair.map(x=>x.status).sort((a,b)=>a-b).join(',')==='200,429');
 return results;
}
if(typeof module!=='undefined'&&module.exports)module.exports={VECTOR,EXPECTED,createRuntimeGate,runV027};
