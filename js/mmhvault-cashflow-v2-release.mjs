import {buildAdapter,makeLegacyPorts} from './mmhvault-cashflow-v2-adapter.mjs?v=balance-bridge-r121';
import {summarize} from './mmhvault-cashflow-v2-core.mjs';
import {dateRange} from './mmhvault-cashflow-v2-periods.mjs?v=2.0.37';
/* V2.0.35 — V2 is the sole visible Cash Flow; preserve hidden classic DOM for existing integrations. */
import {mountAppCashflowV2} from './mmhvault-cashflow-v2-app-entry.mjs?v=native-reconciliation-r125';
import {renderTransactionSummaryRatios} from './mmhvault-summary-ratios-v299.mjs';
import {createBudgetBridge,createConfiguredBridge,readInvestmentSource} from './mmhvault-cashflow-v2-readonly-sources.mjs?v=cash-audit-r119';
export function installCashflowRelease(doc,win,bindings,mount=mountAppCashflowV2){
 const page=doc.getElementById('cashflow-analyze'),legacy=page?.querySelector(':scope > .cfa-shell');
 if(!page||!legacy)return null;
 let root=doc.getElementById('mmhCashflowV2ReleaseRoot');
 if(root?.dataset.cfv2Installed==='true')return null;
 if(!root){root=doc.createElement('div');root.id='mmhCashflowV2ReleaseRoot';legacy.before(root)}
 root.dataset.cfv2Installed='true';root.hidden=false;legacy.hidden=true;legacy.inert=true;
 let handle=null,mountedOwner='',mountedEpoch=0,phase='',suspended=false,budgetBridge=null,configuredBridge=null,destroyed=false,generation=0,syncing=false;
 const active=()=>!destroyed&&!suspended&&page.classList.contains('active');
 const owner=()=>String(bindings.owner()||'');const epoch=()=>Number(win.__mmhSessionEpochV1239)||0;
 const ready=()=>!!owner()&&String(bindings.configOwner()||'')===owner();
 const words=()=>{const l=String(doc.documentElement.lang||'en').toLowerCase();return l.startsWith('zh')?['正在准备 Cash Flow…','Cash Flow 暂不可用，请重试。','重试']:l.startsWith('my')?['Cash Flow ပြင်ဆင်နေသည်…','Cash Flow မရနိုင်သေးပါ။ ထပ်မံကြိုးစားပါ။','ထပ်ကြိုးစားရန်']:['Preparing Cash Flow…','Cash Flow is unavailable. Please retry.','Retry']};
 function status(error=false){phase=error?'error':'waiting';const w=words(),p=doc.createElement('p');p.setAttribute('role','status');p.className='cfv2-muted';p.textContent=w[error?1:0];const panel=doc.createElement('div');panel.className='cfv2 cfv2-card';panel.append(p);if(error){const retryGeneration=generation,retryOwner=owner(),retryEpoch=epoch();const b=doc.createElement('button');b.type='button';b.textContent=w[2];b.addEventListener('click',()=>{if(active()&&phase==='error'&&root.contains(b)&&generation===retryGeneration&&owner()===retryOwner&&epoch()===retryEpoch)sync()});panel.append(b)}root.replaceChildren(panel)}
 function dispose(){generation++;budgetBridge?.destroy();budgetBridge=null;configuredBridge?.destroy();configuredBridge=null;try{handle?.destroy()}catch{}handle=null;mountedOwner='';phase='';root.replaceChildren()}
 function sync(){if(destroyed||syncing)return;syncing=true;try{syncNow()}finally{syncing=false}}
 function syncNow(){if(destroyed)return;if(!active()){if(handle||phase)dispose();return}if(handle&&(!ready()||mountedOwner!==owner()||mountedEpoch!==epoch()))dispose();if(!ready()){if(phase!=='waiting')status();return}if(handle){budgetBridge?.ensure();return}
  let next=null;const uid=owner(),sessionEpoch=epoch(),ticket=++generation;const current=()=>generation===ticket&&ready()&&active()&&owner()===uid&&epoch()===sessionEpoch;const refresh=()=>{if(current())handle?.refresh()};try{budgetBridge=typeof bindings.readBudget==='function'?createBudgetBridge({owner:uid,isCurrent:current,readBudget:bindings.readBudget,codes:bindings.currencies,onChange:refresh}):null;configuredBridge=typeof bindings.readConfigured==='function'?createConfiguredBridge({owner:uid,isCurrent:current,readRows:bindings.readConfigured,onChange:refresh}):null;next=mount(root,{...bindings,releaseReadOnly:true,planningBridge:budgetBridge||bindings.planningBridge,configured:()=>configuredBridge?.current()});if(!next||typeof next.destroy!=='function'||!current())throw Error('Mount unavailable');handle=next;mountedOwner=uid;mountedEpoch=epoch();phase='mounted';budgetBridge?.ensure();void configuredBridge?.refresh('goals');void configuredBridge?.refresh('recurring')}catch{try{next?.destroy?.()}catch{}dispose();if(active()){if(!ready())status();else status(true)}}
 }
 const reset=()=>{if(destroyed)return;if(handle&&ready()&&mountedOwner===owner()&&mountedEpoch===epoch()){sync();return}dispose();sync()},hide=()=>{if(destroyed)return;suspended=true;dispose()},show=()=>{if(destroyed)return;suspended=false;sync()};
 const language=()=>{if(!handle&&active())status(phase==='error')};
 const visibility=()=>{if(!destroyed&&!doc.hidden&&active())sync()};
 const budgetChanged=()=>{if(active())void budgetBridge?.refresh()};
 const goalsChanged=()=>{if(active())void configuredBridge?.refresh('goals')};
 const recurringChanged=()=>{if(active())void configuredBridge?.refresh('recurring')};
 const events=['mmhvault:page-visible','mmhvault:data-state','mmhvault:data-loaded','mmhvault:data-change','mmhvault:cache-restored','mmhvault:sync-complete'];
 doc.addEventListener('visibilitychange',visibility);events.forEach(e=>win.addEventListener(e,sync));win.addEventListener('mmhvault:config-owner-changed',reset);win.addEventListener('pagehide',hide);win.addEventListener('pageshow',show);win.addEventListener('mmhvault-language-change',language);win.addEventListener('mmhvault:budget-changed',budgetChanged);win.addEventListener('mmhvault:goals-changed',goalsChanged);win.addEventListener('mmhvault:recurring-changed',recurringChanged);
 const observer=new win.MutationObserver(sync);observer.observe(page,{attributes:true,attributeFilter:['class']});
 sync();return {active:()=>!!handle,destroy(){if(destroyed)return;destroyed=true;suspended=true;observer.disconnect();doc.removeEventListener('visibilitychange',visibility);events.forEach(e=>win.removeEventListener(e,sync));win.removeEventListener('mmhvault:config-owner-changed',reset);win.removeEventListener('pagehide',hide);win.removeEventListener('pageshow',show);win.removeEventListener('mmhvault-language-change',language);win.removeEventListener('mmhvault:budget-changed',budgetChanged);win.removeEventListener('mmhvault:goals-changed',goalsChanged);win.removeEventListener('mmhvault:recurring-changed',recurringChanged);dispose();delete root.dataset.cfv2Installed}}
}
if(typeof document!=='undefined'&&typeof window!=='undefined'){
 window.mmhRenderTransactionSummaryRatiosV299=(totals,locale,valid)=>{
  try{
   const uid=typeof currentSessionUser==='undefined'?'':currentSessionUser?.id,guard=document.getElementById('mmhP947AccountGuard');
   const ready=!!uid&&typeof MMHVAULT_CONFIG_OWNER!=='undefined'&&MMHVAULT_CONFIG_OWNER===uid&&window.mmhWalletDataOwnerV191===uid&&['ready','dirty'].includes(window.mmhvaultDataStateV334?.status)&&Number(window.__mmhLastCloudLoadAtV1235)>0&&Array.isArray(window.transactions)&&window.transactions.every(row=>row?.user_id===uid)&&(!guard||guard.hidden||guard.style.display==='none');
   return renderTransactionSummaryRatios(document.getElementById('transactions'),ready?totals:null,locale,ready&&valid===true);
  }catch{return false}
 };
}
const appCashflowBindings={
 reconciliation:uid=>{
  try{
   const epoch=Number(window.__mmhSessionEpochV1239)||0;
   const current=()=>!!uid&&typeof currentSessionUser!=='undefined'&&currentSessionUser?.id===uid&&
    typeof MMHVAULT_CONFIG_OWNER!=='undefined'&&MMHVAULT_CONFIG_OWNER===uid&&window.mmhWalletDataOwnerV191===uid&&
    (Number(window.__mmhSessionEpochV1239)||0)===epoch&&['ready','dirty'].includes(window.mmhvaultDataStateV334?.status)&&
    Number(window.__mmhLastCloudLoadAtV1235)>0&&(()=>{const g=document.getElementById('mmhP947AccountGuard');return !g||g.hidden||g.style.display==='none'})();
   const owned=rows=>Array.isArray(rows)&&rows.every(r=>r?.user_id===uid);
   if(!current()||!owned(window.transactions)||!owned(window.investments)||window.mmhCustomInvestLoaded!==true||
     !owned(window.mmhCustomInvestRecords)||typeof ACC==='undefined'||!Array.isArray(ACC)||
     typeof mmhvaultCashUSD!=='function'||typeof mmhvaultAmountUSD!=='function'||typeof balance!=='function'||typeof currency!=='function'||
     typeof window.mmhDashboardHeldInvestmentUSD!=='function'||typeof window.mmhDashboardReceivableUSD!=='function')return null;
   const accountNames=new Map(ACC.map(name=>[String(name).trim().toLowerCase(),{name,includedInCash:true}]));
   for(const a of MMHVAULT_CONFIG.accounts||[]){
    const key=String(a.name||'').trim().toLowerCase();
    if(key&&!accountNames.has(key)&&a.active===false)accountNames.set(key,{name:a.name,includedInCash:false});
   }
   const bathName=String((MMHVAULT_CONFIG.accounts||[]).find(a=>a.id==='acc_bath')?.name||'').trim().toLowerCase();
   const accounts=[...accountNames.values()].map(({name,includedInCash})=>({name,includedInCash,aliases:bathName&&String(name).trim().toLowerCase()===bathName?['Bath','Baht']:[],currency:String(currency(name)||'MMK').toUpperCase(),nativeBalance:Number(balance(name)),usdPerUnit:Number(mmhvaultAmountUSD(name,1))}));
   const cashRaw=Number(mmhvaultCashUSD()),investments=Number(window.mmhDashboardHeldInvestmentUSD()),
    receivable=Number(window.mmhDashboardReceivableUSD());
   if(!current()||![cashRaw,investments,receivable].every(Number.isFinite))return null;
   return {owner:uid,verified:true,rows:window.transactions,accounts,cashRaw,cash:Math.max(0,cashRaw),
    investments:Math.max(0,investments),receivable:Math.max(0,receivable)};
  }catch{return null}
 },
 owner:()=>typeof currentSessionUser==='undefined'?'':currentSessionUser?.id||'',
 configOwner:()=>typeof MMHVAULT_CONFIG_OWNER==='undefined'?'':MMHVAULT_CONFIG_OWNER,
 config:()=>typeof MMHVAULT_CONFIG==='undefined'?null:MMHVAULT_CONFIG,
 currencies:()=>typeof MMHVAULT_ACCOUNT_CURRENCY_CODES_V140==='undefined'?[]:MMHVAULT_ACCOUNT_CURRENCY_CODES_V140,
 groupOf:t=>typeof inferTxGroup==='function'?inferTxGroup(t):'',
 isLinkedInvestment:t=>typeof isLinkedInvestmentTx!=='function'||isLinkedInvestmentTx(t),
 readBudget:async(uid,month)=>{if(typeof db==='undefined'||typeof currentSessionUser==='undefined'||currentSessionUser?.id!==uid||typeof MMHVAULT_CONFIG_OWNER==='undefined'||MMHVAULT_CONFIG_OWNER!==uid)throw Error('Session unavailable');const {data,error}=await db.from('budgets').select('*').eq('user_id',uid).eq('budget_month',month+'-01').maybeSingle();if(error||currentSessionUser?.id!==uid||MMHVAULT_CONFIG_OWNER!==uid)throw Error('Budget unavailable');return data??null},
 readConfigured:async(kind,uid)=>{const same=()=>typeof db!=='undefined'&&typeof currentSessionUser!=='undefined'&&currentSessionUser?.id===uid&&typeof MMHVAULT_CONFIG_OWNER!=='undefined'&&MMHVAULT_CONFIG_OWNER===uid;if(!same())throw Error('Session unavailable');const spec=kind==='goals'?['financial_goals','id,user_id,name,currency,target_amount,current_amount,target_date,status','updated_at',false]:kind==='recurring'?['recurring_transactions','id,user_id,name,tx_type,from_account,from_amount,to_account,to_amount,frequency,next_due_date,status','next_due_date',true]:null;if(!spec)throw Error('Unsupported module');const rows=[];for(let start=0;start<10000;start+=500){const {data,error}=await db.from(spec[0]).select(spec[1]).eq('user_id',uid).order(spec[2],{ascending:spec[3]}).order('id',{ascending:true}).range(start,start+499);if(error||!same()||!Array.isArray(data)||!data.every(r=>r?.user_id===uid))throw Error('Configured data unavailable');rows.push(...data);if(data.length<500)return rows}throw Error('Configured data limit')},
 currentCashBalance:uid=>window.mmhAnalyzeCashBalanceV299?.(uid)??null,
 investmentSource:uid=>readInvestmentSource(window,uid,window.livePrices||(typeof livePrices!=='undefined'?livePrices:{}),typeof goldMarketState!=='undefined'?goldMarketState?.pricePerKyattha:window.goldMarketState?.pricePerKyattha)
};
if(typeof document!=='undefined'&&typeof window!=='undefined')try{
 const reader=buildAdapter(makeLegacyPorts(window,{...appCashflowBindings,revision:()=>0}));
 window.mmhCashflowMonthTotalsR116=key=>{
  try{
   if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(key))return null;
   const source=reader.read();if(!source)return null;
   const today=reader.today(),year=Number(key.slice(0,4)),month=Number(key.slice(5,7));
   const end=new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
   const scope=dateRange('custom',today,null,{start:key+'-01',end});
   const result=summarize({rows:source.rows,scope:{...scope,currency:'USD',accounts:[],categories:[],originalCurrencies:[]},accountRate:source.accountRate,displayRate:source.displayRate,groupOf:source.groupOf,isLinkedInvestment:source.isLinkedInvestment});
   return result.complete&&source.isCurrent()?{income:result.totals.income,expense:result.totals.expense,saved:result.totals.net}:null;
  }catch{return null}
 };
 installCashflowRelease(document,window,appCashflowBindings);
 window.dispatchEvent(new Event('mmhvault:cashflow-bridge-ready'));
}catch{}


