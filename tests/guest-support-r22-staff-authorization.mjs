// R22 isolated employee authorization candidate. Never automatically grants Guest access.
// The server-provisioned allowlist is independent of member assignments; no browser flags.
// Requires separate reviewed staff connection; existing authorization row locks are held
// while the guest operation executes. No deployment or database migration.
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const TOKEN=/^[A-Za-z0-9_-]{32,128}$/;
const IP=/^[0-9a-fA-F:.]{1,45}$/;
const SCHEMA='cs_v013_chat_integration',ROLE='cs_v013_chat_worker';
const fail=code=>({ok:false,code});
const one=r=>r?.rows?.length===1?r.rows[0]:null;
const guard="SELECT current_user::text AS role,session_user::text AS login,NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted,NOT EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid<>r.oid AND pg_has_role(r.oid,x.oid,'MEMBER')) AS no_membership,EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls FROM pg_roles r WHERE rolname=current_user";
export function createGuestStaffAuthorization({enabled=false,reviewedIsolation=false,connect,digest,allowedStaffIds=[]}={}){
 const ready=enabled===true&&reviewedIsolation===true&&typeof connect==='function'&&typeof digest==='function'&&Array.isArray(allowedStaffIds)&&allowedStaffIds.length>0&&allowedStaffIds.every(x=>typeof x==='string'&&UUID.test(x));
 const allowed=new Set(ready?allowedStaffIds.map(x=>x.toLowerCase()):[]);
 return async(input,work)=>{
 if(!ready)return fail('unavailable');
 if(input?.permission!=='guest_support'||!['list','history','photo','reply','close'].includes(input.action)||typeof input.session!=='string'||!TOKEN.test(input.session)||typeof input.ipKey!=='string'||!IP.test(input.ipKey)||typeof work!=='function')return fail('denied');
 let c,phase='none';
 try{
 const h=await digest(input.session);if(typeof h!=='string'||!/^[a-f0-9]{64}$/.test(h))throw Error('digest');
 c=await connect();if(typeof c?.query!=='function'||typeof c.close!=='function')throw Error('connect');
 const q=(s,v=[])=>c.query(s,v);
 await q('BEGIN');phase='open';await q("SET LOCAL lock_timeout='2s'");await q("SET LOCAL statement_timeout='5s'");await q('SET LOCAL search_path=pg_catalog');
 const g=one(await q(guard));if(g?.role!==ROLE||g.login!==ROLE||g.restricted!==true||g.no_membership!==true||g.tls!==true)throw Error('role');
 const finish=async v=>{phase='committing';await q('COMMIT');phase='committed';return v};
 if(!one(await q("SELECT singleton FROM "+SCHEMA+".control WHERE singleton AND enabled FOR SHARE")))return await finish(fail('denied'));
 const ident=one(await q("SELECT staff_id::text FROM "+SCHEMA+".session WHERE digest=decode($1,'hex')",[h]));
 if(!UUID.test(ident?.staff_id||'')||!allowed.has(ident.staff_id.toLowerCase()))return await finish(fail('denied'));
 const s=one(await q("SELECT id::text,epoch,credential_revision FROM "+SCHEMA+".staff WHERE id=$1::uuid AND enabled AND NOT reset_pending FOR UPDATE",[ident.staff_id]));
 if(s?.id!==ident.staff_id||!Number.isSafeInteger(s.epoch)||s.epoch<1||!Number.isSafeInteger(s.credential_revision)||s.credential_revision<1)return await finish(fail('denied'));
 const live=async()=>one(await q("SELECT 1 AS ok FROM "+SCHEMA+".session WHERE digest=decode($1,'hex') AND staff_id=$2::uuid AND epoch=$3 AND credential_revision=$4 AND aal=2 AND NOT revoked AND expires_at>clock_timestamp() FOR UPDATE",[h,s.id,s.epoch,s.credential_revision]));
 const ip=async()=>one(await q("SELECT "+SCHEMA+".ip_allowed($1::uuid,$2::inet) AS ok",[s.id,input.ipKey]))?.ok===true;
 if(!await live()||!await ip())return await finish(fail('denied'));
 const result=await work(Object.freeze({staffId:s.id,guestSupport:true}));
 // A write may already be committed in the separate guest database transaction.
 // A late denial never returns private content; clients retain the original request ID.
 if(!await live()||!await ip())return await finish(fail('denied'));
 return await finish(result);
 }catch{if(phase==='open')try{await c.query('ROLLBACK',[])}catch{}return fail('unavailable')}
 finally{if(c)try{await c.close({discard:phase!=='committed'})}catch{throw Error('connection_close_uncertain')}}
 };
}
