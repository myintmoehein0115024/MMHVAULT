// Undeployed admission core. No live network or credential operations in the tests.
const TARGET='ldivswlhtgmznzwhzsoi';
function createAdmission({enabled=false,projectRef,readConfig,claim,runProbe,clock=Date.now}={}){
 const fail=code=>({ok:false,code});
 return async ({authorization,proof,body}={})=>{
  if(!enabled||projectRef!==TARGET||typeof readConfig!=='function'||typeof claim!=='function'||typeof runProbe!=='function')return fail('closed');
  if(typeof authorization!=='string'||authorization.length>8192||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(authorization)||typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof)||body!=='{}')return fail('denied');
  try{
   const c=readConfig(),now=clock();
   if(!c||c.projectRef!==TARGET||!Number.isSafeInteger(c.start)||!Number.isSafeInteger(c.until)||c.until<=c.start||c.until-c.start>300000||now<c.start||now>=c.until)return fail('closed');
   // claim must consume the one global ticket in an independently committed transaction.
   // JWT is passed to PostgREST as caller identity. No service_role or decoded JWT trust.
   const a=await claim({authorization,proof});
   const after=clock();
   if(!a||Object.keys(a).sort().join(',')!=='allowed,validUntilMs'||a.allowed!==true||!Number.isSafeInteger(a.validUntilMs)||a.validUntilMs<=after||a.validUntilMs>c.until||a.validUntilMs-after>300000||after<c.start||after>=c.until)return fail('denied');
   const result=await runProbe(Object.freeze({...c,until:a.validUntilMs}));
   if(!result||result.ok!==true||result.syntheticOnly!==true||result.tls!==true||result.identityVerified!==true||result.fixtureMatched!==true||clock()>=a.validUntilMs)return fail('not_accepted');
   return {ok:true,syntheticOnly:true,tls:true,identityVerified:true,fixtureMatched:true};
  }catch{return fail('unavailable')}
 };
}
async function regressionAdmission(){
 const tests=[],check=(n,v)=>{if(!v)throw Error(n);tests.push(n)};
 let now=1000,consumed=false,calls=0,connections=0,mode='ok';
 const c={projectRef:TARGET,start:1000,until:2000,password:'public fixture only',ca:'public fixture only'};
 const req={authorization:'Bearer a.b.c',proof:'a'.repeat(64),body:'{}'};
 const claim=async()=>{calls++;if(consumed)return {allowed:false};consumed=true;if(mode==='lost')throw Error('lost commit reply');if(mode==='expired')return {allowed:true,validUntilMs:now};if(mode==='tooLong')return {allowed:true,validUntilMs:2001};return {allowed:true,validUntilMs:2000}};
 const runProbe=async()=>{connections++;if(mode==='badProbe')return {ok:false};if(mode==='late')now=2000;return {ok:true,syntheticOnly:true,tls:true,identityVerified:true,fixtureMatched:true}};
 const make=(over={})=>createAdmission({enabled:true,projectRef:TARGET,readConfig:()=>c,claim,runProbe,clock:()=>now,...over});
 check('closed by default',!(await createAdmission()(req)).ok&&calls===0);
 check('wrong project',!(await make({projectRef:'other'})(req)).ok&&calls===0);
 check('missing JWT',!(await make()({...req,authorization:''})).ok&&calls===0);
 check('invalid proof',!(await make()({...req,proof:'x'})).ok&&calls===0);
 check('only empty JSON',!(await make()({...req,body:'{"x":1}'})).ok&&calls===0);
 now=2000;check('expired before claim',!(await make()(req)).ok&&calls===0);now=1000;
 const two=await Promise.all([make()(req),make()(req)]);
 check('two independent instances one committed ticket',two.filter(x=>x.ok).length===1&&connections===1&&calls===2);
 check('response only fixed safe fields',Object.keys(two.find(x=>x.ok)).length===5&&!JSON.stringify(two).includes(c.password));
 check('replay denied without connection',!(await make()(req)).ok&&connections===1);
 consumed=false;mode='lost';check('uncertain claim no connection',!(await make()(req)).ok&&connections===1);
 mode='ok';check('lost reply no retry',!(await make()(req)).ok&&connections===1);
 consumed=false;mode='expired';check('expired claim rejected',!(await make()(req)).ok&&connections===1);
 consumed=false;mode='tooLong';check('claim cannot extend window',!(await make()(req)).ok&&connections===1);
 consumed=false;mode='badProbe';check('failed probe not success',!(await make()(req)).ok&&connections===2);
 mode='ok';check('failed probe retains consumed ticket',!(await make()(req)).ok&&connections===2);
 consumed=false;mode='late';check('late result not success',!(await make()(req)).ok&&connections===3);
 return {passed:tests.length,tests};
}
export {createAdmission,regressionAdmission};
