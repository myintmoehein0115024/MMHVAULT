// Closed candidate. Dedicated new staging slot only; never replace the existing live-support entry.
import {createStagingHostGate,attachSupportPanel} from './staging-host-gate.mjs';
import {createTrialSender} from './trial-host-entry.mjs';
import {mountAdminSupport,mountMemberSupport} from './workspace.mjs';
function installSupportCandidate({button,slot,side,authClient,origin,publishableKey,enabled=false,fetchFn=globalThis.fetch}={}){
 const gate=createStagingHostGate({enabled,origin,locationOrigin:globalThis.location?.origin,authClient,publishableKey});
 try{return attachSupportPanel({button,slot,side,gate,createSender:()=>createTrialSender({enabled:gate.enabled,publishableKey,fetchFn}),mountMember:mountMemberSupport,mountAdmin:mountAdminSupport})}
 catch(e){gate.dispose();throw e}
}
export {installSupportCandidate};
