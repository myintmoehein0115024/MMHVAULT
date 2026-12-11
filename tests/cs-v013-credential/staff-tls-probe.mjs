// Disabled diagnostic candidate. No dependency, environment access, network or real secret in this file.
// Client must be a separately reviewed, pinned node-postgres implementation. No browser use.
// Both TLS legs must be encrypted. PostgreSQL pg_stat_ssl alone does not prove peer certificate validation.
function createStaffTlsProbe({enabled=false,approvedTarget,Client,readSecret,clock=()=>Date.now()}={}){
 const deny=()=>({ok:false,code:'unavailable'});
 const target=approvedTarget&&Object.freeze({...approvedTarget});
 let spent=false;
 const valid=()=>target?.environment==='staging'&&target.role==='cs_v013_credential_worker'&&/^[a-z0-9]{20}$/.test(target.projectRef)&&typeof target.host==='string'&&(/^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(target.host))&&target.port===5432&&target.mode==='session'&&target.database==='postgres'&&typeof target.ca==='string'&&target.ca.length<=20000&&/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(target.ca)&&Number.isFinite(target.expiresAt);
 return async function probe(){
  if(enabled!==true||spent||!valid()||typeof Client!=='function'||typeof readSecret!=='function'||target.expiresAt<=clock()||target.expiresAt-clock()>300000)return deny();
  spent=true;let c=null,secret;
  try{
   secret=await readSecret();if(typeof secret!=='string'||secret.length<24||secret.length>256||target.expiresAt<=clock())return deny();
   c=new Client({host:target.host,port:5432,user:target.role+'.'+target.projectRef,database:'postgres',password:secret,ssl:{ca:target.ca,rejectUnauthorized:true,servername:target.host,minVersion:'TLSv1.2'},connectionTimeoutMillis:4000,statement_timeout:3000,query_timeout:4000,application_name:'mmh-cs-v013-isolated-tls-probe'});
   secret=undefined;
   await c.connect();
   if(target.expiresAt<=clock())return deny();
   const q=await c.query("SELECT current_user::text AS role,session_user::text AS login,NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted,NOT EXISTS(SELECT 1 FROM pg_roles p WHERE p.oid<>r.oid AND pg_has_role(r.oid,p.oid,'MEMBER')) AS no_membership,coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS backend_tls FROM pg_roles r WHERE rolname=current_user");
   const a=q?.rows?.length===1?q.rows[0]:null;
   if(target.expiresAt<=clock()||a?.role!==target.role||a?.login!==target.role||a?.restricted!==true||a?.no_membership!==true||a?.backend_tls!==true)return deny();
   return {ok:true,syntheticOnly:true,roleMatched:true,backendTls:true};
  }catch{return deny()}finally{secret=undefined;if(c)try{await c.end()}catch{/* No reuse: runtime must terminate and revoke role separately. */}}
 };
}
async function regressionTlsProbe(){
 const checks=[],check=(n,v)=>{if(!v)throw Error(n);checks.push(n)};
 const role='cs_v013_credential_worker',projectRef='a'.repeat(20),host='aws-0-fixture-region.pooler.supabase.com';
 let now=1000,opens=0,queries=0,closes=0,reads=0,config,failConnect=false,failQuery=false,expire=false;
 let row={role,login:role,restricted:true,no_membership:true,backend_tls:true};
 class Client{constructor(c){config=c;opens++}async connect(){if(failConnect)throw Error('private fixture error')}async query(){queries++;if(failQuery)throw Error('private fixture error');if(expire)now=9000;return {rows:[row]}}async end(){closes++}}
 const target={environment:'staging',role,projectRef,host,port:5432,mode:'session',database:'postgres',ca:'-----BEGIN CERTIFICATE-----\nFIXTURE ONLY\n-----END CERTIFICATE-----',expiresAt:5000};
 const opt={enabled:true,approvedTarget:target,Client,readSecret:async()=>{reads++;return 'public-fixture-not-a-real-secret'},clock:()=>now};
 const run=(patch={})=>createStaffTlsProbe({...opt,...patch})();
 check('default closed',!(await createStaffTlsProbe()()).ok&&opens===0);
 check('production denied',!(await run({approvedTarget:{...target,environment:'production'}})).ok&&opens===0);
 check('arbitrary host denied',!(await run({approvedTarget:{...target,host:'example.org'}})).ok&&opens===0);
 check('transaction pooler denied',!(await run({approvedTarget:{...target,port:6543,mode:'transaction'}})).ok&&opens===0);
 check('privileged role denied',!(await run({approvedTarget:{...target,role:'postgres'}})).ok&&opens===0);
 check('missing certificate denied',!(await run({approvedTarget:{...target,ca:''}})).ok&&opens===0);
 check('expired approval denied',!(await run({approvedTarget:{...target,expiresAt:999}})).ok&&opens===0);
 check('long approval denied',!(await run({approvedTarget:{...target,expiresAt:400000}})).ok&&opens===0);
 const p=createStaffTlsProbe(opt),a=await p();
 check('fixture TLS success',a.ok&&a.backendTls&&a.roleMatched&&queries===1&&closes===1);
 check('certificate hostname configuration',config.ssl.rejectUnauthorized===true&&config.ssl.servername===host&&config.ssl.ca===target.ca&&config.ssl.minVersion==='TLSv1.2');
 check('exact pooler username',config.user===role+'.'+projectRef&&config.host===host&&config.port===5432&&!('connectionString' in config));
 check('response excludes secret',!JSON.stringify(a).includes('fixture-not-a-real-secret'));
 check('single attempt',!(await p()).ok&&opens===1&&reads===1);
 row={...row,backend_tls:false};check('backend plaintext denied',!(await run()).ok);row={...row,backend_tls:true};
 row={...row,login:'postgres'};check('wrong session role denied',!(await run()).ok);row={...row,login:role};
 row={...row,restricted:false};check('privileged role denied at runtime',!(await run()).ok);row={...row,restricted:true};
 row={...row,no_membership:false};check('inherited role denied',!(await run()).ok);row={...row,no_membership:true};
 failConnect=true;let n=opens;const bad=createStaffTlsProbe(opt);check('connection failure generic',JSON.stringify(await bad())==='{"ok":false,"code":"unavailable"}');check('failed attempt not retried',!(await bad()).ok&&opens===n+1);failConnect=false;
 failQuery=true;check('query failure closes client',!(await run()).ok&&closes===opens);failQuery=false;
 expire=true;check('approval expiry after query denied',!(await run()).ok&&closes===opens);
 return {passed:checks.length,checks};
}
export {createStaffTlsProbe,regressionTlsProbe};
