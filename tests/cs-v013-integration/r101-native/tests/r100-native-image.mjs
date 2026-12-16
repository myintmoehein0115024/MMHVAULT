// Run only in isolated build/test environment after npm ci with reviewed lock.
// Synthetic in-memory fixtures; never access user photos or provider credentials.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import {createReviewedImageAdapter,TARGET_SHARP} from '../runtime/guest-support-r45-image-release-gate.mjs';
const lock=JSON.parse(await readFile(new URL('../package-lock.json',import.meta.url),'utf8'));
assert.equal(lock.packages?.['node_modules/sharp']?.version,TARGET_SHARP);
assert.match(lock.packages?.['node_modules/sharp']?.integrity||'',/^sha512-/);
assert.equal(sharp.versions.sharp,TARGET_SHARP);
assert.ok(/^8\.18\.(?:[89]|[1-9]\d+)$/.test(sharp.versions.vips)||Number(sharp.versions.vips.split('.')[0])>8||(Number(sharp.versions.vips.split('.')[0])===8&&Number(sharp.versions.vips.split('.')[1])>18));
const normalize=createReviewedImageAdapter({sharp,reviewedLock:true,nativeTestPassed:true,securityReviewed:true});
// These flags only exercise this isolated fixture; they do not modify release review.
for(const type of ['jpeg','png','webp']){
 const bytes=await sharp({create:{width:8,height:6,channels:3,background:{r:20,g:40,b:60}}}).withMetadata({orientation:1})[type]().toBuffer();
 const out=await normalize({type:'image/'+type,bytes});
 assert.equal(out.type,'image/webp');assert.ok(out.bytes.length>0);
 const meta=await sharp(out.bytes).metadata();assert.equal(meta.format,'webp');assert.equal(meta.width,8);assert.equal(meta.height,6);assert.equal(meta.exif,undefined);
 await assert.rejects(()=>normalize({type:'image/png',bytes:bytes.subarray(0,3)}),{code:'invalid_image'});
}
await assert.rejects(()=>normalize({type:'image/svg+xml',bytes:Buffer.from('<svg/>')}),{code:'invalid_image'});
const wide=await sharp({create:{width:4097,height:1,channels:3,background:'#000'}}).png().toBuffer();
await assert.rejects(()=>normalize({type:'image/png',bytes:wide}),{code:'invalid_image'});
console.log('native image fixture checks passed; release approval remains independent');
