// Candidate assembly only. The deployed staff-api entry remains hard closed.
import {createNetlifyIngress} from './netlify-ingress.mjs';
import {createSameOriginGateway} from './same-origin-gateway.mjs';
import {createCloudflareStaffTransport as createFixedTransport} from './cloudflare-staff-transport.mjs';
const origin='https://mmhvault-customer-service.netlify.app';
export function createNetlifyStaffGateway({enabled=false,approvedRuntime=false,reviewedPlatformIp=false,approvedDeployId,key,readPublicJwt,fetcher,clock=Date.now}={}){
 const ready=enabled===true&&approvedRuntime===true&&reviewedPlatformIp===true&&typeof approvedDeployId==='string'&&/^[a-f0-9]{24}$/.test(approvedDeployId)&&Buffer.isBuffer(key)&&key.length===32&&[readPublicJwt,fetcher,clock].every(x=>typeof x==='function');
 const attestIngress=createNetlifyIngress({enabled:ready,reviewedPlatformIp:ready,approvedDeployId});
 const sendToEdge=createFixedTransport({enabled:ready,approvedRuntime:ready,origin,readPublicJwt,fetcher,clock});
 return createSameOriginGateway({enabled:ready,approvedRuntime:ready,approvedIngress:ready,origin,key:ready?Buffer.from(key):undefined,attestIngress,sendToEdge,clock});
}
