// Offline candidate only. No driver, credentials, network or role changes.
// connect must supply a dedicated TLS connection; never use the service role.
const ROLE='cs_v013_replay_worker';
const ROLE_SQL="SELECT current_user::text AS role, session_user::text AS login, NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit) AS restricted, NOT EXISTS (SELECT 1 FROM pg_roles p WHERE p.oid<>r.oid AND pg_has_role(r.oid,p.oid,'MEMBER')) AS isolated FROM pg_roles r WHERE rolname=current_user";
const CONSUME_SQL='SELECT consumed, nonce, expires_at::text AS expires_at FROM cs_v013_replay_private.consume($1::text,$2::bigint)';
export function createPgReplayTransport({enabled=false,isolated=false,connect}={}) {
 const ready=enabled===true&&isolated===true&&typeof connect==='function';
 return async function consumeCommitted(input){
  let client,stage='none',discard=true;
  const reject=()=>{throw Error('replay_store_unavailable')};
  try{
   if(!ready||!input||Object.keys(input).sort().join(',')!=='expiresAt,nonce'||typeof input.nonce!=='string'||!/^[0-9a-f]{32}$/.test(input.nonce)||!Number.isSafeInteger(input.expiresAt)||input.expiresAt<0)reject();
   client=await connect();
   if(!client||typeof client.query!=='function'||typeof client.close!=='function')reject();
   await client.query('BEGIN',[]);stage='open';
   await client.query("SET LOCAL lock_timeout='2s'",[]);
   await client.query("SET LOCAL statement_timeout='5s'",[]);
   const role=(await client.query(ROLE_SQL,[]))?.rows;
   if(role?.length!==1||role[0].role!==ROLE||role[0].login!==ROLE||role[0].restricted!==true||role[0].isolated!==true)reject();
   const rows=(await client.query(CONSUME_SQL,[input.nonce,String(input.expiresAt)]))?.rows;
   if(rows?.length!==1||typeof rows[0].consumed!=='boolean'||rows[0].nonce!==input.nonce||rows[0].expires_at!==String(input.expiresAt))reject();
   const result={consumed:rows[0].consumed,nonce:input.nonce,expiresAt:input.expiresAt};
   stage='committing';
   const commit=await client.query('COMMIT',[]);
   if(commit?.command!=='COMMIT')reject();
   stage='committed';discard=false;
   return result;
  }catch{
   if(stage==='open')try{await client.query('ROLLBACK',[])}catch{}
   reject();
  }finally{
   if(client&&typeof client.close==='function'){
    // A real driver must destroy uncertain connections, not return them to a pool.
    try{await client.close({discard})}catch{reject()}
   }
  }
 };
}
