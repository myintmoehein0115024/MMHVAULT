// Isolated native image regression; no credentials, network or database.
// Run with a locally installed, reviewed sharp build: node tests/guest-support-r41-image-runtime.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createPhotoNormalizer} from './guest-support-r22-image-normalizer.mjs';
const require=createRequire(import.meta.url);
const sharp=require('sharp');
const normalize=createPhotoNormalizer({enabled:true,sharp});
let checks=0;const ck=(actual,expected)=>{assert.equal(actual,expected);checks++};
const raw=(width,height)=>sharp({create:{width,height,channels:3,background:'#3867a6'}});
const fixtures=[['image/png',await raw(24,16).png().toBuffer()],['image/jpeg',await raw(24,16).jpeg().toBuffer()],['image/webp',await raw(24,16).webp().toBuffer()]];
for(const [type,bytes] of fixtures){const out=await normalize({type,bytes});const m=await sharp(out.bytes).metadata();ck(out.type,'image/webp');ck(m.format,'webp');ck(m.width,24);ck(m.height,16);ck(!!m.exif,false);ck(!!m.icc,false)}
const withMeta=await raw(48,32).withMetadata().jpeg().toBuffer();ck(!!(await sharp(withMeta).metadata()).exif,true);
const clean=await normalize({type:'image/jpeg',bytes:withMeta});const meta=await sharp(clean.bytes).metadata();ck(!!meta.exif,false);ck(!!meta.icc,false);
const big=await raw(2500,1000).png().toBuffer();const scaled=await normalize({type:'image/png',bytes:big});const sz=await sharp(scaled.bytes).metadata();ck(sz.width,2048);ck(sz.height,819);
const invalid=async f=>{await assert.rejects(normalize(f),e=>e?.code==='invalid_image');checks++};
await invalid({type:'image/jpeg',bytes:fixtures[0][1]});
await invalid({type:'image/svg+xml',bytes:Buffer.from('<svg/>')});
await invalid({type:'image/png',bytes:Buffer.from([137,80,78,71,13,10,26,10])});
await invalid({type:'image/png',bytes:Buffer.alloc(3145729)});
await invalid({type:'image/png',bytes:await raw(4097,1).png().toBuffer()});
await invalid({type:'image/png',bytes:await raw(4000,3001).png().toBuffer()});
await assert.rejects(createPhotoNormalizer({sharp})({type:'image/png',bytes:fixtures[0][1]}),e=>e?.code==='invalid_image');checks++;
console.log(JSON.stringify({checks,sharp:sharp.versions.sharp,libvips:sharp.versions.vips,actualDecode:true,network:false,productionDependencyApproved:false},null,2));
