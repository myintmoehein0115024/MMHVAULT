// Private PostgreSQL fixture adapter candidate, default closed. No network/driver dependency.
// Requires separately approved dedicated LOGIN role, RLS policies and least-privilege grants.
// Inject connect() returning a fresh authenticated TLS client, query(sql,params), close({discard}).
// Credential worker is distinct from chat worker even though both use the same authoritative staff row.
// Never use postgres, service_role, a shared app connection, or expose this module over HTTP.
function createUnifiedPgCredentialStore({enabled=false,isolated=false,fixtureOnly=false,connect}={}){
 const ready=enabled===true&&isolated===true&&fixtureOnly===true&&typeof connect==='function';
 const role='cs_v013_credential_worker',schema='cs_v013_chat_integration';
 const deny=()=>{throw Error('credential_store_unavailable')};
 const valid=x=>x&&['derive','verify'].includes(x.operation)&&['actor','subject'].every(k=>typeof x[k]==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x[k]))&&typeof x.permit==='string'&&/^permit-[a-z0-9-]{1,48}$/.test(x.permit)&&Number.isSafeInteger(x.epoch)&&x.epoch>0&&Number.isSafeInteger(x.revision)&&x.revision>0&&x.revision<2147483647&&x.epoch<2147483647;
 const bind=x=>[x.permit,x.actor,x.subject,x.operation,x.revision,x.epoch];
 const one=r=>{if(!r||!Array.isArray(r.rows)||r.rows.length!==1)deny();return r.rows[0]};
 const roleSql="SELECT current_user::text AS role, session_user::text AS login, NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication) AS restricted, NOT EXISTS (SELECT 1 FROM pg_roles p WHERE p.oid<>r.oid AND pg_has_role(r.oid,p.oid,'MEMBER')) AS no_membership, EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls FROM pg_roles r WHERE rolname=current_user";
 const checkRole=async c=>{const x=one(await c.query(roleSql,[]));if(x.role!==role||x.login!==role||x.restricted!==true||x.no_membership!==true||x.tls!==true)deny()};
 async function tx(run){
  if(!ready)deny();let c=null,stage='none',discard=false;
  try{
   c=await connect();if(!c||typeof c.query!=='function'||typeof c.close!=='function')deny();
   await c.query('BEGIN',[]);stage='open';
   await c.query("SET LOCAL lock_timeout='2s'",[]);await c.query("SET LOCAL statement_timeout='5s'",[]);
   await checkRole(c);
   const result=await run(c);stage='committing';
   await c.query('COMMIT',[]);stage='committed';return result;
  }catch{
   discard=true;
   // If COMMIT response is lost, outcome is unknown. Do not retry, rollback or promote to success.
   if(stage==='open')try{await c.query('ROLLBACK',[])}catch{}
   deny();
  }finally{if(c&&typeof c.close==='function')try{await c.close({discard:discard||stage!=='committed'})}catch{deny()}}
 }
 const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v)&&'AEIMQUYcgkosw048'.includes(v[42]);
 const recordOk=(r,revision)=>r&&Object.keys(r).sort().join(',')==='algorithm,digest,revision,salt'&&r.algorithm==='scrypt-v1'&&r.revision===revision&&token(r.salt)&&token(r.digest);
 const permitWhere="p.id=$1 AND p.actor=$2 AND p.staff_id=$3 AND p.kind=$4 AND p.revision=$5 AND p.epoch=$6";
 const checkBinding=x=>{if(!valid(x))deny()};
 async function reserve(x){
  checkBinding(x);
  return tx(async c=>{
   const p=bind(x);const state=one(await c.query("SELECT "+schema+".reserve($2::uuid,$3::uuid,$4,$1,$6,$5) AS state",p)).state;
   if(state!=='reserved')return {state:'denied'};
   if(x.operation==='derive')return {state:'reserved'};
   const row=one(await c.query("SELECT c.algorithm,c.revision,translate(rtrim(encode(c.salt,'base64'),'='),'+/','-_') AS salt,translate(rtrim(encode(c.digest,'base64'),'='),'+/','-_') AS digest FROM "+schema+".credential c JOIN "+schema+".permit p ON p.staff_id=c.staff_id AND p.revision=c.revision WHERE "+permitWhere+" AND p.state='reserved'",p));
   if(!recordOk(row,x.revision))deny();return {state:'reserved',record:row};
  });
 }
 async function claim(x){checkBinding(x);return tx(async c=>{
  const p=bind(x);
  // Original fixture claim lacks an epoch argument; independently check exact reservation binding.
  const match=one(await c.query("SELECT EXISTS(SELECT 1 FROM "+schema+".permit p WHERE "+permitWhere+") AS ok",p));
  if(match.ok!==true)return 'denied';
  const state=one(await c.query("SELECT "+schema+".claim($1,$2::uuid,$3::uuid,$4,$5) AS state",p.slice(0,5))).state;
  return state==='claimed'?'claimed':'denied';
 })}
 async function revalidate(x){checkBinding(x);return tx(async c=>one(await c.query("SELECT EXISTS(SELECT 1 FROM "+schema+".permit p JOIN "+schema+".staff s ON s.id=p.staff_id WHERE "+permitWhere+" AND EXISTS(SELECT 1 FROM "+schema+".control WHERE singleton AND enabled) AND p.state='claimed' AND p.claim_deadline>clock_timestamp() AND s.epoch=p.epoch AND ((p.kind='derive' AND s.reset_pending AND NOT s.enabled AND s.credential_revision+1=p.revision AND EXISTS(SELECT 1 FROM "+schema+".admin a WHERE a.id=p.actor AND a.active AND a.aal=2)) OR (p.kind='verify' AND NOT s.reset_pending AND s.enabled AND s.credential_revision=p.revision))) AS ok",bind(x))).ok===true)}
 async function finish(x,result){
  checkBinding(x);
  if(!result||typeof result.success!=='boolean'||(x.operation==='derive'&&result.success?!recordOk(result.record,x.revision):result.record!==null))deny();
  return tx(async c=>{
   const p=bind(x);
   if(one(await c.query("SELECT EXISTS(SELECT 1 FROM "+schema+".permit p WHERE "+permitWhere+" AND p.state='claimed') AS ok",p)).ok!==true)return 'denied';
   const value=result.record;
   const state=one(await c.query("SELECT "+schema+".finish($1,$2::uuid,$3::uuid,$4,$5,$6,decode(translate($7,'-_','+/')||'=','base64'),decode(translate($8,'-_','+/')||'=','base64')) AS state",[...p.slice(0,5),result.success,value?.salt??null,value?.digest??null])).state;
   return ['saved','password-verified-only'].includes(state)?state:'denied';
  });
 }
 // Read-only recovery. A claimed/unknown operation must NOT be retried or automatically unlocked.
 async function status(x){checkBinding(x);return tx(async c=>{
  const row=one(await c.query("SELECT coalesce((SELECT p.state FROM "+schema+".permit p WHERE "+permitWhere+"),'unknown') AS state",bind(x)));
  return ['reserved','claimed','done','aborted','expired'].includes(row.state)?row.state:'unknown';
 })}
 return Object.freeze({reserve,claim,revalidate,finish,status});
}

export {createUnifiedPgCredentialStore};
