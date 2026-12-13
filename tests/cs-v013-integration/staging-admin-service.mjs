// Server-only isolated Admin assembly. No public HTTP route or deployment.
// verifyAdmin must be a reviewed live identity and AAL2 verifier.
// connectCredential is a distinct restricted credential connection, not an Admin connection.
// readMfaKey returns fresh owned key buffers; no key is configured here.
import {randomUUID} from 'node:crypto';
import {createStagingAdminConnection} from './staging-connections.mjs';
import {createPgStaffAdminStore} from './pg-staff-admin-store.mjs';
import {createUnifiedPgCredentialStore} from './unified-pg-credential-store.mjs';
import {createCredentialWorker} from './credential-worker.mjs';
import {createStaffAdminActions} from './staff-admin-actions.mjs';
import {createStaffMfaEnrollment} from './staff-mfa-enrollment.mjs';
function createStagingAdminService({enabled=false,approvedRuntime=false,reviewedIsolation=false,approvedAdmin=false,approvedMfa=false,Client,readAdminConfig,connectCredential,verifyAdmin,readMfaKey,keyVersion,clock=Date.now,connectionMode='direct',approvedSessionPooler=false}={}){
 const deny=async()=>({ok:false,error:'admin_service_unavailable'});
 const ready=(connectionMode==='direct'||(connectionMode==='session_pooler'&&approvedSessionPooler===true))&&enabled===true&&approvedRuntime===true&&reviewedIsolation===true&&approvedAdmin===true&&approvedMfa===true&&[Client,readAdminConfig,connectCredential,verifyAdmin,readMfaKey,clock].every(x=>typeof x==='function')&&Number.isSafeInteger(keyVersion)&&keyVersion>0&&keyVersion<2147483647;
 if(!ready)return Object.freeze({account:deny,mfa:deny});
 const {connectAdmin}=createStagingAdminConnection({enabled:true,approvedRuntime:true,Client,readConfig:readAdminConfig,clock,connectionMode,approvedSessionPooler});
 const store=createPgStaffAdminStore({enabled:true,fixtureOnly:true,reviewedIsolation:true,approvedAdmin:true,connect:connectAdmin});
 const credentialStore=createUnifiedPgCredentialStore({enabled:true,isolated:true,fixtureOnly:true,connect:connectCredential});
 const credentialWorker=createCredentialWorker({enabled:true,store:credentialStore});
 const account=createStaffAdminActions({enabled:true,fixtureOnly:true,approvedAdmin:true,verifyAdmin,admit:store.admit,store,credentialWorker,randomUuid:randomUUID});
 const mfa=createStaffMfaEnrollment({enabled:true,fixtureOnly:true,approvedMfa:true,verifyAdmin,admit:store.admit,store,readKey:readMfaKey,keyVersion});
 return Object.freeze({account,mfa});
}
export {createStagingAdminService};
