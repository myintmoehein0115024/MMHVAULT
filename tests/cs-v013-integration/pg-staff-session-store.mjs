// Isolated session database adapter. No real driver, role, credentials, or deployment.
// Only a trusted server session worker may call these functions. Never expose finish_pending
// as an HTTP action accepting a client-supplied verification result.
function createPgStaffSessionStore({enabled=false,fixtureOnly=false,reviewedIsolation=false,connect,digestToken}={}){
 const ready=enabled===true&&fixtureOnly===true&&reviewedIsolation===true&&typeof connect==='function'&&typeof digestToken==='function';
 const schema='cs_v013_chat_integration',role='cs_v013_session_worker';
 const fail=()=>{throw Error('session_store_unavailable')};
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 const token=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)&&'AEIMQUYcgkosw048'.includes(x[42]);
 const ip=x=>typeof x==='string'&&x.length>0&&x.length<=45&&/^[0-9a-fA-F:.]+$/.test(x);
 const one=r=>{if(!Array.isArray(r?.rows)||r.rows.length!==1)fail();return r.rows[0]};
 const digest=async x=>{if(!token(x))fail();const d=await digestToken(x);if(typeof d!=='string'||!/^[0-9a-f]{64}$/.test(d))fail();return d};
 const optionalDigest=async x=>x===null||x===undefined?null:digest(x);
 const guard="SELECT current_user::text AS role,session_user::text AS login,NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted,NOT EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid<>r.oid AND pg_has_role(r.oid,x.oid,'MEMBER')) AS no_membership,EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls FROM pg_roles r WHERE rolname=current_user";
 async function tx(fn){
  if(!ready)fail();let c,phase='none';
  try{
   c=await connect();if(typeof c?.query!=='function'||typeof c.close!=='function')fail();
   await c.query('BEGIN',[]);phase='open';
   await c.query("SET LOCAL lock_timeout='2s'",[]);await c.query("SET LOCAL statement_timeout='5s'",[]);
   await c.query('SET LOCAL search_path=pg_catalog',[]);
   const g=one(await c.query(guard,[]));if(g.role!==role||g.login!==role||g.restricted!==true||g.no_membership!==true||g.tls!==true)fail();
   const v=await fn(c);phase='committing';await c.query('COMMIT',[]);phase='committed';return v;
  }catch{if(phase==='open')try{await c.query('ROLLBACK',[])}catch{}fail()}
  finally{if(c)try{await c.close({discard:phase!=='committed'})}catch{fail()}}
 }
 async function resolveAccount({account,ipKey}={}){
  if(typeof account!=='string'||!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(account)||!ip(ipKey))fail();
  return tx(async c=>{
   const r=await c.query("SELECT s.id::text,s.epoch,s.credential_revision AS revision,s.enabled,s.reset_pending AS \"resetPending\" FROM "+schema+".staff s WHERE s.account=$1 AND s.enabled AND NOT s.reset_pending AND s.credential_revision>0 AND EXISTS(SELECT 1 FROM "+schema+".control WHERE singleton AND enabled) AND "+schema+".ip_allowed(s.id,$2::inet)",[account,ipKey]);
   if(!Array.isArray(r?.rows)||r.rows.length>1)fail();
   if(r.rows.length===0)return null;
   const a=r.rows[0];if(!uuid(a.id)||!Number.isInteger(a.epoch)||a.epoch<1||!Number.isInteger(a.revision)||a.revision<1||a.enabled!==true||a.resetPending!==false)fail();
   return {id:a.id,epoch:a.epoch,revision:a.revision,enabled:true,resetPending:false};
  });
 }
 async function issuePending({staffId,permit,ipKey,pending}={}){
  if(!uuid(staffId)||typeof permit!=='string'||!/^permit-[a-z0-9-]{1,48}$/.test(permit)||!ip(ipKey))fail();
  if(!ready)fail();const d=await digest(pending);
  return tx(async c=>one(await c.query("SELECT "+schema+".issue_pending($1::uuid,$2,$3::inet,decode($4,'hex')) AS ok",[staffId,permit,ipKey,d])).ok===true);
 }
 async function claimPending({pending,ipKey,claim}={}){
  if(!ready||!ip(ipKey)||!uuid(claim))fail();const d=await digest(pending);
  return tx(async c=>{
   const a=one(await c.query("SELECT "+schema+".claim_pending(decode($1,'hex'),$2::inet,$3::uuid)::text AS staff_id",[d,ipKey,claim]));
   if(a.staff_id===null)return null;if(!uuid(a.staff_id))fail();return {staffId:a.staff_id,claim};
  });
 }
 async function finishPending({pending,ipKey,claim,verified,session}={}){
  if(!ready||!ip(ipKey)||!uuid(claim)||typeof verified!=='boolean'||(verified?!token(session)||session===pending:session!==null))fail();
  const d=await digest(pending),s=verified?await digest(session):null;if(d===s)fail();
  return tx(async c=>one(await c.query("SELECT "+schema+".finish_pending(decode($1,'hex'),$2::inet,$3::uuid,$4,decode($5,'hex')) AS ok",[d,ipKey,claim,verified,s])).ok===true);
 }
 async function sessionOk({session,ipKey}={}){
  if(!ready||!ip(ipKey))fail();const d=await digest(session);
  return tx(async c=>one(await c.query("SELECT "+schema+".session_ok(decode($1,'hex'),$2::inet) AS ok",[d,ipKey])).ok===true);
 }
 async function revokeTokens({pending,session}={}){
  if(!ready)fail();const p=await optionalDigest(pending),s=await optionalDigest(session);
  if(p===null&&s===null)return true;
  return tx(async c=>one(await c.query("SELECT "+schema+".revoke_tokens(decode($1,'hex'),decode($2,'hex')) AS ok",[p,s])).ok===true);
 }
 return Object.freeze({resolveAccount,issuePending,claimPending,finishPending,sessionOk,revokeTokens});
}
export {createPgStaffSessionStore};
