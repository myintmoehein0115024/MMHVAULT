/* R78: history section and detail presentation; authoritative history source remains disabled. */
(()=>{'use strict';
function init(){
const settings=document.getElementById('settings'),page=document.getElementById('stPage_sessions'),root=document.getElementById('mmhR52SessionsBody');
if(!settings||!page||!root||root.dataset.ready)return;
root.dataset.ready='1';
const c=typeof db!=='undefined'?db:null;
// R110: disabled review build. Requires reviewed R108 guard + server release approval.
const R110_ENABLED=true;
const revokeEnabled=R110_ENABLED&&window.MMH108?.BUILD.enabled===true&&typeof window.MMH105?.sessionStamp==='function';
const uuidR110=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const stampR110=s=>window.MMH105?.sessionStamp(s)||null;
const sessionIdR110=stamp=>stamp?.split(':')[1]||null;
const strings={
 en:{title:'Active sessions',password:'Password',passwordDesc:'Password, sign-in methods and recovery',desc:'View signed-in sessions',back:'‹ Back',thisDevice:'This device',others:'Other active sessions',current:'Current session',login:'Signed in',last:'Last session refresh',unknown:'Unknown',loading:'Loading login sessions…',empty:'No other active sessions.',error:'Session list is temporarily unavailable. Reopen this page to try again.',unverified:'Sign in and complete any required two-step verification first.',note:'Each row represents a login session, not necessarily a separate physical device.'},
 zh:{title:'登录会话',password:'密码',passwordDesc:'密码、登录方式与账户恢复',desc:'查看已登录会话',back:'‹ 返回',thisDevice:'当前设备',others:'其他活跃会话',current:'当前会话',login:'登录时间',last:'最近会话刷新',unknown:'未知',loading:'正在加载登录会话…',empty:'没有其他活跃会话。',error:'登录会话列表暂不可用，请重新进入此页面。',unverified:'请先登录并完成所需的双重验证。',note:'每项代表一次登录会话，不一定对应独立的实体设备。'},
 my:{title:'ဝင်ရောက်ထားသော စက်များ',password:'စကားဝှက်',passwordDesc:'စကားဝှက်၊ ဝင်ရောက်နည်းနှင့် အကောင့်ပြန်လည်ရယူခြင်း',desc:'ဝင်ရောက်ထားသော စက်များကို ကြည့်ရန်',back:'‹ နောက်သို့',thisDevice:'လက်ရှိစက်',others:'အခြားဝင်ရောက်မှုများ',current:'လက်ရှိဝင်ရောက်မှု',login:'ဝင်ရောက်ချိန်',last:'နောက်ဆုံး session အသစ်ပြုလုပ်ချိန်',unknown:'မသိရှိပါ',loading:'ဝင်ရောက်မှုစာရင်းကို ရယူနေသည်…',empty:'အခြားဝင်ရောက်မှု မရှိပါ။',error:'ဝင်ရောက်မှုစာရင်းကို ယာယီမရနိုင်ပါ။ ဤစာမျက်နှာကို ပြန်ဖွင့်ကြည့်ပါ။',unverified:'အကောင့်ဝင်ပြီး လိုအပ်သော နှစ်ဆင့်အတည်ပြုမှုကို ပြီးစီးပါ။',note:'စာရင်းတစ်ခုစီသည် ဝင်ရောက်မှုတစ်ခုဖြစ်ပြီး သီးခြားစက်တစ်လုံးစီဖြစ်ရန် မလိုပါ။'}
};
Object.assign(strings.en,{details:'Session details',openDetails:'View session details',os:'Operating system',browser:'Browser',ip:'Recorded session IP',region:'Country / region',unavailable:'Not available',networkNote:'The recorded session IP may change during refresh. It is not a live location. Country / region is not available yet.',sessionStatus:'Session status',otherSession:'Other active session',close:'Close',revokeNote:'Signing out an individual remote session is not available yet.'});
Object.assign(strings.zh,{details:'登录会话详情',openDetails:'查看会话详情',os:'操作系统',browser:'浏览器',ip:'会话记录 IP',region:'国家 / 地区',unavailable:'暂不可用',networkNote:'会话记录 IP 可能随刷新更新，并非实时位置。国家及地区暂不可用。',sessionStatus:'会话状态',otherSession:'其他活跃会话',close:'关闭',revokeNote:'暂不支持单独退出远程会话。'});
Object.assign(strings.my,{details:'ဝင်ရောက်မှု အသေးစိတ်',openDetails:'ဝင်ရောက်မှု အသေးစိတ်ကြည့်ရန်',os:'လည်ပတ်မှုစနစ်',browser:'ဘရောက်ဇာ',ip:'မှတ်တမ်းတင်ထားသော session IP',region:'နိုင်ငံ / ဒေသ',unavailable:'မရရှိနိုင်သေးပါ',networkNote:'မှတ်တမ်းတင်ထားသော session IP သည် refresh လုပ်စဉ် ပြောင်းလဲနိုင်ပြီး လက်ရှိတည်နေရာ မဟုတ်ပါ။ နိုင်ငံ / ဒေသကို မရရှိနိုင်သေးပါ။',sessionStatus:'ဝင်ရောက်မှု အခြေအနေ',otherSession:'အခြား လက်ရှိဝင်ရောက်မှု',close:'ပိတ်ရန်',revokeNote:'အခြားစက်တစ်ခုကို သီးခြားထွက်ရန် မရနိုင်သေးပါ။'});
function lang(){let l=document.documentElement.lang||'en';try{l=localStorage.getItem('mmhvault_language_v3363')||l}catch{}return l.startsWith('zh')?'zh':/^(my|mm)/.test(l)?'my':'en'}
const t=k=>strings[lang()][k]||strings.en[k];
Object.assign(strings.en,{history:'Signed-out sessions',historyUnavailable:'Session history is not available yet.',historyEmpty:'No recorded signed-out sessions.',signedOut:'Signed out',endedAt:'Signed-out time'});
Object.assign(strings.zh,{history:'已退出会话',historyUnavailable:'历史会话记录暂不可用。',historyEmpty:'暂无已退出会话记录。',signedOut:'已退出',endedAt:'退出时间'});
Object.assign(strings.my,{history:'ထွက်ထားသော session များ',historyUnavailable:'ယခင် session မှတ်တမ်းကို မရရှိနိုင်သေးပါ။',historyEmpty:'ထွက်ထားသော session မှတ်တမ်း မရှိပါ။',signedOut:'ထွက်ပြီး',endedAt:'ထွက်ခဲ့သည့်အချိန်'});
Object.assign(strings.en,{noIpNote:'Recorded IP and estimated country are not available for this session.',ipOnlyNote:'Recorded session IP may change during refresh. Country estimation is temporarily unavailable.'});
Object.assign(strings.zh,{noIpNote:'此会话的记录 IP 和估算国家暂不可用。',ipOnlyNote:'会话记录 IP 可能随刷新更新，国家估算暂不可用。'});
Object.assign(strings.my,{noIpNote:'ဤ session ၏ မှတ်တမ်း IP နှင့် ခန့်မှန်းနိုင်ငံကို မရရှိနိုင်သေးပါ။',ipOnlyNote:'မှတ်တမ်းတင်ထားသော IP သည် refresh လုပ်စဉ် ပြောင်းလဲနိုင်ပါသည်။ နိုင်ငံခန့်မှန်းချက်ကို ယာယီမရနိုင်ပါ။'});
function networkNoteKey(row){return row.country_code?'countryNote':row.session_ip?'ipOnlyNote':'noIpNote'}
Object.assign(strings.en,{countryChecking:'Estimating country…',countryNote:'Approximate location based on the recorded session IP, not a live location. VPNs and proxies may affect the result.',countrySource:'IP Geolocation by DB-IP'});
Object.assign(strings.zh,{countryChecking:'正在估算国家…',countryNote:'根据会话记录 IP 估算地区，并非实时位置。VPN 或代理可能影响结果。',countrySource:'IP 地区数据由 DB-IP 提供'});
Object.assign(strings.my,{countryChecking:'နိုင်ငံကို ခန့်မှန်းနေသည်…',countryNote:'မှတ်တမ်းတင်ထားသော IP အရ ခန့်မှန်းထားသည့် တည်နေရာဖြစ်ပြီး လက်ရှိတည်နေရာ မဟုတ်ပါ။ VPN သို့မဟုတ် proxy ကြောင့် ရလဒ် ပြောင်းလဲနိုင်ပါသည်။',countrySource:'IP တည်နေရာဒေတာ — DB-IP'});
Object.assign(strings.en,{province:'Estimated province / state',city:'Estimated city',cityChecking:'Estimating city…',cityScope:'City estimates cover 11 Southeast Asian countries. Names may be in English.',cityOutside:'City estimates currently cover 11 Southeast Asian countries only.',cityUnavailable:'City estimate unavailable. Country and recorded IP are still shown.'});
Object.assign(strings.zh,{province:'估算省 / 州',city:'估算城市',cityChecking:'正在估算城市…',cityScope:'城市估算覆盖东南亚 11 国，地名可能为英文。',cityOutside:'目前仅支持东南亚 11 国的城市估算。',cityUnavailable:'城市暂不可估算，国家及会话记录 IP 仍可查看。'});
Object.assign(strings.my,{province:'ခန့်မှန်း ပြည်နယ် / ဒေသ',city:'ခန့်မှန်း မြို့',cityChecking:'မြို့ကို ခန့်မှန်းနေသည်…',cityScope:'အရှေ့တောင်အာရှ ၁၁ နိုင်ငံအတွက် မြို့ကို ခန့်မှန်းနိုင်သည်။ နေရာအမည်များသည် အင်္ဂလိပ်လို ဖြစ်နိုင်သည်။',cityOutside:'လက်ရှိတွင် အရှေ့တောင်အာရှ ၁၁ နိုင်ငံအတွက်သာ မြို့ကို ခန့်မှန်းနိုင်သည်။',cityUnavailable:'မြို့ကို ယာယီ မခန့်မှန်းနိုင်ပါ။ နိုင်ငံနှင့် မှတ်တမ်းတင်ထားသော IP ကို ကြည့်နိုင်သေးသည်။'});
Object.assign(strings.en,{signOutDevice:'Sign out device',confirmDevice:'Sign out this session only? Other sessions will remain signed in.',confirmRevoke:'Confirm sign out',cancelRevoke:'Cancel',revokePending:'Signing out…',revokeSuccess:'Selected session signed out.',revokeFailed:'Unable to verify the result. Reopen the session list to check.',revokeGone:'This session is no longer active.'});
Object.assign(strings.zh,{signOutDevice:'退出设备',confirmDevice:'只退出此登录会话？其他设备仍保持登录。',confirmRevoke:'确认退出',cancelRevoke:'取消',revokePending:'正在退出…',revokeSuccess:'所选会话已退出。',revokeFailed:'无法确认退出结果，请重新进入列表检查。',revokeGone:'该会话已不再活跃。'});
Object.assign(strings.my,{signOutDevice:'စက်မှ ထွက်ရန်',confirmDevice:'ဤဝင်ရောက်မှုတစ်ခုတည်းမှ ထွက်မလား။ အခြားစက်များ ဆက်လက်ဝင်ရောက်နေမည်။',confirmRevoke:'အတည်ပြုထွက်ရန်',cancelRevoke:'မလုပ်တော့ပါ',revokePending:'ထွက်နေသည်…',revokeSuccess:'ရွေးချယ်ထားသော ဝင်ရောက်မှုမှ ထွက်ပြီးပါပြီ။',revokeFailed:'ရလဒ်ကို အတည်မပြုနိုင်ပါ။ စာရင်းကို ပြန်ဖွင့်ပါ။',revokeGone:'ဤဝင်ရောက်မှု မရှိတော့ပါ။'});
const cityPilotCountries=new Set('BN KH ID LA MY MM PH SG TH TL VN'.split(' '));
const countryCodes=new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
const countryLookupReleaseVerified=false; // R77: do not enable before hosted MMDB and owner-scoped API acceptance.
const localCountryCandidate=true; // R90 isolated branch: local public data only; no country API enabled.
function countryCode(row,hasIp){return countryLookupReleaseVerified&&hasIp&&typeof row.session_ip==='string'&&row.session_ip.length>0&&row.country_source==='db-ip-country-lite'&&typeof row.country_code==='string'&&countryCodes.has(row.country_code)?row.country_code:null}
const countryNamesMy=Object.freeze({MM:'မြန်မာ',TH:'ထိုင်း',SG:'စင်ကာပူ',MY:'မလေးရှား',CN:'တရုတ်',JP:'ဂျပန်',KR:'တောင်ကိုရီးယား',KP:'မြောက်ကိုရီးယား',IN:'အိန္ဒိယ',ID:'အင်ဒိုနီးရှား',VN:'ဗီယက်နမ်',PH:'ဖိလစ်ပိုင်',LA:'လာအို',KH:'ကမ္ဘောဒီးယား',BD:'ဘင်္ဂလားဒေ့ရှ်',US:'အမေရိကန် ပြည်ထောင်စု',GB:'ယူနိုက်တက်ကင်းဒမ်း',AU:'ဩစတြေးလျ',CA:'ကနေဒါ',NZ:'နယူးဇီလန်',HK:'ဟောင်ကောင်',TW:'ထိုင်ဝမ်',AE:'အာရပ်စော်ဘွားများ ပြည်ထောင်စု',DE:'ဂျာမနီ',FR:'ပြင်သစ်',IT:'အီတလီ',RU:'ရုရှား'});
function countryLabel(code,locale,unavailable){
 if(!countryCodes.has(code))return unavailable;
 if(locale==='my'&&countryNamesMy[code])return countryNamesMy[code];
 try{const names=new Intl.DisplayNames([locale],{type:'region',fallback:'none'});const name=names.of(code);if(!name)return code;if(locale==='my'&&!/^my(?:-|$)/.test(names.resolvedOptions().locale))return code;return name}catch{return code}
}
function deviceIcon(os){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'24',height:'24',fill:'none',stroke:'currentColor','stroke-width':'1.6','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false',class:'mmh-r37-device-icon'}))svg.setAttribute(k,v);
 const rect=(x,y,w,h,r)=>{const n=document.createElementNS(ns,'rect');for(const [k,v] of Object.entries({x,y,width:w,height:h,rx:r}))n.setAttribute(k,v);svg.append(n)};
 const line=d=>{const n=document.createElementNS(ns,'path');n.setAttribute('d',d);svg.append(n)};
 if(['iPhone','Android'].includes(os)){rect(7,2,10,20,2);line('M10 18h4')}
 else if(os==='iPad'){rect(4,2,16,20,2);line('M11 19h2')}
 else if(['Windows','macOS','Linux'].includes(os)){rect(3,3,18,13,2);line('M12 16v4M8 21h8')}
 else {rect(5,5,14,14,3);line('M10 10a2 2 0 1 1 3 2l-1 1M12 16h.01')}
 return svg;
}


function el(tag,cls){const n=document.createElement(tag);if(cls)n.className=cls;return n}
const status=el('p','mmh-r52-note'),note=el('p','mmh-r52-note');
// R100: use the very same 48px brand mark and 62px rotating ring as the private workspace loader.
const sessionsLoader=el('div','mmh-r100-session-loader'),sessionsLoadRing=el('div','mmh-r100-session-ring'),sessionsLoadLogo=el('img','mmh-r100-session-logo');
sessionsLoadLogo.src='images/mmhvault-v2-auth-mark.webp';sessionsLoadLogo.width=48;sessionsLoadLogo.height=48;sessionsLoadLogo.alt='';
sessionsLoader.hidden=true;sessionsLoader.setAttribute('aria-hidden','true');sessionsLoadRing.append(sessionsLoadLogo);sessionsLoader.append(sessionsLoadRing);
status.setAttribute('role','status');status.setAttribute('aria-live','polite');
const currentGroup=el('section','mmh-r52-group'),currentHeading=el('h3'),currentList=el('div','mmh-r52-list mmh-r52-current');
const otherGroup=el('section','mmh-r52-group'),otherHeading=el('h3'),otherList=el('div','mmh-r52-list');
const historyGroup=el('section','mmh-r52-group'),historyHeading=el('h3'),historyList=el('div','mmh-r52-list');
// No authorized historical source exists yet. Never synthesize rows from active sessions or browser storage.
const historySourceVerified=false;
currentGroup.append(currentHeading,currentList);otherGroup.append(otherHeading,otherList);historyGroup.append(historyHeading,historyList);root.append(status,sessionsLoader,currentGroup,otherGroup,historyGroup,note);
const dialog=el('dialog','mmh-r54-dialog'),detailHead=el('div','mmh-r54-head'),detailTitle=el('h3'),detailClose=el('button','mmh-r54-close'),detailDevice=el('div','mmh-r54-device'),detailFields=el('dl','mmh-r54-fields'),detailNetwork=el('p','mmh-r52-note'),detailRevoke=el('p','mmh-r52-note'),detailSource=el('a','mmh-r52-note mmh-r64-source');
const detailCityNote=el('p','mmh-r52-note mmh-r94-city-note');
const revokeControl=el('div','mmh-r110-controls'),revokeButton=el('button','mmh-r110-danger'),revokeConfirm=el('button','mmh-r110-danger'),revokeCancel=el('button','mmh-r110-cancel'),revokePrompt=el('p','mmh-r52-note');
for(const b of [revokeButton,revokeConfirm,revokeCancel])b.type='button';
revokePrompt.setAttribute('role','status');revokeControl.append(revokeButton,revokePrompt,revokeConfirm,revokeCancel);revokeControl.hidden=true;
detailCityNote.hidden=true;detailCityNote.id='mmhR94CityNote';detailCityNote.setAttribute('role','status');detailCityNote.setAttribute('aria-live','polite');
detailSource.href='https://db-ip.com';detailSource.target='_blank';detailSource.rel='noopener noreferrer';detailSource.referrerPolicy='no-referrer';detailSource.hidden=true;
detailTitle.id='mmhR54DetailTitle';detailNetwork.id='mmhR58NetworkNote';dialog.setAttribute('aria-labelledby',detailTitle.id);dialog.setAttribute('aria-describedby',detailNetwork.id);detailClose.type='button';detailClose.textContent='×';detailHead.append(detailTitle,detailClose);dialog.append(detailHead,detailDevice,detailFields,detailNetwork,detailCityNote,detailSource,detailRevoke,revokeControl);root.append(dialog);
const style=el('style');style.id='mmh-r52-sessions-style';style.textContent=`
html body #settings#settings.page.active #stPage_sessions:not([hidden]){padding-top:max(74px,env(safe-area-inset-top,0px))!important;scroll-margin-top:84px}
#mmhR52SessionsBody{display:grid;gap:20px;min-width:0;width:100%;box-sizing:border-box;color:var(--uv-text,inherit)}
#mmhR52SessionsBody [hidden]{display:none!important}
#mmhR52SessionsBody .mmh-r52-group{min-width:0;display:grid;gap:8px;margin:0;padding:0}
#mmhR52SessionsBody .mmh-r52-group h3{font-size:12px;font-weight:650;text-transform:uppercase;letter-spacing:.055em;color:var(--uv-muted,inherit);margin:0;padding:0 3px;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r52-list{min-width:0;overflow:hidden;border:1px solid var(--uv-line,#344052);border-radius:15px;background:var(--uv-card,transparent)}
#mmhR52SessionsBody .mmh-r52-current{border-color:var(--uv-accent,#9bb7fb)}
#mmhR52SessionsBody .mmh-r52-row{display:grid;grid-template-columns:42px minmax(0,1fr);align-items:start;gap:12px;padding:16px;min-width:0;box-sizing:border-box}
#mmhR52SessionsBody .mmh-r52-row+.mmh-r52-row{border-top:1px solid var(--uv-line,#344052)}
#mmhR52SessionsBody .mmh-r52-icon{width:42px;height:42px;display:grid;place-items:center;border-radius:12px;background:var(--uv-raised,transparent);color:var(--uv-accent,#9bb7fb)}
#mmhR52SessionsBody .mmh-r52-copy{min-width:0;display:grid;gap:5px;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r52-name-line{display:flex;justify-content:space-between;align-items:baseline;gap:5px 12px;flex-wrap:wrap;min-width:0}
#mmhR52SessionsBody .mmh-r52-name-line strong{font-size:16px;font-weight:650;min-width:0;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r52-badge{font-size:12px;color:var(--uv-accent,#9bb7fb);font-weight:650}
#mmhR52SessionsBody .mmh-r52-note{font-size:12px;line-height:1.6;color:var(--uv-muted,inherit);margin:0;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r52-list>.mmh-r52-note{padding:14px}
#mmhR52SessionsBody .mmh-r100-session-loader{display:grid;place-items:center;min-height:clamp(180px,54vh,560px);min-height:clamp(180px,54dvh,560px);padding:12px;box-sizing:border-box;width:100%;min-width:0}
#mmhR52SessionsBody .mmh-r100-session-ring{position:relative;display:grid;place-items:center;width:62px;height:62px;box-sizing:border-box;border-radius:50%}
#mmhR52SessionsBody .mmh-r100-session-logo{display:block;width:48px;height:48px;object-fit:contain;margin:0}
#mmhR52SessionsBody .mmh-r100-session-ring::after{content:"";position:absolute;inset:0;box-sizing:border-box;border:2px solid var(--uv-line,#344052);border-top-color:var(--uv-accent,#a9c0f1);border-right-color:var(--uv-accent,#a9c0f1);border-radius:50%;animation:mmhR5LogoSpin .95s linear infinite;pointer-events:none}
#mmhR52SessionsBody .mmh-r100-session-status-sr{position:absolute;width:1px;height:1px;margin:0;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(prefers-reduced-motion:reduce){#mmhR52SessionsBody .mmh-r100-session-ring::after{animation:none!important}}
@media(max-width:650px){html body #settings#settings.page.active #stPage_sessions:not([hidden]){padding-top:max(76px,env(safe-area-inset-top,0px))!important}#mmhR52SessionsBody{gap:16px}#mmhR52SessionsBody .mmh-r52-row{padding:12px;grid-template-columns:36px minmax(0,1fr);gap:10px}#mmhR52SessionsBody .mmh-r52-icon{width:36px;height:36px}}
#mmhR52SessionsBody button.mmh-r52-row{width:100%;border:0;border-radius:0;background:transparent;color:inherit;text-align:start;font:inherit;cursor:pointer;grid-template-columns:42px minmax(0,1fr) 20px;align-items:center}
#mmhR52SessionsBody button.mmh-r52-row:focus-visible{outline:2px solid var(--uv-accent,#9bb7fb);outline-offset:-3px}
#mmhR52SessionsBody .mmh-r54-arrow{font-size:22px;color:var(--uv-muted,inherit);text-align:center;line-height:1}
#mmhR52SessionsBody .mmh-r54-dialog{position:fixed;inset:0;margin:auto;padding:20px;box-sizing:border-box;width:min(480px,calc(100% - 28px));max-height:min(84vh,calc(100% - 32px));max-height:min(84dvh,calc(100% - 32px));overflow:auto;overscroll-behavior:contain;border-radius:20px;border:1px solid var(--uv-line,#344052);background:var(--uv-card,Canvas);color:var(--uv-text,CanvasText);box-shadow:0 18px 60px #0005}
#mmhR52SessionsBody .mmh-r54-dialog:not([open]){display:none!important}
#mmhR52SessionsBody .mmh-r54-dialog::backdrop{background:rgba(0,0,0,.52)}
#mmhR52SessionsBody .mmh-r54-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px}
#mmhR52SessionsBody .mmh-r54-head h3{font-size:18px;margin:0;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r54-close{display:grid;place-items:center;min-width:36px;min-height:36px;border:1px solid var(--uv-line,#344052);border-radius:10px;background:var(--uv-raised,transparent);color:inherit;font-size:24px;line-height:1;cursor:pointer}
#mmhR52SessionsBody .mmh-r54-device{display:flex;align-items:center;gap:12px;font-size:16px;font-weight:650;overflow-wrap:anywhere;margin-bottom:14px}
#mmhR52SessionsBody .mmh-r54-fields{display:grid;margin:0 0 14px}
#mmhR52SessionsBody .mmh-r54-field{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:10px;padding:11px 0;border-top:1px solid var(--uv-line,#344052);align-items:start;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r54-field dt{color:var(--uv-muted,inherit);font-size:13px}
#mmhR52SessionsBody .mmh-r54-field dd{margin:0;text-align:end;font-size:13px;font-weight:550}
#mmhR52SessionsBody .mmh-r54-dialog>.mmh-r52-note+.mmh-r52-note{margin-top:10px}
#mmhR52SessionsBody .mmh-r110-controls{display:grid;gap:8px;margin-top:16px}#mmhR52SessionsBody .mmh-r110-controls[hidden],#mmhR52SessionsBody .mmh-r110-controls [hidden]{display:none!important}#mmhR52SessionsBody .mmh-r110-controls button{min-height:44px;border-radius:12px;font:inherit;font-weight:650;cursor:pointer;padding:10px;border:1px solid var(--uv-line,#344052);background:var(--uv-card,transparent);color:inherit}#mmhR52SessionsBody .mmh-r110-controls .mmh-r110-danger{border-color:#d64b5e;color:#d64b5e}
#mmhR52SessionsBody .mmh-r54-dialog{max-height:min(84dvh,calc(100dvh - max(16px,env(safe-area-inset-top,0px)) - max(16px,env(safe-area-inset-bottom,0px))));scrollbar-gutter:stable}
#mmhR52SessionsBody .mmh-r54-close{flex:none;min-width:44px;min-height:44px}
#mmhR52SessionsBody .mmh-r54-device{min-width:0}
#mmhR52SessionsBody .mmh-r54-device .mmh-r52-icon{flex:none}
#mmhR52SessionsBody .mmh-r54-close:focus-visible{outline:2px solid var(--uv-accent,#9bb7fb);outline-offset:2px}
#mmhR52SessionsBody .mmh-r54-device strong{min-width:0;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r54-field dt,#mmhR52SessionsBody .mmh-r54-field dd{min-width:0;overflow-wrap:anywhere;line-height:1.55}
#mmhR52SessionsBody .mmh-r64-source{display:block;margin:8px 0 10px;text-decoration:underline;text-underline-offset:2px;color:var(--uv-muted,inherit)}
#mmhR52SessionsBody .mmh-r94-city-note{margin-top:8px}
#mmhR52SessionsBody .mmh-r58-ip dd{direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums;user-select:text;-webkit-user-select:text}
@media(max-width:400px){#mmhR52SessionsBody .mmh-r54-dialog{width:calc(100% - 20px);padding:14px}#mmhR52SessionsBody .mmh-r54-field{grid-template-columns:minmax(0,1fr);gap:4px;padding:9px 0}#mmhR52SessionsBody .mmh-r54-field dd{text-align:start}#mmhR52SessionsBody .mmh-r54-head{margin-bottom:12px}}
@media(max-width:650px){#mmhR52SessionsBody button.mmh-r52-row{grid-template-columns:36px minmax(0,1fr) 16px}#mmhR52SessionsBody .mmh-r54-dialog{padding:16px}}
@media(max-width:400px){#mmhR52SessionsBody .mmh-r54-dialog{padding:14px}}
`;document.head.append(style);
let version=0,rows=[],historyRows=[],historyLoaded=false,owner='',state='',loaded=false,wasVisible=false,loading=false,selected=null;
let detailCountryTicket=0,detailCountryPending=false,detailLocalCountry=null;
let loadedStamp=null,revokeCapable=false,revokeState='idle',revokeTicket=0,revokeMessage='';
let detailCityState='idle',detailCityLocation=null;
function isHistoryRow(row){return historySourceVerified&&historyLoaded&&historyRows.includes(row)}
function isDisplayedRow(row){return rows.includes(row)||isHistoryRow(row)}
function visible(){return settings.classList.contains('active')&&!page.hidden&&!document.hidden}
function fmt(s){if(!s)return '—';const d=new Date(s);if(!Number.isFinite(d.getTime()))return '—';try{return new Intl.DateTimeFormat(lang()==='zh'?'zh-CN':lang()==='my'?'my-MM':'en',{dateStyle:'medium',timeStyle:'short'}).format(d)}catch{return d.toLocaleString()}}
function setText(node,value){if(node&&node.textContent!==value)node.textContent=value}
function navLabel(id,title,desc){
 const entry=settings.querySelector('[aria-controls="stPage_'+id+'"]'),sub=document.getElementById('stPage_'+id);
 setText(entry?.querySelector('.st-nav-name'),t(title));setText(entry?.querySelector('small'),t(desc));
 setText(sub?.querySelector('.st-page-head h2'),t(title));sub?.setAttribute('aria-label',t(title));
}
function safeName(value){return value&&value!=='Unknown'?value:t('unknown')}
function sessionName(row){return safeName(row.device_os)+' · '+safeName(row.browser)}
function resetCity(){detailCityState='idle';detailCityLocation=null;detailCityNote.hidden=true;detailCityNote.textContent=''}
function scrubDetails(){revokeTicket++;revokeState='idle';revokeMessage='';revokeControl.hidden=true;detailCountryTicket++;detailCountryPending=false;detailLocalCountry=null;resetCity();selected=null;detailDevice.replaceChildren();detailFields.replaceChildren();detailNetwork.textContent='';detailSource.textContent='';detailSource.hidden=true;detailRevoke.textContent='';detailRevoke.hidden=true}
function detailIsCurrent(row,ticket,expectedVersion,expectedOwner){
 return ticket===detailCountryTicket&&expectedVersion===version&&!!expectedOwner&&expectedOwner===owner&&selected===row&&loaded&&visible()&&dialog.open&&rows.includes(row);
}
function cityEligible(row){return !!owner&&rows.includes(row)&&!detailCountryPending&&cityPilotCountries.has(detailLocalCountry)&&typeof row.session_ip==='string'&&!!row.session_ip}
function closeDetails(){if(dialog.open)dialog.close();scrubDetails()}
function renderDetails(){
 if(!selected||!loaded||!visible()||!isDisplayedRow(selected)){closeDetails();return}
 const row=selected,historical=isHistoryRow(row),regionCode=row.country_code||detailLocalCountry;
 setText(detailTitle,t('details'));detailClose.setAttribute('aria-label',t('close'));detailClose.title=t('close');
 const glyph=el('span','mmh-r52-icon'),name=el('strong');glyph.append(deviceIcon(row.device_os));name.textContent=sessionName(row);detailDevice.replaceChildren(glyph,name);detailFields.replaceChildren();
 const eligible=!historical&&cityEligible(row);
 const location=eligible&&detailCityLocation?.country===detailLocalCountry?detailCityLocation:null;
 const cityValue=detailCountryPending?'—':eligible&&detailCityState==='pending'?t('cityChecking'):t('unavailable');
 const fields=[['sessionStatus',t(historical?'signedOut':row.current_device?'current':'otherSession')],['os',safeName(row.device_os)],['browser',safeName(row.browser)],['ip',row.session_ip||t('unavailable')],['region',detailCountryPending?t('countryChecking'):countryLabel(regionCode,lang(),t('unavailable'))]];
 if(!historical)fields.push(['province',location?.region||cityValue],['city',location?.city||cityValue]);
 fields.push(['login',fmt(row.signed_in_at)],['last',fmt(row.last_refresh_at)]);
 if(historical)fields.push(['endedAt',fmt(row.signed_out_at)]);
 for(const [key,value] of fields){const field=el('div','mmh-r54-field'+(key==='ip'?' mmh-r58-ip':'')),label=el('dt'),data=el('dd');label.textContent=t(key);data.textContent=value;field.append(label,data);detailFields.append(field)}
 detailCityNote.hidden=historical||!regionCode||detailCountryPending;
 setText(detailCityNote,detailCityNote.hidden?'':t(!eligible?'cityOutside':detailCityState==='unavailable'?'cityUnavailable':detailCityState==='pending'?'cityChecking':'cityScope'));
 setText(detailNetwork,t(detailCountryPending?'countryNote':networkNoteKey({...row,country_code:regionCode})));detailSource.hidden=!regionCode;setText(detailSource,regionCode?t('countrySource'):'');setText(detailRevoke,t('revokeNote'));detailRevoke.hidden=historical||row.current_device;
 const allowed=revokeEnabled&&revokeCapable&&!historical&&!row.current_device&&uuidR110.test(row.session_ref||'')&&!!loadedStamp&&row.session_ref!==sessionIdR110(loadedStamp);
 revokeControl.hidden=!allowed;detailRevoke.hidden=allowed||historical||row.current_device;
 revokeButton.textContent=t('signOutDevice');revokeConfirm.textContent=t('confirmRevoke');revokeCancel.textContent=t('cancelRevoke');
 revokeButton.hidden=revokeState!=='idle';revokeConfirm.hidden=revokeState!=='confirm';revokeCancel.hidden=revokeState!=='confirm';
 revokePrompt.textContent=revokeState==='confirm'?t('confirmDevice'):revokeState==='busy'?t('revokePending'):revokeMessage?t(revokeMessage):'';
 revokePrompt.hidden=!revokePrompt.textContent;
}
async function resolveLocalDetailCountry(row,ticket,expectedVersion,expectedOwner){
 let code=null;
 try{const mod=await import('./mmhvault-session-country-r90.mjs?v=10.790.7');if(detailIsCurrent(row,ticket,expectedVersion,expectedOwner))code=await mod.lookupCountry(row.session_ip)}catch{}
 // A late completion from another dialog/session must never render.
 if(!detailIsCurrent(row,ticket,expectedVersion,expectedOwner))return;
 detailCountryPending=false;detailLocalCountry=countryCodes.has(code)?code:null;
 // R97: only a verified, currently open eligible detail starts city estimation.
 // No city lookup on initial app/session-list load or for unsupported/missing addresses.
 if(cityEligible(row)){void resolveLocalDetailCity();return}
 renderDetails();
}
async function resolveLocalDetailCity(){
 const row=selected,ticket=detailCountryTicket,expectedVersion=version,expectedOwner=owner,expectedCountry=detailLocalCountry;
 if(!row||!detailIsCurrent(row,ticket,expectedVersion,expectedOwner)||!cityEligible(row)||detailCityState!=='idle'||detailCityLocation)return;
 detailCityState='pending';renderDetails();
 let result=null;
 try{
  const mod=await import('./mmhvault-session-city-r94.mjs?v=10.790.7');
  if(!detailIsCurrent(row,ticket,expectedVersion,expectedOwner)||!cityEligible(row)||detailLocalCountry!==expectedCountry)return;
  result=await mod.lookupCity(row.session_ip,expectedCountry);
 }catch{}
 if(!detailIsCurrent(row,ticket,expectedVersion,expectedOwner)||!cityEligible(row)||detailLocalCountry!==expectedCountry)return;
 detailCityLocation=result?.country===expectedCountry&&typeof result.region==='string'&&typeof result.city==='string'&&!!result.city?result:null;
 detailCityState=detailCityLocation?'ready':'unavailable';renderDetails();
}
function openDetails(row){if(!loaded||!visible()||!isDisplayedRow(row)||typeof dialog.showModal!=='function')return;
 const ticket=++detailCountryTicket;detailLocalCountry=null;resetCity();
 detailCountryPending=localCountryCandidate&&!!owner&&rows.includes(row)&&!row.country_code&&typeof row.session_ip==='string'&&!!row.session_ip;
 selected=row;renderDetails();try{dialog.showModal();detailClose.focus();if(detailCountryPending)void resolveLocalDetailCountry(row,ticket,version,owner)}catch{closeDetails()}}
revokeButton.addEventListener('click',()=>{if(!revokeControl.hidden&&selected&&!selected.current_device&&revokeState==='idle'){revokeState='confirm';revokeMessage='';renderDetails();revokeCancel.focus()}});
revokeCancel.addEventListener('click',()=>{if(revokeState==='confirm'){revokeState='idle';renderDetails();revokeButton.focus()}});
revokeConfirm.addEventListener('click',async()=>{
 if(revokeControl.hidden||revokeState!=='confirm'||!selected||selected.current_device||!revokeCapable||!loadedStamp)return;
 const row=selected,ticket=++revokeTicket,v=version,stamp=loadedStamp,actor=sessionIdR110(stamp),target=row.session_ref;
 const current=()=>ticket===revokeTicket&&v===version&&selected===row&&dialog.open&&visible()&&loadedStamp===stamp;
 if(!uuidR110.test(actor||'')||!uuidR110.test(target||'')||actor===target)return;
 revokeState='busy';renderDetails();
 try{
  const before=await c.auth.getSession();if(!current())return;
  if(before.error||stampR110(before.data?.session)!==stamp){clear('unverified');return}
  const result=await c.rpc('mmh_r110_revoke_login_device',{p_actor_session:actor,p_target_session:target});
  const after=await c.auth.getSession();if(!current())return;
  if(after.error||stampR110(after.data?.session)!==stamp){clear('unverified');return}
  if(result.error||!['revoked','not_found'].includes(result.data)){revokeState='idle';revokeMessage='revokeFailed';renderDetails();return}
  closeDetails();await load();
  if(loaded&&loadedStamp===stamp){state=result.data==='revoked'?'revokeSuccess':'revokeGone';render()}
 }catch(_){if(current()){revokeState='idle';revokeMessage='revokeFailed';renderDetails()}}
});
detailClose.addEventListener('click',closeDetails);
dialog.addEventListener('cancel',event=>{event.preventDefault();closeDetails()});
dialog.addEventListener('close',()=>{if(!dialog.open)scrubDetails()});
function render(){
 const isLoading=visible()&&state==='loading';
 sessionsLoader.hidden=!isLoading;
 status.classList.toggle('mmh-r100-session-status-sr',isLoading);
 // Keep translated status available to assistive technology; only the logo is visible while loading.
 note.hidden=!loaded;
 navLabel('sessions','title','desc');navLabel('security','password','passwordDesc');setText(page.querySelector('.st-back'),t('back'));
 setText(currentHeading,t('thisDevice'));setText(otherHeading,t('others'));setText(historyHeading,t('history'));setText(note,t('note'));setText(status,state?t(state):'');status.hidden=!state;
 currentList.replaceChildren();otherList.replaceChildren();historyList.replaceChildren();currentGroup.hidden=!loaded;otherGroup.hidden=!loaded;historyGroup.hidden=!historySourceVerified||!loaded||!visible();
 if(!visible()||!loaded){closeDetails();return}
 for(const row of [...rows,...(historySourceVerified&&historyLoaded?historyRows:[])]){
  const historical=isHistoryRow(row);
  const item=el('button','mmh-r52-row'),glyph=el('span','mmh-r52-icon'),copy=el('span','mmh-r52-copy'),nameLine=el('span','mmh-r52-name-line'),name=el('strong'),login=el('span','mmh-r52-note'),last=el('span','mmh-r52-note'),arrow=el('span','mmh-r54-arrow');
  item.type='button';item.setAttribute('aria-haspopup','dialog');item.setAttribute('aria-label',t('openDetails')+': '+sessionName(row)+' · '+fmt(row.signed_in_at));arrow.textContent='›';arrow.setAttribute('aria-hidden','true');item.addEventListener('click',()=>openDetails(row));
  glyph.append(deviceIcon(row.device_os));name.textContent=sessionName(row);nameLine.append(name);
  if(historical||row.current_device){const current=el('span','mmh-r52-badge');current.textContent=t(historical?'signedOut':'current');nameLine.append(current)}
  login.textContent=t('login')+': '+fmt(row.signed_in_at);last.textContent=t(historical?'endedAt':'last')+': '+fmt(historical?row.signed_out_at:row.last_refresh_at);
  copy.append(nameLine,login,last);
  if(row.country_code){const region=el('span','mmh-r52-note');region.textContent=t('region')+': '+countryLabel(row.country_code,lang(),t('unavailable'));copy.append(region)}item.append(glyph,copy,arrow);(historical?historyList:row.current_device?currentList:otherList).append(item);
 }
 if(!otherList.childElementCount){const empty=el('p','mmh-r52-note');empty.textContent=t('empty');otherList.append(empty)}
 if(!historyList.childElementCount){const empty=el('p','mmh-r52-note');empty.textContent=t(historySourceVerified&&historyLoaded?'historyEmpty':'historyUnavailable');historyList.append(empty)}
 if(dialog.open)renderDetails();
}
function clear(next=''){closeDetails();version++;loadedStamp=null;revokeCapable=false;owner='';rows=[];historyRows=[];historyLoaded=false;state=next;loaded=false;loading=false;render()}
async function load(){if(!visible()||loading)return;const seq=++version;loadedStamp=null;revokeCapable=false;rows=[];historyRows=[];historyLoaded=false;state='loading';loaded=false;loading=true;render();
 try{const user=await c.auth.getUser();if(seq!==version)return;if(user.error||!user.data?.user?.id||user.data.user.is_anonymous){state='unverified';return}
 const expected=user.data.user.id;owner=expected;
 let beforeStamp=null,hasTarget=false;
 if(revokeEnabled){const a=await c.auth.getSession();if(seq!==version||!visible())return;beforeStamp=stampR110(a.data?.session);if(a.error||!beforeStamp||!beforeStamp.startsWith(expected+':')){clear('unverified');return}}
 let result=await c.rpc(revokeEnabled?'mmh_r110_list_login_devices':'mmh_r55_list_login_devices');if(seq!==version||!visible())return;
 if(revokeEnabled&&!result.error)hasTarget=true;
 if(revokeEnabled&&result.error&&['PGRST202','42883'].includes(result.error.code)){result=await c.rpc('mmh_r55_list_login_devices');if(seq!==version||!visible())return}
 let hasIp=true;
 if(result.error&&['PGRST202','42883'].includes(result.error.code)){
  const beforeFallback=await c.auth.getUser();if(seq!==version||!visible())return;
  if(beforeFallback.error||beforeFallback.data?.user?.id!==expected){clear('unverified');return}
  hasIp=false;result=await c.rpc('mmh_r36_list_login_devices');if(seq!==version||!visible())return;
 }
 const after=await c.auth.getUser();if(seq!==version||!visible())return;if(after.error||after.data?.user?.id!==expected){clear('unverified');return}
 if(result.error){state=result.error.code==='42501'?'unverified':'error';return}
 if(!Array.isArray(result.data)||!result.data.every(r=>r&&typeof r.device_os==='string'&&typeof r.browser==='string'&&typeof r.current_device==='boolean'&&(!hasIp||r.session_ip===null||(typeof r.session_ip==='string'&&r.session_ip.length<=45&&/^[0-9a-fA-F:.]+$/.test(r.session_ip))))||result.data.filter(r=>r.current_device===true).length!==1){state='error';return}
 if(revokeEnabled){const a=await c.auth.getSession();if(seq!==version||!visible())return;if(a.error||stampR110(a.data?.session)!==beforeStamp){clear('unverified');return}
 if(hasTarget&&(!result.data.every(r=>uuidR110.test(r.session_ref||'')&&r.current_device===(r.session_ref===sessionIdR110(beforeStamp)))||new Set(result.data.map(r=>r.session_ref)).size!==result.data.length)){state='error';return}
 loadedStamp=beforeStamp;revokeCapable=hasTarget}
 rows=result.data.map(r=>({session_ref:hasTarget?r.session_ref:null,device_os:r.device_os,browser:r.browser,current_device:r.current_device,signed_in_at:r.signed_in_at,last_refresh_at:r.last_refresh_at,session_ip:hasIp?r.session_ip:null,country_code:countryCode(r,hasIp)}));state='';loaded=true;
 }catch{if(seq===version)state='error'}finally{if(seq===version){loading=false;render()}}
}

function syncVisibility(){const next=visible();if(next===wasVisible)return;wasVisible=next;if(next){if(c)void load();else clear('error')}else clear()}
settings.querySelector('.mmh-session-actions-v1')?.addEventListener('click',event=>{if(event.target instanceof Element&&event.target.closest('button'))clear()},true);
window.addEventListener('mmhvault-language-change',render);window.addEventListener('languagechange',render);
const obs=new MutationObserver(syncVisibility);obs.observe(settings,{attributes:true,attributeFilter:['class']});obs.observe(page,{attributes:true,attributeFilter:['hidden']});
c?.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||(owner&&session?.user?.id!==owner)||(revokeEnabled&&loadedStamp&&stampR110(session)!==loadedStamp)){clear('unverified');return}if(event==='SIGNED_IN'&&visible()&&!loaded&&!loading)setTimeout(()=>{if(visible()&&!loaded)void load()},0)});
window.addEventListener('pagehide',()=>{wasVisible=false;clear()});window.addEventListener('pageshow',syncVisibility);
document.addEventListener('visibilitychange',syncVisibility);
render();syncVisibility();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
