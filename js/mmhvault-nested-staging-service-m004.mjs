/* Review only; no automatic activation or network listener.
 * Dependencies must be server-created from independently pinned staging config.
 * No real account/session, database role, or runtime configuration included. */
import {createM004VerifiedSession,createM004SessionCheck} from './mmhvault-nested-staging-auth-m004.mjs';
import {createM004StagingDispatch} from './mmhvault-nested-staging-dispatch-m004.mjs';
import {createM004PgGate} from './mmhvault-nested-pg-gate-m004.mjs';
import {createM004HttpHandler,asM004FetchHandler} from './mmhvault-nested-staging-http-m004.mjs';
import {changeNestedConfig,readNestedConfig} from './mmhvault-nested-persistence-m004.mjs';
export function createM004StagingService({enabled=false,expectedProject,runtimeProject,previewOrigin,auth,transaction}={}){
 if(!enabled)return asM004FetchHandler(createM004HttpHandler());
 const verifySession=createM004VerifiedSession({enabled:true,expectedProject,runtimeProject,auth});
 const checkSession=createM004SessionCheck({enabled:true,expectedProject});
 const withGate=createM004PgGate({enabled:true,transaction,checkSession});
 const dispatch=createM004StagingDispatch({enabled:true,project:expectedProject,verifySession,withGate,changeConfig:changeNestedConfig,readConfig:readNestedConfig});
 return asM004FetchHandler(createM004HttpHandler({enabled:true,expectedProject,previewOrigin,dispatch}));
}
