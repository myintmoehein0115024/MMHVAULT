// Explicit direct/session-pooler TLS connection factory for the existing Auth-Staging project only.
// No secret, pool, production host, login activation, or network connection at construction.
// Use the same pinned pg driver as the earlier closed TLS diagnostic; hosted runtime unverified.
import {selectStagingEndpoint} from './staging-endpoint.mjs';
const PROJECT='ldivswlhtgmznzwhzsoi';
const staffRoles=Object.freeze({session:'cs_v013_session_worker',credential:'cs_v013_credential_worker',chat:'cs_v013_chat_worker',rate:'cs_v013_rate_worker'});
const reject=()=>{throw Error('staff_connection_unavailable')};
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys;
const password=x=>typeof x==='string'&&x.length>=32&&x.length<=128&&!/[\x00-\x1f\x7f]/.test(x);
function createConnections({enabled=false,approvedRuntime=false,Client,readConfig,clock=Date.now,adminOnly=false,credentialOnly=false,connectionMode='direct',approvedSessionPooler=false}={}){
 const roles=adminOnly===true?Object.freeze({admin:'cs_v013_admin_worker'}):credentialOnly===true?Object.freeze({credential:staffRoles.credential}):staffRoles;
 const ready=enabled===true&&approvedRuntime===true&&typeof Client==='function'&&typeof readConfig==='function'&&typeof clock==='function';
 const active=c=>{const t=clock();return Number.isSafeInteger(t)&&t>=c.start&&t<c.until};
 // An independently approved bounded activation window, max 15 minutes.
 // Project-level environment secrets are not per-function isolated.
 function config(){
  if(!ready)reject();const c=readConfig();
  if(!exact(c,'ca,passwords,projectRef,start,until')||c.projectRef!==PROJECT||!Number.isSafeInteger(c.start)||!Number.isSafeInteger(c.until)||c.until<=c.start||c.until-c.start>900000||!active(c))reject();
  if(typeof c.ca!=='string'||c.ca.length>16000||!c.ca.startsWith('-----BEGIN CERTIFICATE-----')||!c.ca.trimEnd().endsWith('-----END CERTIFICATE-----')||/PRIVATE KEY/.test(c.ca))reject();
  if(!exact(c.passwords,Object.keys(roles).sort().join(','))||!Object.keys(roles).every(k=>password(c.passwords[k]))||new Set(Object.values(c.passwords)).size!==Object.keys(roles).length)reject();
  return {ca:c.ca,passwords:{...c.passwords},start:c.start,until:c.until};
 }
 function factory(kind){return async()=>{
  let endpoint;try{endpoint=selectStagingEndpoint({role:roles[kind],mode:connectionMode,approvedSessionPooler})}catch{reject()}
  const c=config();let db=null,broken=false,ended=false,busy=false,closing=null;
  const end=()=>{if(!closing){ended=true;closing=Promise.resolve().then(()=>db.end())}return closing};
  try{
   db=new Client({host:endpoint.host,port:endpoint.port,database:endpoint.database,user:endpoint.user,password:c.passwords[kind],ssl:{ca:c.ca,rejectUnauthorized:true,servername:endpoint.servername,minVersion:'TLSv1.2'},connectionTimeoutMillis:3000,statement_timeout:5000,query_timeout:6000,application_name:'mmh_cs_v013_'+kind});
   db.on('error',()=>{broken=true});
   await db.connect();if(broken||!active(c))reject();
   // Store adapters independently verify role, TLS and memberships in their transaction.
   return Object.freeze({
    async query(sql,args=[]){
     if(ended||broken||busy||typeof sql!=='string'||sql.length>24000||!Array.isArray(args)||(!active(c)&&sql!=='ROLLBACK'))reject();
     busy=true;
     try{const result=await db.query(sql,args);if(broken||(!active(c)&&sql!=='ROLLBACK'))reject();
      // An ambiguous transaction receipt must never reach a store as success.
      const command=sql==='COMMIT'?'COMMIT':/^BEGIN(?:\s|$)/.test(sql)?'BEGIN':null;
      if(command!==null&&result?.command!==command)reject();
      return result}catch{broken=true;reject()}finally{busy=false}
    },
    async close(){try{await end()}catch{reject()}}
   });
  }catch{if(db)try{await end()}catch{}reject()}
  finally{for(const k of Object.keys(c.passwords))c.passwords[k]=''}
 }}
 return adminOnly===true?Object.freeze({connectAdmin:factory('admin')}):credentialOnly===true?Object.freeze({connectCredential:factory('credential')}):Object.freeze({connectSession:factory('session'),connectCredential:factory('credential'),connectChat:factory('chat'),connectRate:factory('rate')});
}
function createStagingConnections(options={}){return createConnections({...options,adminOnly:false,credentialOnly:false})}
function createStagingAdminConnection(options={}){return createConnections({...options,adminOnly:true,credentialOnly:false})}
function createStagingCredentialConnection(options={}){return createConnections({...options,adminOnly:false,credentialOnly:true})}
export {createStagingConnections,createStagingAdminConnection,createStagingCredentialConnection};
