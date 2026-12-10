/* Offline-only SDK extraction. No network, install scripts, auth or deployment.
 * Run only with trusted official npm metadata and the matching archive.
 * Writes to a NEW output directory outside the source preview. Never activates it. */
import {readFileSync,writeFileSync,mkdirSync,statSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {verifyArchive} from './m004-verify-sdk-package.mjs';
const wanted=new Set(['package/package.json','package/dist/umd/supabase.js','package/LICENSE']);
const str=b=>b.toString('utf8').split('\0',1)[0];
const hash=b=>createHash('sha256').update(b).digest('hex');
export function extractVerifiedBundle(meta,archive){
 const receipt=verifyArchive(meta,archive);
 const tar=gunzipSync(archive,{maxOutputLength:64*1024*1024});
 const found=new Map();let end=false;
 for(let offset=0;offset+512<=tar.length;){
  const header=tar.subarray(offset,offset+512);
  if(header.every(x=>x===0)){end=true;break}
  const rawSize=str(header.subarray(124,136)).trim();
  const rawChecksum=str(header.subarray(148,156)).trim();
  if(!/^[0-7]+$/.test(rawSize)||!/^[0-7]+$/.test(rawChecksum))throw Error('Unsupported tar header');
  let checksum=0;for(let i=0;i<512;i++)checksum+=i>=148&&i<156?32:header[i];
  if(checksum!==parseInt(rawChecksum,8))throw Error('Tar header checksum mismatch');
  const size=parseInt(rawSize,8),start=offset+512,next=start+Math.ceil(size/512)*512;
  if(!Number.isSafeInteger(size)||next>tar.length)throw Error('Truncated archive');
  const name=str(header.subarray(0,100)),prefix=str(header.subarray(345,500)),entry=prefix?prefix+'/'+name:name,type=header[156];
  // Fail closed on extended path metadata; never follow links or extract arbitrary paths.
  if([120,103,76,75].includes(type))throw Error('Unsupported extended tar metadata');
  if(wanted.has(entry)){
   if((type!==0&&type!==48)||found.has(entry)||size===0)throw Error('Invalid or duplicate SDK member');
   found.set(entry,Buffer.from(tar.subarray(start,start+size)));
  }
  offset=next;
 }
 if(!end||found.size!==wanted.size)throw Error('Expected SDK members missing');
 const manifest=JSON.parse(found.get('package/package.json').toString('utf8'));
 if(manifest.name!==meta.name||manifest.version!==meta.version)throw Error('Embedded package mismatch');
 const bundle=found.get('package/dist/umd/supabase.js'),license=found.get('package/LICENSE');
 if(bundle.length<1000||bundle.length>8*1024*1024||license.length>128*1024)throw Error('SDK member size outside scope');
 return {bundle,license,receipt:{...receipt,bundleSha256:hash(bundle),licenseSha256:hash(license)}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==5)throw Error('Expected metadata JSON, official tgz and new output directory');
 const [metadata,archive,out]=process.argv.slice(2);
 if(statSync(metadata).size>1024*1024||statSync(archive).size>20*1024*1024)throw Error('File size outside scope');
 const result=extractVerifiedBundle(JSON.parse(readFileSync(metadata,'utf8')),readFileSync(archive));
 mkdirSync(resolve(out),{recursive:false});
 writeFileSync(join(out,'supabase.js'),result.bundle,{flag:'wx'});
 writeFileSync(join(out,'LICENSE'),result.license,{flag:'wx'});
 writeFileSync(join(out,'receipt.json'),JSON.stringify(result.receipt,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(result.receipt));
}
