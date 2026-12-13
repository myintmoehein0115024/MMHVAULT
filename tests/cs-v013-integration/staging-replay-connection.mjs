// Auth-Staging only, no embedded secret or network at construction.
import {selectStagingEndpoint} from './staging-endpoint.mjs';
const PROJECT='ldivswlhtgmznzwhzsoi',ROLE='cs_v013_replay_worker';
const fail=()=>{throw Error('replay_connection_unavailable')};
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k;
const guard="SELECT current_user::text AS role,session_user::text AS login,NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit) AS restricted,NOT EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid<>r.oid AND pg_has_role(r.oid,x.oid,'MEMBER')) AS isolated,EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls FROM pg_roles r WHERE rolname=current_user";
export function createStagingReplayConnection({enabled=false,approvedRuntime=false,Client,readConfig,clock=Date.now,connectionMode='direct',approvedSessionPooler=false}={}){
 const ready=enabled===true&&approvedRuntime===true&&[Client,readConfig,clock].every(x=>typeof x==='function');
 return async function connect(){
  if(!ready)fail();let db,closing,broken=false,ended=false,busy=false;
  const end=()=>{if(!closing){ended=true;closing=Promise.resolve().then(()=>db.end())}return closing};
  try{
   const endpoint=selectStagingEndpoint({role:ROLE,mode:connectionMode,approvedSessionPooler});
   const c=readConfig();
   if(!exact(c,'ca,password,projectRef,start,until')||c.projectRef!==PROJECT||!Number.isSafeInteger(c.start)||!Number.isSafeInteger(c.until)||c.until<=c.start||c.until-c.start>900000)fail();
   const {start,until,ca,password}=c;
   const active=()=>{const t=clock();return Number.isSafeInteger(t)&&t>=start&&t<until};
   if(!active()||typeof ca!=='string'||ca.length>16000||!ca.startsWith('-----BEGIN CERTIFICATE-----')||!ca.trimEnd().endsWith('-----END CERTIFICATE-----')||/PRIVATE KEY/.test(ca)||typeof password!=='string'||password.length<32||password.length>128||/[\x00-\x1f\x7f]/.test(password))fail();
   db=new Client({host:endpoint.host,port:endpoint.port,database:endpoint.database,user:endpoint.user,password,ssl:{ca,rejectUnauthorized:true,servername:endpoint.servername,minVersion:'TLSv1.2'},connectionTimeoutMillis:3000,statement_timeout:5000,query_timeout:6000,application_name:'mmh_cs_v013_replay'});
   db.on('error',()=>{broken=true});await db.connect();if(broken||!active())fail();
   const rows=(await db.query(guard,[]))?.rows,g=rows?.[0];
   if(broken||!active()||rows?.length!==1||g.role!==ROLE||g.login!==ROLE||g.restricted!==true||g.isolated!==true||g.tls!==true)fail();
   return Object.freeze({async query(sql,args=[]){
    if(ended||broken||busy||typeof sql!=='string'||sql.length>24000||!Array.isArray(args)||(!active()&&sql!=='ROLLBACK'))fail();
    busy=true;try{const r=await db.query(sql,args);if(broken||(!active()&&sql!=='ROLLBACK'))fail();return r}catch{broken=true;fail()}finally{busy=false}
   },async close(){try{await end()}catch{fail()}}});
  }catch{if(db)try{await end()}catch{}fail()}
 };
}
