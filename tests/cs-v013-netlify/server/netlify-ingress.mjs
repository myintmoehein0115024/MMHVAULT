// Server-side Netlify Context adapter. Never derive identity from request headers.
import {isIP} from 'node:net';
const origin='https://mmhvault-customer-service.netlify.app';
const siteId='b29ecd6e-f057-48ad-a6b2-ee55f6f34eaf';
const accountId='6893ef78153a1ece47ba0a7e';
const paths=new Set(['login','mfa','status','logout','threads','history','send','read'].map(p=>origin+'/staff/api/'+p));
const deny=()=>({trusted:false});
function canonicalIp(ip){
 if(typeof ip!=='string'||ip.length>45||ip.includes('%')||!isIP(ip))return null;
 if(isIP(ip)===4)return ip;
 const normalized=new URL('http://['+ip+']/').hostname.slice(1,-1);
 return normalized.startsWith('::ffff:')?null:normalized;
}
export function createNetlifyIngress({enabled=false,reviewedPlatformIp=false,approvedDeployId}={}){
 const ready=enabled===true&&reviewedPlatformIp===true&&typeof approvedDeployId==='string'&&/^[a-f0-9]{24}$/.test(approvedDeployId);
 return async function attest(request,context){
  if(!ready)return deny();
  try{
   if(!(request instanceof Request)||request.method!=='POST'||!paths.has(request.url)||request.headers.get('Origin')!==origin)return deny();
   if(context?.site?.id!==siteId||context?.account?.id!==accountId||context?.site?.url!==origin||context?.deploy?.id!==approvedDeployId||context?.deploy?.context!=='production'||context?.deploy?.published!==true)return deny();
   const ip=canonicalIp(context.ip);
   return ip?{trusted:true,ip}:deny();
  }catch{return deny()}
 };
}
