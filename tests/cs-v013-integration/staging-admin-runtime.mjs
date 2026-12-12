// Candidate wiring only; no live entry point. SDK and pg drivers remain separately approved inputs.
import {createAdminRuntime} from './admin-runtime.mjs';
import {createStagingAdminVerifier} from './staging-admin-verifier.mjs';
import {createStagingLiveAuthority} from './staging-live-authority.mjs';
import {createStagingAdminService} from './staging-admin-service.mjs';
export function createStagingAdminRuntimeCandidate(options={}){
 return createAdminRuntime({...options,createVerifier:createStagingAdminVerifier,createAuthority:createStagingLiveAuthority,createService:createStagingAdminService});
}
