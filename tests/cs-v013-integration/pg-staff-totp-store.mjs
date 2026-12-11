// Isolated server-only MFA store; requires approved schema extension and runtime.
// Never send raw TOTP codes, plaintext factors or encryption keys to PostgreSQL.
import {createDecipheriv} from 'node:crypto';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const ip=x=>typeof x==='string'&&x.length<=45&&/^[0-9a-fA-F:.]+$/.test(x);
const pos=x=>Number.isSafeInteger(x)&&x>0;
const role='cs_v013_session_worker',schema='cs_v013_chat_integration';
const guard="SELECT current_user::text AS role,session_user::text AS login,NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted,NOT EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid<>r.oid AND pg_has_role(r.oid,x.oid,'MEMBER')) AS no_membership,EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls FROM pg_roles r WHERE rolname=current_user";
function aad(staffId,factorId,version,keyVersion){
 if(!uuid(staffId)||!uuid(factorId)||!pos(version)||!pos(keyVersion))throw Error('invalid_factor');
 return Buffer.from(['mmhvault-staff-totp-v1',staffId,factorId,String(version),String(keyVersion)].join('|'),'utf8');
}
function openFactor({staffId,factorId,version,keyVersion,ciphertext,nonce,tag,key}){
 if(!Buffer.isBuffer(key)||key.length!==32||!Buffer.isBuffer(ciphertext)||ciphertext.length!==20||!Buffer.isBuffer(nonce)||nonce.length!==12||!Buffer.isBuffer(tag)||tag.length!==16)throw Error('invalid_factor');
 let partial,tail;
 try{const d=createDecipheriv('aes-256-gcm',key,nonce,{authTagLength:16});d.setAAD(aad(staffId,factorId,version,keyVersion));d.setAuthTag(tag);partial=d.update(ciphertext);tail=d.final();if(partial.length+tail.length!==20)throw Error('invalid_factor');return Buffer.concat([partial,tail])}
 finally{partial?.fill(0);tail?.fill(0)}
}
function createPgStaffTotpStore({enabled=false,fixtureOnly=false,reviewedIsolation=false,approvedMfa=false,connect,readKey}={}){
 const ready=enabled===true&&fixtureOnly===true&&reviewedIsolation===true&&approvedMfa===true&&typeof connect==='function'&&typeof readKey==='function';
 const fail=()=>{throw Error('mfa_store_unavailable')};
 async function tx(fn){
  if(!ready)fail();let c,phase='none';
  try{c=await connect();if(typeof c?.query!=='function'||typeof c.close!=='function')fail();
   await c.query('BEGIN',[]);phase='open';
   await c.query("SET LOCAL lock_timeout='2s'",[]);await c.query("SET LOCAL statement_timeout='5s'",[]);await c.query('SET LOCAL search_path=pg_catalog',[]);
   const rows=(await c.query(guard,[]))?.rows,g=rows?.[0];
   if(rows?.length!==1||g.role!==role||g.login!==role||g.restricted!==true||g.no_membership!==true||g.tls!==true)fail();
   const v=await fn(c);phase='committing';await c.query('COMMIT',[]);phase='committed';return v;
  }catch{if(phase==='open')try{await c.query('ROLLBACK',[])}catch{}fail()}
  finally{if(c)try{await c.close({discard:phase!=='committed'})}catch{fail()}}
 }
 async function loadClaimFactor({staffId,claim,ipKey}={}){
  if(!ready||!uuid(staffId)||!uuid(claim)||!ip(ipKey))return null;
  const row=await tx(async c=>{const r=(await c.query("SELECT factor_id::text,version,key_version,ciphertext,nonce,tag,current_step::text FROM "+schema+".load_mfa_factor($1::uuid,$2::uuid,$3::inet)",[staffId,claim,ipKey]))?.rows;if(!Array.isArray(r)||r.length>1)fail();return r[0]??null});
  if(!row)return null;
  if(!uuid(row.factor_id)||!pos(row.version)||!pos(row.key_version)||typeof row.current_step!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(row.current_step))fail();
  const currentStep=Number(row.current_step);if(!Number.isSafeInteger(currentStep))fail();
  // readKey MUST return a fresh owned copy, not a shared mutable key buffer.
  let key;
  try{key=await readKey(row.key_version);const secret=openFactor({staffId,factorId:row.factor_id,version:row.version,keyVersion:row.key_version,ciphertext:row.ciphertext,nonce:row.nonce,tag:row.tag,key});
   return {staffId,claim,factorId:row.factor_id,version:row.version,active:true,currentStep,secret}
  }catch{fail()}finally{if(Buffer.isBuffer(key))key.fill(0)}
 }
 async function consumeStep({staffId,claim,ipKey,factorId,version,step}={}){
  if(!ready||!uuid(staffId)||!uuid(claim)||!ip(ipKey)||!uuid(factorId)||!pos(version)||!Number.isSafeInteger(step)||step<0)return false;
  return tx(async c=>{const r=(await c.query("SELECT "+schema+".consume_mfa_step($1::uuid,$2::uuid,$3::inet,$4::uuid,$5::integer,$6::bigint) AS ok",[staffId,claim,ipKey,factorId,version,String(step)]))?.rows;if(r?.length!==1||typeof r[0].ok!=='boolean')fail();return r[0].ok});
 }
 return Object.freeze({loadClaimFactor,consumeStep});
}
export {createPgStaffTotpStore,openFactor,aad};
