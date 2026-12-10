/* Offline verification gate. No download, installation, deployment or credentials.
 * Input must be the raw official npm version metadata and corresponding tarball,
 * obtained through a trusted HTTPS environment. Integrity from an untrusted
 * source is not publisher authentication. This verifies archive bytes only. */
import {readFileSync,statSync} from 'node:fs';
import {createHash,timingSafeEqual} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const NAME='@supabase/supabase-js',VERSION='2.57.4';
const TARBALL='https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-2.57.4.tgz';
export function verifyArchive(metadata,bytes){
 if(metadata?.name!==NAME||metadata?.version!==VERSION||metadata?.dist?.tarball!==TARBALL)throw Error('Unexpected SDK metadata');
 if(typeof metadata.dist.integrity!=='string'||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(metadata.dist.integrity))throw Error('Expected single SHA512 integrity');
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>20*1024*1024)throw Error('Archive size outside scope');
 const expected=Buffer.from(metadata.dist.integrity.slice(7),'base64');
 const actual=createHash('sha512').update(bytes).digest();
 if(expected.length!==64||!timingSafeEqual(expected,actual))throw Error('SDK archive integrity mismatch');
 return {version:VERSION,bytes:bytes.length,integrity:metadata.dist.integrity};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==4)throw Error('Expected metadata JSON and official tgz file paths');
 const [meta,archive]=process.argv.slice(2);
 if(statSync(meta).size>1024*1024||statSync(archive).size>20*1024*1024)throw Error('File size outside scope');
 console.log(JSON.stringify(verifyArchive(JSON.parse(readFileSync(meta,'utf8')),readFileSync(archive))));
}
