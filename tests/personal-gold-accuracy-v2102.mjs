import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync('js/mmhvault-market-workspace-v2.js','utf8');
const a=src.indexOf('function goldWeightBasis('),b=src.indexOf('const goldUnits=',a);
assert.ok(a>=0&&b>a);
const {basis,note,usable}=new Function(src.slice(a,b)+';return {basis:goldWeightBasis,note:goldWeightNote,usable:goldUsableReference}')();
for(const type of ['new16','new15','world']){
 const v=basis(type);assert.equal(v.legacy,false);assert.equal(v.kyattha,16.329325);assert.equal(v.pae*16,v.kyattha);assert.equal(v.yway*128,v.kyattha);assert.equal(v.ounce,31.1034768);
}
for(const type of ['16','15']){assert.equal(basis(type).kyattha,16.588533);assert.equal(basis(type).legacy,true);}
assert.equal(basis('invalid'),null);assert.match(note('16','en'),/not verified/);assert.match(note('new16','zh'),/16.329325/);assert.match(note('world','my'),/16.329325/);
const now=Date.UTC(2026,10,30),q={price:2000,time:now-60000,stale:false,source:'fixture'};
assert.equal(usable(q,now),true);assert.equal(usable({...q,stale:true},now),false);assert.equal(usable({...q,time:now-900000},now),false);assert.equal(usable({...q,time:now+1},now),false);assert.equal(usable({...q,source:''},now),false);assert.equal(usable({...q,price:0},now),false);assert.equal(usable(null,now),false);
console.log('PASS: Gold official/legacy weight basis and stale quote guard');
