// Server-side fixture startup. Not a deployed Edge Function and not an HTTP entrypoint.
import {createStagingConnections} from './staging-connections.mjs';
import {createFixtureStaffRuntime} from './fixture-staff-runtime.mjs';
function createStagingStaffService({enabled=false,approvedRuntime=false,reviewedIsolation=false,approvedMfa=false,Client,readConfig,origin,ingress,verifyMfa,cursorKey,rateKey,clock=Date.now}={}){
 const off=()=>createFixtureStaffRuntime();
 if(enabled!==true||approvedRuntime!==true||reviewedIsolation!==true||approvedMfa!==true||typeof Client!=='function'||typeof readConfig!=='function'||typeof ingress!=='function'||typeof verifyMfa!=='function')return off();
 const connections=createStagingConnections({enabled:true,approvedRuntime:true,Client,readConfig,clock});
 return createFixtureStaffRuntime({enabled:true,fixtureOnly:true,reviewedIsolation:true,approvedRuntime:true,approvedMfa:true,origin,ingress,verifyMfa,cursorKey,rateKey,...connections});
}
export {createStagingStaffService};
