import assert from 'node:assert/strict';
import {renderReferencePreview} from './public-crypto-reference-preview.mjs';
const now=Date.parse('2026-12-12T01:00:00Z');
const ids={BTC:['90','bitcoin'],ETH:['80','ethereum'],BNB:['2710','binance-coin'],SOL:['48543','solana'],XRP:['58','ripple'],DOGE:['2','dogecoin']};
const fixture=()=>({data:Object.fromEntries(Object.entries(ids).map(([symbol,[id,nameid]],i)=>[nameid,{id,symbol,nameid,prices:{USD:'12.3456'},percent_change_24h:['1.25','-1.25','0','0.001','-0.001','2.50'][i]}])),meta:{synced_at:'2026-12-12T00:59:00Z',vs:['USD'],not_found:[]}});
function card(mark='synthetic-only'){
 const el=()=>({textContent:'original',dataset:{}}),status=el(),source={...el(),href:'old',removeAttribute(k){delete this[k]}};
 const rows=Object.fromEntries(Object.keys(ids).map(s=>{const price=el(),change=el(),unit=el();price.closest=()=>({querySelectorAll:()=>[price,change],querySelector:()=>unit});return [s,{price,change,unit}]}));
 return {rows,status,source,getAttribute:()=>mark,querySelector(q){if(q==='[data-lm-reference-status]')return status;if(q==='.lm-foot a')return source;return rows[q.match(/"([A-Z]+)"/)?.[1]]?.price}};
}
let checks=0;const test=fn=>{fn();checks++};
test(()=>{const c=card();assert.equal(renderReferencePreview(c,fixture(),'en',now),true);for(const [s,r] of Object.entries(c.rows)){assert.equal(r.unit.textContent,s+' / USD');assert.equal(r.price.textContent,'12.35')}});
test(()=>{const c=card();renderReferencePreview(c,fixture(),'en',now);assert.equal(c.rows.BTC.change.textContent,'+1.25%');assert.equal(c.rows.BTC.change.dataset.lmChangeState,'up');assert.equal(c.rows.ETH.change.dataset.lmChangeState,'down');assert.equal(c.rows.BNB.change.dataset.lmChangeState,'flat');assert.equal(c.rows.SOL.change.dataset.lmChangeState,'flat');assert.equal(c.rows.XRP.change.dataset.lmChangeState,'flat')});
test(()=>{const c=card();renderReferencePreview(c,fixture(),'zh',now);assert.equal(c.status.textContent.startsWith('仅模拟数据预览'),true);assert.equal(c.source.href,undefined)});
test(()=>{const c=card();renderReferencePreview(c,fixture(),'my',now);assert.equal(c.status.textContent.startsWith('နမူနာဒေတာသာ'),true)});
test(()=>{const c=card('production');assert.equal(renderReferencePreview(c,fixture(),'en',now),false);assert.equal(c.rows.BTC.price.textContent,'original')});
test(()=>{const c=card();delete c.rows.SOL;assert.equal(renderReferencePreview(c,fixture(),'en',now),false);assert.equal(c.rows.BTC.price.textContent,'original')});
test(()=>{const c=card();renderReferencePreview(c,fixture(),'en',now);renderReferencePreview(c,fixture(),'en',now+900000);assert.equal(c.rows.BTC.price.textContent,'—');assert.equal(c.rows.BTC.change.textContent,'—');assert.equal(c.rows.BTC.change.dataset.lmChangeState,'missing')});
test(()=>{const c=card(),f=fixture();f.data.bitcoin.percent_change_24h=null;renderReferencePreview(c,f,'en',now);assert.equal(c.rows.BTC.price.textContent,'12.35');assert.equal(c.rows.BTC.change.textContent,'—')});
test(()=>{const c=card(),f=fixture();delete f.data.ripple;renderReferencePreview(c,f,'en',now);assert.equal(c.rows.XRP.price.textContent,'—');assert.equal(c.rows.XRP.change.textContent,'—');assert.equal(c.status.textContent.includes('Some references unavailable'),true)});
test(()=>assert.equal(renderReferencePreview(null,fixture(),'en',now),false));
console.log(JSON.stringify({checks,scope:'mock DOM; synthetic data only'}));
