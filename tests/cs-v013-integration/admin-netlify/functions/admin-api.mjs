// Closed packaging candidate. Do not read environment variables or enable services.
import {createStagingAdminRuntimeCandidate} from '../../staging-admin-runtime.mjs';
const handleClosed=createStagingAdminRuntimeCandidate({enabled:false,approvedRuntime:false,approvedAdmin:false,reviewedIsolation:false,approvedMfa:false,approvedEnrollment:false,approvedAuthorityEndpoint:false});
const origin='https://mmhvault-cs-admin-staging.netlify.app';
export const config={path:['/staff/admin/roster','/staff/admin/account','/staff/admin/mfa']};
const paths=Object.freeze([...config.path]);
const reply=(status,error)=>new Response(JSON.stringify({ok:false,error}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}});
export default async function handler(request){
 try{
  if(!(request instanceof Request))return reply(404,'not_found');
  const url=new URL(request.url);
  if(url.origin!==origin||url.search||url.hash||!paths.includes(url.pathname))return reply(404,'not_found');
  if(request.method!=='POST')return reply(405,'method_not_allowed');
  // Only inspect the closed adapter's status. Never forward its response or headers.
  const result=await handleClosed(request);
  if(!(result instanceof Response)||result.status!==503)return reply(500,'closed_check_failed');
  return reply(503,'admin_service_unavailable');
 }catch{return reply(500,'closed_check_failed')}
}
