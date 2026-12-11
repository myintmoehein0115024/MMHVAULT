// Disabled fixture runtime composition; not a production server or release entry.
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createStaffService} from './staff-service.mjs';
import {createUnifiedStaffAuth} from './unified-staff-auth.mjs';
import {createPgStaffSessionStore} from './pg-staff-session-store.mjs';
import {createUnifiedPgCredentialStore} from './unified-pg-credential-store.mjs';
import {createCredentialWorker} from './credential-worker.mjs';
import {createPgChatWriter} from './pg-chat-writer.mjs';
import {createPgDeskRead} from './pg-desk-read.mjs';
import {createDeskCursors} from './desk-cursors.mjs';
import {createPgLoginRate} from './pg-login-rate.mjs';
// Hash the exact UTF-8 token string, matching sha256(convert_to(token,'UTF8'))
// in the isolated chat writer. Never send bearer token strings to session SQL.
const digestToken=t=>createHash('sha256').update(t,'utf8').digest('hex');
const randomToken=()=>randomBytes(32).toString('base64url');
function createFixtureStaffRuntime({enabled=false,fixtureOnly=false,reviewedIsolation=false,approvedRuntime=false,approvedMfa=false,origin,ingress,verifyMfa,connectSession,connectCredential,connectChat,connectRate,cursorKey,rateKey}={}){
 const closed=()=>createStaffService();
 const ready=enabled===true&&fixtureOnly===true&&reviewedIsolation===true&&approvedRuntime===true&&approvedMfa===true&&typeof origin==='string'&&/^https:\/\/[^/?#]+$/.test(origin)&&Buffer.isBuffer(cursorKey)&&cursorKey.length===32&&Buffer.isBuffer(rateKey)&&rateKey.length===32&&!cursorKey.equals(rateKey)&&[ingress,verifyMfa,connectSession,connectCredential,connectChat,connectRate].every(x=>typeof x==='function');
 if(!ready)return closed();
 // Four independent connection factories with exact worker identity checks.
 // No client-supplied adapter, verification flag, IP or privileged key.
 const store=createPgStaffSessionStore({enabled:true,fixtureOnly:true,reviewedIsolation:true,connect:connectSession,digestToken});
 const credentials=createUnifiedPgCredentialStore({enabled:true,isolated:true,fixtureOnly:true,connect:connectCredential});
 const credentialWorker=createCredentialWorker({enabled:true,store:credentials});
 const rateLimit=createPgLoginRate({enabled:true,fixtureOnly:true,reviewedIsolation:true,connect:connectRate,key:rateKey});
 const auth=createUnifiedStaffAuth({enabled:true,fixtureOnly:true,reviewedIsolation:true,approvedMfa:true,store,credentialWorker,verifyMfa,randomToken,randomUuid:randomUUID,rateLimit});
 const send=createPgChatWriter({enabled:true,fixtureOnly:true,reviewedIsolation:true,connect:connectChat});
 const deskRead=createPgDeskRead({enabled:true,fixtureOnly:true,reviewedIsolation:true,connect:connectChat,digestText:digestToken,cursors:createDeskCursors(cursorKey)});
 // Both adapters authorize under the same staff/session locking protocol.
 const desk={execute:x=>x.action==='send'?send(x):deskRead(x)};
 return createStaffService({enabled:true,reviewedIsolation:true,approvedRuntime:true,origin,ingress,auth,desk});
}
export {createFixtureStaffRuntime,digestToken,randomToken};
