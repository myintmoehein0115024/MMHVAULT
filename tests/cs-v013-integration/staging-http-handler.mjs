// Fetch runtime assembly, closed until deployment, ingress and MFA are separately approved.
// The platform host must provide authentic transport context; no header-based fallback.
import {createStagingStaffService} from './staging-staff-service.mjs';
import {createStaffHttpBoundary,readFetchBody,toFetchResponse} from './staff-http-boundary.mjs';
function createStagingHttpHandler({enabled=false,approvedRuntime=false,reviewedIsolation=false,approvedMfa=false,origin,Client,readConfig,attestTransport,readMfaKey,cursorKey,rateKey,clock=Date.now}={}){
 const ready=enabled===true&&approvedRuntime===true&&reviewedIsolation===true&&approvedMfa===true&&typeof attestTransport==='function'&&typeof readMfaKey==='function'&&typeof Client==='function'&&typeof readConfig==='function'&&typeof origin==='string'&&/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin);
 const ingress=async req=>req?.transport?.trusted===true&&typeof req.transport.ipKey==='string'?{trusted:true,key:req.transport.ipKey}:{trusted:false};
 const service=ready?createStagingStaffService({enabled:true,approvedRuntime:true,reviewedIsolation:true,approvedMfa:true,Client,readConfig,origin,ingress,readMfaKey,cursorKey,rateKey,clock}):null;
 const boundary=createStaffHttpBoundary({enabled:ready,approvedRuntime:ready,origin,service,attestTransport,readBody:readFetchBody});
 return async(req,platformContext)=>toFetchResponse(await boundary(req,platformContext));
}
export {createStagingHttpHandler};
