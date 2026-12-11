// Disabled fixture runtime composition; not a production server or release entry.
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createStaffService} from './staff-service.mjs';
import {createUnifiedStaffAuth} from './unified-staff-auth.mjs';
import {createPgStaffSessionStore} from './pg-staff-session-store.mjs';
import {createUnifiedPgCredentialStore} from './unified-pg-credential-store.mjs';
import {createCredentialWorker} from './credential-worker.mjs';
import {createPgChatWriter} from './pg-chat-writer.mjs';
// Hash the exact UTF-8 token string, matching sha256(convert_to(token,'UTF8'))
// in the isolated chat writer. Never send bearer token strings to session SQL.
const digestToken=t=>createHash('sha256').update(t,'utf8').digest('hex');
const randomToken=()=>randomBytes(32).toString('base64url');
function createFixtureStaffRuntime({enabled=false,fixtureOnly=false,reviewedIsolation=false,approvedRuntime=false,approvedMfa=false,origin,ingress,rateLimit,verifyMfa,connectSession,connectCredential,connectChat,deskRead}={}){
 const closed=()=>createStaffService();
 const ready=enabled===true&&fixtureOnly===true&&reviewedIsolation===true&&approvedRuntime===true&&approvedMfa===true&&typeof origin==='string'&&/^https:\/\/[^/?#]+$/.test(origin)&&[ingress,rateLimit,verifyMfa,connectSession,connectCredential,connectChat,deskRead].every(x=>typeof x==='function');
 if(!ready)return closed();
 // Three independent connections and exact worker identity checks in the stores.
 // No client-supplied adapter, verification flag, IP or privileged key.
 const store=createPgStaffSessionStore({enabled:true,fixtureOnly:true,reviewedIsolation:true,connect:connectSession,digestToken});
 const credentials=createUnifiedPgCredentialStore({enabled:true,isolated:true,fixtureOnly:true,connect:connectCredential});
 const credentialWorker=createCredentialWorker({enabled:true,store:credentials});
 const auth=createUnifiedStaffAuth({enabled:true,fixtureOnly:true,reviewedIsolation:true,approvedMfa:true,store,credentialWorker,verifyMfa,randomToken,randomUuid:randomUUID,rateLimit});
 const send=createPgChatWriter({enabled:true,fixtureOnly:true,reviewedIsolation:true,connect:connectChat});
 // deskRead must independently enforce session/assignment checks in the same
 // transaction as its operation. No separate checkSession-then-read pattern.
 // list/history/read are deliberately not implemented by this composition.
 const desk={execute:x=>x.action==='send'?send(x):deskRead(x)};
 return createStaffService({enabled:true,reviewedIsolation:true,approvedRuntime:true,origin,ingress,auth,desk});
}
export {createFixtureStaffRuntime,digestToken,randomToken};
