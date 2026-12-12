// Fixed production-independent wiring for a future approved staging entry.
// Not a deployed entry: no Deno.serve, environment reads or credentials.
import {createStagingEdgeRuntime} from './staging-runtime-config.mjs';
import {createStagingSignedHttpHandler} from './staging-signed-http-handler.mjs';
import {createPrivateEdgeIngress,readEdgeProof} from './private-edge-ingress.mjs';
export function createStagingEdgeRuntimeCandidate(options={}){
 return createStagingEdgeRuntime({...options,createSignedHandler:createStagingSignedHttpHandler,createPrivateIngress,readProof:readEdgeProof});
}
