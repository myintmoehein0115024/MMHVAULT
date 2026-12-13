// Manual diagnostic build only; no function route and no database authentication.
import {readFile} from 'node:fs/promises';
import {createHash,X509Certificate} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createDirectTlsPreflight} from './staging-direct-tls-preflight.mjs';
const site='8008d8b7-28a9-4047-8823-60aaaacb90f3';
const branch='customer-service/v013-r22-direct-tls-build';
const caFile=new URL('./qa-certs/auth-staging-ca.crt',import.meta.url);
const closed=()=>({ok:false,stage:'closed'});
export async function runBuildPreflight({env={},readCa=()=>readFile(caFile),createProbe=createDirectTlsPreflight,clock=Date.now}={}){
 if(env.NETLIFY!=='true'||env.SITE_ID!==site||env.BRANCH!==branch||env.CONTEXT!=='production'||!(/^[a-f0-9]{40}$/).test(env.COMMIT_REF||'')||env.MMH_CS_TLS_APPROVED_COMMIT!==env.COMMIT_REF||!(/^[a-f0-9]{64}$/).test(env.MMH_CS_TLS_CA_SHA256||''))return closed();
 try{
  const bytes=await readCa();if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>16000||createHash('sha256').update(bytes).digest('hex')!==env.MMH_CS_TLS_CA_SHA256)return closed();
  const ca=bytes.toString('utf8');const blocks=ca.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g)||[];
  if(blocks.length!==1||ca.trim()!==blocks[0])return closed();
  const cert=new X509Certificate(blocks[0]);const now=clock();
  if(!cert.ca||!Number.isFinite(now)||now<Date.parse(cert.validFrom)||now>=Date.parse(cert.validTo))return closed();
  const result=await createProbe({approved:true,ca})();
  const stages=['tls_verified','tcp_failed','ssl_request_failed','tls_failed','tcp_timeout','ssl_request_timeout','tls_timeout'];
  if(!stages.includes(result?.stage)||result.ok!==(result.stage==='tls_verified'))return closed();
  return {ok:result.ok,stage:result.stage};
 }catch{return closed()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=await runBuildPreflight({env:process.env});
 console.log('MMH_CS_TLS_PREFLIGHT '+JSON.stringify(result));
 // Always fail the diagnostic build before publishing, even on successful TLS.
 process.exitCode=1;
}
