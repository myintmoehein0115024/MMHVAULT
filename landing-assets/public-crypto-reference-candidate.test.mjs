import assert from 'node:assert/strict';
import {validatePublicReference,referenceDisplay} from './public-crypto-reference-candidate.mjs';
const now=Date.parse('2026-12-12T01:00:00Z'), ids={BTC:['90','bitcoin'],ETH:['80','ethereum'],BNB:['2710','binance-coin'],SOL:['48543','solana'],XRP:['58','ripple'],DOGE:['2','dogecoin']};
const fixture=()=>({data:Object.fromEntries(Object.entries(ids).map(([symbol,[id,nameid]])=>[nameid,{id,symbol,nameid,prices:{USD:'12.3456'},percent_change_24h:'-1.25'}])),meta:{synced_at:'2026-12-12T00:59:00Z',vs:['USD'],not_found:[]}});
let checks=0;const test=fn=>{fn();checks++};const read=f=>validatePublicReference(f,now);
test(()=>assert.equal(Object.keys(read(fixture())).length,6));
for(const [symbol,[id,slug]] of Object.entries(ids)){test(()=>assert.equal(read(fixture())[symbol].price,12.3456));test(()=>{const f=fixture();f.data[slug].id='wrong';assert.equal(read(f)[symbol],undefined)});test(()=>{const f=fixture();f.meta.not_found=[id];assert.equal(read(f)[symbol],undefined)})}
for(const value of ['','NaN','Infinity','0','-1',' 12',null,12])test(()=>{const f=fixture();f.data.bitcoin.prices.USD=value;assert.equal(read(f).BTC,undefined)});
for(const value of ['','-101','Infinity',null,1])test(()=>{const f=fixture();f.data.bitcoin.percent_change_24h=value;assert.equal(read(f).BTC.change,null)});
for(const value of ['0','-100','1.25'])test(()=>{const f=fixture();f.data.bitcoin.percent_change_24h=value;assert.equal(read(f).BTC.change,Number(value))});
for(const value of ['2026-12-12T01:00:01Z','2026-12-12T00:45:00Z','2026-11-31T00:59:00Z','invalid'])test(()=>{const f=fixture();f.meta.synced_at=value;assert.equal(Object.keys(read(f)).length,0)});
test(()=>{const f=fixture();f.meta.vs=['USDT'];assert.equal(Object.keys(read(f)).length,0)});
test(()=>{const f=fixture();delete f.data.ripple;assert.equal(Object.keys(read(f)).length,5)});
test(()=>assert.equal(Object.keys(read(null)).length,0));

const model=(rows=read(fixture()),lang='en',at=now)=>referenceDisplay(rows,lang,at);
const entry=(m,symbol)=>m.entries.find(r=>r.symbol===symbol);
test(()=>assert.equal(model().entries.length,6));
test(()=>assert.equal(model().currency,'USD'));
test(()=>assert.equal(model().source,'Data provided by CoinLore'));
test(()=>assert.equal(model().period,'24h reference change'));
test(()=>assert.equal(model().snapshot,Date.parse('2026-12-12T00:59:00Z')));
test(()=>assert.equal(entry(model(),'BTC').price,'12.35'));
test(()=>assert.equal(entry(model(),'BTC').change,'-1.25%'));
test(()=>assert.equal(entry(model(),'BTC').state,'down'));
for(const [price,expected] of [[0.123456789,'0.12345679'],[0.000000001,'< 0.00000001'],[12345,'12,345.00']])test(()=>{const rows=read(fixture());rows.BTC.price=price;assert.equal(entry(model(rows),'BTC').price,expected)});
for(const [change,state,shown] of [[0,'flat','0.00%'],[0.001,'flat','0.00%'],[-0.001,'flat','0.00%'],[1.25,'up','+1.25%'],[null,'missing','—'],[NaN,'missing','—'],[-101,'missing','—']])test(()=>{const rows=read(fixture());rows.BTC.change=change;const r=entry(model(rows),'BTC');assert.equal(r.state,state);assert.equal(r.change,shown)});
test(()=>{const rows=read(fixture());rows.BTC.source='Other';assert.equal(entry(model(rows),'BTC').price,'—');assert.equal(entry(model(rows),'BTC').change,'—')});
test(()=>{const rows=read(fixture());delete rows.BTC;assert.equal(model(rows).status,'Some references unavailable');assert.equal(entry(model(rows),'BTC').source,null)});
test(()=>{const rows=read(fixture());rows.BTC.at--;assert.equal(model(rows).snapshot,null)});
test(()=>assert.equal(model(read(fixture()),'en',now+900000).source,null));
test(()=>assert.equal(model(read(fixture()),'zh-CN').source,'数据来源：CoinLore'));
test(()=>assert.equal(model(read(fixture()),'my-MM').source,'အချက်အလက်ရင်းမြစ် — CoinLore'));
test(()=>assert.equal(model(read(fixture()),'unknown').source,'Data provided by CoinLore'));
test(()=>assert.equal(model(read(fixture()),'constructor').source,'Data provided by CoinLore'));
test(()=>assert.equal(model(null).status,'Reference unavailable or expired'));
test(()=>assert.equal(model(Object.create({BTC:read(fixture()).BTC})).source,null));


for(const [value,expected] of [['1e3',1000],['1.25E-7',1.25e-7],['2.5e+1',25],['5e-324',5e-324],['1e-8',1e-8]])test(()=>{const f=fixture();f.data.bitcoin.prices.USD=value;assert.equal(read(f).BTC.price,expected)});
for(const value of ['1e309','1e-324','1e9999','1e-9999','1e','e3','01e3','1.e3','1e+','1e3\n','1e3 ','0x10','+1e2','-1e-3','1e12','1e+325','1e-325','1.2.3e1'])test(()=>{const f=fixture();f.data.bitcoin.prices.USD=value;assert.equal(read(f).BTC,undefined)});
for(const [value,expected] of [['-2.5e-1',-0.25],['0e3',0],['1e2',100]])test(()=>{const f=fixture();f.data.bitcoin.percent_change_24h=value;assert.equal(read(f).BTC.change,expected)});
for(const value of ['1e-324','-1e-324','1e309','-1.01e2','1e10'])test(()=>{const f=fixture();f.data.bitcoin.percent_change_24h=value;assert.equal(read(f).BTC.change,null)});
for(const [change,expected,state] of [[-0.005,'-0.01%','down'],[0.005,'+0.01%','up'],[-1.005,'-1.01%','down'],[1.005,'+1.01%','up'],[-0.0049,'0.00%','flat']])test(()=>{const rows=read(fixture());rows.BTC.change=change;const e=entry(model(rows),'BTC');assert.equal(e.change,expected);assert.equal(e.state,state)});

console.log(JSON.stringify({checks,scope:'offline synthetic only'}));
