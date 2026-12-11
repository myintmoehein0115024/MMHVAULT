/* M004 closed preview ONLY. Matches the existing staging Pages build command.
 * No install scripts, application build, authentication, database or production writes.
 * An exact pinned npm archive may be fetched once in the authorized Cloudflare build.
 * Offline verification uses the operator-supplied archive, with identical hashes. */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const src=path.join(__dirname,'m004-readiness-preview');
const output=path.join(root,'dist','app-v117-staging');
const branch='maintenance/m004-save-integration-next';
const registry='https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-2.57.4.tgz';
const metadata={name:'@supabase/supabase-js',version:'2.57.4',dist:{tarball:registry,integrity:'sha512-LcbTzFhHYdwfQ7TRPfol0z04rLEyHabpGYANME6wkQ/kLtKNmI+Vy+WEM8HxeOZAtByUFxoUTTLwhXmrh+CcVw=='}};
const pins={
  "_headers": "2c1a8b65924c649f8378956bee59729e54e0260db730f5ccde5a10bdaa668388",
  "app.mjs": "a5ebee123f84b8fc5ae12167341f5fd29e3609b84dfd25479fdc7e927b4f7f37",
  "index.html": "180d138ed8ca3d3deee16ba9a73086e53e5d3d862bc20546271455cde909ee36",
  "preview-config.mjs": "a1755272eb8005c791c764887dff8b69e52578ad6aa7bfb032c112bf82f18d5c",
  "readiness.mjs": "32752e1df2c0cdd87370144217ac9ec0a3b2490a44a1fd6bccf1179dfa5b816e",
  "style.css": "31b12eb27f481f78bd2ce3eb5571a3d91009a0a8bb1924abace1f738caba18be",
  "existing-auth-readiness.mjs": "74a346e980c0b34a18ce5743235a47e0491854a8b6218bdfed5c53149e61aa14",
  "vendor/LICENSE": "334dd6820e2eaeab2064e7c59001b810566728a28a41a7c1dbf69bbee17d0936",
  "vendor/supabase.js": "7e94b62086deecef8c0ba3b38f514e2a1944ff6c81d92fb3ff967828c406c38f"
};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const archivePin='614c11e3d1af159848f96fd23aeea7a0913406797ff82aae19a93af82d8cd93d';
function preflight(){
 if(fs.existsSync(output))throw Error('Output already exists; refuse overwrite');
 if(fs.existsSync(path.join(root,'dist'))&&!fs.lstatSync(path.join(root,'dist')).isDirectory())throw Error('Invalid output parent');
 if(fs.existsSync(path.join(root,'dist'))&&fs.lstatSync(path.join(root,'dist')).isSymbolicLink())throw Error('Invalid output link');
}
async function archive(){
 const args=process.argv.slice(2);
 if(args.length===2&&args[0]==='--offline-archive'&&!process.env.CF_PAGES){
  const f=fs.statSync(args[1]);if(!f.isFile()||f.size!==60798)throw Error('Unexpected offline archive');
  return fs.readFileSync(args[1]);
 }
 if(args.length||process.env.CF_PAGES!=='1'||process.env.CF_PAGES_BRANCH!==branch)throw Error('Not the dedicated preview build');
 const u=new URL(process.env.CF_PAGES_URL||'');
 if(u.protocol!=='https:'||!u.hostname.endsWith('.mmhvault-app-v117-staging.pages.dev')||u.hostname==='mmhvault-app-v117-staging.pages.dev'||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Unexpected preview origin');
 const response=await fetch(registry,{redirect:'error',signal:AbortSignal.timeout(20000),cache:'no-store'});
 if(!response.ok||!response.body)throw Error('SDK archive unavailable');
 const reader=response.body.getReader(),chunks=[];let n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>60798)throw Error('Archive exceeds pinned size');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 return Buffer.concat(chunks);
}
async function main(){
 preflight();
 const files=new Map();
 for(const name of Object.keys(pins).filter(x=>!x.startsWith('vendor/'))){
  const f=path.join(src,name);
  if(!fs.lstatSync(f).isFile())throw Error('Unexpected source entry');
  const b=fs.readFileSync(f);if(sha(b)!==pins[name])throw Error('Closed source mismatch: '+name);files.set(name,b);
 }
 const b=await archive();
 if(b.length!==60798||sha(b)!==archivePin)throw Error('SDK archive pin mismatch');
 const {extractVerifiedBundle}=await import('./m004-stage-sdk-bundle.mjs');
 const x=extractVerifiedBundle(metadata,b);
 files.set('vendor/LICENSE',x.license);files.set('vendor/supabase.js',x.bundle);
 for(const [name,data] of files)if(sha(data)!==pins[name])throw Error('Bundle mismatch: '+name);
 if(files.size!==9)throw Error('Unexpected file count');
 preflight();
 fs.mkdirSync(path.dirname(output),{recursive:true});fs.mkdirSync(output);fs.mkdirSync(path.join(output,'vendor'));
 for(const [name,data] of files)fs.writeFileSync(path.join(output,name),data,{flag:'wx'});
 console.log('M004 closed preview: nine pinned files verified; login disabled');
}
main().catch(e=>{console.error('M004 closed build stopped:',e.message);process.exitCode=1;});
