// Auth-Staging closed deployment candidate. This builder never deploys or reads secrets.
// Usage (maintainer/agent): node build-closed-edge-bundle.mjs <new-output-directory>
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const source=dirname(fileURLToPath(import.meta.url));
const pinned=Object.freeze({
 'private-edge-ingress.mjs':'5cc584c2125f85b7bbd5c80862c2ac88651f2159',
 'staging-signed-http-handler.mjs':'06f8749bb07fe41c66bacb6eed3a50bddea7f8c4',
 'fixture-staff-runtime.mjs':'ccc55a20cc29dd4983693c5e7a56c5cfc1000a8e',
 'staging-staff-service.mjs':'676726e69a0b367554dfe0ad16940bc3810f858a',
 'unified-staff-auth.mjs':'8285e4c720992bea5875522f93292e2fd127bbb5',
 'pg-staff-session-store.mjs':'b022e309b0a487dcb2d6091dde477830068ca3a0',
 'unified-pg-credential-store.mjs':'d0b83d941af77c9a9084f1bdd4a6e0ffb88a1d12',
 'credential-worker.mjs':'135409bb898ac8ccc108da7a10de9479844e5da5',
 'pg-chat-writer.mjs':'5b27489f4321ec203239dc15cfe5d3051b398a91',
 'pg-desk-read.mjs':'e684d5ced4db595516c229bbfb8ab6c4bc0683e2',
 'desk-cursors.mjs':'8c3c6e0d1698d9ca3113b44e5c770f9284f7e76a',
 'pg-login-rate.mjs':'43755e11815368dbefa73600db681b697c7861b7',
 'pg-staff-totp-store.mjs':'9358deac45391e9b39261c1562aacdc79d2a09d7',
 'staff-totp-verifier.mjs':'3be075a04599ce65eeb9dae2bdf865f37fd4e102',
 'credential-codec.mjs':'d12ed324c5e99e21482032f36322d0a3f442998e',
 'legacy-text-writer.mjs':'a93f1fabbf2073c0ce53a28044f849257f7de728',
 'gateway-integrated-handler.mjs':'84308639f2bcece6e175ef4dce7e3777991aa8fb',
 'staging-connections.mjs':'79a2b4d246ce5951938412fde1bc429d59215479',
 'staging-replay-connection.mjs':'ab8258845e2983bd804cedd45581ce99b7acad3b',
 'gateway-pg-replay.mjs':'ce21e72973f497e5aebcdc4975676f41be214e1c',
 'gateway-replay-adapter.mjs':'75771b0e9dcbe43fde6a81734df849c0d5a2e6ce',
 'gateway-proof.mjs':'3da3ccc8a291b50355c36f1285dabf164f37413b',
 'gateway-bound-ingress.mjs':'0ce5ad8f7a37c917a26c0ea967e8504e5ca21728',
 'staff-http-boundary.mjs':'daa190e74734d13a419a3d548349d9ff6e0dbb9c',
 'staff-service.mjs':'ce08152c97707a57c0b8d4fcfcecce1aaf36c403',
 'staff-login-service.mjs':'6e9a52d6f92b103e4af63930969ffe3aa490be35',
 'staff-desk-service.mjs':'2a77239f0bd3b998e53c92bba2e8531b207b7df5'
});
const entry="// Closed compatibility smoke build. Not an active staff service.\nimport {createStagingSignedHttpHandler} from './staging-signed-http-handler.mjs';\nimport {createPrivateEdgeIngress} from './private-edge-ingress.mjs';\n// Fixed false/default flags: environment variables cannot activate this build.\nconst handleSigned=createStagingSignedHttpHandler();\nconst handle=createPrivateEdgeIngress({handleSigned});\nDeno.serve(handle);\n";
const manifest={projectRef:'ldivswlhtgmznzwhzsoi',slug:'mmh-cs-v013-staff-qa',verify_jwt:true,entrypoint:'index.ts',sourceCommit:'45caa8a91e28017717843fa6dd48ef77def12f90',activation:'closed-smoke-only',modules:pinned};
const hash=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
if(process.argv.length!==3)throw Error('Provide one new output directory');
const output=resolve(process.argv[2]);
const files=new Map();
for(const [name,sha] of Object.entries(pinned)){
 const bytes=await readFile(join(source,name));
 if(hash(bytes)!==sha)throw Error('Pinned blob mismatch: '+name);
 files.set(name,bytes);
}
const reachable=new Set();
function visit(name){
 if(reachable.has(name))return;
 const b=files.get(name);if(!b)throw Error('Unlisted local dependency: '+name);
 reachable.add(name);
 for(const match of b.toString('utf8').matchAll(/(?:\bfrom\s*|\bimport\s*)['"]([^'"]+)['"]/g)){
  const spec=match[1];
  if(spec.startsWith('./'))visit(spec.slice(2));
  else if(!['node:crypto','node:net','node:util'].includes(spec))throw Error('Unreviewed import: '+spec);
 }
}
visit('private-edge-ingress.mjs');visit('staging-signed-http-handler.mjs');
if(reachable.size!==files.size)throw Error('Manifest has unreachable modules');
// Refuse to overwrite an existing directory. No writes until every pinned input is verified.
await mkdir(output);
try{
 for(const [name,bytes] of files)await writeFile(join(output,name),bytes,{flag:'wx'});
 await writeFile(join(output,'index.ts'),entry,{flag:'wx'});
 await writeFile(join(output,'deployment-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
}catch(err){await rm(output,{recursive:true,force:true});throw err}
console.log(JSON.stringify({modules:files.size,files:files.size+2,closed:true,deployed:false}));
