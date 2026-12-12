import assert from 'node:assert/strict';
import {validatePublicReference} from './public-crypto-reference-candidate.mjs';
const now=Date.parse('2026-12-12T01:00:00Z'), ids={BTC:['90','bitcoin'],ETH:['80','ethereum'],BNB:['2710','binance-coin'],SOL:['48543','solana'],XRP:['58','ripple'],DOGE:['2','dogecoin']};
const fixture=()=>({data:Object.fromEntries(Object.entries(ids).map(([symbol,[id,nameid]])=>[nameid,{id,symbol,nameid,prices:{USD:'12.3456'},percent_change_24h:'-1.25'}])),meta:{synced_at:'2026-12-12T00:59:00Z',vs:['USD'],not_found:[]}});
let checks=0;const test=fn=>{fn();checks++};const read=f=>validatePublicReference(f,now);
test(()=>assert.equal(Object.keys(read(fixture())).length,6));
for(const [symbol,[id,slug]] of Object.entries(ids)){test(()=>assert.equal(read(fixture())[symbol].price,12.3456));test(()=>{const f=fixture();f.data[slug].id='wrong';assert.equal(read(f)[symbol],undefined)});test(()=>{const f=fixture();f.meta.not_found=[id];assert.equal(read(f)[symbol],undefined)})}
for(const value of ['','NaN','Infinity','0','-1','1e3',' 12',null,12])test(()=>{const f=fixture();f.data.bitcoin.prices.USD=value;assert.equal(read(f).BTC,undefined)});
for(const value of ['','-101','Infinity',null,1])test(()=>{const f=fixture();f.data.bitcoin.percent_change_24h=value;assert.equal(read(f).BTC.change,null)});
for(const value of ['0','-100','1.25'])test(()=>{const f=fixture();f.data.bitcoin.percent_change_24h=value;assert.equal(read(f).BTC.change,Number(value))});
for(const value of ['2026-12-12T01:00:01Z','2026-12-12T00:45:00Z','2026-11-31T00:59:00Z','invalid'])test(()=>{const f=fixture();f.meta.synced_at=value;assert.equal(Object.keys(read(f)).length,0)});
test(()=>{const f=fixture();f.meta.vs=['USDT'];assert.equal(Object.keys(read(f)).length,0)});
test(()=>{const f=fixture();delete f.data.ripple;assert.equal(Object.keys(read(f)).length,5)});
test(()=>assert.equal(Object.keys(read(null)).length,0));
console.log(JSON.stringify({checks,scope:'offline synthetic only'}));
