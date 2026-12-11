// Candidate for the isolated fixture only. No IP forwarding header is trusted here.
// The upstream ingress adapter must supply a verified platform client address.
import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';
function createPgLoginRate({enabled=false,fixtureOnly=false,reviewedIsolation=false,connect,key}={}){
 const ready=enabled===true&&fixtureOnly===true&&reviewedIsolation===true&&typeof connect==='function'&&Buffer.isBuffer(key)&&key.length===32;
 const secret=ready?Buffer.from(key):null;
 const role='cs_v013_rate_worker';
 const hash=(domain,value)=>createHmac('sha256',secret).update('mmh-staff-rate-v1\0'+domain+'\0'+value,'utf8').digest('hex');
 function ip(raw){
  if(typeof raw!=='string'||raw.length>45||raw.includes('%'))return null;
  const family=isIP(raw);if(family===4)return raw;
  if(family!==6)return null;
  const canonical=new URL('http://['+raw+']/').hostname.slice(1,-1);
  // Reject IPv4-mapped IPv6; do not allow alternate rate buckets for the same IPv4.
  if(canonical.startsWith('::ffff:'))return null;
  return canonical;
 }
 const guard="SELECT current_user::text AS role,session_user::text AS login,NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted,NOT EXISTS(SELECT 1 FROM pg_roles x WHERE x.oid<>r.oid AND pg_has_role(r.oid,x.oid,'MEMBER')) AS no_membership,EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls FROM pg_roles r WHERE rolname=current_user";
 return async function reserve(x){
  if(!ready)return false;
  let c,phase='none',closed=true;
  try{
   const address=ip(x?.ipKey);if(!address)return false;
   let subject,domain;
   if(x.stage==='password'&&typeof x.account==='string'&&/^[a-z0-9][a-z0-9_-]{1,31}$/.test(x.account)){domain='account';subject=x.account}
   else if(x.stage==='mfa'&&typeof x.pending==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x.pending)&&'AEIMQUYcgkosw048'.includes(x.pending[42])){domain='pending';subject=x.pending}
   else return false;
   const args=[x.stage,hash('ip',address),hash(domain,subject)];
   c=await connect();if(typeof c?.query!=='function'||typeof c.close!=='function')return false;
   closed=false;await c.query('BEGIN',[]);phase='open';
   await c.query("SET LOCAL lock_timeout='2s'",[]);await c.query("SET LOCAL statement_timeout='5s'",[]);await c.query('SET LOCAL search_path=pg_catalog',[]);
   const g=(await c.query(guard,[]))?.rows;if(g?.length!==1||g[0].role!==role||g[0].login!==role||g[0].restricted!==true||g[0].no_membership!==true||g[0].tls!==true)throw Error('role');
   const v=(await c.query("SELECT cs_v013_chat_integration.reserve_login($1,decode($2,'hex'),decode($3,'hex')) AS ok",args))?.rows;
   if(v?.length!==1||typeof v[0].ok!=='boolean')throw Error('result');
   phase='committing';await c.query('COMMIT',[]);phase='committed';
   await c.close({discard:false});closed=true;return v[0].ok;
  }catch{if(phase==='open')try{await c.query('ROLLBACK',[])}catch{}return false}
  finally{if(c&&!closed&&typeof c.close==='function')try{await c.close({discard:true})}catch{}}
 };
}
export {createPgLoginRate};
