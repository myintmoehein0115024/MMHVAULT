// Fixed Auth-Staging endpoints. Configuration only; no credentials or network.
const project='ldivswlhtgmznzwhzsoi';
const direct='db.'+project+'.supabase.co';
const session='aws-0-ap-northeast-2.pooler.supabase.com';
const roles=new Set(['cs_v013_admin_worker','cs_v013_credential_worker','cs_v013_session_worker','cs_v013_chat_worker','cs_v013_rate_worker','cs_v013_replay_worker']);
export function selectStagingEndpoint({role,mode='direct',approvedSessionPooler=false}={}){
 if(!roles.has(role)||!['direct','session_pooler'].includes(mode)||(mode==='session_pooler'&&approvedSessionPooler!==true))throw Error('staging_endpoint_unavailable');
 const host=mode==='direct'?direct:session;
 return Object.freeze({host,port:5432,database:'postgres',user:mode==='direct'?role:role+'.'+project,servername:host});
}
