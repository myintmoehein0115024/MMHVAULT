// Offline staging composition; no listener, credentials, provider or default activation.
import {createGatewayVerifier} from './gateway-proof.mjs';
import {createReplayAdmission} from './gateway-replay-adapter.mjs';
import {createPgReplayTransport} from './gateway-pg-replay.mjs';
import {createGatewayBoundIngress} from './gateway-bound-ingress.mjs';
import {createStaffHttpBoundary,toFetchResponse} from './staff-http-boundary.mjs';
export function createIntegratedGateway({enabled=false,approvedRuntime=false,approvedGateway=false,reviewedIsolation=false,origin,key,connectReplay,readProof,service,clock=Date.now}={}){
 const ready=enabled===true&&approvedRuntime===true&&approvedGateway===true&&reviewedIsolation===true&&Buffer.isBuffer(key)&&key.length===32&&[connectReplay,readProof,service,clock].every(x=>typeof x==='function');
 const transport=createPgReplayTransport({enabled:ready,isolated:ready,connect:connectReplay});
 const consumeNonce=createReplayAdmission({enabled:ready,consumeCommitted:transport,clock});
 const verifyProof=createGatewayVerifier({enabled:ready,approvedGateway:ready,key:ready?Buffer.from(key):undefined,origin,consumeNonce,clock});
 const handle=createGatewayBoundIngress({enabled:ready,approvedRuntime:ready,origin,service,buildBoundary:createStaffHttpBoundary,verifyProof,readProof});
 return async(req,serverContext)=>toFetchResponse(await handle(req,serverContext));
}
