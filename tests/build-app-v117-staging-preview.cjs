/* M004 closed invitation placeholder only, on the isolated save-integration branch.
 * No SDK, dependency fetch, secrets, login, invitation processing or database calls. */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const source=path.join(__dirname,'m004-invite-closed-preview');
const dist=path.join(root,'dist');
const output=path.join(dist,'app-v117-staging');
const pins=Object.freeze({
  'index.html':'cd01952a8e9fc0f88b6e901890b92f0d2fc13404dfe759e1c624e1d1937ba252',
  '_headers':'0a55f9459eb74cdfc2b925bf36b22cbab661e577e3ed0d73df61a2678c084647'
});
function stat(p){try{return fs.lstatSync(p)}catch(e){if(e.code==='ENOENT')return null;throw e}}
function preflight(){
 if(process.argv.length!==2||process.env.CF_PAGES!=='1'||process.env.CF_PAGES_BRANCH!=='maintenance/m004-save-integration-next')throw Error('Not the dedicated preview build');
 const url=new URL(process.env.CF_PAGES_URL||'');
 if(url.protocol!=='https:'||! /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.mmhvault-app-v117-staging\.pages\.dev$/.test(url.hostname)||url.port||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('Unexpected preview origin');
 if(!stat(source)?.isDirectory())throw Error('Invalid source directory');
 const d=stat(dist);if(d&&!d.isDirectory())throw Error('Invalid output parent');
 if(stat(output))throw Error('Output already exists');
}
function main(){
 preflight();
 const files=new Map();
 for(const [name,pin] of Object.entries(pins)){
  const f=path.join(source,name);const s=stat(f);if(!s?.isFile()||s.size>4096)throw Error('Unexpected source entry');
  const b=fs.readFileSync(f);if(crypto.createHash('sha256').update(b).digest('hex')!==pin)throw Error('Closed source mismatch');files.set(name,b);
 }
 preflight();
 if(!stat(dist))fs.mkdirSync(dist);
 fs.mkdirSync(output);
 for(const [name,b] of files)fs.writeFileSync(path.join(output,name),b,{flag:'wx'});
 if(fs.readdirSync(output).sort().join('|')!=='_headers|index.html')throw Error('Unexpected output');
 console.log('M004 invitation placeholder: two pinned files; all authentication closed');
}
try{main()}catch(e){console.error('M004 invitation preview build stopped:',e.message);process.exitCode=1;}
