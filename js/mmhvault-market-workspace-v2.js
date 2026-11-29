/* MMHVAULT Market V2 — presentation only; existing Exchange remains the data owner. */
(function(){
'use strict';
const COPY={
en:{market:'Market',convert:'Convert',overview:'Market overview',currency:'Currency',gold:'Gold',crypto:'Crypto',oil:'Fuel & Oil',reference:'Market reference',unavailable:'No verified quote available',note:'Market reference only. Personal rates are managed in Convert.',pending:'Data source not connected in this release',pairs:'Currency reference rates',heading:'Markets and currency conversion'},
zh:{market:'市场',convert:'换算',overview:'市场概览',currency:'货币',gold:'黄金',crypto:'加密货币',oil:'燃油与石油',reference:'市场参考价',unavailable:'暂无已验证行情',note:'仅展示市场参考价，个人汇率请在换算中管理。',pending:'本版本尚未接入数据来源',pairs:'货币参考汇率',heading:'市场行情与货币换算'},
my:{market:'ဈေးကွက်',convert:'ငွေလဲရန်',overview:'ဈေးကွက် အနှစ်ချုပ်',currency:'ငွေကြေး',gold:'ရွှေ',crypto:'ခရစ်ပတို',oil:'စက်သုံးဆီနှင့်ရေနံ',reference:'ဈေးကွက် ရည်ညွှန်းနှုန်း',unavailable:'အတည်ပြုထားသော ဈေးနှုန်း မရှိပါ',note:'ဈေးကွက် ရည်ညွှန်းနှုန်းသာ ဖြစ်သည်။ ကိုယ်ပိုင်နှုန်းကို ငွေလဲရန်တွင် စီမံပါ။',pending:'ဤဗားရှင်းတွင် ဒေတာရင်းမြစ် မချိတ်ဆက်ရသေးပါ',pairs:'ငွေလဲ ရည်ညွှန်းနှုန်းများ',heading:'ဈေးကွက်နှင့် ငွေလဲခြင်း'}
};
function safeRate(rates,code){const raw=rates&&rates[code];return typeof raw==='number'&&Number.isFinite(raw)&&raw>0?raw:null}
const EXTRA={
en:{back:'All markets',details:'Market details',source:'Source',updated:'Updated',stale:'Last available · stale',fresh:'Recent quote',usd:'USD per troy ounce',usdt:'USDT',unknown:'Unknown time',unavailable:'No verified quote available',noHistory:'Historical series not available',search:'Search currency or symbol',noResults:'No matching instruments'},
zh:{back:'全部市场',details:'行情详情',source:'来源',updated:'更新时间',stale:'上次报价 · 已过期',fresh:'近期报价',usd:'美元 / 金衡盎司',usdt:'USDT',unknown:'时间未知',unavailable:'暂无已验证行情',noHistory:'暂无历史行情',search:'搜索币种或代码',noResults:'没有匹配的行情'},
my:{back:'ဈေးကွက်အားလုံး',details:'ဈေးကွက် အသေးစိတ်',source:'ရင်းမြစ်',updated:'အပ်ဒိတ်အချိန်',stale:'နောက်ဆုံးဈေးနှုန်း · သက်တမ်းလွန်',fresh:'မကြာသေးမီ ဈေးနှုန်း',usd:'USD / troy ounce',usdt:'USDT',unknown:'အချိန် မသိရပါ',unavailable:'အတည်ပြုထားသော ဈေးနှုန်း မရှိပါ',noHistory:'ဈေးနှုန်းမှတ်တမ်း မရှိပါ',search:'ငွေကြေး သို့မဟုတ် သင်္ကေတ ရှာရန်',noResults:'ကိုက်ညီသော ဈေးနှုန်း မရှိပါ'}
};
const SYMBOLS=['BTC','ETH','SOL','BNB','XRP','DOGE','ADA','TRX'];
// V2.0.4: owner-scoped device preferences, no quote storage or additional requests.
// Currency codes mirror the existing Asia catalogue; review together when it changes.
const WATCH_FX=["MMK","THB","CNY","JPY","KRW","KPW","HKD","MOP","TWD","MNT","SGD","MYR","IDR","VND","PHP","KHR","LAK","BND","INR","PKR","BDT","NPR","LKR","BTN","MVR","AFN","AED","SAR","QAR","KWD","BHD","OMR","JOD","ILS","IQD","IRR","YER","LBP","SYP","TRY","AMD","GEL","AZN","KZT","KGS","UZS","TJS","TMT","RUB","EUR","EGP","AUD"];
const WATCH_IDS=Object.freeze([...WATCH_FX.map(c=>'fx:'+c),'gold:XAU',...SYMBOLS.map(c=>'crypto:'+c)]);
const WATCH_SET=new Set(WATCH_IDS),WATCH_PREFIX='mmhvault-market-watchlist-v204:';
const WATCH_COPY={
en:{watch:'Watchlist',add:'Add',title:'Add to watchlist',search:'Search currencies, gold or crypto',empty:'No favourites yet.',signin:'Sign in to save favourites.',local:'Saved on this device',remove:'Remove',up:'Move up',down:'Move down',close:'Close',error:'Unable to save or read favourites on this device.',saved:'Watchlist updated',already:'Saved',unknown:'Update time unavailable',back:'Back to watchlist'},
zh:{watch:'自选行情',add:'添加',title:'添加自选行情',search:'搜索货币、黄金或加密货币',empty:'暂无自选行情。',signin:'登录后可保存自选行情。',local:'仅保存在此设备',remove:'取消收藏',up:'上移',down:'下移',close:'关闭',error:'无法在此设备读取或保存自选行情。',saved:'自选行情已更新',already:'已收藏',unknown:'更新时间不可用',back:'返回自选行情'},
my:{watch:'စောင့်ကြည့်စာရင်း',add:'ထည့်ရန်',title:'စောင့်ကြည့်စာရင်းသို့ ထည့်ရန်',search:'ငွေကြေး၊ ရွှေ သို့မဟုတ် ခရစ်ပတို ရှာရန်',empty:'စာရင်း မရှိသေးပါ။',signin:'သိမ်းရန် အကောင့်ဝင်ပါ။',local:'ဤစက်တွင်သာ သိမ်းထားသည်',remove:'ဖယ်ရန်',up:'အပေါ်သို့ ရွှေ့ရန်',down:'အောက်သို့ ရွှေ့ရန်',close:'ပိတ်ရန်',error:'ဤစက်တွင် ဖတ်၍ သို့မဟုတ် သိမ်း၍ မရပါ။',saved:'စာရင်း ပြင်ဆင်ပြီးပါပြီ',already:'သိမ်းပြီး',unknown:'အပ်ဒိတ်အချိန် မရှိပါ',back:'စာရင်းသို့ ပြန်ရန်'}
};
function watchNormalize(rows){return Array.isArray(rows)?[...new Set(rows.filter(x=>typeof x==='string'&&WATCH_SET.has(x)))]:[]}
function watchKey(uid){return typeof uid==='string'&&uid.trim()&&uid.length<=128?WATCH_PREFIX+encodeURIComponent(uid):null}
function watchStore(storage,getOwner){
 function read(uid){const k=watchKey(uid);if(!k||uid!==getOwner())return {ok:false,rows:[]};try{const raw=storage.getItem(k);if(raw===null)return {ok:true,rows:[]};const data=JSON.parse(raw);if(data?.version!==1||data.owner!==uid||!Array.isArray(data.rows))return {ok:false,rows:[]};return {ok:true,rows:watchNormalize(data.rows)}}catch(_){return {ok:false,rows:[]}}}
 function change(uid,id,action){const current=read(uid);if(!current.ok||!WATCH_SET.has(id))return {ok:false,rows:[]};const rows=current.rows.slice(),i=rows.indexOf(id);if(action==='add'){if(i<0)rows.push(id)}else if(action==='remove'){if(i>=0)rows.splice(i,1)}else if(action==='up'||action==='down'){const j=i+(action==='up'?-1:1);if(i>=0&&j>=0&&j<rows.length)[rows[i],rows[j]]=[rows[j],rows[i]]}else return {ok:false,rows:current.rows};if(uid!==getOwner())return {ok:false,rows:[]};try{storage.setItem(watchKey(uid),JSON.stringify({version:1,owner:uid,rows}));return {ok:true,rows}}catch(_){return {ok:false,rows:current.rows}}}
 return {read,change}
}
// Serialize same-origin tab writes where Web Locks is available. Keep the existing
// synchronous device-local behavior on older browsers; it cannot guarantee cross-tab atomicity.
async function watchChangeLocked(store,locks,uid,id,action,isCurrent){
 const key=watchKey(uid),denied=()=>({ok:false,rows:[]});
 if(!key||!isCurrent())return denied();
 const run=()=>isCurrent()?store.change(uid,id,action):denied();
 try{
  if(typeof locks?.request==='function')return await locks.request(key,{mode:'exclusive'},run);
  return run();
 }catch(_){return denied()}
}
function watchOwner(){try{return typeof currentSessionUser!=='undefined'?String(currentSessionUser?.id||''):''}catch(_){return ''}}
function watchFmt(v,lang){return typeof v!=='number'||!Number.isFinite(v)||v<=0?'—':v<1e-8?v.toExponential(6):new Intl.NumberFormat(lang==='zh'?'zh-CN':lang,{maximumSignificantDigits:10}).format(v)}
function watchName(id,lang){const [kind,code]=id.split(':');if(kind==='fx'){let label=code;try{label=new Intl.DisplayNames([lang==='zh'?'zh-CN':lang],{type:'currency'}).of(code)||code}catch(_){}return 'USD / '+code+' · '+label}return kind==='gold'?'XAU / USD · '+COPY[lang].gold:code}
function watchItems(snap,lang){return WATCH_IDS.map(id=>{const [kind,code]=id.split(':');const q=kind==='gold'?snap.gold:kind==='crypto'?snap.coins[code]:null;return {id,category:kind==='fx'?'currency':kind,name:watchName(id,lang),q,value:kind==='fx'?safeRate(snap.fx,code):q?.price??null,unit:kind==='fx'?code:kind==='gold'?EXTRA[lang].usd:q?.unit||''}})}
// V2.0.5 history contract — no network, persistence or enabled permissions.
const HISTORY_APPROVALS=Object.freeze([]);
const HISTORY_RANGES=Object.freeze({'24H':86400000,'7D':604800000,'30D':2592000000,'90D':7776000000,'1Y':31536000000,ALL:Infinity});
const HISTORY_TEXT={
 en:{history:'Price history',category:'Back to category',status:'Quote status',unknownStatus:'Freshness unverified',unknownSource:'Source unavailable',quote:'Quote unit',observations:'Recorded observations',noHistory:'No verified historical prices available',range:'History range',detail:'Open details',public:'Public FX cache'},
 zh:{history:'历史走势',category:'返回分类',status:'行情状态',unknownStatus:'时效未核实',unknownSource:'来源不可用',quote:'报价单位',observations:'实际记录点',noHistory:'暂无已验证历史行情',range:'历史时间范围',detail:'查看详情',public:'公共外汇缓存'},
 my:{history:'ဈေးနှုန်းမှတ်တမ်း',category:'အမျိုးအစားသို့ ပြန်ရန်',status:'ဈေးနှုန်း အခြေအနေ',unknownStatus:'သက်တမ်း မစစ်ဆေးရသေးပါ',unknownSource:'ရင်းမြစ် မရှိပါ',quote:'ဈေးနှုန်း ယူနစ်',observations:'မှတ်တမ်းတင်ထားသော အချက်များ',noHistory:'အတည်ပြုထားသော ဈေးနှုန်းမှတ်တမ်း မရှိပါ',range:'မှတ်တမ်း ကာလ',detail:'အသေးစိတ် ကြည့်ရန်',public:'အများသုံး ငွေလဲနှုန်း ကက်ရှ်'}
};
function historyKey(s){
 if(!s||!['fx','gold','crypto'].includes(s.kind)||!['code','source','currency','unit','region','side'].every(k=>typeof s[k]==='string'&&s[k].trim()&&s[k].length<=100)||!/^[A-Z0-9]{2,12}$/.test(s.code)||!/^[A-Z]{3,5}$/.test(s.currency))return null;
 return JSON.stringify([s.kind,s.code,s.source,s.currency,s.unit,s.region,s.side]);
}
function verifiedHistory(rows,series,approved=HISTORY_APPROVALS,now=Date.now()){
 const key=historyKey(series);
 if(!key||!Array.isArray(approved)||!approved.includes(key)||!Number.isFinite(now)||!Array.isArray(rows)||rows.length>50000)return [];
 const points=new Map(),conflict=new Set();
 for(const row of rows){
  if(historyKey(row)!==key||row.origin!=='market-observation'||row.verified!==true||typeof row.price!=='number'||!Number.isFinite(row.price)||row.price<=0||row.price>=1e15||!Number.isSafeInteger(row.time)||row.time<=0||row.time>now)continue;
  if(points.has(row.time)&&points.get(row.time)!==row.price)conflict.add(row.time);else points.set(row.time,row.price);
 }
 return [...points].filter(([t])=>!conflict.has(t)).sort((a,b)=>a[0]-b[0]).map(([time,price])=>({time,price}));
}
function historyWindow(points,range,now){
 if(!Object.hasOwn(HISTORY_RANGES,range)||!Number.isFinite(now))return [];
 const span=HISTORY_RANGES[range],start=now-span,inside=points.filter(p=>p.time>=start&&p.time<=now);
 if(inside.length<2)return [];
 if(range!=='ALL'&&(inside[0].time>start+span*.25||inside[inside.length-1].time<now-span*.25))return [];
 return inside;
}
function publicFxQuote(cache,code,value,now=Date.now()){
 if(code==='MMK'||typeof value!=='number'||!Number.isFinite(value)||value<=0||value>=1e15||cache?.result!=='success'||cache.base_code!=='USD'||cache.rates?.USD!==1||Number(cache.rates?.[code])!==value)return null;
 const time=Number(cache.time_last_update_unix)*1000,next=Number(cache.time_next_update_unix)*1000;
 if(!Number.isFinite(time)||!Number.isFinite(next)||time<=0||time>now+60000||next<=now||next<time||now-time>48*3600000)return null;
 return {price:value,time,stale:false,source:'public-fx-cache'};
}
function instrumentIcon(id){
 const [kind,code]=id.split(':');
 if(kind==='gold')return '◈';
 if(kind==='crypto')return ({BTC:'₿',ETH:'Ξ',SOL:'◎',BNB:'◆',XRP:'✕',DOGE:'Ð',ADA:'◉',TRX:'▲'})[code]||'◈';
 if(kind==='fx'&&WATCH_FX.includes(code))return code==='EUR'?'🇪🇺':String.fromCodePoint(...[...code.slice(0,2)].map(c=>127397+c.charCodeAt(0)));
 return '⇄';
}
function instrumentItems(snap,lang){
 const items=watchItems(snap,lang);
 for(const code of Object.keys(snap.fx).filter(k=>/^[A-Z]{3}$/.test(k)&&k!=='USD'&&!WATCH_FX.includes(k)))items.push({id:'fx:'+code,category:'currency',name:watchName('fx:'+code,lang),value:safeRate(snap.fx,code),unit:code,q:null});
 return items.map(item=>item.category==='currency'?{...item,q:publicFxQuote(snap.publicCache,item.id.split(':')[1],item.value)}:item);
}
// End V2.0.5 pure helpers.
const UX_COPY={en:{edit:'Edit',done:'Done',all:'All'},zh:{edit:'编辑',done:'完成',all:'全部'},my:{edit:'ပြင်ရန်',done:'ပြီးပါပြီ',all:'အားလုံး'}};
function instrumentMatches(item,query,lang,kind='all'){
 if(kind!=='all'&&item.category!==kind)return false;
 const q=String(query||'').trim().toLocaleLowerCase();
 return !q||[item.id,item.name,item.category,COPY[lang][item.category],instrumentIcon(item.id),...['en','zh','my'].map(l=>watchName(item.id,l))].some(x=>String(x||'').toLocaleLowerCase().includes(q));
}
function watchModeAllowed(owner,ready,ids,editing){return !!(owner&&ready&&ids.length&&editing)}
function rowActionKey(id,action){return id+'|'+action}
function instrumentPrice(item,lang){const v=item.q?.price??item.value??null;return v===null?'—':watchFmt(v,lang)+(item.unit?' '+item.unit:'')}
// End V2.0.6 helpers.
// Integration QA: existing public cache only; never use it for cash MMK.
function publicCacheRates(cache,now=Date.now()){
 const rates=Object.create(null);
 for(const [code,raw] of Object.entries(cache?.rates||{})){
  if(!/^[A-Z]{3}$/.test(code)||code==='USD'||code==='MMK')continue;
  const value=Number(raw);
  if(publicFxQuote(cache,code,value,now))rates[code]=value;
 }
 return rates;
}
function marketCryptoMetadata(status,raw){
 const source=status?.source;
 const known=source==='Live · Binance public feed'||source==='Fallback feed';
 // Legacy producer coerces absent change to zero. Until it exposes raw validity,
 // zero cannot be distinguished from missing data and is deliberately not shown.
 return {unit:source==='Live · Binance public feed'?'USDT':source==='Fallback feed'?'USD':'',
  source:source==='Fallback feed'?'CoinGecko':source||'',
  change:known&&typeof raw==='number'&&Number.isFinite(raw)&&raw!==0?raw:null};
}
function marketNotice(host,message,type){
 try{if(typeof host?.MMHUI?.toast!=='function')return false;host.MMHUI.toast(message,{title:'MMHVAULT',type});return true}catch(_){return false}
}
// End integration QA helpers.
function quote(price,time,maxAge,source,available,now=Date.now()){
 if(typeof price!=='number'||!Number.isFinite(price)||price<=0)return null;
 const t=typeof time==='number'?time:Date.parse(time||'');
 if(!Number.isFinite(t)||t<=0||t>now+60000)return null;
 return {price,time:t,source:String(source||''),stale:!available||now-t>=maxAge};
}
function marketSnapshot(){
 let fx={},gold=null,coins={},publicCache=null;
 try{publicCache=JSON.parse(localStorage.getItem('mmhvault-public-asia-fx-v10')||'null')}catch(_){}
 try{const reader=window.MMHExchangeMarketReferenceV2;fx=reader?reader.getRates?.()||{}:publicCacheRates(publicCache)}catch(_){}
 try{if(typeof goldMarketState!=='undefined'){const g=goldMarketState;gold=quote(g.spotUSD,g.updatedAt,900000,g.source,!g.stale)}}catch(_){}
 try{if(typeof livePrices!=='undefined'&&typeof cryptoQuoteStatusV1!=='undefined'){
 const q=cryptoQuoteStatusV1;for(const symbol of SYMBOLS){const p=livePrices[symbol];const v=quote(p?.price,q.updatedAt,120000,q.source,q.available);if(v){const meta=marketCryptoMetadata(q,p.change);if(meta.unit)coins[symbol]={...v,...meta}}}
 }}catch(_){}
 return {fx,gold,coins,publicCache};
}
function locale(){let l=document.documentElement.lang||'en';try{l=localStorage.getItem('mmhvault_language_v3363')||l}catch(_){}l=l.toLowerCase();return l.startsWith('zh')?'zh':l.startsWith('my')||l==='mm'?'my':'en'}
const V274_COPY={en:{all:'Overview',currency:'Exchange',gold:'Gold',crypto:'Crypto',oil:'Energy',snapshot:'Today’s Market Snapshot',localgold:'Myanmar Gold',fuel:'Fuel Prices',edible:'Edible Oil',converter:'Currency Converter',sections:'Market sections'},zh:{all:'概览',currency:'汇率',gold:'黄金',crypto:'加密货币',oil:'能源',snapshot:'今日市场概览',localgold:'缅甸黄金',fuel:'燃油价格',edible:'食用油',converter:'货币换算',sections:'市场栏目'},my:{all:'ခြုံငုံ',currency:'ငွေလဲ',gold:'ရွှေ',crypto:'ခရစ်ပတို',oil:'စွမ်းအင်',snapshot:'ယနေ့ ဈေးကွက်အနှစ်ချုပ်',localgold:'မြန်မာ့ရွှေ',fuel:'စက်သုံးဆီဈေး',edible:'စားသုံးဆီ',converter:'ငွေကြေးတွက်ချက်မှု',sections:'ဈေးကွက်ကဏ္ဍများ'}};
function mount(){
const page=document.getElementById('exchange');if(!page||page.dataset.marketV2Mounted)return;
const head=page.querySelector('.ex-template-head');if(!head)return;
const nav=document.createElement('div');nav.className='mv2-nav';nav.setAttribute('role','tablist');
const surface=document.createElement('section');surface.className='mv2-surface';surface.id='mv2-market-panel';surface.setAttribute('role','tabpanel');surface.setAttribute('aria-labelledby','mv2-tab-market');
const heading=document.createElement('h2');heading.dataset.mv2Text='overview';heading.hidden=true;surface.append(heading);
const grid=document.createElement('div');grid.className='mv2-grid';
let category='all',selectedInstrument=null,fromWatch=false,historyRange='ALL',watchEditing=false,optionKind='all';
const icons={currency:'⇄',gold:'◈',crypto:'₿',oil:'◉'};
for(const key of ['currency','gold','crypto','oil']){
 const card=document.createElement('button');card.type='button';card.className='mv2-card';card.dataset.mv2Category=key;card.addEventListener('click',()=>{category=key;selectedInstrument=null;fromWatch=false;search.value='';paint();detail.querySelector('h2').focus()});
 const icon=document.createElement('span');icon.className='mv2-icon';icon.setAttribute('aria-hidden','true');icon.textContent=icons[key];
 const label=document.createElement('h3');label.dataset.mv2Text=key;
 const value=document.createElement('div');value.className='mv2-value';value.dataset.mv2Value=key;
 const status=document.createElement('small');status.dataset.mv2Status=key;
 card.append(icon,label,value,status);grid.append(card);
}
surface.append(grid);
const snapshot=document.createElement('section');snapshot.className='mv274-snapshot mv2-pairs';const snapshotTitle=document.createElement('h2');snapshot.append(snapshotTitle);
const snapshotRows=document.createElement('div');snapshotRows.className='mv274-snapshot-rows';snapshot.append(snapshotRows);surface.append(snapshot);
const converter=document.createElement('button');converter.type='button';converter.className='mv2-watch-btn mv274-convert';converter.addEventListener('click',()=>select(active==='convert'&&page.dataset.exchangeSubview!=='saved'?'market':'convert'));const savedRates=document.createElement('button');savedRates.type='button';savedRates.className='mv2-watch-btn mv281-saved';savedRates.addEventListener('click',()=>select(active==='convert'&&page.dataset.exchangeSubview==='saved'?'market':'saved'));const fxHome=document.createElement('button');fxHome.type='button';fxHome.className='mv281-fx-home';fxHome.addEventListener('click',()=>select('market'));const savedLabels={en:'Saved Rates',zh:'已保存汇率',my:'သိမ်းထားသော ငွေလဲနှုန်းများ'};
function jump(kind){category=kind;selectedInstrument=null;fromWatch=false;search.value='';select('market')}
function renderSnapshot(snap,lang){const c=V274_COPY[lang],all=instrumentItems(snap,lang);snapshotTitle.textContent=c.snapshot;snapshotRows.replaceChildren();
 for(const [key,label,ids] of [['currency',c.currency,['fx:MMK','fx:CNY','fx:THB']],['gold',c.localgold,['gold:XAU']],['crypto',c.crypto,['crypto:BTC','crypto:ETH','crypto:BNB']],['oil',c.fuel,[]],['oil',c.edible,[]]]){const b=document.createElement('button');b.type='button';b.className='mv274-snapshot-row';b.dataset.kind=key;const name=document.createElement('strong');name.textContent=icons[key]+' '+label;const values=document.createElement('span');values.className='mv274-snapshot-values';
 for(const id of ids){const item=all.find(x=>x.id===id),line=document.createElement('span');line.textContent=(id==='gold:XAU'?'XAU/USD':id.startsWith('fx:')?'USD/'+id.split(':')[1]:id.split(':')[1])+' · '+(item?instrumentPrice(item,lang):'—');values.append(line)}
 if(!ids.length||key==='gold'){const line=document.createElement('span');line.textContent=(key==='gold'?c.localgold+' · ':'')+COPY[lang].pending;values.append(line)}const arrow=document.createElement('span');arrow.textContent='›';arrow.setAttribute('aria-hidden','true');b.append(name,values,arrow);b.addEventListener('click',()=>{jump(key);detailTitle.focus()});snapshotRows.append(b)}
}
const note=document.createElement('p');note.className='mv2-note';note.dataset.mv2Text='note';surface.append(note);
const pairs=document.createElement('div');pairs.className='mv2-pairs';const title=document.createElement('h2');title.dataset.mv2Text='pairs';pairs.append(title);
for(const code of ['MMK','THB','CNY','JPY','SGD','INR','KRW','MYR','VND','AED','AMD']){
 const row=document.createElement('button');row.type='button';row.className='mv2-row mv2-instrument-link';row.addEventListener('click',()=>openInstrument('fx:'+code,'currency',false));
 const label=document.createElement('span');label.textContent='USD / '+code;
 const value=document.createElement('span');value.dataset.mv2Rate=code;row.append(label,value);pairs.append(row);
}
surface.append(pairs);
const watch=document.createElement('section');watch.className='mv2-pairs mv2-watch';
const watchHead=document.createElement('div');watchHead.className='mv2-watch-head';
const watchTitle=document.createElement('h2');watchTitle.tabIndex=-1;
const add=document.createElement('button');add.type='button';add.className='mv2-watch-btn';
const editWatch=document.createElement('button');editWatch.type='button';editWatch.className='mv2-watch-btn';
const tools=document.createElement('div');tools.className='mv2-watch-actions';tools.append(editWatch,add);watchHead.append(watchTitle,tools);
const hint=document.createElement('p');hint.className='mv2-note';
const watchStatus=document.createElement('p');watchStatus.className='mv2-note';watchStatus.setAttribute('role','status');watchStatus.setAttribute('aria-live','polite');
const watchRows=document.createElement('div');watchRows.className='mv2-watch-rows';
watch.append(watchHead,hint,watchStatus,watchRows);surface.insertBefore(watch,pairs);
const dialog=document.createElement('dialog');dialog.className='mv2-watch-dialog';dialog.setAttribute('aria-labelledby','mv2-watch-title');
const dh=document.createElement('div');dh.className='mv2-watch-head';const dt=document.createElement('h2');dt.id='mv2-watch-title';
const dc=document.createElement('button');dc.type='button';dc.className='mv2-watch-btn';dc.textContent='×';dh.append(dt,dc);
const body=document.createElement('div');body.className='mv2-watch-body';
const input=document.createElement('input');input.type='search';input.className='mv2-search';input.autocomplete='off';
const filters=document.createElement('div');filters.className='mv2-history-ranges';filters.setAttribute('role','group');
const options=document.createElement('div');options.className='mv2-watch-options';
const dialogStatus=document.createElement('p');dialogStatus.className='mv2-note';dialogStatus.setAttribute('role','status');dialogStatus.hidden=true;body.append(input,filters,dialogStatus,options);dialog.append(dh,body);surface.append(dialog);
const store=watchStore({getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v)},watchOwner);
let uid='',ids=[],ready=false,msg='',watchGeneration=0;
const wc=()=>WATCH_COPY[locale()];
function closeWatch(){if(dialog.open)dialog.close();input.value='';optionKind='all'}
function syncWatch(){const next=watchOwner();if(next!==uid){watchGeneration++;closeWatch();uid=next;ids=[];msg='';watchEditing=false;watchRows.replaceChildren();options.replaceChildren();if(fromWatch){category='all';selectedInstrument=null;fromWatch=false}}const x=store.read(uid);ready=x.ok;ids=x.rows;watchEditing=watchModeAllowed(uid,ready,ids,watchEditing)}
function button(txt,label,fn,disabled=false){const b=document.createElement('button');b.type='button';b.className='mv2-watch-btn';b.textContent=txt;b.title=label;b.setAttribute('aria-label',label);b.disabled=disabled;b.addEventListener('click',fn);return b}
async function mutateWatch(id,action,expected){
 if(!expected||expected!==uid||expected!==watchOwner()){paint();return}
 const stamp=watchGeneration,current=()=>stamp===watchGeneration&&expected===uid&&expected===watchOwner();
 let locks;try{locks=navigator.locks}catch(_){}
 const result=await watchChangeLocked(store,locks,expected,id,action,current);
 if(!current()){paint();return}
 msg=result.ok?'saved':'error';paint();if(!dialog.open&&marketNotice(window,wc()[msg],result.ok?'success':'error')){msg='';for(const n of [watchStatus,detailStatus]){n.textContent='';n.hidden=true}}if(dialog.open){input.focus({preventScroll:true});return}if(category==='all'){
 const row=watchRows.querySelector('[data-watch-id="'+id+'"]'),control=row&&[...row.querySelectorAll('button')].find(b=>b.dataset.mv2Focus===rowActionKey(id,action)&&!b.disabled);(control||row?.querySelector('button')||(watchEditing?editWatch:add)).focus({preventScroll:true})
 }else detailRows.querySelector('[data-watch-star="'+id+'"]')?.focus({preventScroll:true})}
function openWatchDetail(id,expected){if(expected!==uid||expected!==watchOwner()||!ids.includes(id)){paint();return}const item=watchItems(marketSnapshot(),locale()).find(x=>x.id===id);if(!item)return;search.value='';openInstrument(id,item.category,true)}
function drawOptions(){
 const c=wc(),lang=locale(),q=input.value,expected=uid,scroll=body.scrollTop;options.replaceChildren();filters.replaceChildren();filters.setAttribute('aria-label',EXTRA[lang].search);if(!ready)return;
 for(const kind of ['all','currency','gold','crypto']){const name=kind==='all'?UX_COPY[lang].all:COPY[lang][kind];const b=button(name,name,()=>{optionKind=kind;body.scrollTop=0;drawOptions();filters.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})});b.dataset.mv2Focus='filter:'+kind;b.setAttribute('aria-pressed',String(optionKind===kind));filters.append(b)}
 for(const item of instrumentItems(marketSnapshot(),lang).filter(x=>WATCH_SET.has(x.id)&&instrumentMatches(x,q,lang,optionKind))){const saved=ids.includes(item.id);const b=button(instrumentIcon(item.id)+' '+item.name+(saved?' · '+c.already:''),item.name,()=>mutateWatch(item.id,'add',expected),saved);b.dataset.mv2Focus='option:'+item.id;options.append(b)}
 if(!options.children.length){const p=document.createElement('p');p.textContent=EXTRA[lang].noResults;options.append(p)}body.scrollTop=scroll
}
function renderWatch(){
 const c=wc(),lang=locale(),expected=uid,items=instrumentItems(marketSnapshot(),lang),ux=UX_COPY[lang],scroll=watchRows.scrollTop;
 watchTitle.textContent=c.watch+(ids.length?' · '+ids.length:'');add.textContent='+ '+c.add;add.disabled=!ready;editWatch.textContent=watchEditing?ux.done:ux.edit;editWatch.hidden=!ready||!ids.length;editWatch.setAttribute('aria-pressed',String(watchEditing));hint.textContent=c.local;watchRows.dataset.editing=String(watchEditing);dt.textContent=c.title;dc.setAttribute('aria-label',c.close);input.placeholder=c.search;input.setAttribute('aria-label',c.search);
 for(const n of [watchStatus,dialogStatus,detailStatus]){n.textContent=msg?c[msg]:'';n.hidden=!msg}watchRows.replaceChildren();
 if(!uid||!ready||!ids.length){const p=document.createElement('p');p.className='mv2-note';p.textContent=!uid?c.signin:!ready?c.error:c.empty;watchRows.append(p)}
 for(const [i,id] of ids.entries()){const item=items.find(x=>x.id===id);if(!item)continue;const row=document.createElement('div');row.className='mv2-watch-row';row.dataset.watchId=id;
 const open=button('',item.name,()=>openWatchDetail(id,expected));open.className='mv2-watch-open';open.dataset.mv2Focus=rowActionKey(id,'open');const name=document.createElement('strong');name.textContent=instrumentIcon(id)+' '+item.name;const meta=document.createElement('small');meta.textContent=item.value===null?EXTRA[lang].unavailable:item.q?[item.q.stale?EXTRA[lang].stale:EXTRA[lang].fresh,item.q.source==='public-fx-cache'?HISTORY_TEXT[lang].public:item.q.source,new Date(item.q.time).toLocaleString(lang)].filter(Boolean).join(' · '):COPY[lang].reference+' · '+c.unknown;open.append(name,meta);
 const value=document.createElement('span');value.className='mv2-watch-price';value.textContent=instrumentPrice(item,lang);
 const actions=document.createElement('div');actions.className='mv2-watch-actions';for(const [action,icon,label,disabled] of [['up','↑',c.up,i===0],['down','↓',c.down,i===ids.length-1],['remove','×',c.remove,false]]){const b=button(icon,label,()=>mutateWatch(id,action,expected),disabled);b.dataset.mv2Focus=rowActionKey(id,action);actions.append(b)}actions.hidden=!watchEditing;row.append(open,value,actions);watchRows.append(row)}watchRows.scrollTop=scroll;
 if(dialog.open)drawOptions()
}
editWatch.addEventListener('click',()=>{syncWatch();watchEditing=watchModeAllowed(uid,ready,ids,!watchEditing);msg='';paint();editWatch.focus({preventScroll:true})});
add.addEventListener('click',()=>{syncWatch();if(!ready)return;input.value='';optionKind='all';if(!dialog.open)dialog.showModal();drawOptions();input.focus()});
dc.addEventListener('click',closeWatch);input.addEventListener('input',drawOptions);
dialog.addEventListener('cancel',e=>{e.preventDefault();closeWatch()});
dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closeWatch()});
const detail=document.createElement('section');detail.className='mv2-detail';detail.hidden=true;
function openInstrument(id,kind,watchOrigin){category=kind;selectedInstrument=id;fromWatch=watchOrigin;watchEditing=false;historyRange='ALL';paint();detailTitle.focus()}
const back=document.createElement('button');back.type='button';back.className='mv2-back';back.dataset.mv2Text='back';back.addEventListener('click',()=>{const old=category,wasWatch=fromWatch,wasInstrument=!!selectedInstrument;category=wasInstrument&&!wasWatch?old:'all';selectedInstrument=null;fromWatch=false;paint();if(wasWatch)watchTitle.focus();else if(wasInstrument)detailTitle.focus();else grid.querySelector('[data-mv2-category="'+old+'"]')?.focus()});
const detailTitle=document.createElement('h2');detailTitle.tabIndex=-1;const goldToolbar=document.createElement('div');goldToolbar.className='mv283-gold-toolbar';goldToolbar.hidden=true;const cryptoToolbar=document.createElement('div');cryptoToolbar.className='mv288-crypto-toolbar';cryptoToolbar.hidden=true;
const goldReturn=button('←','',()=>select('market'));goldReturn.className='mv285-gold-return';goldReturn.hidden=true;const goldHome=button('','',()=>select('market'));goldHome.className='mv281-fx-home mv285-gold-home';goldHome.hidden=true;const goldTitleWrap=document.createElement('div');goldTitleWrap.className='mv284-gold-title';const goldUpdated=document.createElement('time');goldUpdated.className='mv284-gold-updated';goldUpdated.hidden=true;goldTitleWrap.append(goldHome,goldUpdated);
const goldActions=document.createElement('div');goldActions.className='mv277-actions mv284-gold-actions';const goldBaseBtn=button('', '',openGoldPicker);goldBaseBtn.className='mv277-base-trigger mv284-gold-base';goldBaseBtn.setAttribute('aria-expanded','false');const goldConvert=button('Convert','',()=>select('convert','gold'));goldConvert.className='mv284-gold-convert';
const goldPicker=document.createElement('div');goldPicker.className='mv277-picker mmh-shared-currency-v3 mv284-gold-picker';goldPicker.hidden=true;goldPicker.setAttribute('role','group');goldActions.append(goldBaseBtn,goldConvert,goldPicker);
const GOLD284={en:{ticker:'Gold quotes · original sources',display:'Display currency',convert:'Open Currency Converter',estimate:'Reference conversion',noRate:'No verified reference conversion',unit:'per troy ounce'},zh:{ticker:'黄金行情 · 原始来源',display:'显示币种',convert:'打开货币换算器',estimate:'参考换算',noRate:'暂无已验证参考换算',unit:'/ 金衡盎司'},my:{ticker:'ရွှေဈေး · မူရင်းရင်းမြစ်',display:'ပြသမည့်ငွေကြေး',convert:'ငွေကြေးတွက်ချက်မှု ဖွင့်ရန်',estimate:'ရည်ညွှန်းတွက်ချက်မှု',noRate:'အတည်ပြု ရည်ညွှန်းနှုန်း မရှိပါ',unit:'/ troy ounce'}};
const goldKey=id=>'mmhvault_market_gold_display_v284_'+id;
function goldChoice(id=watchOwner()){if(!id)return 'GLOBAL';try{const code=localStorage.getItem(goldKey(id));return fxBaseCodes().includes(code)?code:'GLOBAL'}catch(_){return 'GLOBAL'}}
function goldBase(){const choice=goldChoice();return choice==='GLOBAL'?fxSettingsBase():choice}
function closeGoldPicker(restore=false){if(goldPicker.hidden)return;if(goldPicker.hasAttribute('popover')){try{goldPicker.hidePopover()}catch(_){}goldPicker.removeAttribute('popover')}goldPicker.hidden=true;goldBaseBtn.setAttribute('aria-expanded','false');if(restore)goldBaseBtn.focus({preventScroll:true})}
function openGoldPicker(){if(!goldPicker.hidden){closeGoldPicker(true);return}const owner=watchOwner();if(!owner||category!=='gold'||selectedInstrument)return;const lang=locale(),c=GOLD284[lang];goldPicker.replaceChildren();const label=document.createElement('label'),field=document.createElement('input'),list=document.createElement('div'),selectEl=document.createElement('select');label.textContent=c.display;field.type='search';field.className='mv277-picker-search';field.placeholder=EXTRA[lang].search;field.setAttribute('aria-label',field.placeholder);list.className='mv277-picker-list ap-currency-list-v2';selectEl.hidden=true;selectEl.setAttribute('aria-hidden','true');for(const code of ['GLOBAL',...fxBaseCodes()]){const o=document.createElement('option');o.value=code;o.textContent=code;selectEl.append(o)}selectEl.value=goldChoice();goldPicker.append(label,field,list,selectEl);const fallback=()=>{list.replaceChildren();const q=field.value.toLocaleLowerCase();for(const code of ['GLOBAL',...fxBaseCodes()]){const name=code==='GLOBAL'?FX_BASE_COPY[lang].settings:fxName(code,lang);if(![code,name].some(x=>x.toLocaleLowerCase().includes(q)))continue;const b=button('',name,()=>{});b.dataset.apCurrency=code;b.setAttribute('aria-pressed',String(goldChoice()===code));const a=document.createElement('span'),n=document.createElement('span');a.textContent=code==='GLOBAL'?name:fxFlag(code)+' '+code;n.textContent=code==='GLOBAL'?'':name;b.append(a,n);list.append(b)}};try{if(!window.MMHCurrencyPickerV3?.render)throw Error('renderer unavailable');window.MMHCurrencyPickerV3.render({select:selectEl,search:field,list,group:goldPicker,label:c.display})}catch(_){field.oninput=fallback;fallback()}list.onclick=e=>{const code=e.target.closest('[data-ap-currency]')?.dataset.apCurrency;if(owner!==watchOwner()||category!=='gold'||selectedInstrument||!['GLOBAL',...fxBaseCodes()].includes(code)){closeGoldPicker();return}try{if(code==='GLOBAL')localStorage.removeItem(goldKey(owner));else localStorage.setItem(goldKey(owner),code)}catch(_){closeGoldPicker();return}closeGoldPicker(true);paint()};goldPicker.hidden=false;goldBaseBtn.setAttribute('aria-expanded','true');placeFxMenu(goldPicker,goldBaseBtn);if(typeof goldPicker.showPopover==='function'){goldPicker.setAttribute('popover','manual');try{goldPicker.showPopover()}catch(_){goldPicker.removeAttribute('popover')}}if(!matchMedia('(pointer:coarse)').matches)field.focus({preventScroll:true})}
document.addEventListener('pointerdown',e=>{if(!goldPicker.hidden&&!goldPicker.contains(e.target)&&!goldBaseBtn.contains(e.target))closeGoldPicker()},{passive:true});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!goldPicker.hidden){e.preventDefault();e.stopPropagation();closeGoldPicker(true)}},true);const repositionGold=()=>{if(!goldPicker.hidden)placeFxMenu(goldPicker,goldBaseBtn)};window.addEventListener('resize',repositionGold);window.visualViewport?.addEventListener('resize',repositionGold);
function goldReference(item,lang){const code=goldBase(),copy=GOLD284[lang];if(code==='USD')return '';const cache=marketSnapshot().publicCache,rate=publicCacheRates(cache)[code],value=item?.q?.price;if(!Number.isFinite(rate)||!Number.isFinite(value)||!Number.isFinite(value*rate)||value*rate<=0)return copy.noRate+' · '+code;return copy.estimate+' · '+watchFmt(value*rate,lang)+' '+code+' '+copy.unit}
function renderGoldTop(all,lang){const show=category==='gold'&&!selectedInstrument&&active==='market';goldActions.hidden=!show;goldUpdated.hidden=!show;if(!show){closeGoldPicker();return}const c=GOLD284[lang],item=all.find(x=>x.id==='gold:XAU'),base=goldBase();goldBaseBtn.textContent=fxFlag(base)+' '+base+' ⌄';goldBaseBtn.title=c.display;goldBaseBtn.setAttribute('aria-label',c.display+' '+base);goldBaseBtn.disabled=!watchOwner();goldConvert.textContent=COPY[lang].convert;goldConvert.title=c.convert;goldConvert.setAttribute('aria-label',c.convert);const t=item?.q?.time;goldUpdated.removeAttribute('datetime');goldUpdated.removeAttribute('title');if(Number.isFinite(t)&&t>0){const date=new Date(t);goldUpdated.dateTime=date.toISOString();goldUpdated.textContent=EXTRA[lang].updated+' · '+new Intl.DateTimeFormat(lang==='zh'?'zh-CN':lang,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(date);goldUpdated.title=[date.toLocaleString(lang),item.q.source||HISTORY_TEXT[lang].unknownSource,item.q.stale?EXTRA[lang].stale:EXTRA[lang].fresh].join(' · ');if(item.q.stale)goldUpdated.textContent+=' · '+EXTRA[lang].stale}else goldUpdated.textContent=EXTRA[lang].updated+' · —'}

const search=document.createElement('input');search.type='search';search.className='mv2-search';search.autocomplete='off';search.addEventListener('input',()=>{detailRows.scrollTop=0;renderDetails()});search.addEventListener('keydown',e=>{if(e.key==='Escape'&&category==='currency'){e.preventDefault();fxSearchOpen=false;search.value='';renderDetails();fxSearchBtn.focus({preventScroll:true})}});
const categoryCards=document.createElement('div');categoryCards.className='mv2-grid mv274-category-cards';
const detailRows=document.createElement('div');detailRows.className='mv2-detail-rows';
const categoryExtra=document.createElement('section');categoryExtra.className='mv2-pairs mv274-category-extra';
const FX_ORDER_V275=Object.freeze(['USD','THB','CNY','EUR','SGD','MYR','JPY','GBP','KRW','AED','TWD','AUD','NZD','CAD','HKD','INR','MOP','PHP','KHR','VND','LAK','IDR','BND','BDT','NPR','PKR','LKR','BHD','QAR','SAR','OMR','KWD','MNT','KZT','UZS','TJS','KGS','TMT','AFN','BTN','MVR','ILS','JOD','LBP','IQD','IRR','SYP','YER','AMD','AZN','GEL','TRY','KPW','RUB','XCD']);
const FX_COPY_V275={en:{ticker:'USD reference rates · not MMK buy/sell',board:'Exchange rates',unit:'MMK / currency',currency:'Currency',buy:'Buy',sell:'Sell',change:'Change',trend:'Price history',days:'Last 30 days',date:'Date / time',empty:'No verified MMK history available',pending:'MMK market quotes not connected',pause:'Pause',resume:'Resume',close:'Close',reference:'USD reference'},zh:{ticker:'美元参考汇率 · 非缅币买卖价',board:'汇率行情',unit:'缅币 / 外币',currency:'币种',buy:'买入',sell:'卖出',change:'涨跌',trend:'历史行情',days:'最近30天',date:'日期 / 时间',empty:'暂无已验证缅币历史行情',pending:'缅币市场行情暂未接入',pause:'暂停',resume:'继续',close:'关闭',reference:'美元参考汇率'},my:{ticker:'USD ရည်ညွှန်းနှုန်း · MMK ဝယ်/ရောင်း မဟုတ်ပါ',board:'ငွေလဲနှုန်းများ',unit:'MMK / ငွေကြေး',currency:'ငွေကြေး',buy:'ဝယ်',sell:'ရောင်း',change:'ပြောင်းလဲမှု',trend:'ဈေးနှုန်းမှတ်တမ်း',days:'နောက်ဆုံး ၃၀ ရက်',date:'ရက်စွဲ / အချိန်',empty:'အတည်ပြု MMK မှတ်တမ်း မရှိသေးပါ',pending:'MMK ဈေးနှုန်း မချိတ်ဆက်ရသေးပါ',pause:'ခေတ္တရပ်',resume:'ဆက်ရန်',close:'ပိတ်ရန်',reference:'USD ရည်ညွှန်းနှုန်း'}};
const fxTicker=document.createElement('section');fxTicker.className='mv275-ticker';fxTicker.hidden=true;
const fxToolbar=document.createElement('div');fxToolbar.className='mv277-toolbar';fxToolbar.hidden=true;
const fxTitle=document.createElement('h2');const fxConvertHead=document.createElement('div');fxConvertHead.className='mv280-convert-head';fxConvertHead.hidden=true;const fxActions=document.createElement('div');fxActions.className='mv277-actions';
const fxSearchBtn=button('', '',()=>{closeBasePicker();fxSearchOpen=!fxSearchOpen;if(!fxSearchOpen)search.value='';renderDetails();if(fxSearchOpen){if(!matchMedia('(pointer:coarse)').matches)search.focus({preventScroll:true})}else fxSearchBtn.focus({preventScroll:true})});
fxSearchBtn.className='mv277-icon';fxSearchBtn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>';fxSearchBtn.dataset.mv2Focus='fx-search';
const fxBaseBtn=button('', '',openBasePicker);fxBaseBtn.className='mv277-base-trigger';fxBaseBtn.dataset.mv2Focus='fx-base';fxBaseBtn.setAttribute('aria-expanded','false');
const fxPicker=document.createElement('div');fxPicker.className='mv277-picker mmh-shared-currency-v3';fxPicker.hidden=true;fxPicker.setAttribute('aria-label','Base currency');fxPicker.setAttribute('role','group');fxActions.append(fxPicker);
let fxSearchOpen=false;
function placeFxMenu(menu,trigger){const box=trigger.getBoundingClientRect(),vv=window.visualViewport,x=vv?.offsetLeft||0,y=vv?.offsetTop||0,w=vv?.width||innerWidth,h=vv?.height||innerHeight,frame=page.getBoundingClientRect(),left=Math.max(x+12,frame.left+8),right=Math.min(x+w-12,frame.right-8),width=Math.min(310,Math.max(0,right-left)),below=y+h-box.bottom-17,above=box.top-y-17,up=below<180&&above>below;menu.style.setProperty('--mv278-w',width+'px');menu.style.setProperty('--mv278-x',Math.max(left,Math.min(right-width,box.left))+'px');menu.style.setProperty('--mv278-h',Math.max(90,Math.min(330,up?above:below))+'px');menu.style.setProperty('--mv278-y',Math.max(y+12,up?box.top-5:box.bottom+5)+'px');menu.classList.toggle('mv278-up',up)}
function closeBasePicker(restore=false){if(fxPicker.hidden)return;if(fxPicker.hasAttribute('popover')){try{fxPicker.hidePopover()}catch(_){}fxPicker.removeAttribute('popover')}fxPicker.hidden=true;fxBaseBtn.setAttribute('aria-expanded','false');if(restore===true)fxBaseBtn.focus({preventScroll:true})}
function openBasePicker(){if(!fxPicker.hidden){closeBasePicker(true);return}const expected=watchOwner();if(!expected)return;fxSearchOpen=false;search.value='';renderDetails();const lang=locale(),c=FX_BASE_COPY[lang];fxPicker.replaceChildren();const field=document.createElement('input');field.type='search';field.className='mv277-picker-search';field.placeholder=EXTRA[lang].search||COPY[lang].search||c.base;field.setAttribute('aria-label',field.placeholder);const list=document.createElement('div');list.className='mv277-picker-list ap-currency-list-v2';const select=document.createElement('select');select.hidden=true;select.setAttribute('aria-hidden','true');for(const code of ['GLOBAL',...fxBaseCodes()]){const option=document.createElement('option');option.value=code;option.textContent=code==='GLOBAL'?c.settings:code;select.append(option)}select.value=fxBaseChoice();function fallback(){list.replaceChildren();const q=field.value.trim().toLocaleLowerCase();for(const code of ['GLOBAL',...fxBaseCodes()]){const global=code==='GLOBAL',name=global?c.settings:fxName(code,lang),display=global?fxSettingsBase():code;if(q&&!(display+' '+name).toLocaleLowerCase().includes(q))continue;const item=button('',display+' · '+name,()=>{});item.dataset.apCurrency=code;item.className='mv277-picker-option';item.setAttribute('aria-pressed',String(fxBaseChoice()===code));const left=document.createElement('span'),right=document.createElement('span');left.textContent=global?name:fxFlag(display)+' '+display;right.textContent=global?'':name;item.replaceChildren(left,right);list.append(item)}}const label=document.createElement('label');label.textContent=c.base;fxPicker.append(label,field,list,select);if(window.MMHCurrencyPickerV3?.render){try{window.MMHCurrencyPickerV3.render({select,search:field,list,group:fxPicker,label:c.base})}catch(_){field.oninput=fallback;fallback()}}else{field.oninput=fallback;fallback()}list.onclick=e=>{const code=e.target.closest('[data-ap-currency]')?.dataset.apCurrency;if(!code||!Array.from(select.options).some(o=>o.value===code))return;if(expected===watchOwner()&&setFxBase(code,expected)){closeBasePicker(true);closeFx();paint()}else closeBasePicker()};fxPicker.hidden=false;fxBaseBtn.setAttribute('aria-expanded','true');placeFxMenu(fxPicker,fxBaseBtn);if(typeof fxPicker.showPopover==='function'){fxPicker.setAttribute('popover','manual');try{fxPicker.showPopover()}catch(_){fxPicker.removeAttribute('popover')}}if(!matchMedia('(pointer:coarse)').matches)field.focus({preventScroll:true})}
document.addEventListener('pointerdown',e=>{if(!fxPicker.hidden&&!fxPicker.contains(e.target)&&!fxBaseBtn.contains(e.target))closeBasePicker()},{passive:true});document.addEventListener('click',e=>{if(fxSearchOpen&&!search.contains(e.target)&&!fxSearchBtn.contains(e.target)){fxSearchOpen=false;search.value='';renderDetails()}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!fxPicker.hidden){e.preventDefault();e.stopPropagation();closeBasePicker(true)}},true);
function repositionFx(){if(!fxPicker.hidden)placeFxMenu(fxPicker,fxBaseBtn);}window.addEventListener('resize',repositionFx);window.visualViewport?.addEventListener('resize',repositionFx);
fxActions.append(fxSearchBtn,fxBaseBtn);fxToolbar.append(fxTitle,fxActions);

const FX_BASE_COPY={en:{base:'Base currency',settings:'Use Settings',unit:'currency',empty:'No verified history available',pending:'Verified market quotes not connected'},zh:{base:'基准币种',settings:'使用设置默认币种',unit:'外币',empty:'暂无已验证历史行情',pending:'已验证市场行情暂未接入'},my:{base:'အခြေခံငွေကြေး',settings:'ဆက်တင် မူလငွေကြေး',unit:'ငွေကြေး',empty:'အတည်ပြု မှတ်တမ်း မရှိသေးပါ',pending:'အတည်ပြု ဈေးနှုန်း မချိတ်ဆက်ရသေးပါ'}};
const fxBaseKey=id=>'mmhvault_market_base_v276_'+id;
function fxBaseCodes(){return [...new Set(['USD','MMK',...FX_ORDER_V275.filter(x=>x!=='XCD'),...(Array.isArray(window.MMHPersonalDisplayCurrenciesV265)?window.MMHPersonalDisplayCurrenciesV265:[])])].filter(x=>typeof x==='string'&&/^[A-Z]{3}$/.test(x))}
function fxBaseChoice(id=watchOwner()){if(!id)return 'GLOBAL';try{const code=localStorage.getItem(fxBaseKey(id));return fxBaseCodes().includes(code)?code:'GLOBAL'}catch(_){return 'GLOBAL'}}
function fxSettingsBase(id=watchOwner()){if(!id)return 'USD';try{const code=JSON.parse(localStorage.getItem('mmhvault_settings_display_v2_'+id)||'null')?.currency;return fxBaseCodes().includes(code)?code:'USD'}catch(_){return 'USD'}}
function fxBase(){const choice=fxBaseChoice();return choice==='GLOBAL'?fxSettingsBase():choice}
function fxUnit(lang){return fxBase()+' / '+FX_BASE_COPY[lang].unit}
function setFxBase(code,expected){if(!expected||expected!==watchOwner()||!(code==='GLOBAL'||fxBaseCodes().includes(code)))return false;try{if(code==='GLOBAL')localStorage.removeItem(fxBaseKey(expected));else localStorage.setItem(fxBaseKey(expected),code);return true}catch(_){return false}}
const fxScroll=document.createElement('div');fxScroll.className='mv275-scroll';fxScroll.tabIndex=0;const fxTrack=document.createElement('div');fxTrack.className='mv275-track';fxScroll.append(fxTrack);fxTicker.append(fxScroll);
const fxDialog=document.createElement('dialog');fxDialog.className='mv275-history-dialog';fxDialog.setAttribute('aria-labelledby','mv275-history-title');surface.append(fxDialog);
let fxDialogCode=null,fxOrigin=null,fxTickerKey='';
function fxName(code,lang){try{return new Intl.DisplayNames([lang==='zh'?'zh-CN':lang],{type:'currency'}).of(code)||code}catch(_){return code}}
function fxFlag(code){return code==='EUR'?'🇪🇺':String.fromCodePoint(...[...code.slice(0,2)].map(c=>127397+c.charCodeAt(0)))}
function closeFx(){if(fxDialog.open)fxDialog.close()}
fxDialog.addEventListener('keydown',event=>{if(event.key==='Escape'&&fxDialog.open){event.preventDefault();event.stopPropagation();closeFx()}});
fxDialog.addEventListener('cancel',event=>{event.preventDefault();closeFx()});
fxDialog.addEventListener('close',()=>{if(fxDialog.open)return;const code=fxDialogCode;fxDialogCode=null;const target=fxOrigin?.isConnected?fxOrigin:detailRows.querySelector('[data-fx-trend="'+code+'"]');if(target&&!target.closest('[hidden]')&&page.classList.contains('active'))target.focus({preventScroll:true});fxOrigin=null});
function openFx(code,trigger){fxDialogCode=code;fxOrigin=trigger;const lang=locale(),c=FX_COPY_V275[lang];fxDialog.replaceChildren();const head=document.createElement('header'),title=document.createElement('h2');title.id='mv275-history-title';title.textContent=fxFlag(code)+' '+code+' · '+fxName(code,lang);const close=button('×',c.close,closeFx);head.append(title,close);const caption=document.createElement('p');caption.textContent=c.days+' · '+fxUnit(lang);const chart=document.createElement('div');chart.className='mv275-empty-chart';chart.textContent=FX_BASE_COPY[lang].empty;const table=document.createElement('table'),thead=document.createElement('thead'),tr=document.createElement('tr');for(const label of [c.date,c.buy,c.sell,c.change]){const th=document.createElement('th');th.scope='col';th.textContent=label;tr.append(th)}thead.append(tr);const tbody=document.createElement('tbody'),empty=document.createElement('tr'),td=document.createElement('td');td.colSpan=4;td.textContent=FX_BASE_COPY[lang].empty;empty.append(td);tbody.append(empty);table.append(thead,tbody);fxDialog.append(head,caption,chart,table);if(!fxDialog.open)fxDialog.showModal();close.focus()}
function renderFxBoard(all,lang,query){const c=FX_COPY_V275[lang],ref=all.filter(x=>x.category==='currency'&&x.value!=null&&x.id!=='fx:MMK');fxScroll.setAttribute('aria-label',c.ticker);const featured=['THB','CNY','JPY','SGD','MYR','EUR','GBP','KRW'].map(code=>ref.find(x=>x.id==='fx:'+code)).filter(Boolean);const key=lang+JSON.stringify(featured.map(x=>[x.id,x.value]));if(key!==fxTickerKey){fxTickerKey=key;fxTrack.replaceChildren();for(let i=0;i<2;i++){const group=document.createElement('div');group.className='mv275-ticker-group';if(i)group.setAttribute('aria-hidden','true');for(const item of featured){const chip=document.createElement('span');const flag=document.createElement('span');flag.className='mv281-ticker-flag';flag.textContent=fxFlag(item.unit);flag.setAttribute('aria-hidden','true');chip.append(flag,document.createTextNode('USD / '+item.unit+' · '+instrumentPrice(item,lang)));chip.title=c.ticker;group.append(chip)}if(!featured.length){const chip=document.createElement('span');chip.textContent=c.pending;group.append(chip)}fxTrack.append(group)}}
 const table=document.createElement('table');table.className='mv275-board';const base=fxBase(),baseCopy=FX_BASE_COPY[lang],expected=watchOwner();fxTitle.textContent=c.board;fxSearchBtn.title=search.placeholder;fxSearchBtn.setAttribute('aria-label',search.placeholder);fxSearchBtn.setAttribute('aria-expanded',String(fxSearchOpen));fxBaseBtn.textContent=fxFlag(base)+' '+base+' ⌄';fxBaseBtn.title=baseCopy.base;fxBaseBtn.setAttribute('aria-label',baseCopy.base+' '+base);fxBaseBtn.disabled=!expected;table.setAttribute('aria-label',c.board+' · '+fxUnit(lang));table.dataset.fxBase=base;table.dataset.fxChoice=fxBaseChoice();const head=document.createElement('thead'),hr=document.createElement('tr');for(const label of [c.currency,c.buy,c.sell,c.change]){const th=document.createElement('th');th.scope='col';th.textContent=label;hr.append(th)}head.append(hr);table.append(head);const rows=document.createElement('tbody');
 const codes=[...new Set([...FX_ORDER_V275,'MMK',...all.filter(x=>x.category==='currency').map(x=>x.id.slice(3))])].filter(x=>x!==base);for(const code of codes){const name=fxName(code,lang);if(query&&!([name,code,fxFlag(code)].some(v=>v.toLocaleLowerCase().includes(query))))continue;const row=document.createElement('tr');row.dataset.fxCode=code;const cell=document.createElement('th');cell.scope='row';const identity=document.createElement('div');identity.className='mv275-fx-name';const flag=document.createElement('span');flag.className='mv275-flag';flag.textContent=fxFlag(code);flag.setAttribute('aria-hidden','true');const words=document.createElement('span'),strong=document.createElement('strong'),small=document.createElement('small');strong.textContent=name;small.textContent=code;words.append(strong,small);const trend=button('',c.trend+' '+code,()=>openFx(code,trend));trend.className='mv275-trend';trend.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4v16h16M7 15l4-4 3 2 5-6"/></svg>';trend.dataset.fxTrend=code;trend.dataset.mv2Focus='fx-trend:'+code;identity.append(flag,words,trend);cell.append(identity);row.append(cell);for(let i=0;i<3;i++){const td=document.createElement('td');td.textContent='—';row.append(td)}rows.append(row)}
 table.append(rows);const note=document.createElement('p');note.className='mv2-note';note.textContent=baseCopy.pending;detailRows.append(table,note)}

const DETAIL_COPY_V274={en:{rates:'Exchange Rates List',international:'International Gold',local:'Myanmar Gold',purity:'Myanmar Gold Prices by Purity',compare:'International vs. Local',coins:'Crypto Prices',fuel:'Fuel Prices',edible:'Edible Oil Prices',trend:'Price trend',compareEnergy:'Price Trend Comparison',buy:'Buy',sell:'Sell',missing:'Data not connected',region:'Myanmar · Regional prices may vary',diesel:'Diesel',palm:'Palm oil',soy:'Soybean oil',sun:'Sunflower oil',kyattha:'1 Kyattha',volume:'Trading volume',sentiment:'Market sentiment'},zh:{rates:'汇率明细',international:'国际黄金',local:'缅甸黄金',purity:'缅甸黄金纯度价格',compare:'国际与本地金价对比',coins:'加密货币行情',fuel:'燃油价格',edible:'食用油价格',trend:'价格走势',compareEnergy:'价格趋势对比',buy:'买入',sell:'卖出',missing:'数据暂未接入',region:'缅甸 · 各地区价格可能不同',diesel:'柴油',palm:'棕榈油',soy:'大豆油',sun:'葵花籽油',kyattha:'1 缅甸甲塔',volume:'成交量',sentiment:'市场情绪'},my:{rates:'ငွေလဲနှုန်းစာရင်း',international:'နိုင်ငံတကာရွှေ',local:'မြန်မာ့ရွှေ',purity:'ရွှေရည်အလိုက် ဈေးနှုန်း',compare:'နိုင်ငံတကာနှင့် ပြည်တွင်းရွှေ',coins:'ခရစ်ပတိုဈေးနှုန်း',fuel:'စက်သုံးဆီဈေး',edible:'စားသုံးဆီဈေး',trend:'ဈေးနှုန်းလမ်းကြောင်း',compareEnergy:'ဈေးနှုန်း နှိုင်းယှဉ်မှု',buy:'ဝယ်',sell:'ရောင်း',missing:'ဒေတာ မချိတ်ဆက်ရသေးပါ',region:'မြန်မာ · ဒေသအလိုက် ဈေးနှုန်းကွာနိုင်ပါသည်',diesel:'ဒီဇယ်',palm:'စားအုန်းဆီ',soy:'ပဲပုပ်ဆီ',sun:'နေကြာဆီ',kyattha:'၁ ကျပ်သား',volume:'အရောင်းအဝယ်ပမာဏ',sentiment:'ဈေးကွက် စိတ်ခံစားမှု'}};
function renderCategoryCards(all,lang){
 const c=DETAIL_COPY_V274[lang],h=HISTORY_TEXT[lang];categoryCards.replaceChildren();categoryExtra.replaceChildren();categoryCards.hidden=!!selectedInstrument||category==='all';categoryExtra.hidden=categoryCards.hidden;
 if(categoryCards.hidden)return;
 const entries=category==='currency'?['MMK','THB','CNY','SGD'].map(code=>['USD / '+code,'fx:'+code]):category==='gold'?[[c.international,'gold:XAU'],[c.local+' 24K','gold:local24'],[c.local+' 23K','gold:local23'],[c.kyattha,'gold:kyattha']]:category==='crypto'?['BTC','ETH','BNB','SOL'].map(code=>[code,'crypto:'+code]):[['RON 92'],['RON 95'],[c.diesel],[c.palm],[c.soy],[c.sun]];
 for(const [label,id] of entries){const item=id?all.find(x=>x.id===id):null,card=document.createElement(item||category==='gold'?'button':'div');card.className='mv2-card';card.dataset.mv2Category=category;if(item||category==='gold'){card.type='button';card.addEventListener('click',()=>openInstrument(item?.id||id,category,false))}const title=document.createElement('h3'),v=document.createElement('div'),status=document.createElement('small');title.textContent=label;v.className='mv2-value';v.textContent=item?instrumentPrice(item,lang):'—';status.textContent=item?.q?(item.q.stale?EXTRA[lang].stale:EXTRA[lang].fresh):item?.value!=null?COPY[lang].reference:c.missing;card.append(title,v,status);if(category==='gold'){card.dataset.goldDetail=id;card.dataset.goldAvailability=item?.value!=null?(item.q?.stale?'stale':'available'):'missing';const identity=document.createElement('span');identity.className='mv285-gold-identity';identity.setAttribute('aria-hidden','true');identity.textContent=id==='gold:XAU'?'◈':label.includes('24K')?'24K':label.includes('23K')?'23K':'1';card.prepend(identity)}if(category==='crypto'){const badge=document.createElement('span');badge.className='mv288-coin-icon';badge.dataset.coin=id.split(':')[1];badge.setAttribute('aria-hidden','true');badge.textContent=instrumentIcon(id);card.prepend(badge);card.dataset.cryptoQuote=item?.value==null?'missing':item.q?.stale?'stale':'available';if(item?.q&&Number.isFinite(item.q.change)){const delta=document.createElement('span');delta.className='mv288-coin-change '+(item.q.change>=0?'mv2-up':'mv2-down');delta.textContent=(item.q.change>=0?'+':'')+item.q.change.toFixed(2)+'% · 24h';card.append(delta)}}if(category==='gold'&&id==='gold:XAU'){card.dataset.goldQuote='international';const ref=goldReference(item,lang);if(ref){const n=document.createElement('small');n.className='mv284-gold-reference';n.textContent=ref;card.append(n)}}categoryCards.append(card)}
 function block(title,rows){const section=document.createElement('section');section.className='mv274-extra-block';const head=document.createElement('h3');head.textContent=title;section.append(head);for(const [label,value] of rows){const row=document.createElement('div');row.className='mv2-detail-row';const a=document.createElement('span'),b=document.createElement('span');a.textContent=label;b.textContent=value;row.append(a,b);section.append(row)}categoryExtra.append(section)}
 if(category==='gold'){const section=document.createElement('section');section.className='mv274-extra-block mv285-purity';const title=document.createElement('h3');title.textContent=c.purity;const table=document.createElement('table');table.className='mv285-purity-table';table.setAttribute('aria-label',c.purity);const thead=document.createElement('thead'),tr=document.createElement('tr');for(const label of ['K',c.buy,c.sell]){const th=document.createElement('th');th.scope='col';th.textContent=label;tr.append(th)}thead.append(tr);const tbody=document.createElement('tbody');for(const k of ['24K','23K','22K','21K']){const row=document.createElement('tr'),th=document.createElement('th');th.scope='row';th.textContent=k;row.append(th);for(let i=0;i<2;i++){const td=document.createElement('td');td.textContent='—';row.append(td)}tbody.append(row)}table.append(thead,tbody);section.append(title,table);categoryExtra.append(section);block(c.compare,[[c.international,all.find(x=>x.id==='gold:XAU')?instrumentPrice(all.find(x=>x.id==='gold:XAU'),lang):'—'],[c.local,'—']]);categoryExtra.lastElementChild.classList.add('mv285-gold-compare')}
 if(category==='crypto'){block(c.sentiment,[[c.missing,'—']]);block(c.volume,[[c.missing,'—']])}
 if(category==='oil'){block(c.compareEnergy,[[h.noHistory,'—']]);block(c.region,[[c.missing,'—']])}
 if(category!=='oil'){block(c.trend,[[h.noHistory,'—']]);if(category==='gold')categoryExtra.lastElementChild.classList.add('mv285-gold-trend')}
}
const history=document.createElement('section');history.className='mv2-history';history.hidden=true;
function drawHistory(item,lang,series=null,observations=[]){
 const h=HISTORY_TEXT[lang],now=Date.now();history.replaceChildren();
 const title=document.createElement('h2');title.textContent=h.history;history.append(title);
 // No runtime history provider; authorization defaults to empty.
 const rows=verifiedHistory(observations,series,HISTORY_APPROVALS,now);
 const available=Object.keys(HISTORY_RANGES).filter(k=>historyWindow(rows,k,now).length>=2);
 const ranges=document.createElement('div');ranges.className='mv2-history-ranges';ranges.setAttribute('role','group');ranges.setAttribute('aria-label',h.range);
 if(!available.includes(historyRange))historyRange=available[available.length-1]||'ALL';
 for(const k of Object.keys(HISTORY_RANGES)){const b=button(k,k,()=>{historyRange=k;drawHistory(item,lang,series,observations);history.querySelector('[aria-pressed="true"]')?.focus()},!available.includes(k));b.setAttribute('aria-pressed',String(available.includes(k)&&historyRange===k));ranges.append(b)}
 history.append(ranges);
 const points=historyWindow(rows,historyRange,now);
 if(points.length<2){const p=document.createElement('p');p.className='mv2-note';p.textContent=h.noHistory;history.append(p);return}
 // Point-only plot: never interpolate missing observations.
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 640 220');svg.setAttribute('role','img');svg.setAttribute('aria-label',h.observations);
 let low=Infinity,high=-Infinity;for(const p of points){low=Math.min(low,p.price);high=Math.max(high,p.price)}
 const first=points[0].time,last=points[points.length-1].time;
 for(const p of points){const dot=document.createElementNS(ns,'circle');dot.setAttribute('cx',String(16+608*(p.time-first)/(last-first)));dot.setAttribute('cy',String(high===low?110:204-188*(p.price-low)/(high-low)));dot.setAttribute('r','3');dot.setAttribute('fill','currentColor');const tip=document.createElementNS(ns,'title');tip.textContent=new Date(p.time).toLocaleString(lang)+' · '+watchFmt(p.price,lang)+' '+series.currency+' / '+series.unit;dot.append(tip);svg.append(dot)}
 const legend=document.createElement('p');legend.className='mv2-note';legend.textContent=new Date(first).toLocaleDateString(lang)+' — '+new Date(last).toLocaleDateString(lang)+' · '+watchFmt(low,lang)+' – '+watchFmt(high,lang)+' '+series.currency+' / '+series.unit+' · '+points.length+' '+h.observations;history.append(svg,legend)
}
const detailStatus=document.createElement('p');detailStatus.className='mv2-note';detailStatus.setAttribute('role','status');detailStatus.hidden=true;detail.append(goldToolbar,cryptoToolbar,back,detailTitle,fxTicker,categoryCards,fxToolbar,search,detailStatus,detailRows,history,categoryExtra);surface.append(detail);
let active='market';
// Gold calculator is a read-only reference tool, independent of personal accounting rates.
const GOLD_CALC_COPY={en:{title:'Gold calculator',gold:'Gold',weight:'By weight',budget:'By budget',amount:'Weight',unit:'Unit',money:'Budget',rate:'Rate',sell:'Sell',buy:'Buy',mid:'Mid',spot:'Spot reference',missing:'Local gold prices not connected. Weight conversion remains available.',unavailable:'No verified recent spot quote available',invalid:'Enter a positive number',result:'Reference estimate',per:'Price per',total:'Total weight',asof:'Rates as of',note:'1 kyattha = 16 pae = 128 yway = 16.588533 g · 1 troy ounce ≈ 1.875 kyattha',local:['16 Pe Ye','15 Pe Ye','New 16 Pe Ye','New 15 Pe Ye','World gold (USD)'],units:['Kyattha','Pae','Yway','Gram','Troy ounce']},zh:{title:'黄金换算器',gold:'黄金类型',weight:'按重量',budget:'按预算',amount:'重量',unit:'单位',money:'预算',rate:'报价类型',sell:'卖出',buy:'买入',mid:'中间价',spot:'现货参考价',missing:'本地金价尚未接入，重量单位换算仍可使用。',unavailable:'暂无已验证近期现货报价',invalid:'请输入正数',result:'参考估算',per:'单位价格',total:'总重量',asof:'报价时间',note:'1 甲塔 = 16 pae = 128 yway = 16.588533 克 · 1 金衡盎司 ≈ 1.875 甲塔',local:['16 Pe Ye','15 Pe Ye','新 16 Pe Ye','新 15 Pe Ye','国际黄金 (USD)'],units:['甲塔','Pae','Yway','克','金衡盎司']},my:{title:'ရွှေတွက်စက်',gold:'ရွှေအမျိုးအစား',weight:'အလေးချိန်ဖြင့်',budget:'ငွေပမာဏဖြင့်',amount:'အလေးချိန်',unit:'ယူနစ်',money:'ငွေပမာဏ',rate:'ဈေးနှုန်း',sell:'ရောင်း',buy:'ဝယ်',mid:'အလယ်နှုန်း',spot:'ရည်ညွှန်းရွှေဈေး',missing:'ပြည်တွင်းရွှေဈေး မချိတ်ဆက်ရသေးပါ။ အလေးချိန် ပြောင်းနိုင်ပါသည်။',unavailable:'အတည်ပြု ရွှေဈေး မရှိသေးပါ',invalid:'သုညထက်ကြီးသော ဂဏန်းထည့်ပါ',result:'ရည်ညွှန်း ခန့်မှန်းချက်',per:'တစ်ယူနစ်ဈေး',total:'စုစုပေါင်းအလေးချိန်',asof:'ဈေးနှုန်းအချိန်',note:'၁ ကျပ်သား = ၁၆ ပဲ = ၁၂၈ ရွေး = 16.588533 g · 1 troy ounce ≈ 1.875 ကျပ်သား',local:['၁၆ ပဲရည်','၁၅ ပဲရည်','၁၆ ပဲရည် အသစ်','၁၅ ပဲရည် အသစ်','ကမ္ဘာ့ရွှေ (USD)'],units:['ကျပ်သား','ပဲ','ရွေး','ဂရမ်','Troy ounce']}};
const goldUnits=['kyattha','pae','yway','gram','ounce'],goldTypes=['16','15','new16','new15','world'],goldGrams={kyattha:16.588533,pae:16.588533/16,yway:16.588533/128,gram:1,ounce:31.1034768};
const goldCalc=document.createElement('section');goldCalc.className='mv286-gold-calc';goldCalc.hidden=true;
const gcTitle=document.createElement('h2');goldCalc.append(gcTitle);
function gcField(key,kind){const wrap=document.createElement(kind==='select'?'div':'label'),label=document.createElement('span'),field=document.createElement(kind);wrap.className='mv286-field';field.dataset.goldCalc=key;wrap.append(label,field);return {wrap,label,field}}
const gcType=gcField('type','select'),gcWeight=gcField('weight','input'),gcUnit=gcField('unit','select'),gcBudget=gcField('budget','input');
for(const f of [gcWeight.field,gcBudget.field]){f.type='number';f.min='0';f.step='any';f.inputMode='decimal';f.autocomplete='off'}
gcWeight.field.value='1';gcBudget.field.value='';for(const [field,values] of [[gcType.field,goldTypes],[gcUnit.field,goldUnits]])for(const value of values){const o=document.createElement('option');o.value=value;field.append(o)}
// Reuse the V2 picker surface, bounds and option styling without changing calculator state.
let gcOpen=null;
function closeGcPicker(restore=false){if(!gcOpen)return;const x=gcOpen;gcOpen=null;if(x.menu.hasAttribute('popover')){try{x.menu.hidePopover()}catch(_){}x.menu.removeAttribute('popover')}x.menu.hidden=true;x.trigger.setAttribute('aria-expanded','false');if(restore)x.trigger.focus({preventScroll:true})}
function installGcPicker(x,key){x.field.hidden=true;x.field.setAttribute('aria-hidden','true');x.field.tabIndex=-1;const trigger=button('','',()=>{if(gcOpen===x){closeGcPicker(true);return}closeGcPicker();gcOpen=x;syncGcPicker(x);x.menu.hidden=false;trigger.setAttribute('aria-expanded','true');placeFxMenu(x.menu,trigger);if(typeof x.menu.showPopover==='function'){x.menu.setAttribute('popover','manual');try{x.menu.showPopover()}catch(_){x.menu.removeAttribute('popover')}}x.menu.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})});trigger.className='mv287-gc-trigger';trigger.dataset.goldPicker=key;trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-controls','mv287-gc-'+key);const menu=document.createElement('div');menu.className='mv277-picker mv287-gc-menu';menu.id='mv287-gc-'+key;menu.hidden=true;const title=document.createElement('div'),list=document.createElement('div');title.className='mv287-gc-label';list.className='mv277-picker-list';menu.append(title,list);x.wrap.append(trigger,menu);Object.assign(x,{trigger,menu,title,list});}
function syncGcPicker(x){const current=x.field.selectedOptions[0];x.trigger.textContent=(current?.textContent||'—')+' ⌄';x.trigger.setAttribute('aria-label',x.label.textContent+' · '+(current?.textContent||''));x.title.textContent=x.label.textContent;if(gcOpen!==x)return;const focused=x.list.contains(document.activeElement)?document.activeElement.dataset.goldOption:null; x.list.replaceChildren();for(const o of x.field.options){const b=button(o.textContent,o.textContent,()=>{x.field.value=o.value;closeGcPicker(true);x.field.dispatchEvent(new Event('change',{bubbles:true}))});b.className='mv277-picker-option';b.dataset.goldOption=o.value;b.setAttribute('aria-pressed',String(o.selected));x.list.append(b);if(focused===o.value)b.focus({preventScroll:true})}}
installGcPicker(gcType,'type');installGcPicker(gcUnit,'unit');
document.addEventListener('pointerdown',e=>{if(gcOpen&&!gcOpen.menu.contains(e.target)&&!gcOpen.trigger.contains(e.target))closeGcPicker()},{passive:true});document.addEventListener('keydown',e=>{if(!gcOpen)return;if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeGcPicker(true)}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&gcOpen.menu.contains(document.activeElement)){e.preventDefault();const a=[...gcOpen.list.children],i=a.indexOf(document.activeElement);a[e.key==='Home'?0:e.key==='End'?a.length-1:(i+(e.key==='ArrowDown'?1:-1)+a.length)%a.length]?.focus()}},true);const gcReposition=()=>{if(gcOpen)placeFxMenu(gcOpen.menu,gcOpen.trigger)};window.addEventListener('resize',gcReposition);window.visualViewport?.addEventListener('resize',gcReposition);window.addEventListener('scroll',gcReposition,true);
function gcGroup(keys,fn){const group=document.createElement('div');group.className='mv286-segments';group.setAttribute('role','group');for(const k of keys){const b=button('','',()=>fn(k));b.dataset.goldCalc=k;group.append(b)}return group}
let gcMode='weight',gcRate='sell',gcOwner=watchOwner();
const gcModes=gcGroup(['weight','budget'],k=>{gcMode=k;renderGoldCalc(marketSnapshot(),locale())}),gcRates=gcGroup(['sell','buy','mid','spot'],k=>{gcRate=k;renderGoldCalc(marketSnapshot(),locale())});
const gcFields=document.createElement('div');gcFields.className='mv286-fields';gcFields.append(gcWeight.wrap,gcUnit.wrap,gcBudget.wrap);
const gcRateLabel=document.createElement('div');gcRateLabel.className='mv286-label';
const gcResult=document.createElement('div');gcResult.className='mv286-result';const gcPrice=document.createElement('p'),gcValue=document.createElement('strong'),gcStatus=document.createElement('p'),gcMeasures=document.createElement('div');gcValue.className='mv286-value';gcValue.setAttribute('aria-live','polite');gcPrice.dataset.goldCalc='price';gcValue.dataset.goldCalc='result';gcStatus.dataset.goldCalc='status';gcMeasures.className='mv286-measures';const gcMeasureNodes=goldUnits.map(k=>{const box=document.createElement('div'),label=document.createElement('span'),value=document.createElement('strong');value.dataset.goldMeasure=k;box.append(label,value);gcMeasures.append(box);return {label,value}});gcResult.append(gcPrice,gcValue,gcStatus,gcMeasures);const gcNote=document.createElement('p'),gcTime=document.createElement('time');gcNote.className='mv286-note';gcTime.className='mv286-note';gcTime.dataset.goldCalc='time';goldCalc.append(gcType.wrap,gcModes,gcFields,gcRateLabel,gcRates,gcResult,gcNote,gcTime);
function renderGoldCalc(snap,lang){const t=GOLD_CALC_COPY[lang],owner=watchOwner();if(gcOwner!==owner){closeGcPicker();gcOwner=owner;gcMode='weight';gcRate='sell';gcType.field.value='16';gcUnit.field.value='kyattha';gcWeight.field.value='1';gcBudget.field.value=''}const world=gcType.field.value==='world',currency=world?'USD':'MMK';if(world)gcRate='spot';else if(gcRate==='spot')gcRate='sell';gcTitle.textContent=t.title;gcType.label.textContent=t.gold;gcWeight.label.textContent=t.amount;gcUnit.label.textContent=t.unit;gcBudget.label.textContent=t.money+' ('+currency+')';gcRateLabel.textContent=t.rate;[...gcType.field.options].forEach((o,i)=>o.textContent=t.local[i]);[...gcUnit.field.options].forEach((o,i)=>o.textContent=t.units[i]);syncGcPicker(gcType);syncGcPicker(gcUnit);gcModes.setAttribute('aria-label',t.result);gcRates.setAttribute('aria-label',t.rate);for(const b of gcModes.children){const k=b.dataset.goldCalc;b.textContent=t[k];b.setAttribute('aria-label',t[k]);b.setAttribute('aria-pressed',String(k===gcMode))}for(const b of gcRates.children){const k=b.dataset.goldCalc;b.hidden=world?k!=='spot':k==='spot';b.disabled=world?k!=='spot':true;b.textContent=t[k];b.setAttribute('aria-label',t[k]);b.setAttribute('aria-pressed',String(k===gcRate))}gcWeight.wrap.hidden=gcMode!=='weight';gcUnit.wrap.hidden=gcMode!=='weight';if(gcUnit.wrap.hidden&&gcOpen===gcUnit)closeGcPicker();gcBudget.wrap.hidden=gcMode!=='budget';gcNote.textContent=t.note;
const q=snap.gold,spot=world&&q&&!q.stale&&Number.isFinite(q.price)&&q.price>0?q.price:null;const raw=gcMode==='weight'?gcWeight.field.value:gcBudget.field.value,n=Number(raw),valid=raw.trim()!==''&&Number.isFinite(n)&&n>0&&n<=1e15;let grams=valid?(gcMode==='weight'?n*goldGrams[gcUnit.field.value]:spot!==null?n/spot*goldGrams.ounce:null):null;if(!Number.isFinite(grams)||grams<=0)grams=null;const estimate=valid&&spot!==null&&grams!==null?(gcMode==='weight'?grams/goldGrams.ounce*spot:grams/goldGrams.kyattha):null;const num=v=>Number.isFinite(v)&&v>0?watchFmt(v,lang):'—';gcPrice.textContent=t.per+' '+(world?t.units[4]:t.units[0])+': '+(spot!==null?num(spot)+' USD':'—');gcValue.textContent=estimate!==null&&Number.isFinite(estimate)&&estimate>0?num(estimate)+' '+(gcMode==='weight'?currency:t.units[0]):'—';gcStatus.textContent=!valid?t.invalid:!world?t.missing:spot===null?t.unavailable:t.result+' · '+t.spot;gcMeasureNodes.forEach(({label,value},i)=>{label.textContent=t.units[i];value.textContent=grams!==null?num(grams/goldGrams[goldUnits[i]]):'—'});gcTime.removeAttribute('datetime');gcTime.textContent=t.asof+' · —';if(world&&q&&Number.isFinite(q.time)){gcTime.dateTime=new Date(q.time).toISOString();gcTime.textContent=t.asof+' · '+new Date(q.time).toLocaleString(lang)+' · '+(q.source||HISTORY_TEXT[lang].unknownSource)+(q.stale?' · '+EXTRA[lang].stale:'')}}
for(const f of [gcType.field,gcUnit.field,gcWeight.field,gcBudget.field])f.addEventListener(f.tagName==='INPUT'?'input':'change',()=>renderGoldCalc(marketSnapshot(),locale()));
const convertTarget=document.getElementById('mmhExchangeV2StagingRoot');
const legacy=page.querySelector('.exchange-converter-panel');
const sections=['all','currency','gold','crypto','oil'];
for(const key of sections){
 const b=document.createElement('button');b.type='button';b.id='mv2-tab-'+(key==='all'?'market':key);b.dataset.mv2Section=key;b.setAttribute('role','tab');b.setAttribute('aria-controls',surface.id);
 b.addEventListener('click',()=>jump(key));b.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const i=sections.indexOf(key),next=sections[e.key==='Home'?0:e.key==='End'?4:(i+(e.key==='ArrowLeft'?4:1))%5];jump(next);nav.querySelector('[data-mv2-section="'+next+'"]').focus()});nav.append(b);
}
function select(key,origin=''){const goldConvertRequested=key==='convert'&&origin==='gold';page.dataset.exchangeSubview=key==='saved'?'saved':key==='convert'?'convert':'rates';if(key==='saved')key='convert';if(key!=='market'){closeGoldPicker();closeBasePicker();fxSearchOpen=false;search.value='';closeFx();closeWatch();watchEditing=false;category=goldConvertRequested?'gold':'currency';selectedInstrument=null;fromWatch=false}active=key;page.dataset.marketView=key;paint();window.dispatchEvent(new CustomEvent('mmhvault:market-view-changed',{detail:{view:key,subview:page.dataset.exchangeSubview}}))}
function renderDetails(){
 const lang=locale(),c={...COPY[lang],...EXTRA[lang]},h=HISTORY_TEXT[lang],snap=marketSnapshot();
 detailRows.replaceChildren();history.hidden=true;const all=instrumentItems(snap,lang);renderCategoryCards(all,lang);renderGoldTop(all,lang);if(category==='all'){closeFx();closeBasePicker();fxSearchOpen=false;search.value='';fxTicker.hidden=true;fxToolbar.hidden=true;return;}
 const item=selectedInstrument?all.find(x=>x.id===selectedInstrument&&x.category===category):null;const localGold=category==='gold'&&['gold:local24','gold:local23','gold:kyattha'].includes(selectedInstrument);const goldCopy=DETAIL_COPY_V274[lang];const localTitle=selectedInstrument==='gold:kyattha'?goldCopy.kyattha:goldCopy.local+(selectedInstrument==='gold:local24'?' 24K':' 23K');
 detailTitle.textContent=localGold?localTitle:item?instrumentIcon(item.id)+' '+item.name:category==='currency'?DETAIL_COPY_V274[lang].rates:V274_COPY[lang][category];
 back.textContent=fromWatch?wc().back:selectedInstrument?h.category:c.back;if(category==='gold'||category==='crypto'){back.setAttribute('aria-label',back.textContent);back.title=back.textContent;back.textContent='←'}
 search.placeholder=c.search;search.setAttribute('aria-label',c.search);search.hidden=!!selectedInstrument||category==='gold'||category==='oil'||(category==='currency'&&!fxSearchOpen);search.classList.toggle('mv278-inline-search',category==='currency'&&!selectedInstrument);
 const query=search.hidden?'':search.value.trim().toLocaleLowerCase();
 const fxBoard=category==='currency'&&!selectedInstrument;back.hidden=fxBoard||(category==='gold'&&!selectedInstrument);detailTitle.hidden=fxBoard;fxTicker.hidden=!fxBoard;fxToolbar.hidden=!fxBoard;detail.classList.toggle('mv277-fx-active',fxBoard);if(!fxBoard){closeBasePicker();fxSearchOpen=false;}detailRows.classList.toggle('mv275-board-host',fxBoard);if(!fxBoard)closeFx();if(fxBoard){categoryCards.hidden=true;categoryExtra.hidden=true;renderFxBoard(all,lang,query);return}
 const quoteSource=q=>q?.source==='public-fx-cache'?h.public:q?.source||h.unknownSource;
 function star(row,item){if(!WATCH_SET.has(item.id)||!uid||!ready)return;const expected=uid,saved=ids.includes(item.id),b=button(saved?'★':'☆',saved?wc().remove:wc().add,()=>mutateWatch(item.id,saved?'remove':'add',expected));b.dataset.watchStar=item.id;b.dataset.mv2Focus=rowActionKey(item.id,'star');b.setAttribute('aria-pressed',String(saved));row.classList.add('mv2-detail-watchable');row.append(b)}
 function price(item){return instrumentPrice(item,lang)}
 function change(item,right){if(item.q&&Number.isFinite(item.q.change)){const ch=document.createElement('small');ch.textContent=(item.q.change>=0?'+':'')+item.q.change.toFixed(2)+'% · 24h';ch.className=item.q.change>=0?'mv2-up':'mv2-down';right.append(ch)}}
 if(selectedInstrument){
  if(localGold){const hero=document.createElement('div');hero.className='mv287-gold-local';hero.innerHTML='<strong>—</strong><small></small>';hero.querySelector('small').textContent=goldCopy.missing;detailRows.append(hero);const rows=[[goldCopy.buy,'—'],[goldCopy.sell,'—'],[c.source,'—'],[c.updated,'—'],[h.status,goldCopy.missing]];for(const [label,value] of rows){const r=document.createElement('div');r.className='mv2-detail-row';const a=document.createElement('span'),v=document.createElement('span');a.textContent=label;v.textContent=value;r.append(a,v);detailRows.append(r)}history.hidden=false;drawHistory(null,lang);return}
  if(!item){const p=document.createElement('p');p.textContent=c.unavailable;detailRows.append(p);return}
  const row=document.createElement('div');row.className='mv2-detail-row mv2-quote-hero';
  const left=document.createElement('div'),name=document.createElement('strong');name.textContent=item.name;left.append(name);if(category==='gold'){name.textContent=h.quote;row.dataset.goldQuoteState=item.q?(item.q.stale?'stale':'available'):'missing';}
  const right=document.createElement('div');right.className='mv2-quote-price';right.textContent=price(item);if(category==='crypto'){name.textContent=h.quote;row.dataset.cryptoQuote=item.value==null?'missing':item.q?.stale?'stale':'available';}change(item,right);row.append(left,right);star(row,item);detailRows.append(row);
  const unit=item.category==='currency'?item.unit+' / USD':item.category==='gold'?'USD / troy ounce':item.unit?item.unit+' / '+item.id.split(':')[1]:'—';
  for(const [label,value] of [[h.quote,unit],[c.source,quoteSource(item.q)],[c.updated,item.q?new Date(item.q.time).toLocaleString(lang):wc().unknown],[h.status,item.q?(item.q.stale?c.stale:c.fresh):item.value===null?c.unavailable:h.unknownStatus]]){
   const r=document.createElement('div');r.className='mv2-detail-row';const a=document.createElement('span'),v=document.createElement('span');a.textContent=label;v.textContent=value;r.append(a,v);detailRows.append(r)
  }
  history.hidden=false;drawHistory(item,lang);return
 }
 if(category==='oil'){for(const [label,products] of [[V274_COPY[lang].fuel,['RON 92','RON 95','Diesel']],[V274_COPY[lang].edible,['Palm oil','Soybean oil','Sunflower oil']]]){const group=document.createElement('section');group.className='mv274-energy-group';const title=document.createElement('h3');title.textContent=label;group.append(title);const p=document.createElement('p');p.className='mv2-note';p.textContent=c.pending;group.append(p);const names={zh:['92号汽油','95号汽油','柴油','棕榈油','大豆油','葵花籽油'],my:['RON 92','RON 95','ဒီဇယ်','စားအုန်းဆီ','ပဲပုပ်ဆီ','နေကြာဆီ']};const base=label===V274_COPY[lang].fuel?0:3;for(const [i,name] of products.entries()){const row=document.createElement('div');row.className='mv2-detail-row';const n=document.createElement('span'),v=document.createElement('span');n.textContent=names[lang]?.[base+i]||name;v.textContent='—';row.append(n,v);group.append(row)}detailRows.append(group)}return}
 for(const x of all.filter(x=>instrumentMatches(x,query,lang,category))){
  const row=document.createElement('div');row.className='mv2-detail-row';
  const open=button('',h.detail+' '+x.name,()=>openInstrument(x.id,x.category,false));open.className='mv2-watch-open';open.dataset.instrumentId=x.id;open.dataset.mv2Focus=rowActionKey(x.id,'detail');
  const name=document.createElement('strong'),meta=document.createElement('small');name.textContent=instrumentIcon(x.id)+' '+x.name;if(category==='crypto'){const badge=document.createElement('span');badge.className='mv288-coin-icon';badge.dataset.coin=x.id.split(':')[1];badge.setAttribute('aria-hidden','true');badge.textContent=instrumentIcon(x.id);name.textContent=x.name;open.append(badge);row.dataset.cryptoQuote=x.value==null?'missing':x.q?.stale?'stale':'available'}meta.textContent=x.q?[x.q.stale?c.stale:c.fresh,quoteSource(x.q),new Date(x.q.time).toLocaleString(lang)].join(' · '):x.value===null?c.unavailable:c.reference+' · '+wc().unknown;open.append(name,meta);
  const right=document.createElement('div');right.textContent=price(x);change(x,right);row.append(open,right);star(row,x);detailRows.append(row)
 }
 if(!detailRows.children.length){const p=document.createElement('p');p.textContent=c.noResults;detailRows.append(p)}
}
function paint(){
 const converting=active==='convert';page.dataset.exchangeWorkspace=category==='currency'?'yes':'no';const goldWorkspace=category==='gold',goldConverting=goldWorkspace&&converting;page.dataset.goldWorkspace=goldWorkspace?'yes':'no';const cryptoWorkspace=category==='crypto';page.dataset.cryptoWorkspace=cryptoWorkspace?'yes':'no';cryptoToolbar.hidden=!cryptoWorkspace;if(!cryptoWorkspace&&detailTitle.parentNode===cryptoToolbar){cryptoToolbar.after(back,detailTitle);back.removeAttribute('aria-label');back.removeAttribute('title')}page.dataset.goldConverting=goldConverting?'yes':'no';goldToolbar.hidden=!goldWorkspace;if(goldToolbar.parentNode!==detail&&!goldConverting)detail.prepend(goldToolbar);if(goldWorkspace){if(detailTitle.parentNode!==goldTitleWrap)goldTitleWrap.prepend(detailTitle);if(goldTitleWrap.parentNode!==goldToolbar||goldActions.parentNode!==goldToolbar||back.parentNode!==goldToolbar)goldToolbar.append(goldTitleWrap,goldActions,back,goldReturn)}else if(detailTitle.parentNode===goldTitleWrap){goldToolbar.after(back,detailTitle);back.removeAttribute('aria-label');back.removeAttribute('title')}if(cryptoWorkspace&&detailTitle.parentNode!==cryptoToolbar)cryptoToolbar.append(detailTitle,back);if(!converting&&fxToolbar.parentNode!==detail){detail.insertBefore(fxTicker,categoryCards);detail.insertBefore(fxToolbar,search)}
 const focused=document.activeElement?.dataset?.mv2Focus,priorOwner=uid,detailScroll=detailRows.scrollTop;syncWatch();if(priorOwner!==uid){closeGoldPicker();closeBasePicker();fxSearchOpen=false;search.value=''}if(!page.classList.contains('active')){closeGoldPicker();closeFx();closeBasePicker();closeWatch();watchEditing=false}const lang=locale(),c={...COPY[lang],...EXTRA[lang]};for(const n of page.querySelectorAll('[data-mv2-text]'))n.textContent=c[n.dataset.mv2Text];
 const snap=marketSnapshot(),rates=snap.fx;delete page.dataset.mv273;const vc=V274_COPY[lang];nav.setAttribute('aria-label',vc.sections);for(const b of nav.children){const k=b.dataset.mv2Section,on=k===category;b.textContent=vc[k];b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1}const savedView=converting&&page.dataset.exchangeSubview==='saved',fxActive=(category==='currency'||goldConverting)&&!selectedInstrument;converter.textContent=converting&&!savedView?'←':'⇄';converter.setAttribute('aria-label',goldConverting?vc.gold:converting&&!savedView?vc.currency:vc.converter);converter.title=converter.getAttribute('aria-label');savedRates.textContent=savedView?'←':'▤';savedRates.setAttribute('aria-label',savedView?vc.currency:savedLabels[lang]);savedRates.title=savedRates.getAttribute('aria-label');converter.hidden=!fxActive||goldConverting;savedRates.hidden=!fxActive||goldConverting;if(fxActive){const ordered=savedView?[savedRates,converter]:[converter,savedRates];for(const b of ordered)if(b.parentNode!==fxActions||b!==fxActions.lastElementChild)fxActions.append(b);}else{if(converter.parentNode!==page)nav.after(converter);if(savedRates.parentNode!==page)converter.after(savedRates);}surface.setAttribute('aria-labelledby','mv2-tab-'+(category==='all'?'market':category));renderSnapshot(snap,lang);
 const fmt=new Intl.NumberFormat(lang==='my'?'my':lang==='zh'?'zh-CN':'en',{maximumFractionDigits:6});
 for(const n of surface.querySelectorAll('[data-mv2-rate]')){const v=safeRate(rates,n.dataset.mv2Rate);n.textContent=v===null?'—':watchFmt(v,lang);n.title=v===null?c.unavailable:c.reference}
 for(const n of surface.querySelectorAll('[data-mv2-value]')){
 const k=n.dataset.mv2Value,q=k==='gold'?snap.gold:k==='crypto'?snap.coins.BTC:null,rate=k==='currency'?safeRate(rates,'MMK'):q?.price??null;
 n.textContent=rate===null?c.unavailable:(k==='currency'?'USD/MMK · ':k==='gold'?'XAU/USD · ':'BTC/'+q.unit+' · ')+watchFmt(rate,lang);
 const status=surface.querySelector('[data-mv2-status="'+k+'"]');status.textContent=k==='currency'?c.reference:q?(q.stale?c.stale:c.fresh):k==='oil'?c.pending:c.unavailable;
 }
 page.dataset.marketDetail=selectedInstrument?'instrument':category==='all'?'overview':'category';const overview=category==='all';heading.hidden=true;grid.hidden=!overview;snapshot.hidden=!overview;note.hidden=!overview;pairs.hidden=!overview;watch.hidden=!overview;detail.hidden=overview;
 renderWatch();renderDetails();fxConvertHead.hidden=!converting;fxSearchBtn.hidden=converting;fxBaseBtn.hidden=converting;if(converting){if(goldConverting){fxConvertHead.append(goldToolbar);fxTicker.hidden=true;fxToolbar.hidden=true;goldHome.textContent=vc.gold;goldHome.title=vc.gold;goldHome.hidden=false;goldReturn.hidden=false;goldReturn.title=vc.gold;goldReturn.setAttribute('aria-label',HISTORY_TEXT[lang].category);detailTitle.hidden=true;back.hidden=true}else{fxConvertHead.append(fxTicker,fxToolbar);fxTicker.hidden=false;fxToolbar.hidden=false;fxHome.textContent=FX_COPY_V275[lang].board;fxHome.title=fxHome.textContent;fxTitle.replaceChildren(fxHome)}}goldCalc.hidden=!goldConverting;if(!goldConverting||!page.classList.contains('active'))closeGcPicker();if(goldConverting)renderGoldCalc(snap,lang);if(!goldConverting){goldHome.hidden=true;goldReturn.hidden=true}if(!selectedInstrument)detailRows.scrollTop=detailScroll;
 if(focused&&uid===priorOwner&&active==='market'&&page.classList.contains('active')){const scope=dialog.open?dialog:surface;const target=[...scope.querySelectorAll('[data-mv2-focus]')].find(n=>n.dataset.mv2Focus===focused&&!n.disabled&&!n.closest('[hidden]'));target?.focus({preventScroll:true})}
}
const style=document.createElement('style');style.textContent=`
#exchange[data-market-v2-mounted] .mv2-nav{display:flex;gap:6px;padding:4px;border:1px solid var(--uv-line,GrayText);border-radius:10px;background:var(--uv-card,Canvas);grid-column:1/-1;grid-row:auto!important;min-width:0}
#exchange[data-market-v2-mounted] .mv2-nav button{flex:1;min-width:0;min-height:42px;border:0;border-radius:7px;background:transparent;color:var(--uv-muted,GrayText);font-weight:650}
#exchange[data-market-v2-mounted] .mv2-nav button[aria-selected=true]{background:var(--uv-raised,Canvas);color:var(--uv-text,CanvasText)}
#exchange[data-market-v2-mounted] .mv2-surface{grid-column:1/-1;grid-row:auto!important;min-width:0;display:grid;gap:12px;color:var(--uv-text,CanvasText)}
#exchange[data-market-v2-mounted] .mv2-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
#exchange[data-market-v2-mounted] :is(.mv2-card,.mv2-pairs){min-width:0;background:var(--uv-card,Canvas);border:1px solid var(--uv-line,GrayText);border-radius:12px;padding:14px}
#exchange[data-market-v2-mounted] .mv2-icon{font-size:20px;color:var(--uv-accent,Highlight)}
#exchange[data-market-v2-mounted] .mv2-card h3{font-size:14px;margin:8px 0}
#exchange[data-market-v2-mounted] .mv2-value{font-size:14px;font-weight:650;overflow-wrap:anywhere;margin:8px 0}
#exchange[data-market-v2-mounted] :is(.mv2-note,.mv2-card small){font-size:12px;color:var(--uv-muted,GrayText)}
#exchange[data-market-v2-mounted] .mv2-surface h2{font-size:16px;margin:0}
#exchange[data-market-v2-mounted] .mv2-row{display:flex;justify-content:space-between;gap:12px;padding:11px 0;border-bottom:1px solid var(--uv-line,GrayText);font-variant-numeric:tabular-nums}
#exchange[data-market-v2-mounted] .mv2-row:last-child{border:0}
html body #exchange#exchange[data-market-view=market] > :is(#mmhExchangeV2StagingRoot,.exchange-converter-panel,.ex-rate-editor,.ex-currency-cards){display:none!important}
html body #exchange#exchange[data-market-view=convert] > :is(.mv2-surface,#exAsiaSummaryV130){display:none!important}
@media(max-width:850px){#exchange[data-market-v2-mounted] .mv2-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:360px){#exchange[data-market-v2-mounted] .mv2-grid{grid-template-columns:1fr}}
html body #exchange#exchange[data-market-v2-mounted].page.active{grid-template-columns:minmax(0,1fr)!important;align-content:start!important}
html body #exchange#exchange[data-market-v2-mounted]>.ex-template-head{grid-row:1!important;grid-column:1/-1!important}
html body #exchange#exchange[data-market-v2-mounted]>.mv2-nav{grid-row:2!important;grid-column:1/-1!important}
html body #exchange#exchange[data-market-v2-mounted]>.mv2-surface{grid-row:3!important;grid-column:1/-1!important}
html body #exchange#exchange[data-market-view=market]>#exAsiaSummaryV130{grid-row:4!important;grid-column:1/-1!important}
html body #exchange#exchange[data-market-view=convert]>#mmhExchangeV2StagingRoot{grid-row:3!important;grid-column:1/-1!important;min-width:0}
html body #exchange#exchange[data-market-view=convert]>.ex-currency-cards{grid-row:3!important;grid-column:1/-1!important}
html body #exchange#exchange[data-market-view=convert]>.exchange-converter-panel{grid-row:4!important}
html body #exchange#exchange[data-market-view=convert]>.ex-rate-editor{grid-row:5!important}
html body #exchange#exchange[data-market-view=convert]:has(>#mmhExchangeV2StagingRoot[data-exchange-v2-mounted=yes]:not([hidden]))>:is(.ex-currency-cards,.exchange-converter-panel,.ex-rate-editor,#exAsiaV10){display:none!important}
html body #exchange#exchange[data-market-v2-mounted]>.ex-template-head :is(.ex-source,.mmh-context-desc-v199){display:none!important}
#exchange[data-market-v2-mounted] .mv2-card{text-align:start;color:var(--uv-text,CanvasText);cursor:pointer;width:100%;display:block}
#exchange[data-market-v2-mounted] .mv2-card:focus-visible,#exchange[data-market-v2-mounted] .mv2-back:focus-visible{outline:2px solid var(--uv-accent,Highlight);outline-offset:2px}
#exchange[data-market-v2-mounted] .mv2-card:hover{background:var(--uv-raised,Canvas)}
#exchange[data-market-v2-mounted] .mv2-detail{display:grid;gap:12px;min-width:0}
#exchange[data-market-v2-mounted] .mv2-detail-rows{border:1px solid var(--uv-line,GrayText);background:var(--uv-card,Canvas);border-radius:12px;padding:0 12px;min-width:0}
#exchange[data-market-v2-mounted] .mv2-detail-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.8fr);gap:10px;padding:12px 0;border-bottom:1px solid var(--uv-line,GrayText);overflow-wrap:anywhere;align-items:center}
#exchange[data-market-v2-mounted] .mv2-detail-row:last-child{border-bottom:0}
#exchange[data-market-v2-mounted] .mv2-detail-row>div:last-child{text-align:end;font-variant-numeric:tabular-nums}
#exchange[data-market-v2-mounted] .mv2-detail-row small{display:block;margin-top:4px;color:var(--uv-muted,GrayText);font-size:11px}
#exchange[data-market-v2-mounted] .mv2-detail-row .mv2-up{color:#29966c}
#exchange[data-market-v2-mounted] .mv2-detail-row .mv2-down{color:#c75e65}
#exchange[data-market-v2-mounted] :is(.mv2-back,.mv2-search){min-height:44px;min-width:0;max-width:100%;box-sizing:border-box;border-radius:9px;border:1px solid var(--uv-line,GrayText);background:var(--uv-card,Canvas);color:var(--uv-text,CanvasText);padding:8px 12px}
#exchange[data-market-v2-mounted] .mv2-back{justify-self:start}
#exchange[data-market-v2-mounted] .mv2-surface [hidden]{display:none!important}
#exchange[data-market-v2-mounted] .mv2-watch-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
#exchange[data-market-v2-mounted] .mv2-watch-rows{max-height:380px;overflow:auto;overscroll-behavior:contain}
#exchange[data-market-v2-mounted] .mv2-watch-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.7fr);align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid var(--uv-line,GrayText);min-width:0}
#exchange[data-market-v2-mounted] .mv2-watch-rows[data-editing=true] .mv2-watch-row{grid-template-columns:minmax(0,1fr) minmax(0,.7fr) auto}
#exchange[data-market-v2-mounted] .mv2-watch-row:last-child{border-bottom:0}
#exchange[data-market-v2-mounted] .mv2-watch-open{min-width:0;min-height:42px;text-align:start;background:transparent;border:0;color:var(--uv-text,CanvasText);padding:0;overflow-wrap:anywhere}
#exchange[data-market-v2-mounted] .mv2-watch-open small{display:block;color:var(--uv-muted,GrayText);font-size:11px;margin-top:4px}
#exchange[data-market-v2-mounted] .mv2-watch-price{text-align:end;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
#exchange[data-market-v2-mounted] .mv2-watch-actions{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}
#exchange[data-market-v2-mounted] .mv2-watch-btn{min-height:44px;min-width:44px;padding:6px 9px;border-radius:8px;border:1px solid var(--uv-line,GrayText);background:var(--uv-raised,Canvas);color:var(--uv-text,CanvasText);font:inherit}
#exchange[data-market-v2-mounted] .mv2-watch-btn:disabled{opacity:.45}
#exchange[data-market-v2-mounted] .mv2-watch-btn[aria-pressed=true]{color:var(--uv-accent,Highlight)}
#exchange[data-market-v2-mounted] .mv2-detail-watchable{grid-template-columns:minmax(0,1fr) minmax(0,.8fr) auto}
#exchange[data-market-v2-mounted] .mv2-detail-watchable>div:nth-child(2){text-align:end}
#exchange[data-market-v2-mounted] .mv2-watch-dialog{position:fixed;inset:0;margin:auto;width:min(440px,calc(100% - 24px));max-height:min(80vh,680px);max-height:min(80dvh,680px);padding:0;overflow:hidden;border:1px solid var(--uv-line,GrayText);border-radius:12px;background:var(--uv-card,Canvas);color:var(--uv-text,CanvasText)}
#exchange[data-market-v2-mounted] .mv2-watch-dialog[open]{display:flex;flex-direction:column}
#exchange[data-market-v2-mounted] .mv2-watch-dialog:not([open]){display:none!important}
#exchange[data-market-v2-mounted] .mv2-watch-dialog::backdrop{background:#0008}
#exchange[data-market-v2-mounted] .mv2-watch-dialog .mv2-watch-head{padding:12px;border-bottom:1px solid var(--uv-line,GrayText);flex:none}
#exchange[data-market-v2-mounted] .mv2-watch-body{padding:12px;min-height:0;overflow:auto;overscroll-behavior:contain}
#exchange[data-market-v2-mounted] .mv2-watch-body input{width:100%;min-width:0}
#exchange[data-market-v2-mounted] .mv2-watch-options{display:grid;gap:6px;margin-top:10px}
#exchange[data-market-v2-mounted] .mv2-watch-options button{text-align:start;white-space:normal;overflow-wrap:anywhere}
@media(max-width:480px){#exchange[data-market-v2-mounted] .mv2-watch-rows[data-editing=true] .mv2-watch-row,#exchange[data-market-v2-mounted] .mv2-watch-row{grid-template-columns:minmax(0,1fr) minmax(0,.65fr)}#exchange[data-market-v2-mounted] .mv2-watch-actions{grid-column:1/-1;justify-content:flex-end}}
#exchange[data-market-v2-mounted] .mv2-surface *{box-sizing:border-box;min-width:0}
#exchange[data-market-v2-mounted] .mv2-surface :is(button,input){font-family:inherit;line-height:1.4;background-image:none;box-shadow:none}
#exchange[data-market-v2-mounted] .mv2-surface :is(.mv2-note,.mv2-card small){overflow-wrap:anywhere;margin:4px 0}
#exchange[data-market-v2-mounted] .mv2-watch-btn[aria-pressed=true]{border-color:var(--uv-accent,Highlight)}
#exchange[data-market-v2-mounted] .mv2-history-ranges .mv2-watch-btn{flex:1 1 48px}
#exchange[data-market-v2-mounted] .mv2-watch-body .mv2-history-ranges{margin-top:10px}
#exchange[data-market-v2-mounted][data-market-detail=category] .mv2-detail-rows{max-height:min(55dvh,520px);overflow:auto;overscroll-behavior:contain}
#exchange[data-market-v2-mounted] .mv2-detail-row>div:nth-child(2){text-align:end;font-variant-numeric:tabular-nums}
#exchange[data-market-v2-mounted] .mv2-history .mv2-note{min-height:64px;display:grid;place-items:center;text-align:center}
html body #exchange#exchange[data-market-detail=instrument] > #exAsiaSummaryV130,html body #exchange#exchange[data-market-view=market]:has(>#mmhExchangeV2StagingRoot[data-exchange-v2-mounted=yes]:not([hidden]))>#exAsiaSummaryV130{display:none!important}
#exchange[data-market-v2-mounted] .mv2-instrument-link{width:100%;min-height:44px;background:transparent;color:var(--uv-text,CanvasText);border:0;border-bottom:1px solid var(--uv-line,GrayText);text-align:start;font:inherit;cursor:pointer}
#exchange[data-market-v2-mounted] .mv2-quote-price{font-size:clamp(16px,3vw,24px);font-weight:650;overflow-wrap:anywhere}
#exchange[data-market-v2-mounted] .mv2-detail-row>span:last-child{text-align:end;overflow-wrap:anywhere}
#exchange[data-market-v2-mounted] .mv2-history{min-width:0;border:1px solid var(--uv-line,GrayText);border-radius:12px;padding:14px;background:var(--uv-card,Canvas);display:grid;gap:12px}
#exchange[data-market-v2-mounted] .mv2-history-ranges{display:flex;flex-wrap:wrap;gap:6px}
#exchange[data-market-v2-mounted] .mv2-history svg{width:100%;height:auto;color:var(--uv-accent,Highlight);display:block}
#exchange[data-market-v2-mounted] :is(.mv2-watch-open,.mv2-instrument-link,.mv2-watch-btn):focus-visible{outline:2px solid var(--uv-accent,Highlight);outline-offset:2px}
/* V2.0.74: actual mounted Personal Market, not the dormant template shell. */
html body #exchange#exchange[data-market-v2-mounted] > :is(.ex-template-head,#mmhMarketShellV273){display:none!important}
html body #exchange#exchange[data-market-v2-mounted].page.active{--mv74-card:#191b20;--mv74-raised:#24272e;--mv74-line:#353940;--mv74-text:#eff0f3;--mv74-muted:#a9acb5;--mv74-gold:#d9b56f;gap:12px!important;padding-inline:clamp(12px,2vw,24px)!important;box-sizing:border-box!important}
html body.light #exchange#exchange[data-market-v2-mounted].page.active{--mv74-card:#fff;--mv74-raised:#f6f3ed;--mv74-line:#e3ded5;--mv74-text:#252525;--mv74-muted:#62656d;--mv74-gold:#a57628}
html body #exchange#exchange[data-market-v2-mounted]>.mv2-nav{grid-row:1!important;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:3px;background:var(--mv74-card);border:1px solid var(--mv74-line);padding:4px;border-radius:13px}
html body #exchange#exchange[data-market-v2-mounted]>.mv2-nav button{min-height:44px;padding:5px 2px;font-size:clamp(10px,2.5vw,14px);white-space:normal;overflow-wrap:anywhere;background:transparent!important;color:var(--mv74-text)!important}
html body #exchange#exchange[data-market-v2-mounted]>.mv2-nav button[aria-selected=true]{background:linear-gradient(135deg,#d8b36b,#a97730)!important;color:#17130b!important}
html body #exchange#exchange[data-market-v2-mounted]>.mv274-convert{grid-row:2!important;grid-column:1/-1;justify-self:end;background:var(--mv74-card)!important;color:var(--mv74-text)!important;border-color:var(--mv74-line)!important}
html body #exchange#exchange[data-market-v2-mounted]>.mv274-convert[hidden]{display:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-market-view=market][data-market-detail=category]>#exAsiaSummaryV130{display:none!important}
html body #exchange#exchange[data-market-v2-mounted] .mv274-energy-group{padding:12px 0;border-bottom:1px solid var(--mv74-line)}
html body #exchange#exchange[data-market-v2-mounted] .mv274-energy-group:last-child{border-bottom:0}
html body #exchange#exchange[data-market-v2-mounted] .mv274-energy-group h3{margin:0;font-size:15px}
html body #exchange#exchange[data-market-v2-mounted] .mv274-category-extra{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
html body #exchange#exchange[data-market-v2-mounted] .mv274-extra-block{min-width:0;border:1px solid var(--mv74-line);border-radius:10px;padding:12px}
html body #exchange#exchange[data-market-v2-mounted] .mv274-extra-block h3{margin:0 0 8px;font-size:14px;overflow-wrap:anywhere}
html body #exchange#exchange[data-market-v2-mounted] .mv274-category-cards .mv2-card{min-height:100px}
@media(max-width:600px){html body #exchange#exchange[data-market-v2-mounted] .mv274-category-extra{grid-template-columns:minmax(0,1fr)}}
html body #exchange#exchange[data-market-v2-mounted] .mv2-surface{color:var(--mv74-text);gap:12px}
html body #exchange#exchange[data-market-v2-mounted] .mv2-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
html body #exchange#exchange[data-market-v2-mounted] .mv2-surface :is(.mv2-card,.mv2-pairs,.mv2-detail-rows,.mv2-history,.mv2-watch-dialog){background:var(--mv74-card)!important;border:1px solid var(--mv74-line)!important;color:var(--mv74-text)!important;box-shadow:none!important;border-radius:14px}
html body #exchange#exchange[data-market-v2-mounted] .mv2-surface :is(.mv2-card,.mv274-snapshot-row){position:relative;overflow:hidden}
html body #exchange#exchange[data-market-v2-mounted] .mv2-surface :is(.mv2-card,.mv274-snapshot-row)::after{content:"";position:absolute;bottom:0;left:10%;right:10%;height:1px;background:linear-gradient(90deg,transparent,var(--mv74-accent,#d9b56f),#ad94e8,transparent);pointer-events:none}
html body #exchange#exchange[data-market-v2-mounted] :is([data-mv2-category=currency],[data-kind=currency]){--mv74-accent:#58bd90}
html body #exchange#exchange[data-market-v2-mounted] :is([data-mv2-category=gold],[data-kind=gold]){--mv74-accent:#d8ae50}
html body #exchange#exchange[data-market-v2-mounted] :is([data-mv2-category=crypto],[data-kind=crypto]){--mv74-accent:#a98ce2}
html body #exchange#exchange[data-market-v2-mounted] :is([data-mv2-category=oil],[data-kind=oil]){--mv74-accent:#da8290}
html body #exchange#exchange[data-market-v2-mounted] .mv2-icon{color:var(--mv74-accent)}
html body #exchange#exchange[data-market-v2-mounted] .mv2-surface :is(.mv2-note,small){color:var(--mv74-muted)}
html body #exchange#exchange[data-market-v2-mounted] .mv2-surface :is(.mv2-row,.mv2-watch-open,.mv2-instrument-link,.mv2-back,.mv2-search,.mv2-watch-btn){background:transparent!important;color:var(--mv74-text)!important;border-color:var(--mv74-line)!important}
html body #exchange#exchange[data-market-v2-mounted] .mv274-snapshot-rows{display:grid;gap:9px;margin-top:12px}
html body #exchange#exchange[data-market-v2-mounted] .mv274-snapshot-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr) auto;align-items:center;gap:8px;text-align:start;padding:12px;border:1px solid var(--mv74-line);border-radius:12px;background:var(--mv74-card)!important;color:var(--mv74-text)!important;min-height:56px;width:100%;overflow-wrap:anywhere}
html body #exchange#exchange[data-market-v2-mounted] .mv274-snapshot-values{display:grid;gap:4px;text-align:end;color:var(--mv74-muted);font-size:12px;font-variant-numeric:tabular-nums}
@media(max-width:850px){html body #exchange#exchange[data-market-v2-mounted] .mv2-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:480px){html body #exchange#exchange[data-market-v2-mounted] .mv2-card{padding:10px;min-height:100px}html body #exchange#exchange[data-market-v2-mounted] .mv2-value{font-size:13px}html body #exchange#exchange[data-market-v2-mounted] .mv274-snapshot-row{padding:9px;gap:5px}html body #exchange#exchange[data-market-v2-mounted] .mv274-snapshot-row strong{font-size:13px}}
`;
style.textContent+=`
html body #exchange#exchange[data-market-v2-mounted] .mv274-convert{justify-self:end;width:38px;min-width:38px;min-height:36px;padding:4px;font-size:20px;line-height:1}
#exchange[data-market-v2-mounted] .mv275-ticker{min-width:0;overflow:hidden;border:1px solid var(--mv74-line);border-radius:12px;background:var(--mv74-card);padding:10px}
#exchange[data-market-v2-mounted] .mv275-ticker-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:var(--mv74-muted)}
#exchange[data-market-v2-mounted] .mv275-ticker-head button{font-size:11px;padding:4px 8px;border:1px solid var(--mv74-line);border-radius:6px;background:transparent;color:var(--mv74-text)}
#exchange[data-market-v2-mounted] .mv275-scroll{overflow:auto;scrollbar-width:thin;padding-top:8px}
#exchange[data-market-v2-mounted] .mv275-track{display:flex;width:max-content;animation:mv275-flow 45s linear infinite}
#exchange[data-market-v2-mounted] .mv275-ticker-group{display:flex;gap:12px;padding-right:12px}
#exchange[data-market-v2-mounted] .mv275-ticker-group span{white-space:nowrap;font-size:12px;font-variant-numeric:tabular-nums;border:1px solid var(--mv74-line);padding:8px;border-radius:8px}
#exchange[data-market-v2-mounted] .mv275-ticker .mv275-track{animation-play-state:running}
@keyframes mv275-flow{to{transform:translateX(-50%)}}
@media(prefers-reduced-motion:reduce){#exchange[data-market-v2-mounted] .mv275-track{animation:none}}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board-host{max-height:none;overflow:visible;padding:0;min-width:0}
#exchange[data-market-v2-mounted] .mv275-board{border-collapse:collapse;width:100%;table-layout:fixed;font-variant-numeric:tabular-nums}
#exchange[data-market-v2-mounted] .mv275-board caption{text-align:start;padding:12px;font-weight:700;font-size:16px}
#exchange[data-market-v2-mounted] .mv275-board :is(th,td){border-bottom:1px solid var(--mv74-line);padding:9px 5px;text-align:center;font-size:12px;overflow-wrap:anywhere}
#exchange[data-market-v2-mounted] .mv275-board thead th{color:var(--mv74-muted);font-size:11px}
#exchange[data-market-v2-mounted] .mv275-board th:first-child{width:49%;text-align:start}
#exchange[data-market-v2-mounted] .mv275-fx-name{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:5px;text-align:start}
#exchange[data-market-v2-mounted] .mv275-fx-name small{display:block;font-weight:400;font-size:10px}
#exchange[data-market-v2-mounted] .mv275-flag{font-size:18px}
#exchange[data-market-v2-mounted] .mv275-trend{padding:0;width:28px;height:28px;border-radius:7px;border:1px solid var(--mv74-line);background:transparent;color:var(--mv74-text)}
#exchange[data-market-v2-mounted] .mv275-board-host>.mv2-note{padding:8px 12px;margin:0}
#exchange[data-market-v2-mounted] .mv275-history-dialog{width:min(680px,calc(100vw - 24px));max-height:85dvh;overflow:auto;box-sizing:border-box;border:1px solid var(--mv74-line);border-radius:16px;padding:16px;background:var(--mv74-card);color:var(--mv74-text)}
#exchange[data-market-v2-mounted] .mv275-history-dialog::backdrop{background:rgba(0,0,0,.48)}
#exchange[data-market-v2-mounted] .mv275-history-dialog header{display:flex;justify-content:space-between;gap:10px;align-items:center}
#exchange[data-market-v2-mounted] .mv275-history-dialog h2{font-size:16px;margin:0}
#exchange[data-market-v2-mounted] .mv275-history-dialog header button{min-width:36px;min-height:36px;border:1px solid var(--mv74-line);border-radius:50%;background:transparent;color:inherit}
#exchange[data-market-v2-mounted] .mv275-empty-chart{min-height:132px;border:1px solid var(--mv74-line);border-radius:12px;display:grid;place-items:center;text-align:center;color:var(--mv74-muted);padding:10px}
#exchange[data-market-v2-mounted] .mv275-history-dialog table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}
#exchange[data-market-v2-mounted] .mv275-history-dialog :is(th,td){padding:9px 4px;border-bottom:1px solid var(--mv74-line);text-align:center}

html body #exchange#exchange[data-market-v2-mounted] .mv275-ticker{padding:5px 8px;min-height:0}
html body #exchange#exchange[data-market-v2-mounted] .mv275-ticker-head{min-height:0;gap:6px}
html body #exchange#exchange[data-market-v2-mounted] .mv275-ticker-head .mv274-convert{min-height:26px;height:26px;width:30px;min-width:30px;padding:0;background:transparent!important;color:var(--mv74-gold)!important;border:0!important;font-size:18px}
html body #exchange#exchange[data-market-v2-mounted] .mv275-scroll{padding-top:2px;overflow:hidden}
html body #exchange#exchange[data-market-v2-mounted] .mv275-ticker-group span{padding:4px 7px;border:0}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board caption{padding:8px 10px}
html body #exchange#exchange[data-market-v2-mounted] .mv276-base-wrap{display:inline-flex;align-items:center;gap:4px;float:right;font-size:12px;max-width:62%}
html body #exchange#exchange[data-market-v2-mounted] .mv276-base{max-width:124px;width:90px;min-width:0;min-height:30px;border:1px solid var(--mv74-line);border-radius:8px;background:var(--mv74-card);color:var(--mv74-text);font:inherit;padding:3px}
html body #exchange#exchange[data-market-v2-mounted] .mv276-unit{white-space:nowrap;color:var(--mv74-muted)}
html body #exchange#exchange[data-market-v2-mounted] .mv275-trend{display:grid;place-items:center;width:32px;height:32px;padding:0;border:0!important;background:transparent!important;color:var(--mv74-gold)!important;box-shadow:none!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-trend:focus-visible{outline:2px solid var(--mv74-gold);outline-offset:1px}
@media(prefers-reduced-motion:reduce){html body #exchange#exchange[data-market-v2-mounted] .mv275-scroll{overflow-x:auto}}

html body #exchange#exchange[data-market-v2-mounted]>.mv2-nav button{min-width:0!important;white-space:nowrap!important;overflow-wrap:normal!important;word-break:normal!important;font-size:clamp(9px,2.7vw,14px)!important;padding:4px 1px!important;letter-spacing:0!important;min-height:36px!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-ticker{padding:4px 7px!important;min-height:0!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-scroll{padding:0!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-fx-active{gap:0!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-fx-active>.mv275-ticker{margin-bottom:8px!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-toolbar{display:flex;align-items:center;justify-content:space-between;gap:4px;min-width:0;padding:6px 8px;border:1px solid var(--mv74-line);border-bottom:0;border-radius:12px 12px 0 0;background:var(--mv74-card)}
html body #exchange#exchange[data-market-v2-mounted] .mv277-toolbar[hidden]{display:none!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-toolbar h2{margin:0!important;min-width:0;font-size:clamp(12px,3.1vw,16px)!important;line-height:1.2!important;overflow-wrap:normal!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-actions{display:flex;align-items:center;gap:4px;flex:none}
html body #exchange#exchange[data-market-v2-mounted] .mv277-actions :is(button,.mv274-convert),html body #exchange#exchange[data-market-v2-mounted] .mv277-picker .mv277-icon{box-sizing:border-box!important;min-height:34px!important;height:34px!important;min-width:34px!important;width:34px!important;max-width:none!important;padding:0!important;margin:0!important;border:1px solid var(--mv74-line)!important;border-radius:8px!important;background:var(--mv74-card)!important;color:var(--mv74-gold)!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;font-size:19px!important;box-shadow:none!important;line-height:1!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-actions .mv277-base-trigger{width:auto!important;min-width:72px!important;padding:0 7px!important;font-size:12px!important;white-space:nowrap!important;color:var(--mv74-text)!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-icon svg,html body #exchange#exchange[data-market-v2-mounted] .mv275-trend svg{display:block!important;width:19px!important;height:19px!important;min-width:19px!important;min-height:19px!important;max-width:none!important;max-height:none!important;flex:none!important;fill:none!important;stroke:currentColor!important;stroke-width:1.8!important;stroke-linecap:round!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-fx-active>.mv2-search{margin:0!important;border-radius:0!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-fx-active>.mv275-board-host{border-radius:0 0 12px 12px!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker{box-sizing:border-box;width:min(380px,calc(100vw - 24px));max-height:75dvh;overflow:hidden;padding:12px;border:1px solid var(--mv74-line);border-radius:16px;background:var(--mv74-card);color:var(--mv74-text)}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker[open]{display:grid;grid-template-rows:auto auto minmax(0,1fr);gap:8px}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker::backdrop{background:rgba(0,0,0,.5)}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker header{display:flex;align-items:center;justify-content:space-between;gap:8px}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker h2{font-size:16px;margin:0}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker-search{width:100%!important;box-sizing:border-box!important;min-width:0!important;padding:8px!important;border:1px solid var(--mv74-line)!important;border-radius:8px!important;background:var(--mv74-raised)!important;color:var(--mv74-text)!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker-list{overflow:auto;min-height:0;overscroll-behavior:contain}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker-option{display:flex!important;justify-content:space-between!important;align-items:center!important;text-align:start!important;width:100%!important;min-height:40px!important;padding:8px!important;margin:0!important;border:0!important;border-bottom:1px solid var(--mv74-line)!important;border-radius:0!important;background:transparent!important;color:var(--mv74-text)!important;font-size:13px!important;box-shadow:none!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker-option[aria-pressed=true]{color:var(--mv74-gold)!important;background:var(--mv74-raised)!important}
html body #exchange#exchange[data-market-v2-mounted] .mv2-search[hidden],html body #exchange#exchange[data-market-v2-mounted] .mv277-picker[hidden]{display:none!important}
html body #exchange#exchange[data-market-view=market]>.mv2-surface{grid-row:2!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker,html body #exchange#exchange[data-market-v2-mounted] .mv278-inline-search{position:fixed!important;inset:auto!important;left:var(--mv278-x,12px)!important;top:var(--mv278-y,120px)!important;width:var(--mv278-w,290px)!important;max-width:calc(100vw - 24px)!important;max-height:var(--mv278-h,330px)!important;z-index:1090!important;margin:0!important;box-sizing:border-box!important;border:1px solid var(--mv74-line)!important;border-radius:12px!important;background:var(--mv74-card)!important;color:var(--mv74-text)!important;box-shadow:0 8px 28px #0003!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker:not([hidden]){display:grid!important;grid-template-rows:auto minmax(0,1fr);padding:8px!important;gap:6px;overflow:hidden}
html body #exchange#exchange[data-market-v2-mounted] .mv278-inline-search:not([hidden]){display:block!important;min-height:40px!important;padding:8px!important}
html body #exchange#exchange[data-market-v2-mounted] :is(.mv277-picker,.mv278-inline-search).mv278-up{transform:translateY(-100%)}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker select[hidden]{display:none!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker-list{max-height:250px;overflow:auto}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker-list button{display:flex!important;width:100%!important;min-height:36px!important;height:auto!important;justify-content:space-between!important;align-items:center!important;border:0!important;background:transparent!important;color:var(--mv74-text)!important;font-size:12px!important;text-align:start!important;padding:6px 8px!important;box-shadow:none!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-picker-list button:is([aria-pressed=true],[aria-selected=true]){background:var(--mv74-raised)!important;color:var(--mv74-gold)!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog header{position:static!important;background:transparent!important;background-image:none!important;border:0!important;border-bottom:1px solid var(--mv74-line)!important;box-shadow:none!important;padding:0 0 10px!important;margin:0!important;min-height:0!important;height:auto!important;width:auto!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog header button{min-width:34px!important;width:34px!important;min-height:34px!important;height:34px!important;border-radius:8px!important;padding:0!important;background:var(--mv74-raised)!important;color:var(--mv74-gold)!important;border:1px solid var(--mv74-line)!important;display:grid!important;place-items:center!important;font-size:18px!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog{background:var(--mv74-card)!important;background-image:none!important}

html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3:not([hidden]){box-sizing:border-box!important;width:min(310px,calc(100vw - 24px))!important;max-width:calc(100vw - 24px)!important;display:flex;flex-direction:column;gap:4px!important;padding:8px!important;border-radius:8px!important;border:1px solid var(--uv-line)!important;background:var(--uv-raised)!important;background-image:none!important;box-shadow:0 8px 22px #0002!important;color:var(--uv-text)!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 label{display:block!important;margin:0 0 2px!important;color:var(--uv-muted)!important;font:500 12px/1.4 var(--mmh-notice-font,system-ui)!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 input{display:block!important;box-sizing:border-box!important;width:100%!important;min-width:0!important;flex:none!important;height:34px!important;min-height:34px!important;padding:7px 9px!important;margin:0!important;background:var(--uv-card)!important;border:1px solid var(--uv-line)!important;border-radius:7px!important;color:var(--uv-text)!important;font:400 12px/1.4 var(--mmh-notice-font,system-ui)!important;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 input:focus{outline:1px solid var(--uv-muted)!important;outline-offset:-1px!important;border-color:var(--uv-line)!important;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 .ap-currency-list-v2{display:grid!important;grid-auto-rows:max-content;gap:2px!important;min-height:0!important;max-height:min(280px,40dvh)!important;overflow:auto!important;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--uv-line) transparent}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 .ap-currency-section-v2{padding:7px 8px 3px!important;color:var(--uv-muted)!important;font:500 11px/1.4 var(--mmh-notice-font,system-ui)!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 button[data-ap-currency]{box-sizing:border-box!important;width:100%!important;min-width:0!important;max-width:100%!important;height:auto!important;min-height:34px!important;display:grid!important;grid-template-columns:auto minmax(0,1fr);align-items:center!important;gap:8px!important;padding:7px 8px!important;border-radius:6px!important;border:1px solid transparent!important;background:var(--uv-card)!important;background-image:none!important;color:var(--uv-text)!important;white-space:normal!important;font:500 12px/1.4 var(--mmh-notice-font,system-ui)!important;box-shadow:none!important;text-align:left!important;cursor:pointer}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 button[data-ap-currency]>span:last-child{font-weight:400!important;text-align:right!important;overflow-wrap:anywhere!important;color:var(--uv-muted)!important;font-size:11px!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 button[data-ap-currency]:is(:hover,[aria-pressed=true]){border-color:var(--uv-line)!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3:not([hidden]){display:flex!important;max-height:var(--mv278-h,var(--fx278-h,330px))!important;grid-template-rows:none!important;overflow:hidden!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 label{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip-path:inset(50%)!important;white-space:nowrap!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 .ap-currency-list-v2{grid-template-columns:minmax(0,1fr)!important;flex:1 1 auto!important;min-width:0!important;overflow-x:hidden!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mv277-fx-active>.mv278-inline-search:not([hidden]){position:static!important;inset:auto!important;transform:none!important;width:calc(100% - 16px)!important;max-width:none!important;height:34px!important;min-height:34px!important;max-height:none!important;margin:6px 8px!important;border-radius:7px!important;background:var(--uv-raised)!important;color:var(--uv-text)!important;border:1px solid var(--uv-line)!important;box-shadow:none!important;font:400 12px/1.4 var(--mmh-notice-font,system-ui)!important}
@media(pointer:coarse){html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] :is(.mmh-shared-currency-v3 input,.mv277-fx-active>.mv278-inline-search:not([hidden])){font-size:16px!important;min-height:38px!important}}
`;
style.textContent+=`\nhtml body #exchange#exchange[data-market-v2-mounted]>.mv280-convert-head{grid-row:2!important;grid-column:1/-1!important;display:grid;gap:8px;min-width:0}
html body #exchange#exchange[data-market-v2-mounted]>.mv280-convert-head[hidden],html body #exchange#exchange[data-market-v2-mounted] .mv277-actions>[hidden]{display:none!important}
html body #exchange#exchange[data-market-v2-mounted] .mv280-convert-head .mv277-toolbar{border-bottom:1px solid var(--mv74-line);border-radius:12px}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board :is(th,td){background:transparent!important;box-shadow:none!important;color:var(--uv-text,var(--mv74-text));font-variant-numeric:tabular-nums}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board thead th,html body #exchange#exchange[data-market-v2-mounted] .mv275-fx-name small{color:var(--uv-muted,var(--mv74-muted))!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-fx-name strong{color:var(--uv-text,var(--mv74-text))!important;font-weight:600!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board th:first-child{width:44%}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board tbody tr:hover{background:var(--uv-raised,var(--mv74-raised))!important}
/* Exchange history dialog is a sibling of the FX board, so use shared V2 theme tokens directly. */
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog{width:min(580px,calc(100% - 24px));max-width:calc(100% - 24px);max-height:min(85vh,680px);max-height:min(85dvh,680px);margin:auto;padding:14px!important;border-radius:12px!important;overscroll-behavior:contain;overflow:auto;background:var(--uv-card,var(--mv74-card))!important;border-color:var(--uv-line,var(--mv74-line))!important;color:var(--uv-text,var(--mv74-text))}
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog header{display:grid!important;grid-template-columns:minmax(0,1fr) 34px;align-items:center!important;gap:8px!important;border-color:var(--uv-line,var(--mv74-line))!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog h2{min-width:0;overflow-wrap:anywhere;font-size:14px!important;font-weight:600!important;line-height:1.4;text-align:start!important;color:var(--uv-text,var(--mv74-text))}
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog header button{background:var(--uv-raised,var(--mv74-raised))!important;border-color:var(--uv-line,var(--mv74-line))!important;color:var(--uv-text,var(--mv74-text))!important;line-height:1!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog>p{margin:10px 0!important;font-size:12px!important;line-height:1.4;text-align:start;color:var(--uv-muted,var(--mv74-muted))}
html body #exchange#exchange[data-market-v2-mounted] .mv275-empty-chart{min-height:96px;box-sizing:border-box;border-radius:8px!important;background:var(--uv-raised,var(--mv74-raised));border-color:var(--uv-line,var(--mv74-line));font-size:12px;line-height:1.5;color:var(--uv-muted,var(--mv74-muted));overflow-wrap:anywhere}
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog table{table-layout:fixed;width:100%;margin-top:10px;font-variant-numeric:tabular-nums}
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog :is(th,td){overflow-wrap:anywhere;border-color:var(--uv-line,var(--mv74-line));font-size:11px;line-height:1.4}
html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog thead th{font-weight:600;color:var(--uv-muted,var(--mv74-muted))}
@media(max-width:480px){html body #exchange#exchange[data-market-v2-mounted] .mv275-history-dialog{padding:10px!important}}

html body #exchange#exchange[data-market-v2-mounted] .mv277-fx-active{--mv74-card:var(--uv-card);--mv74-raised:var(--uv-raised);--mv74-line:var(--uv-line);--mv74-text:var(--uv-text);--mv74-muted:var(--uv-muted);--mv74-gold:var(--uv-accent,#d9b56f)}
html body #exchange#exchange[data-market-v2-mounted] .mv280-convert-head{--mv74-card:var(--uv-card);--mv74-raised:var(--uv-raised);--mv74-line:var(--uv-line);--mv74-text:var(--uv-text);--mv74-muted:var(--uv-muted);--mv74-gold:var(--uv-accent,#d9b56f)}
html body #exchange#exchange[data-market-v2-mounted] .mv277-fx-active>.mv275-ticker,html body #exchange#exchange[data-market-v2-mounted] .mv280-convert-head>.mv275-ticker{border-radius:10px!important;background:var(--mv74-card)!important;color:var(--mv74-muted)!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-toolbar{min-height:42px;box-sizing:border-box;padding:7px 10px!important}
html body #exchange#exchange[data-market-v2-mounted] .mv277-fx-active>.mv275-board-host{background:var(--mv74-card)!important;border-color:var(--mv74-line)!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board tbody tr:last-child :is(th,td){border-bottom:0!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board thead th{background:var(--mv74-raised)!important;font-weight:600!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-fx-name strong{display:block;font-size:12px!important;line-height:1.35}
html body #exchange#exchange[data-market-v2-mounted] .mv275-fx-name small{font-size:10px!important;line-height:1.4}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board td{font-weight:500!important;line-height:1.4}
/* Allow long localized currency names and exact quote/delta digits to wrap inside narrow cells. */
html body #exchange#exchange[data-market-v2-mounted] .mv275-fx-name>span:nth-child(2){min-width:0;overflow-wrap:anywhere}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board td{min-width:0;overflow-wrap:anywhere;word-break:normal}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board .mv280-delta{white-space:normal;overflow-wrap:anywhere;word-break:normal;line-height:1.4}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board th:nth-child(2),html body #exchange#exchange[data-market-v2-mounted] .mv275-board th:nth-child(3){width:18%}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board th:nth-child(4){width:20%}

html body #exchange#exchange[data-market-v2-mounted] .mv275-trend{display:inline-grid!important;place-items:center!important;box-shadow:none!important;background:transparent!important}
html body #exchange#exchange[data-market-v2-mounted] .mv275-board-host>.mv2-note{font-size:11px!important;line-height:1.4;color:var(--mv74-muted)!important;border-top:1px solid var(--mv74-line);padding:8px 10px!important}
@media(max-width:480px){html body #exchange#exchange[data-market-v2-mounted] .mv275-board :is(th,td){padding:9px 3px!important}html body #exchange#exchange[data-market-v2-mounted] .mv275-fx-name{gap:3px!important}html body #exchange#exchange[data-market-v2-mounted] .mv275-flag{font-size:15px!important}html body #exchange#exchange[data-market-v2-mounted] .mv275-trend{width:24px!important;height:26px!important;min-width:24px!important}}

`;
style.textContent+=`
/* V281: exchange-only shared theme and content-bounded currency menus. */
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes].page.active{background:transparent!important;background-image:none!important;--mv74-card:var(--uv-card);--mv74-raised:var(--uv-raised);--mv74-line:var(--uv-line);--mv74-text:var(--uv-text);--mv74-muted:var(--uv-muted);--mv74-gold:var(--uv-accent)}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes]>.mv2-nav{background:var(--uv-card)!important;border-color:var(--uv-line)!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes]>.mv2-nav button{border:1px solid transparent!important;box-shadow:none!important;background-image:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes]>.mv2-nav button[aria-selected=true]{background:var(--uv-raised)!important;color:var(--uv-accent,var(--uv-text))!important;border-color:var(--uv-line)!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-ticker{padding:6px 9px!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-ticker-group>span{display:inline-flex;align-items:center;gap:6px;padding:4px 8px!important;font-size:14px!important;line-height:1.35}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-ticker-group>span>.mv281-ticker-flag{display:inline-grid;place-items:center;flex:0 0 24px;width:24px;height:24px;padding:0!important;border-radius:50%;border:1px solid var(--uv-line);background:var(--uv-raised);font-size:19px;line-height:1;overflow:hidden}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mv277-picker.mmh-shared-currency-v3:not([hidden]){width:var(--mv278-w,290px)!important;max-width:var(--mv278-w,290px)!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .fxv2-inline-picker.mmh-shared-currency-v3:not([hidden]){width:var(--fx278-w,290px)!important;max-width:var(--fx278-w,290px)!important}
`;
style.textContent+=`
html body #exchange#exchange[data-market-v2-mounted] .mv281-fx-home{border:0!important;background:transparent!important;color:inherit!important;padding:0!important;min-height:34px;font:inherit!important;box-shadow:none!important;text-align:start;cursor:pointer}
html body #exchange#exchange[data-market-v2-mounted] .mv281-fx-home:focus-visible{outline:2px solid var(--uv-accent);outline-offset:2px}
html body #exchange#exchange[data-market-v2-mounted] .mv281-saved[hidden]{display:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-subview=convert] #mmhExchangeV2StagingRoot[data-unified-accounting=yes] .fxv2-grid,html body #exchange#exchange[data-market-v2-mounted][data-exchange-subview=saved] #mmhExchangeV2StagingRoot[data-unified-accounting=yes] .fxv2-grid{grid-template-columns:minmax(0,1fr);width:100%!important;max-width:none!important;margin-inline:0!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-subview=convert] #mmhExchangeV2StagingRoot[data-unified-accounting=yes] .fxv2-grid>.fxv2-panel:nth-child(2),html body #exchange#exchange[data-market-v2-mounted][data-exchange-subview=saved] #mmhExchangeV2StagingRoot[data-unified-accounting=yes] .fxv2-grid>.fxv2-panel:first-child{display:none!important}
@media(max-width:420px){html body #exchange#exchange[data-market-v2-mounted] .mv277-toolbar{flex-wrap:wrap}html body #exchange#exchange[data-market-v2-mounted] .mv277-actions{margin-inline-start:auto}}
`;
style.textContent+=`
/* V282: reuse the released Personal V2 workspace canvas, not a legacy black backdrop. */
html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-exchange-workspace=yes]){background:var(--uv-bg,#19212e)!important;background-image:none!important}
html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-exchange-workspace=yes]) main.wrap.wrap.wrap.wrap.wrap.wrap.wrap{background:var(--uv-bg,#19212e)!important;background-image:none!important;box-shadow:none!important}
html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-exchange-workspace=yes]) main.wrap.wrap.wrap.wrap.wrap.wrap.wrap::before,html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-exchange-workspace=yes]) main.wrap.wrap.wrap.wrap.wrap.wrap.wrap::after,html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes].page.active::before,html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes].page.active::after{content:none!important;background:none!important;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes].page.active{background:var(--uv-bg,#19212e)!important;background-image:none!important;box-shadow:none!important;filter:none!important} 
html:has(body.mmh-workspace-active:not(.auth-page-active) #exchange.page.active[data-exchange-workspace=yes]){background:#19212e!important;background-image:none!important}
html:has(body.light.mmh-workspace-active:not(.auth-page-active) #exchange.page.active[data-exchange-workspace=yes]){background:#f2f5fa!important;background-image:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes]>:is(.mv2-nav,.mv2-surface,.mv280-convert-head,#mmhExchangeV2StagingRoot){box-sizing:border-box!important;width:100%!important;max-width:none!important;min-width:0!important;margin-inline:0!important;justify-self:stretch!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] #mmhExchangeV2StagingRoot[data-unified-accounting=yes]{padding-inline:0!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] #mmhExchangeV2StagingRoot[data-unified-accounting=yes] .fxv2-grid>.fxv2-panel{width:100%!important;max-width:none!important;box-sizing:border-box!important;margin-inline:0!important;box-shadow:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-board tbody th{padding-block:10px!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-fx-name{grid-template-columns:auto minmax(0,1fr) auto;gap:10px!important}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-fx-name .mv275-flag{display:grid!important;place-items:center;width:42px;height:38px;flex:none;border-radius:11px;background:var(--uv-raised);font-size:22px!important;line-height:1;overflow:hidden}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-fx-name strong{font-size:14px!important;line-height:1.35}
html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-fx-name small{font-size:12px!important;line-height:1.4;margin-top:2px}
@media(max-width:480px){html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-fx-name{gap:4px!important}html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-fx-name .mv275-flag{width:26px;height:30px;border-radius:8px;font-size:16px!important}html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-fx-name strong{font-size:11px!important}html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-fx-name small{font-size:10px!important}html body #exchange#exchange[data-market-v2-mounted][data-exchange-workspace=yes] .mv275-board tbody th{padding-block:8px!important}}
`;
style.textContent+=`
/* Keep the shared picker behavior/order; only refine Exchange row surfaces. */
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 .ap-currency-list-v2{gap:0!important;border-radius:9px;background:var(--uv-card)!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 button[data-ap-currency]{padding:8px!important;min-height:43px!important;border-radius:0!important;border:0!important;border-bottom:1px solid var(--uv-line)!important;background:transparent!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 button[data-ap-currency]:last-child{border-bottom:0!important}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 button[data-ap-currency]:not([data-ap-currency=GLOBAL])>span:first-child{display:inline-flex!important;align-items:center;justify-content:flex-start;min-height:30px;padding:4px 7px;border-radius:8px;background:var(--uv-raised);font-weight:600!important;white-space:nowrap}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 button[data-ap-currency]>span:last-child{line-height:1.4;overflow-wrap:anywhere}
html body #exchange#exchange#exchange#exchange#exchange#exchange#exchange[data-market-v2-mounted] .mmh-shared-currency-v3 button[data-ap-currency][aria-pressed=true]{background:var(--uv-raised)!important;color:var(--uv-accent)!important}
`;
style.textContent+=`
/* V283 Gold foundation: same accepted V2 canvas and frame; only Gold is selected. */
html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-gold-workspace=yes]){background:var(--uv-bg,#19212e)!important;background-image:none!important}
html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-gold-workspace=yes]) main.wrap.wrap.wrap.wrap.wrap.wrap.wrap{background:var(--uv-bg,#19212e)!important;background-image:none!important;box-shadow:none!important}
html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-gold-workspace=yes]) main.wrap.wrap.wrap.wrap.wrap.wrap.wrap::before,html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-gold-workspace=yes]) main.wrap.wrap.wrap.wrap.wrap.wrap.wrap::after,html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes].page.active::before,html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes].page.active::after{content:none!important;background:none!important;box-shadow:none!important}
html:has(body.mmh-workspace-active:not(.auth-page-active) #exchange.page.active[data-gold-workspace=yes]){background:#19212e!important;background-image:none!important}
html:has(body.light.mmh-workspace-active:not(.auth-page-active) #exchange.page.active[data-gold-workspace=yes]){background:#f2f5fa!important;background-image:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes].page.active{--mv74-card:var(--uv-card);--mv74-raised:var(--uv-raised);--mv74-line:var(--uv-line);--mv74-text:var(--uv-text);--mv74-muted:var(--uv-muted);--mv74-gold:var(--uv-accent);background:var(--uv-bg,#19212e)!important;background-image:none!important;box-shadow:none!important;filter:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes]>:is(.mv2-nav,.mv2-surface){box-sizing:border-box!important;width:100%!important;max-width:none!important;min-width:0!important;margin-inline:0!important;justify-self:stretch!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes]>.mv2-nav{background:var(--uv-card)!important;border-color:var(--uv-line)!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes]>.mv2-nav button{border:1px solid transparent!important;box-shadow:none!important;background-image:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes]>.mv2-nav button[aria-selected=true]{background:var(--uv-raised)!important;color:var(--uv-accent,var(--uv-text))!important;border-color:var(--uv-line)!important}
#exchange[data-market-v2-mounted] .mv283-gold-toolbar[hidden]{display:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv283-gold-toolbar{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;padding:6px 10px;border:1px solid var(--uv-line);border-radius:12px;background:var(--uv-card);box-sizing:border-box;min-width:0}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv283-gold-toolbar h2{margin:0;font-size:14px!important;font-weight:600!important;color:var(--uv-text);line-height:1.4;overflow-wrap:anywhere;min-width:0}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv283-gold-toolbar .mv2-back{display:grid!important;place-items:center;min-height:34px!important;height:34px!important;min-width:34px!important;width:34px!important;padding:0!important;border:1px solid var(--uv-line)!important;border-radius:8px!important;background:var(--uv-card)!important;color:var(--uv-accent)!important;box-shadow:none!important;font-size:18px!important;line-height:1!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-detail{gap:10px;min-width:0}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards{gap:10px}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card{min-height:100px;padding:12px!important;border-radius:12px!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card h3{font-size:13px!important;font-weight:600!important;line-height:1.4;margin:0 0 8px;overflow-wrap:anywhere}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-value{font-size:clamp(14px,2vw,18px)!important;line-height:1.4;font-weight:650!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-extra{padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;gap:10px}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-extra-block{background:var(--uv-card)!important;border:1px solid var(--uv-line)!important;border-radius:12px!important;box-shadow:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-detail-rows,html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-history{background:var(--uv-card)!important;border-color:var(--uv-line)!important;border-radius:12px!important;box-shadow:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-detail-row{min-width:0;gap:8px;overflow-wrap:anywhere;border-color:var(--uv-line)!important}
html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-detail-row>*{min-width:0;overflow-wrap:anywhere}
@media(max-width:480px){html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card{padding:10px!important}html body #exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-extra-block{padding:10px!important}}
`;
style.textContent+=`
/* Override legacy light-theme generic buttons only within the Gold frame. */
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv283-gold-toolbar,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-extra-block,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-detail-rows,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-history{background:var(--uv-card)!important;background-image:none!important;color:var(--uv-text)!important;border-color:var(--uv-line)!important;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv283-gold-toolbar h2{color:var(--uv-text)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv283-gold-toolbar .mv2-back{background:var(--uv-card)!important;color:var(--uv-accent)!important;border-color:var(--uv-line)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes]>.mv2-nav button{background:transparent!important;background-image:none!important;color:var(--uv-text)!important;border-color:transparent!important;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes]>.mv2-nav button[aria-selected=true]{background:var(--uv-raised)!important;background-image:none!important;color:var(--uv-accent)!important;border-color:var(--uv-line)!important}
`;
style.textContent+=`
/* Gold V284: compact toolbar, true quote update time and Gold-scoped converter return. */
#exchange[data-market-v2-mounted] :is(.mv284-gold-actions,.mv284-gold-picker,.mv284-gold-updated)[hidden],html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv283-gold-toolbar .mv2-back[hidden]{display:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv283-gold-toolbar{grid-template-columns:minmax(0,1fr) auto;min-height:48px}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv284-gold-actions{display:flex;align-items:center;gap:4px;min-width:0}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv284-gold-actions button:not([data-ap-currency]){min-height:34px!important;height:34px!important;border-radius:8px!important;background:var(--uv-card)!important;border-color:var(--uv-line)!important;color:var(--uv-accent)!important;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv284-gold-actions .mv284-gold-base{color:var(--uv-text)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card{display:flex;flex-direction:column;justify-content:flex-start;gap:6px;text-align:start;min-height:116px}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card h3{margin:0!important;color:var(--uv-text)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card small{color:var(--uv-muted)!important;font-size:11px!important;line-height:1.5}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards [data-gold-quote=international] .mv2-value{color:#b48a3e!important}
html body:not(.light) #exchange#exchange#exchange#exchange[data-gold-workspace=yes] [data-gold-quote=international] .mv2-value{color:#e4c17b!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv284-gold-reference{font-weight:500;overflow-wrap:anywhere}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-extra{grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-extra-block:last-child{grid-column:1/-1}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-extra-block h3{margin:0 0 8px;font-size:14px!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-extra-block .mv2-detail-row:last-child{border-bottom:0!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-detail-rows .mv2-watch-open{border:0!important;background:transparent!important;box-shadow:none!important;text-align:start}
@media(max-width:600px){html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-extra{grid-template-columns:minmax(0,1fr)}html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card{min-height:110px}}
`;
style.textContent+=`
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv284-gold-title{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv284-gold-updated{font-size:11px;line-height:1.4;color:var(--uv-muted)!important;overflow-wrap:anywhere}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv284-gold-actions .mv284-gold-convert{width:auto!important;min-width:62px!important;max-width:none!important;padding:0 10px!important;font-size:12px!important;white-space:nowrap!important;border:1px solid var(--uv-line)!important;font-weight:600}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes][data-gold-converting=yes]>.mv280-convert-head,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes][data-gold-converting=yes]>#mmhExchangeV2StagingRoot{width:100%!important;max-width:none!important;box-sizing:border-box!important;margin-inline:0!important;min-width:0!important;justify-self:stretch!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes][data-gold-converting=yes] #mmhExchangeV2StagingRoot[data-unified-accounting=yes]{padding-inline:0!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes][data-gold-converting=yes] .fxv2-grid>.fxv2-panel{width:100%!important;max-width:none!important;margin-inline:0!important;box-sizing:border-box!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes][data-gold-converting=yes] .mv280-convert-head .mv275-ticker,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes][data-gold-converting=yes] .mv280-convert-head .mv281-saved{display:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes][data-gold-converting=yes] .mv280-convert-head .mv281-fx-home{background:transparent!important;color:var(--uv-text)!important}
@media(max-width:480px){html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv284-gold-title{gap:2px;flex-direction:column;align-items:flex-start}html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv284-gold-updated{font-size:10px}}
`;
style.textContent+=`
/* V285: same Gold toolbar in both views; quiet gold accent and aligned data sections. */
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv283-gold-toolbar{width:100%!important;max-width:none!important;margin:0!important;box-sizing:border-box!important;min-height:48px!important;padding:6px 10px!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv283-gold-toolbar :is(.mv285-gold-home,.mv285-gold-return)[hidden]{display:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-gold-home{font-size:14px!important;font-weight:600!important;color:var(--uv-text)!important;background:transparent!important;border:0!important;box-shadow:none!important;min-height:34px!important;padding:0!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes][data-gold-converting=yes]>.mv280-convert-head{padding:0!important;border:0!important;gap:0!important;background:transparent!important;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes][data-gold-converting=yes]>.mv280-convert-head>.mv283-gold-toolbar{width:100%!important;min-width:0!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card{display:grid;grid-template-columns:28px minmax(0,1fr);grid-template-rows:auto auto 1fr;align-items:center;column-gap:8px;row-gap:7px;min-height:112px!important;padding:12px!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-gold-identity{display:grid;place-items:center;width:28px;height:28px;border:1px solid var(--uv-line);border-radius:8px;background:var(--uv-raised);color:#967027;font-size:10px;font-weight:650}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-value{grid-column:1/-1;font-size:clamp(15px,1.7vw,20px)!important;line-height:1.35;font-variant-numeric:tabular-nums}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card small{grid-column:1/-1;align-self:end;margin:0!important;line-height:1.4}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards [data-gold-availability=missing] .mv2-value{color:var(--uv-muted)!important;font-weight:500!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards [data-gold-availability=available] .mv2-value{color:#87601f!important}
html body:not(.light) #exchange#exchange#exchange#exchange[data-gold-workspace=yes] :is(.mv285-gold-identity,[data-gold-availability=available] .mv2-value){color:#e4c17b!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-extra-block{padding:12px!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-purity-table{border-collapse:collapse;table-layout:fixed;width:100%;font-size:13px;font-variant-numeric:tabular-nums;color:var(--uv-text)}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-purity-table :is(th,td){padding:9px 8px;border-bottom:1px solid var(--uv-line)!important;text-align:right;overflow-wrap:anywhere;box-sizing:border-box}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-purity-table th:first-child{text-align:left}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-purity-table thead th{background:var(--uv-raised)!important;color:var(--uv-muted)!important;font-weight:600}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-purity-table tbody th{font-weight:600;color:var(--uv-text)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-purity-table tbody td{color:var(--uv-muted)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-purity-table tbody tr:last-child>*{border-bottom:0!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-gold-compare .mv2-detail-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr);font-size:13px;line-height:1.5;padding:12px 0}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-gold-compare .mv2-detail-row:last-child span:last-child,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-gold-trend .mv2-detail-row{color:var(--uv-muted)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-gold-trend .mv2-detail-row{font-size:12px;padding:8px 0}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-detail-rows .mv2-detail-row{padding-block:10px}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-detail-rows .mv2-watch-open small{color:var(--uv-muted)!important;line-height:1.45}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv2-detail-rows .mv2-detail-watchable>button:last-child{color:var(--uv-accent)!important;background:var(--uv-raised)!important;border-color:var(--uv-line)!important}
@media(max-width:480px){html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-category-cards .mv2-card{padding:10px!important;grid-template-columns:24px minmax(0,1fr);column-gap:6px;min-height:110px!important}html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-gold-identity{width:24px;height:24px}html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv274-extra-block{padding:10px!important}}
`;
style.textContent+=`
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv285-gold-return{display:grid;place-items:center;width:34px!important;height:34px!important;min-width:34px!important;min-height:34px!important;border:1px solid var(--uv-line)!important;border-radius:8px!important;background:var(--uv-card)!important;color:var(--uv-accent)!important;box-shadow:none!important;padding:0!important;font-size:18px!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes][data-gold-converting=yes]>:is(#mmhExchangeV2StagingRoot,.exchange-converter-panel,.ex-currency-cards,.ex-rate-editor,#exAsiaV10){display:none!important}
#exchange[data-market-v2-mounted] .mv286-gold-calc[hidden],html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-gold-calc [hidden]{display:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-gold-calc{grid-column:1/-1!important;grid-row:3!important;display:grid;gap:12px;box-sizing:border-box;width:100%;min-width:0;max-width:none!important;margin:0!important;padding:16px;border:1px solid var(--uv-line)!important;border-radius:12px;background:var(--uv-card)!important;color:var(--uv-text)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-gold-calc h2{margin:0!important;font-size:16px!important;color:var(--uv-text)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-field{display:grid;gap:5px;min-width:0;margin:0!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-field>span,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-label{font-size:12px;font-weight:600;color:var(--uv-muted)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-field :is(input,select){box-sizing:border-box;min-width:0;width:100%;height:42px!important;padding:8px 10px!important;border:1px solid var(--uv-line)!important;border-radius:9px!important;background:var(--uv-raised)!important;color:var(--uv-text)!important;font:inherit;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-fields label:has([data-gold-calc=budget]){grid-column:1/-1}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-segments{display:flex;gap:4px;padding:4px;border:1px solid var(--uv-line);border-radius:9px;background:var(--uv-raised)}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-segments button{flex:1;min-width:0;min-height:34px!important;padding:5px!important;border:1px solid transparent!important;border-radius:7px!important;background:transparent!important;color:var(--uv-muted)!important;box-shadow:none!important;white-space:normal!important;overflow-wrap:anywhere;font-size:12px!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-segments button[aria-pressed=true]{background:var(--uv-card)!important;border-color:var(--uv-line)!important;color:var(--uv-accent)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-segments button:disabled{opacity:.75;cursor:not-allowed}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-result{display:grid;gap:8px;padding:14px;border:1px solid var(--uv-line);border-radius:10px;background:var(--uv-raised);text-align:center}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-result p,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-note{margin:0!important;font-size:12px;color:var(--uv-muted)!important;overflow-wrap:anywhere}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-value{font-size:clamp(24px,4vw,34px)!important;font-variant-numeric:tabular-nums;color:var(--uv-text)!important;overflow-wrap:anywhere}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-measures{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-measures>div{display:grid;gap:4px;padding:6px 2px;min-width:0;overflow-wrap:anywhere}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-measures span{font-size:11px;color:var(--uv-muted)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-measures strong{font-size:13px;font-variant-numeric:tabular-nums;color:var(--uv-text)!important}
@media(max-width:480px){html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-gold-calc{padding:10px;gap:10px}html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-result{padding:10px}html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-gold-workspace=yes] .mv286-measures{grid-template-columns:repeat(3,minmax(0,1fr))}}
`;
// Gold-only V2 detail and picker refinements.
style.textContent+=`
#exchange[data-gold-workspace=yes] {--mv287-gold:#e4c17b;--mv287-positive:#79c4a5;--mv287-negative:#eea0a5}
body.light #exchange[data-gold-workspace=yes],html.light #exchange[data-gold-workspace=yes],html[data-theme=light] #exchange[data-gold-workspace=yes]{--mv287-gold:#87601f;--mv287-positive:#287a5c;--mv287-negative:#a8414e}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv285-gold-identity,html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] [data-gold-availability=available] .mv2-value,html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] [data-gold-quote-state=available] .mv2-quote-price{color:var(--mv287-gold)!important}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes][data-market-detail=instrument] .mv2-detail-rows{padding:12px 16px!important}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes][data-market-detail=instrument] .mv2-detail-row{font-size:13px;grid-template-columns:minmax(0,1fr) minmax(0,1.5fr);gap:10px;line-height:1.5}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes][data-market-detail=instrument] .mv2-detail-row>span:first-child{color:var(--uv-muted)!important;font-weight:500}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes][data-market-detail=instrument] .mv2-detail-row>span:last-child{color:var(--uv-text)!important;font-variant-numeric:tabular-nums;font-weight:550}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv2-quote-hero{grid-template-columns:minmax(0,1fr) auto!important;padding:8px 0 14px!important;gap:6px}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv2-quote-hero>div:first-child{grid-column:1;grid-row:1;color:var(--uv-muted)!important;font-size:12px}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv2-quote-hero .mv2-quote-price{grid-column:1;grid-row:2;text-align:start;font-size:clamp(19px,3vw,26px);line-height:1.35}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv2-quote-hero>button{grid-column:2;grid-row:1/3}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv287-gold-local{display:grid;gap:6px;padding:8px 0 14px;border-bottom:1px solid var(--uv-line);color:var(--uv-muted)}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv287-gold-local strong{font-size:24px}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv285-purity-table th:nth-child(2){color:var(--mv287-positive)!important}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv285-purity-table th:nth-child(3){color:var(--mv287-negative)!important}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv285-gold-compare .mv2-detail-row:first-of-type span:last-child{color:var(--mv287-gold)!important}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv2-history{padding:14px!important}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv2-history h2{font-size:14px!important}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv2-history .mv2-note{min-height:0!important;padding:16px 4px!important;margin:0!important;font-size:12px;text-align:center}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv286-field select[hidden]{display:none!important}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv287-gc-trigger{display:flex!important;align-items:center;justify-content:space-between;width:100%;min-width:0;min-height:42px!important;text-align:start;padding:8px 10px!important;border:1px solid var(--uv-line)!important;border-radius:9px!important;background:var(--uv-raised)!important;color:var(--uv-text)!important;font:inherit;box-shadow:none!important;overflow-wrap:anywhere}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv287-gc-trigger:focus-visible{outline:2px solid var(--uv-accent)!important;outline-offset:2px}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv287-gc-menu{background:var(--uv-card)!important;border-color:var(--uv-line)!important;color:var(--uv-text)!important}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv287-gc-menu .mv287-gc-label{font-size:12px;color:var(--uv-muted);padding:4px 8px}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv287-gc-menu .mv277-picker-option[aria-pressed=true]{color:var(--mv287-gold)!important;background:var(--uv-raised)!important}
html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes] .mv286-measures strong{color:var(--mv287-gold)!important}
@media(max-width:480px){html body #exchange#exchange#exchange#exchange[data-gold-workspace=yes][data-market-detail=instrument] .mv2-detail-rows{padding:10px!important}}
`;
// Crypto-only foundation reuses accepted Gold frame styles, with separate state.
style.textContent+=`
html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-crypto-workspace=yes]){background:var(--uv-bg,#19212e)!important;background-image:none!important}
html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-crypto-workspace=yes]) main.wrap.wrap.wrap.wrap.wrap.wrap.wrap{background:var(--uv-bg,#19212e)!important;background-image:none!important;box-shadow:none!important}
html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-crypto-workspace=yes]) main.wrap.wrap.wrap.wrap.wrap.wrap.wrap::before,html body.mmh-workspace-active:not(.auth-page-active):has(#exchange#exchange#exchange#exchange#exchange#exchange#exchange#exchange.page.active[data-crypto-workspace=yes]) main.wrap.wrap.wrap.wrap.wrap.wrap.wrap::after,html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes].page.active::before,html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes].page.active::after{content:none!important;background:none!important;box-shadow:none!important}
html:has(body.mmh-workspace-active:not(.auth-page-active) #exchange.page.active[data-crypto-workspace=yes]){background:#19212e!important;background-image:none!important}
html:has(body.light.mmh-workspace-active:not(.auth-page-active) #exchange.page.active[data-crypto-workspace=yes]){background:#f2f5fa!important;background-image:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes].page.active{--mv74-card:var(--uv-card);--mv74-raised:var(--uv-raised);--mv74-line:var(--uv-line);--mv74-text:var(--uv-text);--mv74-muted:var(--uv-muted);--mv74-gold:var(--uv-accent);background:var(--uv-bg,#19212e)!important;background-image:none!important;box-shadow:none!important;filter:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes]>:is(.mv2-nav,.mv2-surface){box-sizing:border-box!important;width:100%!important;max-width:none!important;min-width:0!important;margin-inline:0!important;justify-self:stretch!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes]>.mv2-nav{background:var(--uv-card)!important;border-color:var(--uv-line)!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes]>.mv2-nav button{border:1px solid transparent!important;box-shadow:none!important;background-image:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes]>.mv2-nav button[aria-selected=true]{background:var(--uv-raised)!important;color:var(--uv-accent,var(--uv-text))!important;border-color:var(--uv-line)!important}
#exchange[data-market-v2-mounted] .mv288-crypto-toolbar[hidden]{display:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv288-crypto-toolbar{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;padding:6px 10px;border:1px solid var(--uv-line);border-radius:12px;background:var(--uv-card);box-sizing:border-box;min-width:0}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv288-crypto-toolbar h2{margin:0;font-size:14px!important;font-weight:600!important;color:var(--uv-text);line-height:1.4;overflow-wrap:anywhere;min-width:0}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv288-crypto-toolbar .mv2-back{display:grid!important;place-items:center;min-height:34px!important;height:34px!important;min-width:34px!important;width:34px!important;padding:0!important;border:1px solid var(--uv-line)!important;border-radius:8px!important;background:var(--uv-card)!important;color:var(--uv-accent)!important;box-shadow:none!important;font-size:18px!important;line-height:1!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv2-detail{gap:10px;min-width:0}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv274-category-cards{gap:10px}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv274-category-cards .mv2-card{min-height:100px;padding:12px!important;border-radius:12px!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv274-category-cards .mv2-card h3{font-size:13px!important;font-weight:600!important;line-height:1.4;margin:0 0 8px;overflow-wrap:anywhere}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv274-category-cards .mv2-value{font-size:clamp(14px,2vw,18px)!important;line-height:1.4;font-weight:650!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv274-category-extra{padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;gap:10px}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv274-extra-block{background:var(--uv-card)!important;border:1px solid var(--uv-line)!important;border-radius:12px!important;box-shadow:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv2-detail-rows,html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv2-history{background:var(--uv-card)!important;border-color:var(--uv-line)!important;border-radius:12px!important;box-shadow:none!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv2-detail-row{min-width:0;gap:8px;overflow-wrap:anywhere;border-color:var(--uv-line)!important}
html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv2-detail-row>*{min-width:0;overflow-wrap:anywhere}
@media(max-width:480px){html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv274-category-cards .mv2-card{padding:10px!important}html body #exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv274-extra-block{padding:10px!important}}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv288-crypto-toolbar,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv274-category-cards .mv2-card,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv274-extra-block,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv2-detail-rows,html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv2-history{background:var(--uv-card)!important;background-image:none!important;color:var(--uv-text)!important;border-color:var(--uv-line)!important;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv288-crypto-toolbar h2{color:var(--uv-text)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes] .mv288-crypto-toolbar .mv2-back{background:var(--uv-card)!important;color:var(--uv-accent)!important;border-color:var(--uv-line)!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes]>.mv2-nav button{background:transparent!important;background-image:none!important;color:var(--uv-text)!important;border-color:transparent!important;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange[data-market-v2-mounted][data-crypto-workspace=yes]>.mv2-nav button[aria-selected=true]{background:var(--uv-raised)!important;background-image:none!important;color:var(--uv-accent)!important;border-color:var(--uv-line)!important}
#exchange[data-market-v2-mounted] .mv288-crypto-toolbar[hidden]{display:none!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv288-crypto-toolbar{min-height:48px}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv288-crypto-toolbar h2{color:var(--uv-text)!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-search{box-sizing:border-box;width:100%;min-width:0;min-height:40px;border:1px solid var(--uv-line)!important;border-radius:9px!important;background:var(--uv-card)!important;color:var(--uv-text)!important;box-shadow:none!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv274-category-cards .mv2-card{display:grid;grid-template-columns:30px minmax(0,1fr);gap:6px 8px;align-items:center;text-align:start;min-width:0}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv274-category-cards .mv2-card h3{margin:0!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv274-category-cards .mv2-card :is(.mv2-value,small,.mv288-coin-change){grid-column:1/-1;margin:0!important;min-width:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv288-coin-icon{display:grid;place-items:center;width:30px;height:30px;border:1px solid var(--uv-line);border-radius:50%;background:var(--uv-raised);color:var(--uv-accent);font-size:16px;font-weight:650;box-sizing:border-box}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv288-coin-icon[data-coin=BTC]{color:#c18a36}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv288-coin-icon[data-coin=ETH]{color:var(--uv-accent)}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] [data-crypto-quote=missing] :is(.mv2-value,.mv2-quote-price){color:var(--uv-muted)!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-up{color:#79c4a5!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-down{color:#eea0a5!important}
html body.light #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-up{color:#287a5c!important}
html body.light #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-down{color:#a8414e!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-watch-open{display:grid!important;grid-template-columns:30px minmax(0,1fr);gap:4px 8px;text-align:start}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-watch-open .mv288-coin-icon{grid-row:1/3;align-self:center}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-watch-open :is(strong,small){grid-column:2;margin:0;overflow-wrap:anywhere}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-detail-row>div:nth-child(2){font-variant-numeric:tabular-nums}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes][data-market-detail=instrument] .mv2-detail-rows{padding:12px 16px!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes][data-market-detail=instrument] .mv2-detail-row{font-size:13px;grid-template-columns:minmax(0,1fr) minmax(0,1.5fr);gap:10px;line-height:1.5}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes][data-market-detail=instrument] .mv2-detail-row>span:first-child{color:var(--uv-muted)!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-quote-hero{grid-template-columns:minmax(0,1fr) auto!important;padding:8px 0 14px!important;gap:6px}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-quote-hero>div:first-child{grid-column:1;grid-row:1;color:var(--uv-muted)!important;font-size:12px}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-quote-hero .mv2-quote-price{grid-column:1;grid-row:2;text-align:start;font-size:clamp(19px,3vw,26px);line-height:1.35}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-quote-hero>button{grid-column:2;grid-row:1/3}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-history{padding:14px!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-history h2{font-size:14px!important}
html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv2-history .mv2-note{min-height:0!important;padding:16px 4px!important;margin:0!important;font-size:12px;text-align:center}
@media(max-width:600px){html body #exchange#exchange#exchange#exchange[data-crypto-workspace=yes] .mv274-category-extra{grid-template-columns:minmax(0,1fr)}}
`;
document.head.append(style);head.after(nav,fxConvertHead,converter,savedRates,surface,goldCalc);page.dataset.marketV2Mounted='yes';
for(const event of ['mmhvault:market-updated','mmhvault:exchange-reference-updated','mmhvault:asia-rates-updated','mmhvault:page-visible','mmhvault:config-owner-changed','mmhvault:data-loaded','languagechange'])window.addEventListener(event,paint);
window.addEventListener('mmhvault-language-change',paint);window.addEventListener('mmhvault:config-owner-changed',()=>{closeFx();closeBasePicker()});
window.addEventListener('storage',e=>{if(e.key===null||e.key===watchKey(watchOwner())||e.key===fxBaseKey(watchOwner())||e.key==='mmhvault_settings_display_v2_'+watchOwner())paint()});
new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
select(active);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();