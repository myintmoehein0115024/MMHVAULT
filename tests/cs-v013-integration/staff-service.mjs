// Candidate composition. Never enable with mock or partially implemented adapters.
import {createStaffLoginAdmission} from './staff-login-service.mjs';
import {createStaffDeskService} from './staff-desk-service.mjs';
function createStaffService({enabled=false,reviewedIsolation=false,approvedRuntime=false,origin,ingress,auth,desk}={}){
 const fail=()=>({status:503,body:{error:'service_unavailable'},headers:{'Cache-Control':'no-store'}});
 const ready=enabled===true&&reviewedIsolation===true&&approvedRuntime===true&&typeof ingress==='function'&&typeof origin==='string'&&/^https:\/\/[^/?#]+$/.test(origin)&&['reserve','beginPassword','completeMfa','checkSession','revokeSession'].every(k=>typeof auth?.[k]==='function')&&typeof desk?.execute==='function';
 if(!ready)return async()=>fail();
 const login=createStaffLoginAdmission({...auth,enabled:true,origin,ingress});
 const chat=createStaffDeskService({enabled:true,reviewedIsolation:true,origin,ingress,execute:desk.execute});
 return async req=>{
  if(!req||typeof req.path!=='string')return fail();
  const path=req.path;
  const routes={'/staff/api/login':'login','/staff/api/mfa':'mfa','/staff/api/status':'status','/staff/api/logout':'logout','/staff/api/threads':'list','/staff/api/history':'history','/staff/api/send':'send','/staff/api/read':'read'};
  if(!Object.hasOwn(routes,path))return {status:404,body:{error:'not_found'},headers:{'Cache-Control':'no-store'}};
  const route=routes[path],input={method:req.method,origin:req.origin,contentType:req.contentType,body:req.body,pendingCookie:req.pendingCookie,staffCookie:req.staffCookie,route};
  // ingress must receive trusted platform request context supplied by server-only transport.
  // Retain req as a separate trusted source, not a browser-supplied body field.
  input.transport=req.transport;
  return ['login','mfa','status','logout'].includes(route)?login(input):chat(input);
 };
}
export {createStaffService};
