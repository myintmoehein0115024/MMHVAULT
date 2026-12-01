import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync('js/mmhvault-market-workspace-v2.js','utf8');
const a=src.indexOf('function goldWeightBasis('),b=src.indexOf('const goldUnits=',a);
assert.ok(a>=0&&b>a);
const {basis,note}=new Function(src.slice(a,b)+';return {basis:goldWeightBasis,note:goldWeightNote}')();
const guardStart=src.indexOf('function goldUsableReference('),selectorStart=src.indexOf('function aggregateDisplayGold(',guardStart),selectorEnd=src.indexOf('\nfunction marketSnapshot(){',selectorStart);
assert.ok(guardStart>=0&&selectorStart>guardStart&&selectorEnd>selectorStart&&selectorEnd<src.indexOf('function mount('));
const {usable,select}=new Function(src.slice(guardStart,selectorEnd)+';return {usable:goldUsableReference,select:aggregateDisplayGold}')();
for(const type of ['new16','new15','world']){
 const v=basis(type);assert.equal(v.legacy,false);assert.equal(v.kyattha,16.329325);assert.equal(v.pae*16,v.kyattha);assert.equal(v.yway*128,v.kyattha);assert.equal(v.ounce,31.1034768);
}
for(const type of ['16','15']){assert.equal(basis(type).kyattha,16.588533);assert.equal(basis(type).legacy,true);}
assert.equal(basis('invalid'),null);assert.match(note('16','en'),/not verified/);assert.match(note('new16','zh'),/16.329325/);assert.match(note('world','my'),/16.329325/);
const now=Date.UTC(2026,10,30),q={price:2000,time:now-60000,stale:false,source:'fixture'};
assert.equal(usable(q,now),true);assert.equal(usable({...q,stale:true},now),false);assert.equal(usable({...q,time:now-900000},now),false);assert.equal(usable({...q,time:now+1},now),false);assert.equal(usable({...q,source:''},now),false);assert.equal(usable({...q,price:0},now),false);assert.equal(usable(null,now),false);
console.log('PASS: Gold official/legacy weight basis and stale quote guard');


const start=src.indexOf('function aggregateDisplayGold('),end=src.indexOf('\nfunction marketSnapshot(){',start);
assert.ok(start>=0&&end>start);
assert.equal(start,selectorStart);assert.equal(end,selectorEnd);
const aggregate={source:'SetLive',referenceOnly:true,unit:'troy_ounce',currency:'USD',price:300,time:now-1000,stale:false};
const legacy={price:999,time:now-1000,stale:false,source:'fixture-legacy'};
const snap=(a=aggregate,l=legacy)=>({gold:l,aggregate:{worldGold:a}});
assert.equal(select(snap(),now).price,300);
assert.equal(select(snap({...aggregate,time:now-2000}),now).price,999);
assert.equal(select(snap({...aggregate,stale:true}),now).price,999);
assert.equal(select(snap({...aggregate,time:now-900000}),now).price,999);
assert.equal(select(snap(aggregate,{...legacy,stale:true}),now).price,300);
assert.equal(select(snap({...aggregate,currency:'MMK'}),now).price,999);
assert.equal(select(snap({...aggregate,unit:'kyattha'}),now).price,999);
assert.equal(select(snap({...aggregate,time:now+1}),now).price,999);
assert.equal(select(snap({...aggregate,source:'wrong-source'}),now).price,999);
assert.equal(select(snap({...aggregate,referenceOnly:false}),now).price,999);
assert.equal(select({gold:legacy},now),legacy);
assert.equal(select({},now),null);
assert.equal(select(snap({...aggregate,time:now-900000},null),now).stale,true);
assert.equal(usable(select(snap({...aggregate,time:now-900000},null),now),now),false);
console.log('PASS: Market Gold source consistency, fresh fallback, wrong-unit denial and stale calculator guard (14 checks)');


const contextStart=src.indexOf('function aggregateFuelText('),contextEnd=src.indexOf('function aggregateFuelCodes(',contextStart);
assert.ok(contextStart>=0&&contextEnd>contextStart&&contextEnd<src.indexOf('function mount('));
const metaStart=src.indexOf('function overviewQuoteMeta(');
assert.ok(metaStart>contextStart&&metaStart<contextEnd);
const extra=src.slice(src.indexOf('const EXTRA='),src.indexOf(';',src.indexOf('const EXTRA='))+1);
const copy=src.slice(src.indexOf('const AGGREGATE_REFERENCE_COPY='),src.indexOf(';',src.indexOf('const AGGREGATE_REFERENCE_COPY='))+1);
const actualContext=new Function(extra+'\n'+copy+'\n'+src.slice(contextStart,contextEnd)+';return {aggregateQuoteContext,aggregateFuelContext}')();
const actualQuote={time:Date.now()-1000,stale:false};
for(const lang of ['en','zh','my']){
 assert.match(actualContext.aggregateQuoteContext(actualQuote,lang),/SetLive/);
 assert.match(actualContext.aggregateFuelContext(actualQuote,lang),/MMK/);
 assert.ok(actualContext.aggregateQuoteContext({...actualQuote,stale:true},lang)!==actualContext.aggregateQuoteContext(actualQuote,lang));
 assert.equal(actualContext.aggregateQuoteContext(null,lang),'');
}
console.log('PASS: shared Gold and Energy metadata actual lexical dependencies');
