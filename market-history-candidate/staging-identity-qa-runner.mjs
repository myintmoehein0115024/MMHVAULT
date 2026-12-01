// Offline QA orchestration only. No network, SDK, credentials or deployment.
// Adapter must prove staging-only scope and support exact-run cleanup/absence verification.
import {createSupabaseIdentityVerifier} from './personal-market-supabase-identity.mjs';
import {createPersonalMarketAuthorizer} from './personal-market-auth.mjs';
const PROJECT='ldivswlhtgmznzwhzsoi', ISSUER='https://'+PROJECT+'.supabase.co/auth/v1';
export async function runStagingIdentityQa({project,runId,adapter,clock=Date.now}={}){
 const result={status:'not-started',checks:{},cleanup:{attempted:false,verified:false}};
 const required=['prepare','create','login','getClaims','getUser','sessionActive','revoke','cleanupExactRun','verifyAbsent'];
 if(project!==PROJECT||typeof runId!=='string'||!/^mmh-market-qa-[a-f0-9]{32}$/.test(runId)||!required.every(k=>typeof adapter?.[k]==='function'))return result;
 let prepared=false,grant=null,userId=null;
 const check=(key,actual,expected)=>{result.checks[key]=actual===expected;if(!result.checks[key])throw Error('QA assertion failed')};
 try{
  prepared=await adapter.prepare({project,runId})===true;
  if(!prepared)return result;
  const user=await adapter.create({runId});
  userId=user?.id;
  if(typeof userId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId))throw Error('Invalid temporary identity');
  const session=await adapter.login({runId,userId});
  if(typeof session?.accessToken!=='string')throw Error('Missing session');
  const verify=createSupabaseIdentityVerifier({auth:{getClaims:t=>adapter.getClaims(t),getUser:t=>adapter.getUser(t)},expectedIssuer:ISSUER,sessionActive:identity=>identity.subject===userId?adapter.sessionActive(identity):false,clock});
  const authorize=createPersonalMarketAuthorizer({verifyIdentity:verify,loadEntitlement:async subject=>subject===userId?grant:null});
  const bearer='Bearer '+session.accessToken;
  const allowed=async token=>(await authorize(token)).authorized===true;
  check('missingToken',await allowed(''),false);
  check('invalidToken',await allowed('Bearer wrong.signed.token'),false);
  check('verifiedIdentity',(await verify(session.accessToken))?.subject,userId);
  check('missingGrant',await allowed(bearer),false);
  grant={subject:userId,status:'active',personal:true,business:false};check('personal',await allowed(bearer),true);
  grant={...grant,business:true};check('dual',await allowed(bearer),true);
  grant={...grant,personal:false};check('businessOnly',await allowed(bearer),false);
  grant={...grant,personal:true,status:'revoked'};check('revokedGrant',await allowed(bearer),false);
  grant={...grant,status:'active'};check('sessionRevoked',await adapter.revoke({runId,userId,accessToken:session.accessToken}),true);
  check('revokedSessionDenied',await allowed(bearer),false);
  result.status='checks-passed';
 }catch{result.status='checks-failed'}
 finally{
  grant=null;
  if(prepared){result.cleanup.attempted=true;
   try{await adapter.cleanupExactRun({runId,userId})}catch{}
   try{result.cleanup.verified=await adapter.verifyAbsent({runId,userId})===true}catch{}
   if(!result.cleanup.verified)result.status='cleanup-unverified';
  }
 }
 return result;
}
