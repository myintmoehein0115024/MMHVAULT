// Server-only isolated startup; no deployment, secrets or actual gateway.
// The deployable entry uses the real TOTP primitive and restricted store, never
// a caller-supplied verification result. The underlying fixture factory remains testable.
import {createStagingConnections} from './staging-connections.mjs';
import {createFixtureStaffRuntime} from './fixture-staff-runtime.mjs';
import {createPgStaffTotpStore} from './pg-staff-totp-store.mjs';
import {createStaffTotpVerifier} from './staff-totp-verifier.mjs';
function createStagingStaffService({enabled=false,approvedRuntime=false,reviewedIsolation=false,approvedMfa=false,Client,readConfig,origin,ingress,readMfaKey,cursorKey,rateKey,clock=Date.now,connectionMode='direct',approvedSessionPooler=false}={}){
 const off=()=>createFixtureStaffRuntime();
 if(!(connectionMode==='direct'||(connectionMode==='session_pooler'&&approvedSessionPooler===true))||enabled!==true||approvedRuntime!==true||reviewedIsolation!==true||approvedMfa!==true||typeof Client!=='function'||typeof readConfig!=='function'||typeof ingress!=='function'||typeof readMfaKey!=='function')return off();
 const connections=createStagingConnections({enabled:true,approvedRuntime:true,Client,readConfig,clock,connectionMode,approvedSessionPooler});
 const store=createPgStaffTotpStore({enabled:true,fixtureOnly:true,reviewedIsolation:true,approvedMfa:true,connect:connections.connectSession,readKey:readMfaKey});
 const verifyMfa=createStaffTotpVerifier({enabled:true,approvedMfa:true,loadClaimFactor:store.loadClaimFactor,consumeStep:store.consumeStep});
 return createFixtureStaffRuntime({enabled:true,fixtureOnly:true,reviewedIsolation:true,approvedRuntime:true,approvedMfa:true,origin,ingress,verifyMfa,cursorKey,rateKey,...connections});
}
export {createStagingStaffService};
