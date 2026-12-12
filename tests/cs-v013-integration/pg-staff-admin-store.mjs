// Server-only isolated Admin store candidate. Dedicated admin worker is installed NOLOGIN; real runtime remains disabled.
// Never use postgres, service_role or an existing Admin/member connection as a substitute.
// Caller supplies a verified live Admin principal; these functions are not HTTP routes.
const role='cs_v013_admin_worker',schema='cs_v013_chat_integration';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const pos=x=>Number.isSafeInteger(x)&&x>0&&x<2147483647;
const guard="SELECT current_user::text AS role,session_user::text AS login,NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted,NOT EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid<>r.oid AND pg_has_role(r.oid,x.oid,'MEMBER')) AS no_membership,EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls FROM pg_roles r WHERE rolname=current_user";
function createPgStaffAdminStore({enabled=false,fixtureOnly=false,reviewedIsolation=false,approvedAdmin=false,connect}={}){
 const ready=enabled===true&&fixtureOnly===true&&reviewedIsolation===true&&approvedAdmin===true&&typeof connect==='function';
 const fail=()=>{throw Error('admin_store_unavailable')};
 const binding=x=>x&&uuid(x.adminId)&&uuid(x.staffId)&&pos(x.epoch);
 const factor=x=>binding(x)&&uuid(x.factorId);
 async function tx(run){
  if(!ready)fail();let c,phase='none';
  try{
   c=await connect();if(typeof c?.query!=='function'||typeof c.close!=='function')fail();
   phase='opening';if((await c.query('BEGIN',[]))?.command!=='BEGIN')fail();phase='open';
   await c.query("SET LOCAL lock_timeout='2s'",[]);await c.query("SET LOCAL statement_timeout='5s'",[]);await c.query('SET LOCAL search_path=pg_catalog',[]);
   const rr=(await c.query(guard,[]))?.rows,g=rr?.[0];
   if(rr?.length!==1||g.role!==role||g.login!==role||g.restricted!==true||g.no_membership!==true||g.tls!==true)fail();
   const result=await run(c);phase='committing';if((await c.query('COMMIT',[]))?.command!=='COMMIT')fail();phase='committed';return result;
  }catch{if(phase==='open')try{await c.query('ROLLBACK',[])}catch{}fail()}
  finally{if(c)try{await c.close({discard:phase!=='committed'})}catch{fail()}}
 }
 const one=async(c,sql,args)=>{const rows=(await c.query(sql,args))?.rows;if(rows?.length!==1)fail();return rows[0]};
 const state=async(c,sql,args,allow)=>{const v=(await one(c,sql,args)).state;if(!allow.includes(v))fail();return v};
 async function manage(x){
  if(!x||!uuid(x.adminId)||!uuid(x.staffId)||!['create','reset','enable','disable','revoke'].includes(x.action))fail();
  if(x.action==='create'?(x.epoch!==0||typeof x.account!=='string'||!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(x.account)):(!pos(x.epoch)||x.account!==null))fail();
  return tx(c=>state(c,"SELECT "+schema+".manage($1::uuid,$2::uuid,$3::integer,$4::text,$5::text) AS state",[x.adminId,x.staffId,x.epoch,x.action,x.account],['saved','denied','invalid','conflict','state','pending','mfa_required']));
 }
 async function stage(x){
  if(!factor(x)||!pos(x.version)||!pos(x.keyVersion)||!Buffer.isBuffer(x.ciphertext)||x.ciphertext.length!==20||!Buffer.isBuffer(x.nonce)||x.nonce.length!==12||!Buffer.isBuffer(x.tag)||x.tag.length!==16)fail();
  return tx(c=>state(c,"SELECT "+schema+".stage_mfa($1::uuid,$2::uuid,$3::integer,$4::uuid,$5::integer,$6::integer,$7::bytea,$8::bytea,$9::bytea) AS state",[x.adminId,x.staffId,x.epoch,x.factorId,x.version,x.keyVersion,x.ciphertext,x.nonce,x.tag],['staged','denied','invalid','state','conflict']));
 }
 async function load(x){
  if(!factor(x))fail();
  return tx(async c=>{
   const rr=(await c.query("SELECT factor_id::text,version,key_version,ciphertext,nonce,tag,current_step::text FROM "+schema+".load_mfa_enrollment($1::uuid,$2::uuid,$3::integer,$4::uuid)",[x.adminId,x.staffId,x.epoch,x.factorId]))?.rows;
   if(!Array.isArray(rr)||rr.length>1)fail();if(!rr.length)return null;const f=rr[0];
   if(f.factor_id!==x.factorId||!pos(f.version)||!pos(f.key_version)||typeof f.current_step!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(f.current_step)||!Number.isSafeInteger(Number(f.current_step))||!Buffer.isBuffer(f.ciphertext)||f.ciphertext.length!==20||!Buffer.isBuffer(f.nonce)||f.nonce.length!==12||!Buffer.isBuffer(f.tag)||f.tag.length!==16)fail();
   return {factorId:f.factor_id,version:f.version,keyVersion:f.key_version,ciphertext:f.ciphertext,nonce:f.nonce,tag:f.tag,currentStep:Number(f.current_step)};
  });
 }
 async function confirm(x){
  if(!factor(x)||!pos(x.version)||!Number.isSafeInteger(x.step)||x.step<0)fail();
  return tx(c=>state(c,"SELECT "+schema+".confirm_mfa_enrollment($1::uuid,$2::uuid,$3::integer,$4::uuid,$5::integer,$6::bigint) AS state",[x.adminId,x.staffId,x.epoch,x.factorId,x.version,String(x.step)],['confirmed-disabled','invalid','denied','state']));
 }
 async function revoke(x){
  if(!factor(x))fail();
  return tx(c=>state(c,"SELECT "+schema+".revoke_mfa($1::uuid,$2::uuid,$3::integer,$4::uuid) AS state",[x.adminId,x.staffId,x.epoch,x.factorId],['revoked-disabled','denied','state']));
 }
 async function replaceIpRules(x){
  if(!binding(x)||typeof x.allowUnlisted!=='boolean'||!Array.isArray(x.rules)||x.rules.length>32)fail();
  for(const v of x.rules)if(!v||Object.keys(v).sort().join(',')!=='effect,network'||!['allow','deny'].includes(v.effect)||typeof v.network!=='string'||v.network.length>49||!/^[0-9a-fA-F:.]+\/[0-9]{1,3}$/.test(v.network))fail();
  if(x.allowUnlisted!==!x.rules.some(v=>v.effect==='allow'))fail();
  const payload=JSON.stringify(x.rules);if(payload.length>4096)fail();
  return tx(c=>state(c,"SELECT "+schema+".replace_staff_ip_rules($1::uuid,$2::uuid,$3::integer,$4::jsonb,$5::boolean) AS state",[x.adminId,x.staffId,x.epoch,payload,x.allowUnlisted],['saved','unchanged','denied','invalid','conflict','mode_conflict']));
 }
 async function admit(x){
  if(!x||!uuid(x.adminId)||!uuid(x.staffId)||!['create','set_password','reset','enable','disable','revoke','stage','confirm','replace_ip_rules'].includes(x.action))return false;
  try{return await tx(async c=>{
   const row=await one(c,"SELECT "+schema+".reserve_admin_action($1::uuid,$2::uuid,$3::text) AS ok",[x.adminId,x.staffId,x.action]);
   if(typeof row.ok!=='boolean')fail();return row.ok;
  })===true}catch{return false}
 }
 return Object.freeze({manage,stage,load,confirm,revoke,replaceIpRules,admit});
}
export {createPgStaffAdminStore};
