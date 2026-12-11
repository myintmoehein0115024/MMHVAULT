// Undeployed, synthetic-only connection probe. No listener, no credentials, no automatic retry.
// The trusted operator must independently authorize a single invocation and clean up.
// This process-local one-shot is NOT a cross-isolate request quota.
const role='cs_v013_tls_read_qa',schema='cs_v013_tls_fixture';
const target='ldivswlhtgmznzwhzsoi';
const host='db.'+target+'.supabase.co';
const identitySql="SELECT current_database() AS db,current_user::text AS role,session_user::text AS login,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls,(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls, NOT EXISTS(SELECT 1 FROM pg_roles p WHERE p.oid<>r.oid AND pg_has_role(r.oid,p.oid,'MEMBER')) AS isolated FROM pg_roles r WHERE rolname=current_user";
const probeSql="SELECT marker FROM "+schema+".probe WHERE id=$1";
function createTlsProbe({Client,enabled=false,approved=false,readConfig,clock=Date.now}={}){
 let used=false;
 return async function probe(){
  const denied=stage=>({ok:false,stage});let db=null,stage='closed',result=denied(stage);
  try{
   if(enabled!==true||approved!==true||typeof Client!=='function'||typeof readConfig!=='function'||used)return result;
   const c=readConfig(),now=clock();
   if(!c||Object.keys(c).sort().join(',')!=='ca,password,projectRef,start,until'||c.projectRef!==target||!Number.isSafeInteger(c.start)||!Number.isSafeInteger(c.until)||c.until<=c.start||c.until-c.start>300000||!Number.isFinite(now)||now<c.start||now>=c.until||typeof c.ca!=='string'||c.ca.length>16000||!c.ca.startsWith('-----BEGIN CERTIFICATE-----')||!c.ca.trimEnd().endsWith('-----END CERTIFICATE-----')||typeof c.password!=='string'||c.password.length<32||c.password.length>128)return result;
   const active=()=>Number.isFinite(clock())&&clock()>=c.start&&clock()<c.until;
   used=true;stage='connect';
   db=new Client({host,port:5432,database:'postgres',user:role,password:c.password,ssl:{ca:c.ca,rejectUnauthorized:true,servername:host},connectionTimeoutMillis:3000,statement_timeout:2000,query_timeout:3000,application_name:'mmh_cs_v013_tls_qa'});
   let broken=false;db.on('error',()=>{broken=true});
   await db.connect();stage='identity';
   if(!active()||broken)throw Error('expired');
   const i=await db.query(identitySql,[]),x=i.rows?.[0];
   if(i.rows?.length!==1||x.db!=='postgres'||x.role!==role||x.login!==role||x.tls!==true||x.isolated!==true||!['rolsuper','rolcreaterole','rolcreatedb','rolreplication','rolbypassrls'].every(k=>x[k]===false)||!active()||broken)throw Error('identity');
   stage='fixture';
   const q=await db.query(probeSql,[1]);
   if(q.rows?.length!==1||q.rows[0].marker!=='mmh-cs-v013-public-fixture'||!active()||broken)throw Error('fixture');
   result={ok:true,syntheticOnly:true,tls:true,identityVerified:true,fixtureMatched:true};
  }catch{result=denied(stage)}
  finally{if(db)try{await db.end()}catch{result=denied('cleanup')}}
  return result;
 };
}
async function regressionTlsProbe(){
 const tests=[],check=(n,v)=>{if(!v)throw Error(n);tests.push(n)};
 let now=1000,opens=0,ends=0,queries=[],configs=[],errorAt='',identity={db:'postgres',role,login:role,tls:true,isolated:true,rolsuper:false,rolcreaterole:false,rolcreatedb:false,rolreplication:false,rolbypassrls:false};
 const sample={projectRef:target,start:1000,until:2000,ca:'-----BEGIN CERTIFICATE-----\nPUBLIC TEST ONLY\n-----END CERTIFICATE-----',password:'public-fixture-not-a-real-password-123'};
 let config=sample,marker='mmh-cs-v013-public-fixture';
 class FakeClient{constructor(c){opens++;configs.push(c)}on(){}async connect(){if(errorAt==='connect')throw Error('fixture')}async query(sql,args){queries.push({sql,args});if(errorAt==='query')throw Error('fixture');if(sql===identitySql)return {rows:[identity]};return {rows:[{marker}]}}async end(){ends++;if(errorAt==='end')throw Error('fixture')}}
 const make=(opts={})=>createTlsProbe({Client:FakeClient,enabled:true,approved:true,readConfig:()=>config,clock:()=>now,...opts});
 check('default closed',!(await createTlsProbe()()).ok&&opens===0);
 check('approval required',!(await make({approved:false})()).ok&&opens===0);
 config={...sample,projectRef:'wrong'};check('wrong project denied',!(await make()()).ok&&opens===0);
 config={...sample,until:301001};check('oversized window denied',!(await make()()).ok&&opens===0);
 config=sample;now=2000;check('expired config denied',!(await make()()).ok&&opens===0);now=1000;
 config={...sample,ca:'invalid'};check('invalid CA envelope denied',!(await make()()).ok&&opens===0);config=sample;
 const p=make(),good=await p();check('synthetic success',good.ok&&good.tls&&good.fixtureMatched);
 check('strict TLS settings',configs.at(-1).ssl.rejectUnauthorized===true&&configs.at(-1).ssl.servername===host&&configs.at(-1).port===5432&&configs.at(-1).user===role);
 check('only identity and fixture queries',queries.length===2&&queries[0].sql===identitySql&&queries[1].sql===probeSql&&queries[1].args[0]===1);
 check('one shot per instance',!(await p()).ok&&opens===1&&ends===1);
 check('no secret in response',!JSON.stringify(good).includes(sample.password)&&!JSON.stringify(good).includes(sample.ca));
 identity={...identity,login:'postgres'};check('shared login rejected',(await make()()).stage==='identity');identity={...identity,login:role};
 identity={...identity,tls:false};check('non-TLS rejected',(await make()()).stage==='identity');identity={...identity,tls:true};
 identity={...identity,isolated:false};check('inherited role rejected',(await make()()).stage==='identity');identity={...identity,isolated:true};
 identity={...identity,rolbypassrls:true};check('privileged role rejected',(await make()()).stage==='identity');identity={...identity,rolbypassrls:false};
 marker='wrong';check('wrong fixture denied',(await make()()).stage==='fixture');marker='mmh-cs-v013-public-fixture';
 errorAt='connect';const fail=make();check('connection error fails closed',(await fail()).stage==='connect');const count=opens;check('connection failure never retried',!(await fail()).ok&&opens===count);
 errorAt='query';check('query error fails closed',(await make()()).stage==='identity');
 errorAt='end';check('failed cleanup not success',(await make()()).stage==='cleanup');
 check('all connection attempts disposed',opens===ends);
 return {passed:tests.length,tests};
}
export {createTlsProbe,regressionTlsProbe};
