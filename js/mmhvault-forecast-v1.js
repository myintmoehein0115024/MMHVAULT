/* MMHVAULT · Future Asset Forecast v1.7 · Compact extras and mobile month layout
 * Owner-scoped what-if estimates. Forecast is independent of saved Budget data; never writes ledger, investments or official FX; sync uses an independent forecast table.
 */
(()=>{'use strict';
 if(window.__MMH_FORECAST_V1)return;window.__MMH_FORECAST_V1=true;
 const PAGE='forecast',ROOT='mmhForecastRootV1',STORAGE='mmhvault_forecast_plan_v1_';
 const CURRENCIES=['USD','MMK','THB','CNY','JPY','KRW','SGD','MYR','IDR','PHP','VND','KHR','LAK','BND','HKD','MOP','TWD','MNT','KPW','INR','BDT','PKR','LKR','NPR','BTN','MVR','AFN','KZT','KGS','TJS','TMT','UZS','AMD','AZN','GEL','AED','BHD','IQD','IRR','ILS','JOD','KWD','LBP','OMR','QAR','SAR','SYP','YER','TRY','RUB','EUR'];
 const CORE_RATES=['THB','CNY','MMK'],SCENARIO_CURRENCIES=CURRENCIES.filter(c=>c!=='USD');
 const CURRENCY_MARKS=Object.fromEntries(CURRENCIES.map(c=>[c,({USD:'$',CNY:'¥',THB:'฿',MMK:'K'})[c]||c]));
 let selectedMonth='',extraRate='JPY',modal='',modalReturn=[],modalOrigin='',monthScroll=0;
 let planGroup='income',planPath=null,planDraft=null,summaryGroup='income';
 const currencyName=c=>{try{const lang=localStorage.getItem('mmhvault_language_v3363');return new Intl.DisplayNames([lang==='zh'?'zh-CN':lang==='my'?'my':'en'],{type:'currency'}).of(c)||c}catch(_){return c}};
 const FIELDS=[
  {key:'salary',en:'Salary income',zh:'工资收入',def:2500,ccy:'USD',type:'income',base:true},
  {key:'allowance',en:'Living allowance income',zh:'生活费收入',def:15000,ccy:'THB',type:'income',base:true},
  {key:'personal',en:'Personal expenses',zh:'个人消费',def:22500,ccy:'THB',type:'personal',base:true},
  {key:'family',en:'Family + Special Transfer',zh:'家庭支援 + Special Transfer',def:450,ccy:'USD',type:'family',base:true},
  {key:'bonus',en:'Extra bonus',zh:'额外奖金',def:0,ccy:'USD',type:'income'},
  {key:'otherU',en:'Other income A',zh:'其他收入 A',def:0,ccy:'USD',type:'income'},
  {key:'otherTHB',en:'Other income B',zh:'其他收入 B',def:0,ccy:'THB',type:'income'},
  {key:'extraTHB',en:'Extra spending A',zh:'额外支出 A',def:0,ccy:'THB',type:'extra'},
  {key:'extraU',en:'Extra spending B',zh:'额外支出 B',def:0,ccy:'USD',type:'extra'}
 ];
 const FIELD=Object.fromEntries(FIELDS.map(x=>[x.key,x]));
 let activeOwner='',state=null,lastFirst='',midnightTimer=0,lastDailyCalendar='',dirty=false,customSequence=0;
 const el=id=>document.getElementById(id);
 const language=()=>{try{return localStorage.getItem('mmhvault_language_v3363')||'en'}catch(_){return 'en'}};
 const isZh=()=>language()==='zh';
 const myLabels=Object.freeze({
  "Account verification is required before forecast sync. Complete sign-in or MFA and try again.":"ခန့်မှန်းချက် စင့်ခ်မလုပ်မီ အကောင့်ကို အတည်ပြုရန် လိုအပ်သည်။ အကောင့်ဝင်ခြင်း သို့မဟုတ် MFA ပြီးစီးပြီး ထပ်စမ်းပါ။",
  "Account no longer exists. This device’s forecast cache was cleared.":"အကောင့် မရှိတော့ပါ။ ဤစက်ရှိ ခန့်မှန်းချက် ယာယီဒေတာကို ရှင်းလင်းထားပါသည်။",
  "Retry sync":"စင့်ခ် ပြန်စမ်းပါ",
  "Sync timed out. Your device plan is kept. Retry sync.":"စင့်ခ် အချိန်ကုန်သွားပါသည်။ စက်တွင်းအစီအစဉ်ကို ထိန်းထားပါသည်။ ပြန်စမ်းပါ။",
  "Checking account sync…":"အကောင့် စင့်ခ် စစ်ဆေးနေသည်…",
  "Saving to account…":"အကောင့်သို့ သိမ်းနေသည်…",
  "Saved to your account. Other devices sync when opened or refreshed.":"သင့်အကောင့်တွင် သိမ်းပြီးပါပြီ။ အခြားစက်များတွင် ဖွင့်လျှင် သို့မဟုတ် ပြန်ဖွင့်လျှင် စင့်ခ်လုပ်ပါမည်။",
  "Synced with account":"အကောင့်နှင့် စင့်ခ် ပြီးပါပြီ",
  "Cloud sync unavailable. Changes are not confirmed saved online.":"အွန်လိုင်းစင့်ခ် မရနိုင်ပါ။ ပြောင်းလဲမှုများကို အွန်လိုင်းတွင် သိမ်းပြီးကြောင်း မအတည်ပြုနိုင်သေးပါ။",
  "Local plan found. Save settings to sync it to your account.":"စက်တွင်းအစီအစဉ် တွေ့ရှိပါသည်။ အကောင့်နှင့် စင့်ခ်လုပ်ရန် ဆက်တင်များကို သိမ်းပါ။",
  "Unsaved changes · Save settings to sync all devices":"မသိမ်းရသေးသော ပြောင်းလဲမှုများ · စက်အားလုံးနှင့် စင့်ခ်လုပ်ရန် သိမ်းပါ",
  "Another device has a different plan. Save to review replacement, or discard to load the account plan.":"အခြားစက်တွင် မတူသော အစီအစဉ် ရှိပါသည်။ အစားထိုးရန် သိမ်းပါ၊ သို့မဟုတ် အကောင့်အစီအစဉ်ကို ပြန်ယူပါ။",
  "Replace the current account forecast with this device’s plan?":"ဤစက်၏ အစီအစဉ်ဖြင့် အကောင့်၏ ခန့်မှန်းချက်ကို အစားထိုးမလား။",
  "Discard unsaved changes and load the account forecast?":"မသိမ်းရသေးသော ပြောင်းလဲမှုများကို ပယ်ဖျက်ပြီး အကောင့်အစီအစဉ်ကို ပြန်ယူမလား။",
  "Reset the forecast for this account on all devices? Real transactions remain unchanged.":"ဤအကောင့်၏ စက်အားလုံးရှိ ခန့်မှန်းချက်ကို မူလအတိုင်း ပြန်ထားမလား။ အမှန်တကယ်ငွေစာရင်းများ မပြောင်းလဲပါ။",
  "Plan only. Confirmed saves sync to your account; no transactions, budgets or asset balances are changed.":"အစီအစဉ်အတွက်သာ ဖြစ်ပါသည်။ အတည်ပြုသိမ်းဆည်းမှုများသည် အကောင့်နှင့် စင့်ခ်ဖြစ်ပြီး ငွေစာရင်း၊ ဘတ်ဂျက်နှင့် လက်ကျန်ငွေ မပြောင်းလဲပါ။",
  "Current Month Total Assets":"ယခုလ ပိုင်ဆိုင်မှု စုစုပေါင်း",
  "Projected Monthly Income":"ခန့်မှန်း လစဉ်ဝင်ငွေ",
  "Projected Monthly Expenses":"ခန့်မှန်း လစဉ်အသုံးစရိတ်",
  "Projected Monthly Net":"ခန့်မှန်း လစဉ်အသားတင်ငွေ",
  "Projected Ending Assets":"ခန့်မှန်း ကာလကုန်ပိုင်ဆိုင်မှု စုစုပေါင်း",
  "Actual Dashboard assets, including receivables":"လက်ရှိ Dashboard ပိုင်ဆိုင်မှု၊ ရရန်ငွေ အပါအဝင်",
  "Current assets plus projected cumulative net":"လက်ရှိပိုင်ဆိုင်မှုနှင့် ခန့်မှန်း စုစုပေါင်းအသားတင်ငွေ",
  "Projected regular monthly income & expenses":"ခန့်မှန်း ပုံမှန်လစဉ် ဝင်ငွေနှင့် အသုံးစရိတ်",
  "Projected regular income":"ခန့်မှန်း ပုံမှန်ဝင်ငွေ",
  "Projected regular expenses":"ခန့်မှန်း ပုံမှန်အသုံးစရိတ်",
  "Projected savings rate":"ခန့်မှန်း စုဆောင်းငွေနှုန်း",
  "Projected income and expense summary":"ခန့်မှန်း ဝင်ငွေနှင့် အသုံးစရိတ် အနှစ်ချုပ်",
  "Projected total income":"ခန့်မှန်း စုစုပေါင်းဝင်ငွေ",
  "Projected total expenses":"ခန့်မှန်း စုစုပေါင်းအသုံးစရိတ်",
  "Projected monthly change":"ခန့်မှန်း လစဉ်အသားတင်ပြောင်းလဲမှု",
  "Projected net change":"ခန့်မှန်း အသားတင်ပြောင်းလဲမှု",
  "Projected month-end assets":"ခန့်မှန်း လကုန် စုစုပေါင်းပိုင်ဆိုင်မှု",
  "Projected cumulative net":"ခန့်မှန်း စုစုပေါင်းအသားတင်ငွေ",
  "Projected cumulative income":"ခန့်မှန်း စုစုပေါင်းဝင်ငွေ",
  "Projected cumulative expenses":"ခန့်မှန်း စုစုပေါင်းအသုံးစရိတ်",
  "Projected month":"ရွေးထားသောလ ခန့်မှန်းချက်",
  "Projected cumulative":"ခန့်မှန်း စုစုပေါင်း",
  "Projected savings rate: ":"ခန့်မှန်း စုဆောင်းငွေနှုန်း - ",
  "Projected extra spending: ":"ခန့်မှန်း အပိုအသုံးစရိတ် - ",
  "Projected total spending: ":"ခန့်မှန်း စုစုပေါင်းအသုံးစရိတ် - ",
  "Current total assets":"လက်ရှိပိုင်ဆိုင်မှု စုစုပေါင်း","Forecast end assets":"ခန့်မှန်းကာလကုန် ပိုင်ဆိုင်မှု","Dashboard value, including receivables":"Dashboard တန်ဖိုး၊ ရရန်ငွေ အပါအဝင်","Assets unavailable":"ပိုင်ဆိုင်မှု မရနိုင်သေးပါ","Income and spending summary":"ဝင်ငွေ အသုံးစရိတ် အနှစ်ချုပ်","Move up":"အပေါ်ရွှေ့ရန်","Move down":"အောက်ရွှေ့ရန်","Previous month":"ယခင်လ","Next month":"နောက်လ","Year":"နှစ်","Month of year":"လ","Current assets plus cumulative net":"လက်ရှိပိုင်ဆိုင်မှုနှင့် စုစုပေါင်းအသားတင်ငွေ",
 "Choose item":"အမျိုးအစား ရွေးပါ","Details":"အသေးစိတ်","Confirm":"အတည်ပြုပါ","Next":"ရှေ့သို့","Review item":"ပြန်လည်စစ်ဆေးပါ","Enter monthly amount":"လစဉ် ငွေပမာဏ ထည့်ပါ","Enter item name":"အမည် ထည့်ပါ","Add to plan":"အစီအစဉ်သို့ ထည့်ပါ","Choose the full classification path.":"အမျိုးအစား လမ်းကြောင်း အပြည့်အစုံ ရွေးပါ။","This item is added only to Future Assets.":"ဤအချက်ကို အနာဂတ်ပိုင်ဆိုင်မှုတွင်သာ ထည့်ပါမည်။","Check the selected item and amount.":"ရွေးထားသော အချက်နှင့် ငွေပမာဏကို စစ်ဆေးပါ။",
  "Future Assets": "အနာဂတ်ပိုင်ဆိုင်မှု",
  "Independent income and spending plan": "သီးခြား ဝင်ငွေ အသုံးစရိတ် အစီအစဉ်",
  "Monthly income": "လစဉ်ဝင်ငွေ",
  "Monthly spending": "လစဉ်အသုံးစရိတ်",
  "Monthly net": "လစဉ်အသားတင်ငွေ",
  "Cumulative net": "စုစုပေါင်းအသားတင်ငွေ",
  "Cumulative income": "စုစုပေါင်းဝင်ငွေ",
  "Cumulative spending": "စုစုပေါင်းအသုံးစရိတ်",
  "Total spending": "စုစုပေါင်းအသုံးစရိတ်",
  "Selected month": "ရွေးထားသောလ",
  "Cumulative": "စုစုပေါင်း",
  "Choose a classification": "အမျိုးအစား ရွေးပါ",
  "Add from categories": "အမျိုးအစားမှ ထည့်ရန်",
  "Choose transaction": "ငွေစာရင်းအုပ်စု ရွေးပါ",
  "Choose category": "အမျိုးအစား ရွေးပါ",
  "Choose subcategory": "အမျိုးအစားခွဲ ရွေးပါ",
  "Selected classification": "ရွေးထားသော အမျိုးအစား",
  "Close category picker": "အမျိုးအစား ရွေးချယ်မှု ပိတ်ရန်",
  "Plan categories": "အစီအစဉ် အမျိုးအစားများ",
  "Search classifications": "အမျိုးအစား ရှာရန်",
  "No matching classifications": "ကိုက်ညီသော အမျိုးအစား မရှိပါ",
  "Monthly amount": "လစဉ် ငွေပမာဏ",
  "Choose from Transactions": "ငွေစာရင်းမှ ရွေးရန်",
  "Classification no longer available": "အမျိုးအစား မရနိုင်တော့ပါ",
  "Classifications loading or unavailable.": "အမျိုးအစားများ ရယူနေသည် သို့မဟုတ် မရနိုင်ပါ။",
  "No unused active classifications": "ထည့်ရန် အမျိုးအစား မရှိပါ",
  "Add manual item": "ကိုယ်တိုင် အမျိုးအစား ထည့်ရန်",
  "Plan unavailable.": "အစီအစဉ် မရနိုင်ပါ။",
  "Sign in to edit your plan.": "အစီအစဉ် ပြင်ရန် ဝင်ရောက်ပါ။",
  "Plan only. Amounts are stored for this account on this device; no transactions, budgets or asset balances are changed. Classifications are copied as labels and identifiers only.": "အစီအစဉ်အတွက်သာ ဖြစ်ပါသည်။ ဤစက်တွင်သာ သိမ်းဆည်းပြီး ငွေစာရင်း၊ ဘတ်ဂျက်နှင့် လက်ကျန်ငွေ မပြောင်းလဲပါ။",
  "Actions":"လုပ်ဆောင်ချက်များ",
  "View month":"လအလိုက် ကြည့်ရန်",
  "Edit monthly plan":"လစဉ်အစီအစဉ် ပြင်ရန်",
  "All months":"လအားလုံး",
  "Back":"နောက်သို့",
  "Close":"ပိတ်ရန်",
  "Done":"ပြီးပါပြီ",
  "Forecast changes are saved using Save settings.":"ခန့်မှန်းချက် ပြောင်းလဲမှုများကို ဆက်တင်များသိမ်းရန် ခလုတ်ဖြင့် သိမ်းပါ။",
  "Search currencies":"ငွေကြေး ရှာရန်",
  "Currency code or name":"ငွေကြေးကုဒ် သို့မဟုတ် အမည်",
  "Unsaved changes · click Save settings to keep them after refresh": "မသိမ်းရသေးသော ပြောင်းလဲမှုများ · ပြန်ဖွင့်ပြီးနောက် ဆက်ထားရန် ဆက်တင်များသိမ်းပါ",
  "Settings saved on this device": "ဤစက်တွင် ဆက်တင်များ သိမ်းပြီးပါပြီ",
  "Could not save settings on this device. Check browser storage.": "ဤစက်တွင် ဆက်တင်များ မသိမ်းနိုင်ပါ။ ဘရောက်ဇာ၏ သိုလှောင်မှုကို စစ်ဆေးပါ။",
  "Daily salary progress": "နေ့စဉ် လစာတိုးတက်မှု",
  "Each completed day adds one day of estimated salary. This is not money actually received.": "ပြီးဆုံးသည့်နေ့တိုင်းအတွက် ခန့်မှန်းလစာတစ်ရက်စာ ထည့်တွက်သည်။ အမှန်တကယ်ရရှိသော ငွေမဟုတ်ပါ။",
  "View month": "ကြည့်ရန်လ",
  "Completed month progress": "လအတွင်း ပြီးဆုံးသည့်အချိုး",
  "completed": "ပြီးဆုံး",
  "Estimated salary earned for completed days": "ပြီးဆုံးသည့်ရက်များအတွက် ခန့်မှန်းလစာ",
  "Monthly salary": "လစဉ်လစာ",
  "Days in month": "တစ်လရှိရက်များ",
  "Completed days": "ပြီးဆုံးသည့်ရက်များ",
  "Earned per day": "တစ်ရက်စာ ခန့်မှန်းလစာ",
  "Salary for the selected month": "ရွေးထားသည့်လ၏ လစာ",
  "Edit just this month, or leave it matching your regular salary. Future forecast months are unchanged.": "ဤလအတွက်သာ ပြင်ပါ သို့မဟုတ် ပုံမှန်လစာအတိုင်းထားပါ။ အနာဂတ်ခန့်မှန်းလများ မပြောင်းလဲပါ။",
  "Use regular salary": "ပုံမှန်လစာကို သုံးပါ",
  "Progress uses the device’s local calendar and counts completed days only. Historic months without saved salary overrides use your current regular salary. Display equivalents use current scenario FX; this estimate never modifies Dashboard assets, transactions or Supabase.": "စက်၏ ဒေသစံတော်ချိန် ပြက္ခဒိန်အရ ပြီးဆုံးသည့်ရက်များကိုသာ တွက်သည်။ သီးခြားလစာ မသိမ်းထားသော ယခင်လများအတွက် လက်ရှိပုံမှန်လစာကို သုံးသည်။ ပြသသည့်ငွေပမာဏသည် ခန့်မှန်းငွေလဲနှုန်းကို သုံးပြီး Dashboard ပိုင်ဆိုင်မှု၊ ငွေစာရင်းများနှင့် Supabase ကို မပြောင်းလဲပါ။",
  "Approx. ": "ခန့်မှန်း ",
  "Exchange rate unavailable": "ငွေလဲနှုန်း မရရှိနိုင်ပါ",
  "days": "ရက်",
  " / day": " / ရက်",
  "Your journey begins today.": "ယနေ့မှ စတင်ပါသည်။",
  "🏆 Month complete!": "🏆 လတစ်လ ပြီးဆုံးပါပြီ။",
  "✨ Another day of progress.": "✨ နောက်ထပ် တစ်ရက် တိုးတက်လာပါပြီ။",
  "Day ": "ရက် ",
  "": "",
  "DAILY PROGRESS": "နေ့စဉ် တိုးတက်မှု",
  "Another day, another step": "တစ်ရက်ပြီးတစ်ရက် တိုးတက်မှု",
  "Estimated salary for completed days this month": "ယခုလ ပြီးဆုံးသည့်ရက်များအတွက် ခန့်မှန်းလစာ",
  "View in Future Planner →": "Future Planner တွင် ကြည့်ရန် →",
  "Earned by completed days": "ပြီးဆုံးရက်များအလိုက် ခန့်မှန်းလစာ",
  "Estimate only · not received cash": "ခန့်မှန်းချက်သာ · လက်ခံရရှိငွေမဟုတ်ပါ",
  "Daily ": "နေ့စဉ် ",
  "Change currency, currently ": "ငွေကြေးပြောင်းရန်၊ လက်ရှိ ",
  "Currency": "ငွေကြေး",
  "Follow default": "မူလငွေကြေးအတိုင်း",
  "Default": "မူလ",
  "Income": "ဝင်ငွေ",
  "Expenses & transfers": "အသုံးစရိတ်နှင့် ငွေလွှဲ",
  "Month ": "လ ",
  " · tap to edit": " · ပြင်ရန် နှိပ်ပါ",
  "Total income": "စုစုပေါင်းဝင်ငွေ",
  "Personal spending": "ကိုယ်ပိုင်အသုံးစရိတ်",
  "Family transfers": "မိသားစုသို့ ငွေလွှဲ",
  "Monthly change": "လစဉ် အသားတင်ပြောင်းလဲမှု",
  "Month-end assets": "လကုန် ပိုင်ဆိုင်မှု",
  "Changes here apply to this month only. Leave a value blank to use the regular amount.": "ပြောင်းလဲမှုများသည် ဤလအတွက်သာ ဖြစ်သည်။ ပုံမှန်ပမာဏကို သုံးရန် ကွက်လပ်ထားပါ။",
  "Bonuses & extra spending": "အပိုဆုနှင့် အပိုအသုံးစရိတ်",
  "Optional": "ရွေးချယ်နိုင်သည်",
  "Clear forecast changes for this month only? Real transactions remain unchanged.":"ဤလအတွက် ခန့်မှန်းချက် ပြောင်းလဲမှုများကိုသာ ရှင်းမလား။ အမှန်တကယ် ငွေစာရင်းများ မပြောင်းလဲပါ။",
  "Clear month changes": "ဤလ၏ ပြောင်းလဲမှုများကို ရှင်းရန်",
  "items": "ခု",
  "Item name": "အမျိုးအစားအမည်",
  "Remove ": "ဖယ်ရှားရန် ",
  "Remove item": "အမျိုးအစား ဖယ်ရှားရန်",
  "No items yet. Add one below.": "မရှိသေးပါ။ အောက်တွင် ထည့်ပါ။",
  "Add income": "ဝင်ငွေထည့်ရန်",
  "Add expense": "အသုံးစရိတ်ထည့်ရန်",
  "FUTURE WEALTH PLANNER": "အနာဂတ် ပိုင်ဆိုင်မှုအစီအစဉ်",
  "Future Asset Forecast": "အနာဂတ် ပိုင်ဆိုင်မှုခန့်မှန်းချက်",
  "Forecast from next month, based on your current Dashboard assets.": "လက်ရှိ Dashboard ပိုင်ဆိုင်မှုကို အခြေခံ၍ နောက်လမှ စတင်ခန့်မှန်းသည်။",
  "Forecast display currency": "ခန့်မှန်းချက်ပြသရန် ငွေကြေး",
  "Refresh assets": "ပိုင်ဆိုင်မှု ပြန်လည်ဖတ်ရန်",
  "Current total assets": "လက်ရှိ စုစုပေါင်းပိုင်ဆိုင်မှု",
  "Dashboard value, including receivables": "ရရန်ရှိငွေများအပါအဝင် Dashboard တန်ဖိုး",
  "Regular monthly savings": "ပုံမှန် လစဉ်စုငွေ",
  "Before bonus and extra spending": "အပိုဆုနှင့် အပိုအသုံးစရိတ် မပါဝင်သေးပါ",
  "Forecast end assets": "ခန့်မှန်းကာလအဆုံး ပိုင်ဆိုင်မှု",
  "Projected gain": "ခန့်မှန်းတိုးလာမည့် ပမာဏ",
  "Regular monthly income & spending": "ပုံမှန် လစဉ်ဝင်ငွေနှင့် အသုံးစရိတ်",
  "Total regular spending": "ပုံမှန် အသုံးစရိတ် စုစုပေါင်း",
  "Unnamed item": "အမည်မရှိသော အမျိုးအစား",
  "Edit your recurring income and expenses. Only this forecast changes.": "ပုံမှန်ဝင်ငွေနှင့် အသုံးစရိတ်ကို ပြင်ပါ။ ဤခန့်မှန်းချက်သာ ပြောင်းလဲမည်။",
  "MONTHLY PLAN": "လစဉ်အစီအစဉ်",
  "Regular monthly cash-flow breakdown": "ပုံမှန် လစဉ်ငွေဝင်ငွေထွက် အသေးစိတ်",
  "Regular income": "ပုံမှန်ဝင်ငွေ",
  "Family + Special transfer": "မိသားစုနှင့် အထူးငွေလွှဲ",
  "Regular savings rate": "ပုံမှန်စုငွေနှုန်း",
  "Savings rate target (%)": "ရည်မှန်းစုငွေနှုန်း (%)",
  "Progress toward target": "ရည်မှန်းချက်တိုးတက်မှု",
  "Forecast exchange rates": "ခန့်မှန်းငွေလဲနှုန်းများ",
  "Local simulation only": "စက်တွင်းခန့်မှန်းမှုအတွက်သာ",
  "1 USD/U equals the currency shown. Empty uses the saved Exchange rate if available; otherwise enter a local scenario rate.": "1 USD/U အတွက် ဖော်ပြထားသော ငွေကြေးပမာဏ။ ကွက်လပ်ထားပါက သိမ်းထားသော Exchange နှုန်းကို ရှိလျှင် သုံးမည်။ မရှိပါက စက်တွင်းခန့်မှန်းနှုန်း ထည့်ပါ။",
  "Other currency": "အခြားငွေကြေး",
  "Forecast through (year / month)": "ခန့်မှန်းကာလအဆုံး (နှစ် / လ)",
  "Export CSV": "CSV ထုတ်ရန်",
  "Reset scenario": "မူလခန့်မှန်းအစီအစဉ် ပြန်ထားရန်",
  "Discard changes": "မသိမ်းရသေးသော ပြောင်းလဲမှုများ ပယ်ဖျက်ရန်",
  "Save settings": "ဆက်တင်များ သိမ်းရန်",
  "Projected asset growth": "ခန့်မှန်းပိုင်ဆိုင်မှု တိုးတက်မှု",
  "Monthly cash-flow estimates; no assumed investment gains.": "လစဉ်ငွေဝင်ငွေထွက် ခန့်မှန်းချက်ဖြစ်ပြီး ရင်းနှီးမြှုပ်နှံမှုအမြတ်ကို ထည့်မတွက်ပါ။",
  "Month-by-month forecast": "လစဉ်ခန့်မှန်းချက်",
  "Choose a month to adjust its individual plan.": "လတစ်လကို ရွေး၍ ထိုလ၏ အစီအစဉ်ကို သီးခြားပြင်ပါ။",
  "Edit month": "ပြင်ရန်လ",
  "Month": "လ",
  "Net change": "အသားတင်ပြောင်းလဲမှု",
  "End assets": "ကာလအဆုံး ပိုင်ဆိုင်မှု",
  "Forecast settings are stored locally for each user, not in Supabase or cloud backup. Changing a currency automatically converts the current number to preserve its estimated USD value; you can then edit it. Real income/expenses and exchange rates are never changed. Current Dashboard assets, saved exchange rates, and the current month are re-read whenever this forecast refreshes. Future crypto/gold prices are assumed unchanged.": "ခန့်မှန်းဆက်တင်များကို သုံးစွဲသူတစ်ဦးချင်းအလိုက် ဤဘရောက်ဇာတွင်သာ သိမ်းပြီး Supabase သို့မဟုတ် cloud backup တွင် မသိမ်းပါ။ ငွေကြေးပြောင်းလဲပါက ခန့်မှန်း USD တန်ဖိုးကို ထိန်းထားရန် ပမာဏကို အလိုအလျောက်တွက်ပြောင်းပြီး နောက်မှ ပြင်နိုင်သည်။ အမှန်တကယ်ဝင်ငွေ၊ အသုံးစရိတ်နှင့် ငွေလဲနှုန်းများကို မပြောင်းလဲပါ။ ပြန်လည်ဖတ်တိုင်း Dashboard ပိုင်ဆိုင်မှု၊ သိမ်းထားသည့် ငွေလဲနှုန်းနှင့် လက်ရှိလကို ပြန်ဖတ်သည်။ အနာဂတ် crypto နှင့် ရွှေဈေး မပြောင်းလဲဟု ယူဆထားသည်။",
  "The selected end month is in the past. Select a later month.": "ရွေးထားသော အဆုံးလသည် ကျော်လွန်သွားပါပြီ။ နောက်လတစ်လကို ရွေးပါ။",
  "Maximum forecast length: 240 months.": "အများဆုံး ခန့်မှန်းကာလ 240 လ။",
  "Sign in to see your assets.": "ပိုင်ဆိုင်မှုကြည့်ရန် အကောင့်ဝင်ပါ။",
  "Dashboard assets are not ready; refresh financial data.": "Dashboard ပိုင်ဆိုင်မှု မရရှိသေးပါ။ ဘဏ္ဍာရေးဒေတာ ပြန်လည်ဖတ်ပါ။",
  "Enter a positive saved or scenario rate for ": "သိမ်းထားသော သို့မဟုတ် ခန့်မှန်း အပေါင်းတန်ဖိုးရှိ ငွေလဲနှုန်း ထည့်ပါ — ",
  "Enter a valid display exchange rate for ": "ပြသရန် မှန်ကန်သော ငွေလဲနှုန်း ထည့်ပါ — ",
  "Set a local forecast exchange rate for ": "စက်တွင်းခန့်မှန်း ငွေလဲနှုန်း သတ်မှတ်ပါ — ",
  "Add income to calculate the rate": "နှုန်းတွက်ရန် ဝင်ငွေထည့်ပါ",
  "Above target by ": "ရည်မှန်းချက်ထက် ပို၍ ",
  " percentage points": " ရာခိုင်နှုန်းပွိုင့်",
  "Below target by ": "ရည်မှန်းချက်ထက် လျော့၍ ",
  "Forecast months: ": "ခန့်မှန်းလများ: ",
  "Savings rate: ": "စုငွေနှုန်း: ",
  "Extra spending: ": "အပိုအသုံးစရိတ်: ",
  "All spending: ": "စုစုပေါင်းအသုံးစရိတ်: ",
  "Waiting for valid assets, rates and date.": "မှန်ကန်သော ပိုင်ဆိုင်မှု၊ ငွေလဲနှုန်းနှင့် ရက်စွဲကို စောင့်ဆိုင်းနေသည်။",
  "Forecast through ": "ခန့်မှန်းကာလအဆုံး ",
  "Enter a valid nonnegative number.": "သုည သို့မဟုတ် အပေါင်းကိန်း ထည့်ပါ။",
  "Enter a rate from 0 to 100.": "0 မှ 100 အတွင်း နှုန်းတစ်ခု ထည့်ပါ။",
  "Use a positive valid exchange rate.": "မှန်ကန်သော အပေါင်းတန်ဖိုးရှိ ငွေလဲနှုန်းကို သုံးပါ။",
  "Choose a month within the next 240 months.": "လာမည့် 240 လအတွင်း လတစ်လ ရွေးပါ။",
  "Invalid month": "လ မမှန်ကန်ပါ",
  "Set valid currency rates before switching.": "မပြောင်းမီ မှန်ကန်သော ငွေလဲနှုန်းများ သတ်မှတ်ပါ။",
  "Currency rates": "ငွေလဲနှုန်းများ",
  "Other income ": "အခြားဝင်ငွေ ",
  "Other expense ": "အခြားအသုံးစရိတ် ",
  "Enter a name for every custom item.": "စိတ်ကြိုက်အမျိုးအစားတိုင်းအတွက် အမည်ထည့်ပါ။",
  "Name required": "အမည်လိုအပ်သည်",
  "Forecast settings saved on this device.": "ခန့်မှန်းဆက်တင်များကို ဤစက်တွင် သိမ်းပြီးပါပြီ။",
  "Saved": "သိမ်းပြီး",
  "Reset local forecast settings for this account? Real transactions remain unchanged.": "ဤအကောင့်၏ စက်တွင်းခန့်မှန်းဆက်တင်များကို မူလအတိုင်း ပြန်ထားမလား။ အမှန်တကယ်ငွေစာရင်းများ မပြောင်းလဲပါ။",
  "Reset forecast": "ခန့်မှန်းချက် ပြန်သတ်မှတ်ရန်",
  "Salary income": "လစာဝင်ငွေ",
  "Living allowance income": "နေထိုင်စရိတ် ထောက်ပံ့ငွေ",
  "Personal expenses": "ကိုယ်ပိုင်အသုံးစရိတ်",
  "Family + Special Transfer": "မိသားစုနှင့် အထူးငွေလွှဲ",
  "Extra bonus": "အပိုဆု",
  "Other income A": "အခြားဝင်ငွေ A",
  "Other income B": "အခြားဝင်ငွေ B",
  "Extra spending A": "အပိုအသုံးစရိတ် A",
  "Extra spending B": "အပိုအသုံးစရိတ် B"
});
 const tr=(en,zh)=>isZh()?zh:language()==='my'&&Object.hasOwn(myLabels,en)?myLabels[en]:en;
 const fieldLabel=f=>FIELD[f.key]?tr(f.en,f.zh):f.en;
 const planLabels={budget:['Budget','预算','ဘတ်ဂျက်'],goals:['Goals','目标','ရည်မှန်းချက်များ'],recurring:['Recurring','固定收支','ပုံမှန်ငွေဝင်ငွေထွက်']};
 const planIcons={budget:'<path d="M3 6h16a2 2 0 0 1 2 2v10H3z M3 6V4h14 M21 11h-5v4h5"/>',goals:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',recurring:'<path d="M4 9V6h14l-3-3m3 12v3H4l3 3M18 6l-3 3M4 18l3-3"/>'};
 const planningLinks=()=>Object.keys(planLabels).map(key=>{const code=localStorage.getItem('mmhvault_language_v3363'),label=planLabels[key][code==='zh'?1:code==='my'?2:0];return '<button type="button" class="fc-plan-entry" data-fc-plan-page="'+key+'" title="'+label+'" aria-label="'+label+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+planIcons[key]+'</svg></button>'}).join('');
 // Shared sibling navigation for the three Personal planning pages.
 function syncPlanningNavV263(){
  const index=language()==='zh'?1:language()==='my'?2:0;
  const backLabel=['Future Assets','未来资产','အနာဂတ်ပိုင်ဆိုင်မှု'][index];
  const groupLabel=['Planning navigation','规划导航','အစီအစဉ် လမ်းညွှန်'][index];
  const svg=body=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+body+'</svg>';
  for(const page of Object.keys(planLabels)){
   const shell=document.querySelector('#'+page+' > [class$="-shell-v'+({budget:110,goals:113,recurring:114}[page])+'"]');
   if(!shell)continue;
   let nav=shell.querySelector(':scope > .fc-planning-nav-v263');
   if(!nav){
    nav=document.createElement('nav');nav.className='fc-planning-nav-v263';
    nav.innerHTML='<button type="button" class="fc-planning-back-v263" data-fc-sibling="forecast">'+svg('<path d="m14 6-6 6 6 6M8 12h13"/>')+'<span></span></button><div class="fc-planning-links-v263">'+Object.keys(planLabels).filter(key=>key!==page).map(key=>'<button type="button" data-fc-sibling="'+key+'">'+svg(planIcons[key])+'</button>').join('')+'</div>';
    nav.addEventListener('click',event=>{
     const button=event.target.closest('[data-fc-sibling]');
     if(!button||!nav.contains(button))return;
     const target=button.dataset.fcSibling;
     if(target!==page&&(target==='forecast'||Object.hasOwn(planLabels,target)))window.setPage?.(target);
    });
    shell.prepend(nav);
   }
   nav.setAttribute('aria-label',groupLabel);
   const back=nav.querySelector('.fc-planning-back-v263');
   if(back.querySelector('span').textContent!==backLabel)back.querySelector('span').textContent=backLabel;
   back.setAttribute('aria-label',backLabel);back.title=backLabel;
   for(const button of nav.querySelectorAll('.fc-planning-links-v263 button')){
    const label=planLabels[button.dataset.fcSibling][index];button.title=label;button.setAttribute('aria-label',label);
   }
  }
 }
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const pad=v=>String(v).padStart(2,'0');
 const monthKey=(d=new Date())=>`${d.getFullYear()}-${pad(d.getMonth()+1)}`;
 const shift=(key,step)=>{const m=/^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(key||''));if(!m)return '';return monthKey(new Date(+m[1],+m[2]-1+step,1,12))};
 const startKey=()=>shift(monthKey(),1);
 const validMonth=s=>/^(\d{4})-(0[1-9]|1[0-2])$/.test(String(s||''));
 const monthLabel=key=>{if(!validMonth(key))return '—';const [y,m]=key.split('-').map(Number);return isZh()?`${y}年${m}月`:new Date(y,m-1,1,12).toLocaleDateString(language()==='my'?'my-MM':'en-US',{month:'short',year:'numeric'})};
 const val=v=>{const n=Number(v);return Number.isFinite(n)&&n>=0&&n<=1e12?n:null};
 const fmt=n=>Number(n).toLocaleString(isZh()?'zh-CN':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const usd=n=>`${fmt(n)} U`;
 const signed=n=>`${n>=0?'+':'−'}${usd(Math.abs(n))}`;
 const displayRate=fx=>{const c=state?.viewCurrency||'USD';if(c==='USD')return 1;if(validCcy(c))return Number(fx?.[c]);if(!validViewCcy(c)||!activeOwner||activeOwner!==owner())return NaN;try{const n=window.MMHExchangeEffectiveFXV2?.getUsdRate?.(c);return typeof n==='number'&&Number.isFinite(n)&&n>0?n:NaN}catch(_){return NaN}};
 const validDisplayRate=fx=>{const n=displayRate(fx);return Number.isFinite(n)&&n>0};
 const displayMoney=(n,fx)=>{const c=state?.viewCurrency||'USD',rate=displayRate(fx);return Number.isFinite(n)&&validDisplayRate(fx)?`${fmt(n*rate)} ${c==='USD'?'U':c}`:'—'};
 const displaySigned=(n,fx)=>{const value=displayMoney(Math.abs(n),fx);return Number.isFinite(n)&&value!=='—'?`${n>=0?'+':'−'}${value}`:'—'};
 const unitName=c=>c+' · '+currencyName(c);
 const owner=()=>{try{return typeof currentSessionUser!=='undefined'?String(currentSessionUser?.id||''):''}catch(_){return ''}};
 const localKey=id=>STORAGE+id;
 const defaultState=()=>({base:Object.fromEntries(FIELDS.filter(f=>f.base).map(f=>[f.key,0])),baseCurrencies:Object.fromEntries(FIELDS.filter(f=>f.base).map(f=>[f.key,f.ccy])),disabledBase:FIELDS.filter(f=>f.base).map(f=>f.key),customItems:[],displayOrder:[],targetSavingsRate:60,months:{},monthCurrencies:{},end:'',dailyMonth:'',rate:null,fxOverrides:{},viewCurrency:'USD',salaryConfigured:false});
 const validCcy=c=>CURRENCIES.includes(c);
 // View preference is independent of scenario inputs and their explicit save action.
 const viewCodes=()=>typeof window!=='undefined'&&Array.isArray(window.MMHPersonalDisplayCurrenciesV265)?window.MMHPersonalDisplayCurrenciesV265:CURRENCIES;
 const validViewCcy=c=>viewCodes().includes(c);
 const viewKey=id=>'mmhvault_forecast_display_currency_v265_'+id;
 let viewChoice='GLOBAL';
 let cloud={id:'',rev:undefined,busy:false,status:'idle',lastRead:0,conflict:false},editSeq=0;
 const CLOUD_READ='mmh_future_forecast_read_r3',CLOUD_SAVE='mmh_future_forecast_save_r3';
 function readViewChoice(id){
  if(!id)return 'GLOBAL';
  try{const choice=localStorage.getItem(viewKey(id));if(choice==='GLOBAL'||validViewCcy(choice))return choice;
   const raw=JSON.parse(localStorage.getItem(localKey(id))||'null');return [1,2,3].includes(raw?.version)&&validViewCcy(raw.viewCurrency)?raw.viewCurrency:'GLOBAL';
  }catch(_){return 'GLOBAL'}
 }
 function defaultViewCurrency(id){
  if(!id)return 'USD';
  try{const code=JSON.parse(localStorage.getItem('mmhvault_settings_display_v2_'+id)||'{}')?.currency;return validViewCcy(code)?code:'USD'}catch(_){return 'USD'}
 }
 function resolveViewCurrency(id,choice){return id&&validViewCcy(choice)?choice:defaultViewCurrency(id)}
 function setViewChoice(code){
  if(!activeOwner||activeOwner!==owner()||!(code==='GLOBAL'||validViewCcy(code)))return false;
  viewChoice=code;state.viewCurrency=resolveViewCurrency(activeOwner,viewChoice);
  const wasDirty=dirty;save();if(!wasDirty&&cloud.rev!==undefined&&!cloud.conflict&&!cloud.busy)void persist(false);return true;
 }
  const customToField=item=>({key:item.key,en:item.label,zh:item.label,def:0,ccy:item.currency,type:item.type,base:true});
  const allFields=()=>FIELDS.filter(f=>!f.base||!state.disabledBase.includes(f.key)).concat(state.customItems.map(customToField));
  const orderedFields=fields=>{const order=new Map(state.displayOrder.map((k,i)=>[k,i]));return [...fields].sort((a,b)=>(order.get(a.key)??Infinity)-(order.get(b.key)??Infinity)||0)};
   const regularFields=()=>orderedFields(allFields().filter(f=>f.base));
  const fieldByKey=k=>FIELD[k]||(state.customItems.find(x=>x.key===k)?customToField(state.customItems.find(x=>x.key===k)):null);
  const baseAmount=f=>FIELD[f.key]?state.base[f.key]:(state.customItems.find(x=>x.key===f.key)?.amount??0);
  const baseCurrency=f=>FIELD[f.key]?state.baseCurrencies[f.key]:(state.customItems.find(x=>x.key===f.key)?.currency||'USD');
  const savingRate=(income,net)=>Number.isFinite(income)&&income>0&&Number.isFinite(net)?net/income*100:null;
  const savingsRateText=r=>r===null?'—':r.toFixed(1)+'%';
 function getState(id,incoming){
  if(!id)return defaultState();
  try{
   const raw=arguments.length>1?incoming:JSON.parse(localStorage.getItem(localKey(id))||'null');
   if(!raw||typeof raw!=='object'||![1,2,3].includes(raw.version))return defaultState();
   const next=defaultState();
   next.viewCurrency=resolveViewCurrency(id,viewChoice);
    next.disabledBase=Array.isArray(raw.disabledBase)?[...new Set(raw.disabledBase.filter(k=>FIELD[k]?.base))]:[];
    if(Array.isArray(raw.customItems))for(const item of raw.customItems.slice(0,200)){
      if(!item||!/^custom_[a-z0-9_]{1,70}$/.test(String(item.key||''))||next.customItems.some(x=>x.key===item.key))continue;
      const amount=val(item.amount);
      next.customItems.push({key:item.key,label:String(item.label||'').trim().slice(0,item.pathKey?4096:48)||'Other',pathKey:typeof item.pathKey==='string'&&item.pathKey.length<=8192?item.pathKey:'',type:item.type==='income'?'income':'personal',amount:amount===null?0:amount,currency:validCcy(item.currency)?item.currency:'USD'});
    }
    const knownKeys=new Set([...FIELDS.filter(f=>f.base).map(f=>f.key),...next.customItems.map(f=>f.key)]);
     next.displayOrder=Array.isArray(raw.displayOrder)?[...new Set(raw.displayOrder.filter(k=>knownKeys.has(k)))]:[];
     if(Number.isFinite(+raw.targetSavingsRate)&&raw.targetSavingsRate!==null&&raw.targetSavingsRate!==''&&+raw.targetSavingsRate>=0&&+raw.targetSavingsRate<=100)next.targetSavingsRate=+raw.targetSavingsRate;
   // V1.3 and earlier stored a salary with every saved plan; migrate a saved plan as configured.
   // Fresh defaults and an explicit Reset scenario remain NOT configured.
   next.salaryConfigured=typeof raw.salaryConfigured==='boolean'?raw.salaryConfigured:
     (val(raw.base?.salary)!==null&&Number(raw.base.salary)>0||
       Object.values(raw.months||{}).some(m=>m&&val(m.salary)!==null&&Number(m.salary)>0));
   for(const f of FIELDS.filter(x=>x.base)){
    if(val(raw.base?.[f.key])!==null)next.base[f.key]=Number(raw.base[f.key]);
    if(validCcy(raw.baseCurrencies?.[f.key]))next.baseCurrencies[f.key]=raw.baseCurrencies[f.key];
   }
   next.end=validMonth(raw.end)?raw.end:'';
   // Always open the daily view on the present month after a page reload. Historic salary overrides remain saved.
   next.dailyMonth='';
   if(val(raw.rate)!==null&&Number(raw.rate)>0)next.rate=Number(raw.rate);
   for(const c of SCENARIO_CURRENCIES)if(Number(raw.fxOverrides?.[c])>0&&Number.isFinite(+raw.fxOverrides[c])&&Number(raw.fxOverrides[c])<=1e8)next.fxOverrides[c]=+raw.fxOverrides[c];
   if(raw.months&&typeof raw.months==='object'){
    for(const [date,fields] of Object.entries(raw.months)){
     if(!validMonth(date)||!fields||typeof fields!=='object')continue;
     const clean={};for(const f of [...FIELDS,...next.customItems.map(customToField)])if(fields[f.key]!==''&&fields[f.key]!=null&&val(fields[f.key])!==null)clean[f.key]=+fields[f.key];
     if(Object.keys(clean).length)next.months[date]=clean;
    }
   }
   if(raw.monthCurrencies&&typeof raw.monthCurrencies==='object')for(const [date,fields] of Object.entries(raw.monthCurrencies)){
    if(!validMonth(date)||!fields||typeof fields!=='object')continue;
    const clean={};for(const f of [...FIELDS,...next.customItems.map(customToField)])if(validCcy(fields[f.key]))clean[f.key]=fields[f.key];
    if(Object.keys(clean).length)next.monthCurrencies[date]=clean;
   }
   return next;
  }catch(_){return defaultState()}
 }
 function localRaw(id){try{const x=JSON.parse(localStorage.getItem(localKey(id))||'null');return x&&[1,2,3].includes(x.version)?x:null}catch(_){return null}}
 function localRevision(id){try{return localStorage.getItem(localKey(id)+'_cloud_revision_r1')}catch(_){return null}}
 // A verified empty cloud is authoritative over a previously confirmed device cache.
 // Only an unmarked legacy plan may be offered for first-time migration.
 function clearForecastCache(id){
  if(!id)return false;
  try{localStorage.removeItem(localKey(id));localStorage.removeItem(viewKey(id));localStorage.removeItem(localKey(id)+'_precloud_r1');localStorage.removeItem(localKey(id)+'_cloud_revision_r1');return true}catch(_){return false}
 }
 function clearConfirmedForecastCache(id){
  if(!id||!localRevision(id))return false;
  clearForecastCache(id);return true;
 }
 function currentCloud(c){return c===cloud&&!!c.id&&activeOwner===c.id&&owner()===c.id}
 function choiceFrom(raw){return raw?.viewChoice==='GLOBAL'||validViewCcy(raw?.viewChoice)?raw.viewChoice:validViewCcy(raw?.viewCurrency)?raw.viewCurrency:'GLOBAL'}
 function snapshot(){return {...state,dailyMonth:'',viewChoice,viewCurrency:validViewCcy(viewChoice)?viewChoice:undefined,version:3}}
 function cacheConfirmed(c,raw,revision){
  if(!currentCloud(c))return;
  try{
   const old=localRaw(c.id);
   if(old&&!localRevision(c.id)){const backup=localKey(c.id)+'_precloud_r1';if(!localStorage.getItem(backup))localStorage.setItem(backup,JSON.stringify(old))}
   // Mark before writing: a quota failure must never turn a cloud plan into a legacy migration.
   localStorage.setItem(localKey(c.id)+'_cloud_revision_r1',revision);localStorage.setItem(localKey(c.id),JSON.stringify(raw));localStorage.setItem(viewKey(c.id),choiceFrom(raw));
  }catch(_){/* cloud is authoritative; local cache is optional */}
 }
 function statusText(){
  if(!activeOwner)return '';
  if(cloud.status==='account-missing')return cloud.cacheClearFailed?tr('Account verification is required before forecast sync. Complete sign-in or MFA and try again.','账号已不存在，设备缓存清理未完成，请重新登录检查。'):tr('Account no longer exists. This device’s forecast cache was cleared.','账号已不存在，已清理本设备预测缓存。');
  if(typeof navigator!=='undefined'&&navigator.onLine===false)return tr('Cloud sync unavailable. Changes are not confirmed saved online.','云端同步暂不可用，修改尚未确认保存到云端。');
  if(cloud.busy)return cloud.status==='saving'?tr('Saving to account…','正在保存到账号…'):tr('Checking account sync…','正在检查账号同步…');
  if(cloud.conflict)return tr('Another device has a different plan. Save to review replacement, or discard to load the account plan.','其他设备已有不同方案。点击保存确认是否替换，或撤销以加载云端方案。');
  if(cloud.status==='denied')return tr('Account verification is required before forecast sync. Complete sign-in or MFA and try again.','同步预测前需要完成账号安全验证，请登录或完成 MFA 后重试。');
  if(cloud.status==='timeout')return tr('Sync timed out. Your device plan is kept. Retry sync.','同步超时，已保留本设备方案，请重试同步。');
  if(cloud.status==='error')return tr('Cloud sync unavailable. Changes are not confirmed saved online.','云端同步暂不可用，修改尚未确认保存到云端。');
  if(cloud.status==='legacy')return tr('Local plan found. Save settings to sync it to your account.','发现旧设备方案，请点击保存设置，同步至账号。');
  if(dirty)return tr('Unsaved changes · Save settings to sync all devices','有未保存修改 · 保存设置后同步所有设备');
  return cloud.rev?tr('Synced with account','已与账号同步'):'';
 }
 function updateSaveStatus(){
  for(const status of [el('fc-save-status'),el('fc-dialog-sync-status')])if(status){status.textContent=statusText();status.hidden=!status.textContent;}
  for(const button of el(ROOT)?.querySelectorAll('[data-fc-action="save"]')||[])button.disabled=cloud.busy||!activeOwner||(!dirty&&!cloud.conflict&&!['error','denied','timeout'].includes(cloud.status));
  for(const button of el(ROOT)?.querySelectorAll('[data-fc-action="retry-sync"]')||[]){button.hidden=!['error','denied','timeout'].includes(cloud.status);button.disabled=cloud.busy||!activeOwner;}
  for(const button of el(ROOT)?.querySelectorAll('[data-fc-action="discard"],[data-fc-action="reset"]')||[])button.disabled=cloud.busy||!activeOwner;
 }
 function save(){dirty=true;editSeq++;updateSaveStatus()}
 function missingAccount(c,error){
  // Only the structured Auth getUser response can authorize local deletion.
  // Generic RPC 42501, MFA denial, session expiry and transport errors cannot.
  if(!currentCloud(c)||error?.code!=='user_not_found'||error?.status!==404)return false;
  const cleared=clearForecastCache(c.id);
  cloud={id:c.id,rev:undefined,busy:false,status:'account-missing',lastRead:0,conflict:false,cacheClearFailed:!cleared};
  editSeq++;dirty=false;viewChoice='GLOBAL';state=defaultState();modal='';modalReturn=[];modalOrigin='';clearPlanDraft();
  if(active())layout();return true;
 }
 async function boundedCloud(c,stage,request){
  // Defer Auth work outside synchronous owner/Auth event dispatch; late responses never mutate state.
  await new Promise(resolve=>setTimeout(resolve,0));
  if(!currentCloud(c))throw Error('forecast-owner-changed');
  const controller=new AbortController();let timer;
  try{return await Promise.race([Promise.resolve().then(()=>request(controller.signal)),new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Object.assign(Error('forecast-'+stage+'-timeout'),{code:'MMH_TIMEOUT'}));controller.abort()},15000)})])}finally{clearTimeout(timer)}
 }
 async function cloudRPC(c,name,args){return boundedCloud(c,'rpc',signal=>{const request=db.rpc(name,args);return typeof request.abortSignal==='function'?request.abortSignal(signal):request})}
 async function authCloud(c){const result=await boundedCloud(c,'auth',()=>db.auth.getUser());if(!currentCloud(c))throw Error('forecast-owner-changed');if(result.error){missingAccount(c,result.error);throw result.error}if(result.data?.user?.id!==c.id||result.data?.user?.is_anonymous===true)throw Object.assign(Error('forecast-owner-unavailable'),{code:'42501'})}
 function legacyHasAmounts(plan){return Object.values(plan.base||{}).some(v=>Number.isFinite(+v)&&+v!==0)||(plan.customItems||[]).some(item=>Number.isFinite(+item.amount)&&+item.amount!==0)||Object.values(plan.months||{}).some(fields=>Object.values(fields||{}).some(v=>Number.isFinite(+v)&&+v!==0))}
 function cloudFailure(c,error){if(currentCloud(c)){c.status=error?.code==='MMH_TIMEOUT'?'timeout':error?.code==='42501'||error?.code==='28000'||error?.status===401||error?.status===403?'denied':'error';c.lastRead=0}}
 function validReply(reply,c){return reply&&reply.owner===c.id&&typeof reply.status==='string'}
 function validCloudRow(row){return row&&typeof row.revision==='string'&&row.plan&&typeof row.plan==='object'&&row.plan.version===3&&!Array.isArray(row.plan)}
 async function readCloud({discard=false,inspect=false,force=false,verifyOnly=false}={}){
  const c=cloud;if(!currentCloud(c)||c.busy||(!discard&&!inspect&&!verifyOnly&&(dirty||modal)))return false;
  if(c.status==='account-missing')return false; // must change session/owner before editing again
  if(!force&&!discard&&!inspect&&!verifyOnly&&Date.now()-c.lastRead<5000)return true;
  c.busy=true;c.status='reading';updateSaveStatus();const before=editSeq;let migrate=false;
  try{
   await authCloud(c);
   const result=await cloudRPC(c,CLOUD_READ,{p_owner:c.id});
   if(!currentCloud(c))return false;if(result.error)throw result.error;
   const reply=result.data;if(!validReply(reply,c)||!['found','empty'].includes(reply.status))throw Error('forecast-invalid-read-receipt');
   const row=reply.status==='found'?reply.row:null;if(reply.status==='found'&&!validCloudRow(row)||reply.status==='empty'&&reply.row!==null)throw Error('forecast-invalid-cloud-row');
   c.lastRead=Date.now();
   if(verifyOnly){c.lastRead=0;if(row&&(c.rev===undefined||c.rev!==row.revision)){c.conflict=true;c.rev=undefined;}else if(!row&&c.rev===undefined)c.rev=null;c.status=!row&&dirty&&localRaw(c.id)&&!localRevision(c.id)?'legacy':'ready';return true} // Never replace an unsaved draft.
   if(inspect){c.rev=row?.revision??null;c.status='ready';return true;}
   if(editSeq!==before||(!discard&&(dirty||modal))){
    if(c.rev===undefined){c.rev=row?.revision??null;if(row)c.conflict=true}
    c.status='ready';return false;
   }
   if(!row){c.rev=null;c.conflict=false;const confirmed=clearConfirmedForecastCache(c.id),old=confirmed?null:localRaw(c.id);
    if(old){viewChoice=readViewChoice(c.id);state=getState(c.id,old);dirty=true;c.status='legacy';migrate=!discard&&!c.migrationAttempted&&legacyHasAmounts(state);}
    else{if(confirmed)viewChoice='GLOBAL';state=defaultState();state.viewCurrency=resolveViewCurrency(c.id,viewChoice);dirty=viewChoice!=='GLOBAL';c.status='ready'}
   }else{
    const legacy=localRaw(c.id),marker=localRevision(c.id);
    if(!discard&&legacy&&!marker){
     const local=JSON.stringify(snapshot()),previous=viewChoice;viewChoice=choiceFrom(row.plan);
     const normalized=getState(c.id,row.plan);const remote=JSON.stringify({...normalized,dailyMonth:'',viewChoice,viewCurrency:validViewCcy(viewChoice)?viewChoice:undefined,version:3});viewChoice=previous;
     if(local!==remote){c.rev=row.revision;c.conflict=true;dirty=true;c.status='ready';return true}
    }
    const changed=c.rev!==row.revision||discard;
    c.rev=row.revision;c.conflict=false;c.status='ready';viewChoice=choiceFrom(row.plan);
    if(changed){state=getState(c.id,row.plan);dirty=false;cacheConfirmed(c,row.plan,row.revision)}
   }
   if(active()&&!modal)layout();return true;
  }catch(error){cloudFailure(c,error);return false}
  finally{if(currentCloud(c)){c.busy=false;updateSaveStatus();if(migrate&&active()&&!document.hidden&&!modal&&editSeq===before&&dirty&&c.rev===null&&!c.conflict){c.migrationAttempted=true;void persist(false);}}}
 }
 async function persist(manual=true){
  const c=cloud;if(!currentCloud(c)||c.busy||!state||c.status==='account-missing')return false;
  if(c.rev===undefined){
   if(!(await readCloud({inspect:true,force:true}))||!currentCloud(c))return false;
   if(c.rev!==null)c.conflict=true;
  }
  if(c.conflict){
   if(!manual||typeof window.mmhVaultConfirmV740!=='function')return false;
   if(!(await forecastConfirm(tr('Replace the current account forecast with this device’s plan?','确定用当前设备方案替换云端预测？所有设备都会同步此方案。'),tr('Save settings','保存设置')))||!currentCloud(c)||c.busy)return false;
  }
  const raw=JSON.parse(JSON.stringify(snapshot())),at=editSeq,revision=crypto.randomUUID(),expected=c.rev;
  c.busy=true;c.status='saving';updateSaveStatus();
  try{
   await authCloud(c);
   const result=await cloudRPC(c,CLOUD_SAVE,{p_owner:c.id,p_expected_revision:expected,p_revision:revision,p_plan:raw});
   if(!currentCloud(c))return false;if(result.error)throw result.error;
   const reply=result.data;if(!validReply(reply,c))throw Error('forecast-invalid-save-receipt');
   if(reply.status==='conflict'){c.rev=undefined;c.conflict=true;c.status='ready';dirty=true;return false}
   if(reply.status!=='saved'||!validCloudRow(reply.row)||reply.row.revision!==revision||JSON.stringify(stableBackup(reply.row.plan))!==JSON.stringify(stableBackup(raw)))throw Error('forecast-unconfirmed-write');
   c.rev=revision;c.conflict=false;c.status='ready';c.lastRead=Date.now();cacheConfirmed(c,reply.row.plan,revision);
   if(editSeq===at)dirty=false;
   return editSeq===at;
  }catch(error){if(currentCloud(c)){c.rev=undefined;dirty=true;cloudFailure(c,error)}return false}
  finally{if(currentCloud(c)){c.busy=false;updateSaveStatus()}}
 }
 function syncOwner(){const id=owner();if(id!==activeOwner){activeOwner=id;cloud={id,rev:undefined,busy:false,status:'idle',lastRead:0,conflict:false};editSeq++;viewChoice=readViewChoice(id);state=getState(id);dirty=false;lastFirst='';selectedMonth='';extraRate='JPY';modal='';modalReturn=[];modalOrigin='';monthScroll=0;planGroup='income';summaryGroup='income';clearPlanDraft();if(!id)el('mmhDailyDashboardV13')?.remove()}if(!state)state=defaultState();state.viewCurrency=resolveViewCurrency(id,viewChoice)}
 // Personal Backup: export confirmed cloud only; restore is create-if-missing, never overwrite.
 const backupObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 function stableBackup(v){if(Array.isArray(v))return v.map(stableBackup);if(backupObject(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stableBackup(v[k])]));return v}
 function validateBackupPlan(raw,id){
  if(!backupObject(raw)||raw.version!==3||!(raw.viewChoice==='GLOBAL'||validViewCcy(raw.viewChoice)))throw Error('Invalid Future Assets backup plan.');
  const clean=getState(id,raw);clean.viewCurrency=validViewCcy(raw.viewChoice)?raw.viewChoice:undefined;
  const candidate=JSON.parse(JSON.stringify({...clean,dailyMonth:'',viewChoice:raw.viewChoice,version:3}));
  if(JSON.stringify(stableBackup(raw))!==JSON.stringify(stableBackup(candidate)))throw Error('Future Assets backup plan is malformed or unsupported.');
  if(new TextEncoder().encode(JSON.stringify(candidate)).length>8388608)throw Error('Future Assets backup plan is too large.');
  return candidate;
 }
 async function backupAuth(id,assertOwner=()=>{}){
  assertOwner();if(!id||owner()!==id)throw Error('Account session changed.');
  const c=cloud,result=await db.auth.getUser();assertOwner();
  if(result.error&&c.id===id)missingAccount(c,result.error);
  if(result.error||result.data?.user?.id!==id||result.data?.user?.is_anonymous===true||owner()!==id)throw Error('Future Assets account verification required.');
 }
 async function backupCloudRead(id,assertOwner){
  await backupAuth(id,assertOwner);const result=await db.rpc(CLOUD_READ,{p_owner:id});assertOwner?.();
  if(owner()!==id)throw Error('Account session changed.');if(result.error)throw result.error;
  const reply=result.data;if(!validReply(reply,{id})||!['found','empty'].includes(reply.status)||reply.status==='found'&&!validCloudRow(reply.row)||reply.status==='empty'&&reply.row!==null)throw Error('Invalid Future Assets backup receipt.');
  return reply.row;
 }
 function hasLocalForecast(id){return !!localRaw(id)&&!localRevision(id)||activeOwner===id&&(dirty||cloud.busy||cloud.conflict||!!modal)}
 async function exportForecastBackup(id){
  const row=await backupCloudRead(id);
  if(!row){if(hasLocalForecast(id))throw Error('Save your existing Future Assets plan before exporting a complete backup.');return null;}
  return {format:1,owner:id,plan:validateBackupPlan(row.plan,id)};
 }
 async function planForecastBackup(data,id){
  if(!Object.hasOwn(data,'future_assets_forecast')||data.future_assets_forecast===null)return {status:'absent'};
  const entry=data.future_assets_forecast;
  if(!backupObject(entry)||entry.format!==1||entry.owner!==id||data.user_id!==id)throw Error('Future Assets backup belongs to another account or is unsupported.');
  const plan=validateBackupPlan(entry.plan,id),row=await backupCloudRead(id);
  if(row)return {status:'keep-cloud'};
  if(hasLocalForecast(id))return {status:'keep-local'};
  return {status:'create',plan};
 }
 async function restoreForecastBackup(data,id,assertOwner){
  assertOwner();const p=await planForecastBackup(data,id);assertOwner();
  if(p.status!=='create')return p.status;
  await backupAuth(id,assertOwner);if(hasLocalForecast(id))return 'keep-local';
  const revision=crypto.randomUUID(),result=await db.rpc(CLOUD_SAVE,{p_owner:id,p_expected_revision:null,p_revision:revision,p_plan:p.plan});
  assertOwner();if(owner()!==id)throw Error('Account session changed.');if(result.error)throw result.error;
  const reply=result.data;if(!validReply(reply,{id}))throw Error('Invalid Future Assets restore receipt.');
  if(reply.status==='conflict')return 'keep-cloud';
  if(reply.status!=='saved'||!validCloudRow(reply.row)||reply.row.revision!==revision||JSON.stringify(stableBackup(reply.row.plan))!==JSON.stringify(stableBackup(p.plan)))throw Error('Future Assets restore not confirmed.');
  if(activeOwner===id&&!dirty&&!cloud.busy&&!modal){cloud.rev=undefined;cloud.lastRead=0;void readCloud({force:true});}
  return 'created';
 }
 window.MMHForecastBackupR4=Object.freeze({read:exportForecastBackup,plan:planForecastBackup,restore:restoreForecastBackup});
 function active(){return !!el(PAGE)?.classList.contains('active')}
 function ratesNow(){
  const obj=window.rates||(typeof rates!=='undefined'?rates:null);
  const result={USD:1};for(const c of SCENARIO_CURRENCIES){const n=Number(obj?.['usd_'+c.toLowerCase()]);result[c]=Number.isFinite(n)&&n>0?n:0}return result;
 }
 function exchangeRates(){
  const source=ratesNow(),result={...source};
  for(const c of SCENARIO_CURRENCIES)if(Number(state.fxOverrides[c])>0)result[c]=Number(state.fxOverrides[c]);
  if(!('THB' in state.fxOverrides)&&Number(state.rate)>0)result.THB=Number(state.rate);
  return result;
 }
 function toUSD(amount,ccy,fx){if(!Number.isFinite(amount)||!validCcy(ccy))return NaN;if(amount===0)return 0;if(!(fx[ccy]>0))return NaN;return amount/fx[ccy]}
 function convert(amount,from,to,fx){const u=toUSD(amount,from,fx);return Number.isFinite(u)&&fx[to]>0?u*fx[to]:NaN}
 // The independent scenario continues to use zero starting net. Dashboard assets are read-only display inputs, never saved into the plan.
 function assets(){return {ready:!!activeOwner&&activeOwner===owner(),total:0}}
 function currentAssets(){
  const uid=activeOwner;if(!uid||uid!==owner())return null;
  try{
   const epoch=Number(window.__mmhSessionEpochV1239)||0;
   const verified=window.mmhAnalyzeCashBalanceV299?.(uid);
   if(!verified||verified.owner!==uid||verified.verified!==true||!Number.isFinite(verified.usd))return null;
   const cash=window.mmhvaultCashUSD,invest=window.mmhDashboardHeldInvestmentUSD,receivable=window.mmhDashboardReceivableUSD;
   if([cash,invest,receivable].some(fn=>typeof fn!=='function'))return null;
   const parts=[cash(),invest(),receivable()];
   if(parts.some(n=>typeof n!=='number'||!Number.isFinite(n))||uid!==owner()||uid!==activeOwner||(Number(window.__mmhSessionEpochV1239)||0)!==epoch)return null;
   return parts.reduce((sum,n)=>sum+Math.max(0,n),0);
  }catch(_){return null}
 }
 const effectiveEnd=first=>state.end||shift(first,21);
 function range(first,end){if(!validMonth(first)||!validMonth(end)||end<first)return [];const out=[];let d=first;for(let i=0;i<240&&d<=end;i++){out.push(d);d=shift(d,1)}return out}
 function monthlyValues(date){
   const amounts=state.months[date]||{},currencies=state.monthCurrencies[date]||{},result={};
   for(const f of FIELDS){
    const enabled=!f.base||!state.disabledBase.includes(f.key);
    const amount=enabled?(Object.prototype.hasOwnProperty.call(amounts,f.key)?amounts[f.key]:(f.base?state.base[f.key]:0)):0;
    const currency=currencies[f.key]||(f.base?state.baseCurrencies[f.key]:f.ccy);
    result[f.key]={amount,currency};
   }
   for(const item of state.customItems)result[item.key]={
    amount:Object.prototype.hasOwnProperty.call(amounts,item.key)?amounts[item.key]:item.amount,
    currency:currencies[item.key]||item.currency
   };
   return result;
  }
  function calcBreakdown(values,fx){
   let invalidCcy='',incomeU=0,personalU=0,familyU=0,extraU=0;
   for(const f of allFields()){
    const v=values[f.key],amount=toUSD(Number(v?.amount),v?.currency,fx);
    if(!Number.isFinite(amount)){invalidCcy=v?.currency||f.ccy;continue}
    if(f.type==='income')incomeU+=amount;
    else if(f.type==='personal')personalU+=amount;
    else if(f.type==='family')familyU+=amount;
    else extraU+=amount;
   }
   const expenseU=personalU+familyU+extraU;
   return {incomeU,personalU,familyU,extraU,expenseU,net:incomeU-expenseU,invalidCcy};
  }
  function calculate(){
  const first=startKey(),end=effectiveEnd(first),marketRates=ratesNow(),fx=exchangeRates(),worth=assets(),dates=range(first,end);
  let total=worth.total,invalidCcy='';
  const rows=worth.ready?dates.map(date=>{
   const v=monthlyValues(date),parts=calcBreakdown(v,fx);
   if(parts.invalidCcy)invalidCcy=parts.invalidCcy;
   total+=Number.isFinite(parts.net)?parts.net:0;
   return {date,v,...parts,total};
  }):[];
  const defaultValues=monthlyValues('__none__'),normal=calcBreakdown(defaultValues,fx);
  if(normal.invalidCcy)invalidCcy=normal.invalidCcy;
  return {first,end,fx,marketRates,worth,rows,normal,valid:!!worth.ready&&!!rows.length&&!invalidCcy,invalidCcy,tooLong:!!(validMonth(end)&&end>=first&&shift(first,239)<end)};
 }
 // Daily salary is an earned-by-time estimate, NEVER an additional cash asset or ledger entry.
 function dailyInfo(chosen=''){
  const today=new Date(),current=monthKey(today);
  const selected=validMonth(chosen)&&chosen<=current?chosen:current;
  const [year,month]=selected.split('-').map(Number);
  const count=new Date(year,month,0).getDate();
  // As requested, credit a day only after it has finished in local time.
  const completed=selected<current?count:Math.max(0,Math.min(count,today.getDate()-1));
  const overrides=state?.months?.[selected]||{},ccyOverrides=state?.monthCurrencies?.[selected]||{};
  const hasOwn=Object.prototype.hasOwnProperty.call(overrides,'salary');
  const amount=state.disabledBase.includes('salary')?0:(hasOwn?Number(overrides.salary):Number(state?.base?.salary||0));
  const currency=ccyOverrides.salary||state?.baseCurrencies?.salary||'USD';
  const fx=exchangeRates(),salaryU=toUSD(amount,currency,fx);
  return {selected,current,count,completed,amount,currency,salaryU,
   earned:amount*completed/count,earnedU:salaryU*completed/count,daily:amount/count,
   pct:completed/count*100,hasOwn,valid:Number.isFinite(salaryU)};
 }
 function dailyMoney(n,c){const mark=CURRENCY_MARKS[c]||c;return `${mark}${mark===c?' ':''}${fmt(n)}`}
 function salaryIsConfigured(month=''){
  if(!activeOwner||!state?.salaryConfigured||state.disabledBase.includes('salary'))return false;
  const d=dailyInfo(month);return Number.isFinite(d.amount)&&d.amount>0;
 }
 function syncDailyPanelVisibility(){
  const root=el(ROOT),panel=el('fc-day-panel');if(!root)return;
  if(!salaryIsConfigured(state?.dailyMonth)) {panel?.remove();return}
  if(!panel)root.querySelector('.fc-stats')?.insertAdjacentHTML('afterend',dailyPanelHTML());
 }
 function dailyPanelHTML(){
  const d=dailyInfo(state.dailyMonth),min='2020-01';
  return `<section class="fc-panel fc-day-panel" id="fc-day-panel">
   <div class="fc-day-head"><div><div class="fc-day-title"><span class="fc-day-trophy" aria-hidden="true">🏆</span><h2>${tr('Daily salary progress','每日工资成就进度')}</h2></div><p class="fc-muted">${tr('Each completed day adds one day of estimated salary. This is not money actually received.','每完整度过一天，就累计一天的预计工资；不是实际已到账金额。')}</p></div>
   <div class="fc-field fc-day-picker"><span>${tr('View month','查看月份')}</span>${monthChoice(range(min,d.current).reverse(),'daily',d.selected,tr('View month','查看月份'))}${iconButton('edit',tr('Salary for the selected month','所选月份工资'),'data-fc-open-modal="daily"')}</div></div>
   <div class="fc-day-content"><div class="fc-day-gauge" id="fc-day-gauge" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="${esc(tr('Completed month progress','月度完成进度'))}"><div class="fc-day-gauge-core"><strong id="fc-day-pct">0%</strong><small>${tr('completed','已完成')}</small></div></div>
   <div class="fc-day-main"><small>${tr('Estimated salary earned for completed days','已完成天数的预计累计工资')}</small><strong id="fc-day-earned">—</strong><p id="fc-day-earned-u" class="fc-muted">—</p><div class="fc-day-motivation" id="fc-day-motivation">—</div></div>
   <div class="fc-day-info"><div><small>${tr('Monthly salary','本月工资')}</small><strong id="fc-day-monthly">—</strong></div><div><small>${tr('Days in month','本月天数')}</small><strong id="fc-day-length">—</strong></div><div><small>${tr('Completed days','已度过天数')}</small><strong id="fc-day-days">—</strong></div><div><small>${tr('Earned per day','每日累计')}</small><strong id="fc-day-daily">—</strong></div></div></div>
   <div class="fc-day-bar-row"><div class="fc-day-bar" role="presentation"><i id="fc-day-bar-fill"></i></div><strong id="fc-day-fraction">—</strong></div>
   <div class="fc-day-milestones" id="fc-day-milestones"></div>
   <p class="fc-day-disclaimer">${tr('Progress uses the device’s local calendar and counts completed days only. Historic months without saved salary overrides use your current regular salary. Display equivalents use current scenario FX; this estimate never modifies Dashboard assets, transactions or Supabase.','进度按设备当地日历计算，只计已经完整结束的日期。未单独保存工资的历史月份按当前常规工资估算；显示币种的换算使用当前模拟汇率。本卡片不会修改 Dashboard 总资产、Transactions 或 Supabase。')}</p>
  </section>`;
 }
 function setText(id,value){const e=el(id);if(e)e.textContent=value}
 function updateDailyPanel(){
  const root=el('fc-day-panel');if(!root||!state)return;
  const d=dailyInfo(state.dailyMonth),fx=exchangeRates(),p=Number.isFinite(d.pct)?d.pct:0;
  const gauge=el('fc-day-gauge');if(gauge){gauge.style.setProperty('--fc-day-progress',`${p}%`);gauge.setAttribute('aria-valuenow',String(Math.round(p)))}
  setText('fc-day-pct',`${p.toFixed(1)}%`);
  setText('fc-day-earned',dailyMoney(d.earned,d.currency));
  const dayEquivalent=d.valid?displayMoney(d.earnedU,fx):'—';
  setText('fc-day-earned-u',dayEquivalent!=='—'?tr('Approx. ','约 ')+dayEquivalent:tr('Exchange rate unavailable','汇率暂不可用'));
  setText('fc-day-monthly',dailyMoney(d.amount,d.currency));
  setText('fc-day-length',`${d.count} ${tr('days','天')}`);
  setText('fc-day-days',`${d.completed} / ${d.count}`);
  setText('fc-day-daily',dailyMoney(d.daily,d.currency)+tr(' / day',' / 天'));
  setText('fc-day-fraction',`${d.completed} / ${d.count} · ${p.toFixed(1)}%`);
  setText('fc-day-motivation',d.completed===0?tr('Your journey begins today.','今天开始新的积累！'):d.completed>=d.count?tr('🏆 Month complete!','🏆 本月已全部完成！'):tr('✨ Another day of progress.','✨ 又完成了一天的积累！'));
  const fill=el('fc-day-bar-fill');if(fill)fill.style.width=`${p}%`;
  const milestones=el('fc-day-milestones');if(milestones){
   const nums=[1,Math.ceil(d.count/3),Math.ceil(2*d.count/3),d.count].filter((n,i,a)=>a.indexOf(n)===i);
   milestones.innerHTML=nums.map(day=>`<div class="${day<=d.completed?'done':''}"><b>${tr('Day ','第')}${day}${tr('','天')}</b><small>${esc(dailyMoney(d.amount*day/d.count,d.currency))}</small></div>`).join('');
  }
  const salaryBox=root.querySelector(`input[data-fc-month="${d.selected}"][data-fc-field="salary"]`);
  if(salaryBox&&document.activeElement!==salaryBox)salaryBox.value=d.amount;
  // Monthly salary may change elsewhere. Update the inherited currency chip on the next full rerender.
 }
 function dashboardDailyHTML(){return `<section class="mmh-daily-mini-v13" id="mmhDailyDashboardV13" aria-label="${esc(tr('Daily salary progress','每日工资进度'))}">
  <div class="mmh-daily-mini-top"><div><span class="mmh-daily-mini-overline">✦ ${tr('DAILY PROGRESS','每日进度')}</span><h2>🏆 ${tr('Another day, another step','每天积累一点')}</h2><p>${tr('Estimated salary for completed days this month','本月已完整度过天数的预计累计工资')}</p></div><button type="button" data-mmh-open-daily="1">${tr('View in Future Planner →','查看详细进度 →')}</button></div>
  <div class="mmh-daily-mini-main"><div><small>${tr('Earned by completed days','已累计预计工资')}</small><strong id="mmhDailyDashEarnedV13">—</strong><em id="mmhDailyDashRateV13">—</em></div><div class="mmh-daily-mini-pct"><strong id="mmhDailyDashPctV13">—</strong><small id="mmhDailyDashDaysV13">—</small></div></div>
  <div class="mmh-daily-mini-bar" aria-hidden="true"><i id="mmhDailyDashBarV13"></i></div>
  <div class="mmh-daily-mini-bottom"><span id="mmhDailyDashMonthV13">—</span><span>${tr('Estimate only · not received cash','仅为预计进度 · 非实际到账')}</span></div>
 </section>`}
 function updateDashboardDaily(){
  if(!state||!activeOwner||!salaryIsConfigured())return;
  const d=dailyInfo(),percent=d.pct.toFixed(1);
  setText('mmhDailyDashEarnedV13',dailyMoney(d.earned,d.currency));
  setText('mmhDailyDashRateV13',tr('Daily ','每天 ')+dailyMoney(d.daily,d.currency)+(d.valid?' · ≈ '+usd(d.earnedU):''));
  setText('mmhDailyDashPctV13',percent+'%');
  setText('mmhDailyDashDaysV13',`${d.completed} / ${d.count} ${tr('days','天')}`);
  setText('mmhDailyDashMonthV13',monthLabel(d.current));
  const bar=el('mmhDailyDashBarV13');if(bar)bar.style.width=`${d.pct}%`;
 }
 // Do not surface forecast values on the Dashboard.
 function mountDashboardDaily(){el('mmhDailyDashboardV13')?.remove()}
 let dashboardObserver=null;
 function watchDashboard(){
  const host=el('mmhPremiumDashboardV500');if(!host)return;
  if(!dashboardObserver){dashboardObserver=new MutationObserver(()=>{if(el('dashboard')?.classList.contains('active'))mountDashboardDaily()});dashboardObserver.observe(host,{childList:true})}
  mountDashboardDaily();
 }
 // A single compact money input: only the symbol is visible until activated.
 function currencyPickerHTML(kind,code,codes,label){
  const flag=window.MMHCurrencyPickerV3?.flag?.(code)||'',selected=kind==='view'?viewChoice:code;
  const displayLabel=flag+code+(kind==='view'&&selected==='GLOBAL'?' · '+tr('Default','默认'):'');
  return `<details class="fc-shared-picker ${kind==='view'?'fc-view-picker':''}" data-fc-picker-kind="${kind}" ${kind==='view'?'id="fc-view-picker"':''}><summary class="${['field','draft'].includes(kind)?'fc-currency-trigger':''}" aria-label="${esc(label+' · '+displayLabel)}" title="${esc(label)}"><span>${esc(displayLabel)}</span><span aria-hidden="true">⌄</span></summary><div class="fc-shared-menu mmh-shared-currency-v3"><label>${esc(tr('Search currencies','搜索币种'))}</label><input type="search" autocomplete="off" aria-label="${esc(tr('Search currencies','搜索币种'))}" placeholder="${esc(tr('Currency code or name','币种代码或名称'))}"><div class="ap-currency-list-v2"></div><select hidden aria-hidden="true" tabindex="-1">${codes.map(c=>`<option value="${c}"${c===selected?' selected':''}>${c==='GLOBAL'?esc(tr('Follow default','跟随默认币种')):c}</option>`).join('')}</select></div></details>`;
 }
 function setupCurrencyPicker(picker){
  const group=picker.querySelector('.fc-shared-menu'),select=group.querySelector('select'),search=group.querySelector('input'),list=group.querySelector('.ap-currency-list-v2'),label=picker.querySelector('summary').getAttribute('aria-label');
  search.value='';
  if(window.MMHCurrencyPickerV3?.render){try{window.MMHCurrencyPickerV3.render({select,search,list,group,label});return}catch(error){console.warn('[MMHVAULT Forecast] shared picker unavailable',error)}}
  const render=()=>{const q=search.value.trim().toLocaleLowerCase();list.replaceChildren();for(const o of select.options){const name=o.value==='GLOBAL'?tr('Follow default','跟随默认币种'):currencyName(o.value);if(![o.value,name,o.value==='GLOBAL'?'Follow default':''].join(' ').toLocaleLowerCase().includes(q))continue;const b=document.createElement('button');b.type='button';b.dataset.apCurrency=o.value;b.setAttribute('aria-pressed',String(o.value===select.value));const a=document.createElement('span'),n=document.createElement('span');a.textContent=o.value==='GLOBAL'?name:o.value;n.textContent=o.value==='GLOBAL'?'':name;b.append(a,n);list.append(b)}};
  search.oninput=render;render();
 }
 function syncForecastOverlay(){const overlay=el(ROOT)?.querySelector('.fc-dialog-overlay');if(!overlay||typeof overlay.showPopover!=='function')return;const notice=el('mmhVaultDialogV449'),blocked=!!notice?.classList.contains('show');if(!overlay.hasAttribute('popover'))overlay.setAttribute('popover','manual');if(blocked){if(overlay.matches(':popover-open'))overlay.hidePopover();}else if(active()&&!overlay.matches(':popover-open'))overlay.showPopover();if(notice&&notice!==forecastNoticeNode){forecastNoticeObserver?.disconnect();forecastNoticeNode=notice;forecastNoticeObserver=new MutationObserver(syncForecastOverlay);forecastNoticeObserver.observe(notice,{attributes:true,attributeFilter:['class']});}}
 let forecastNoticeNode=null,forecastNoticeObserver=null;
 function forecastMessage(...args){const result=window.mmhVaultMessageV740?.(...args);syncForecastOverlay();return result}
 async function forecastConfirm(...args){const promise=window.mmhVaultConfirmV740(...args);syncForecastOverlay();try{return await promise}finally{syncForecastOverlay()}}
 function positionForecastPicker(picker){
  const group=picker.querySelector('.fc-shared-menu,.fc-choice-menu'),trigger=picker.querySelector('summary');if(!group||!trigger)return;
  const box=trigger.getBoundingClientRect(),vv=window.visualViewport,x0=vv?.offsetLeft||0,y0=vv?.offsetTop||0,vw=vv?.width||document.documentElement.clientWidth,vh=vv?.height||window.innerHeight,edge=12,gap=5,w=Math.max(0,Math.min(picker.matches('.fc-shared-picker')?310:picker.matches('.fc-date-part-r5')?Math.max(112,box.width):220,vw-2*edge)),below=y0+vh-box.bottom-edge-gap,above=box.top-y0-edge-gap,up=below<200&&above>below,h=Math.max(0,Math.min(360,up?above:below));
  if(typeof group.showPopover!=='function'){group.classList.remove('fc-floating-menu');picker.classList.toggle('fc-picker-up',up);return}
  group.classList.add('fc-floating-menu');group.setAttribute('popover','manual');group.style.setProperty('--fc-menu-w',w+'px');group.style.setProperty('--fc-menu-x',Math.max(x0+edge,Math.min(x0+vw-w-edge,box.right-w))+'px');group.style.setProperty('--fc-menu-h',h+'px');group.style.setProperty('--fc-menu-y',Math.max(y0+edge,box.bottom+gap)+'px');
  if(!group.matches(':popover-open'))group.showPopover();
  const actual=group.getBoundingClientRect().height;group.style.setProperty('--fc-menu-y',Math.max(y0+edge,Math.min(y0+vh-edge-actual,up?box.top-gap-actual:box.bottom+gap))+'px');
 }
 function hideForecastPicker(p){const group=p.querySelector('.fc-shared-menu,.fc-choice-menu');if(group?.hasAttribute('popover')){if(group.matches(':popover-open'))group.hidePopover();group.removeAttribute('popover');}group?.classList.remove('fc-floating-menu');p.classList.remove('fc-picker-up');}
 function closeForecastPickers(except=null){el(ROOT)?.querySelectorAll('.fc-shared-picker[open],.fc-choice-picker[open]').forEach(p=>{if(p!==except){hideForecastPicker(p);p.open=false}})}
 function pairField(label,fieldKey,value,currency,where,date='',placeholder=''){
  const isBase=where==='base',inputId=`fc-${isBase?'base':'month'}-${fieldKey}${date?'-'+date:''}`;
  const data=isBase?`data-fc-base="${fieldKey}"`:`data-fc-month="${date}" data-fc-field="${fieldKey}"`;
  const groupData=isBase?`data-fc-base-ccy="${fieldKey}"`:`data-fc-month-ccy="${date}" data-fc-ccy-field="${fieldKey}"`;
  return `<div class="fc-field"><label for="${inputId}">${esc(label)}</label><div class="fc-money-pair" ${groupData} data-fc-currency="${currency}">${currencyPickerHTML('field',currency,CURRENCIES,tr('Currency','币种'))}<input id="${inputId}" type="number" min="0" max="1000000000000" step="any" inputmode="decimal" ${data} value="${esc(value)}" placeholder="${esc(placeholder)}" aria-label="${esc(label+' · '+unitName(currency))}"></div></div>`;
 }
 function rowField(date,f,over,ccyOver){
  const own=Object.prototype.hasOwnProperty.call(over,f.key);
  const ccy=ccyOver[f.key]||(f.base?baseCurrency(f):f.ccy);
  let ph=f.base?baseAmount(f):0;
  const orig=f.base?baseCurrency(f):f.ccy;
  if(ccy!==orig){const converted=convert(ph,orig,ccy,exchangeRates());if(Number.isFinite(converted))ph=Number(converted.toFixed(2))}
  return pairField(fieldLabel(f),f.key,own?over[f.key]:'',ccy,'month',date,ph);
 }
 function monthHtml(date,i,editable=true){
  const overrides=state.months[date]||{},ccys=state.monthCurrencies[date]||{};
  const active=regularFields();
  const monthGroup=(type)=>{const income=type==='income',set=active.filter(f=>income?f.type==='income':f.type!=='income');
   return `<div class="fc-month-category"><div class="fc-month-category-head"><span class="fc-month-category-dot ${income?'is-income':'is-expense'}"></span><strong>${income?tr('Income','收入'):tr('Expenses & transfers','支出与转账')}</strong></div><div class="fc-month-category-fields">${set.map(f=>rowField(date,f,overrides,ccys)).join('')||'<span class="fc-month-empty">—</span>'}</div></div>`;
  };
  const regularInputs=monthGroup('income')+monthGroup('expense');
  const extraInputs=FIELDS.filter(f=>!f.base).map(f=>rowField(date,f,overrides,ccys)).join('');
  const hasExtraChanges=FIELDS.some(f=>!f.base&&(Object.prototype.hasOwnProperty.call(overrides,f.key)||Object.prototype.hasOwnProperty.call(ccys,f.key)));
  return `<div class="fc-month" data-fc-card="${date}"><div class="fc-month-detail-summary"><div class="fc-month-name">${esc(monthLabel(date))}<small>${tr('Month ','第')}${i+1}${tr('','个月')}</small></div><div class="fc-month-data"><small>${tr('Projected total income','预计总收入')}</small><strong data-fc-income="${date}">—</strong></div><div class="fc-month-data"><small>${tr('Projected total expenses','预计总支出')}</small><strong class="fc-cost" data-fc-spending="${date}">—</strong></div><div class="fc-month-net"><small>${tr('Projected monthly change','预计当月净变化')}</small><strong data-fc-net="${date}">—</strong><em class="fc-native" data-fc-month-rate="${date}">—</em></div><div class="fc-month-total"><small>${tr('Projected cumulative net','预计累计净额')}</small><strong data-fc-total="${date}">—</strong></div><div class="fc-month-total"><small>${tr('Projected month-end assets','预计月末总资产')}</small><strong data-fc-ending="${date}">—</strong></div></div>${editable?'':`<div class="fc-period-r2" data-fc-period="${date}"></div>`}${editable?`<div class="fc-month-fields"><div class="fc-month-hint">${tr('Changes here apply to this month only. Leave a value blank to use the regular amount.','这里的调整仅用于本月，留空将沿用常规金额。')}</div>
     <div class="fc-month-category-grid">${regularInputs}</div>
     <details class="fc-month-additional"${hasExtraChanges?' open':''}><summary><span class="fc-additional-icon" aria-hidden="true">＋</span><span class="fc-additional-title">${tr('Bonuses & extra spending','奖金与额外支出')}</span><span class="fc-additional-hint">${tr('Optional','可选')}</span><span class="fc-additional-chevron" aria-hidden="true">⌄</span></summary><div class="fc-month-additional-fields">${extraInputs}</div></details>
     <div class="fc-month-extra" data-fc-extra-note="${date}">—</div><div class="fc-month-actions"><button type="button" class="fc-btn alt" data-fc-clear-month="${date}">${tr('Clear month changes','清除本月调整')}</button></div></div>`:`<p class="fc-month-extra" data-fc-extra-note="${date}">—</p>`}</div>`;
 }
 function planCategoryChoices(group){
  if(!activeOwner||activeOwner!==owner())return null;
  try{const all=window.MMHV11HierarchyLive?.readFuturePlanCategories?.(activeOwner);
   return Array.isArray(all)?all.filter(x=>x.direction===(group==='income'?'Income':'Expense')&&typeof x.key==='string'&&x.key.length<=8192&&typeof x.label==='string'&&x.label.length<=4096):null;
  }catch{return null}
 }

 function availablePlanPaths(group){
  const all=planCategoryChoices(group);
  if(all===null)return null;
  const used=new Set(state.customItems.map(x=>x.pathKey).filter(Boolean));
  return all.filter(x=>!used.has(x.key)).flatMap(x=>{
   try{
    const ids=JSON.parse(x.key);
    if(!Array.isArray(ids)||ids.length<3||!ids.every(v=>typeof v==='string'&&v.length))return [];
    const labels=Array.isArray(x.labels)?x.labels:x.label.split(' — ');
    if(labels.length!==ids.length-1||!labels.every(v=>typeof v==='string'&&v.length))return [];
    return [{...x,ids,labels}];
   }catch{return []}
  });
 }
 function pathStarts(ids,prefix){return prefix.length<=ids.length&&prefix.every((v,i)=>v===ids[i])}
 function planLevel(rows,prefix){
  const matches=rows.filter(x=>pathStarts(x.ids,prefix)),leaf=matches.find(x=>x.ids.length===prefix.length),nodes=new Map();
  const depth=prefix.length===0?1:prefix.length;
  for(const x of matches){
   if(x.ids.length<=depth)continue;
   const key=JSON.stringify(x.ids.slice(0,depth+1));
   if(!nodes.has(key))nodes.set(key,{key,label:x.labels[depth-1]});
  }
  return {leaf,nodes:[...nodes.values()],trail:prefix.length&&matches[0]?matches[0].labels.slice(0,prefix.length-1):[]};
 }
 function clearPlanDraft(){planDraft=null;planPath=null}
 function beginPlanDraft(mode){planPath=[];planDraft={mode,step:1,name:'',amount:'',currency:validCcy(state.viewCurrency)?state.viewCurrency:'USD'}}
 function wizardRender(selector){closeForecastPickers();layout();const body=el(ROOT)?.querySelector('.fc-dialog-body');if(body)body.scrollTop=0;el(ROOT)?.querySelector(selector||'.fc-wizard-heading-r5')?.focus({preventScroll:true})}
 function categoryPickerHTML(group){
  const rows=availablePlanPaths(group),message=rows===null?tr('Classifications loading or unavailable.','分类正在加载或暂不可用。'):tr('No unused active classifications','暂无未添加的有效分类');
  return '<div class="fc-category-add-r3"><button type="button" class="fc-btn fc-category-open-r3" data-fc-category-toggle="1"'+(!rows?.length?' disabled':'')+'>＋ '+esc(tr('Add from categories','从分类添加'))+'</button>'+(!rows?.length?'<small>'+esc(message)+'</small>':'')+'</div>';
 }
 function wizardHTML(){
  const d=planDraft,level=planLevel(availablePlanPaths(planGroup)||[],planPath||[]),match=level.leaf;
  const groupLabel=planGroup==='income'?tr('Income','收入'):tr('Expenses','支出');
  const label=d.mode==='category'?(match?.label||level.trail.join(' › ')):d.name;
  const steps=[tr('Choose item','选择项目'),tr('Details','填写金额'),tr('Confirm','确认添加')];
  const progress='<div class="fc-wizard-steps-r5">'+steps.map((v,i)=>'<div class="fc-wizard-step-r5" data-state="'+(i+1===d.step?'active':i+1<d.step?'done':'pending')+'" '+(i+1===d.step?'aria-current="step"':'')+'><b>'+(i+1<d.step?'✓':i+1)+'</b><span>'+esc(v)+'</span></div>').join('')+'</div>';
  let content='';
  if(d.step===1&&d.mode==='category'){
   content='<p class="fc-wizard-hint-r5">'+esc(tr('Choose the full classification path.','请选择完整的分类路径。'))+'</p>'+(level.trail.length?'<div class="fc-category-trail-r3">'+level.trail.map(esc).join(' › ')+'</div>':'')+(level.nodes.length?'<input type="search" class="fc-category-search-r4" data-fc-category-search="1" aria-label="'+esc(tr('Search classifications','搜索分类'))+'" placeholder="'+esc(tr('Search classifications','搜索分类'))+'"><div class="fc-category-list-r3">'+level.nodes.map(n=>'<button type="button" class="fc-category-node-r3" data-fc-category-nav="'+esc(n.key)+'"><span>'+esc(n.label)+'</span><span aria-hidden="true">›</span></button>').join('')+'</div><small data-fc-category-empty hidden>'+esc(tr('No matching classifications','没有匹配的分类'))+'</small>':!match?'<p>'+esc(tr('Classification no longer available','分类已不可用'))+'</p>':'');
  }else if(d.step===1){
   content='<label class="fc-wizard-field-r5"><span>'+esc(tr('Item name','项目名称'))+'</span><input data-fc-wizard-name="1" maxlength="48" type="text" value="'+esc(d.name)+'" placeholder="'+esc(tr('Enter item name','填写项目名称'))+'"></label>';
  }else if(d.step===2){
   content='<div class="fc-wizard-summary-r5"><small>'+esc(groupLabel)+'</small><strong>'+esc(label)+'</strong></div><div class="fc-wizard-field-r5">'+esc(tr('Monthly amount','每月金额'))+'</div><div class="fc-money-pair fc-wizard-money-r5">'+currencyPickerHTML('draft',d.currency,CURRENCIES,tr('Currency','币种'))+'<input type="number" min="0" max="1000000000000" step="any" inputmode="decimal" data-fc-wizard-amount="1" value="'+esc(d.amount)+'" placeholder="0.00" aria-label="'+esc(tr('Monthly amount','每月金额'))+'"></div>';
  }else{
   content='<div class="fc-wizard-summary-r5"><small>'+esc(groupLabel)+'</small><strong>'+esc(label)+'</strong><small>'+esc(tr('Monthly amount','每月金额'))+'</small><strong class="fc-wizard-total-r5">'+esc(d.currency+' '+fmt(Number(d.amount)))+'</strong></div><p class="fc-wizard-hint-r5">'+esc(tr('This item is added only to Future Assets.','此项目仅添加到未来资产规划。'))+'</p>';
  }
  return '<div class="fc-plan-editor-r3 fc-plan-picker-r4 fc-wizard-r5">'+progress+'<div class="fc-category-panel-r3"><h3 class="fc-wizard-heading-r5" tabindex="-1">'+esc(d.step===1?(d.mode==='category'?tr('Choose a classification','选择分类'):tr('Enter item name','填写项目名称')):d.step===2?tr('Enter monthly amount','填写每月金额'):tr('Review item','确认项目'))+'</h3><div class="fc-wizard-context-r5">'+esc(groupLabel)+'</div>'+content+'<p class="fc-warning" data-fc-wizard-error role="status" hidden></p></div></div>';
 }
 function wizardError(){const error=el(ROOT)?.querySelector('[data-fc-wizard-error]');if(error){error.hidden=false;error.textContent=tr('Check the selected item and amount.','请检查所选项目及金额。')}}
 function wizardFooter(){const d=planDraft;return '<button type="button" class="fc-btn" data-fc-wizard-back="1">'+esc(tr('Back','返回'))+'</button><button type="button" class="fc-btn fc-save-primary" data-fc-wizard-next="1">'+esc(d.step===3?tr('Add to plan','确认添加'):tr('Next','下一步'))+'</button>'}
 function planEditorHTML(){
  const tabs=['income','expense'].map(group=>{const income=group==='income',count=regularFields().filter(f=>income?f.type==='income':f.type!=='income').length;return '<button type="button" class="fc-plan-tab-r3" data-fc-plan-group="'+group+'" aria-pressed="'+(group===planGroup)+'"><span>'+esc(income?tr('Income','收入'):tr('Expenses','支出'))+'</span><small>'+count+'</small></button>'}).join('');
  if(planDraft)return wizardHTML();
  return '<div class="fc-plan-editor-r3 fc-plan-list-r4"><div class="fc-plan-tabs-r3" role="group" aria-label="'+esc(tr('Plan categories','规划分类'))+'">'+tabs+'</div><div class="fc-regular-grid">'+regularEditorHTML(planGroup)+'</div></div>';
 }
 function regularEditorHTML(group){
   const income=group==='income',items=regularFields().filter(f=>income?f.type==='income':f.type!=='income');
   return `<div class="fc-regular-group ${income?'fc-group-income':'fc-group-expense'}"><div class="fc-plan-toolbar-r4">${categoryPickerHTML(group)}<button type="button" class="fc-btn fc-category-open-r3 fc-manual-open-r5" data-fc-add="${group}">＋ ${tr('Add manual item','添加自定义项目')}</button></div><div class="fc-plan-column-r4"><span>${tr('Choose category','分类')}</span><span>${tr('Monthly amount','每月金额')}</span></div>
    <div class="fc-regular-list">${items.length?items.map((f,i)=>{
     const custom=!FIELD[f.key],label=fieldLabel(f);
     const item=custom?state.customItems.find(x=>x.key===f.key):null;
     const parts=item?.pathKey?label.split(' — ').filter(Boolean):[label];
     const heading=custom&&!item?.pathKey?`<input type="text" maxlength="48" class="fc-regular-name" data-fc-label="${esc(f.key)}" aria-label="${esc(tr('Item name','项目名称'))}" value="${esc(label)}">`:`<span class="fc-regular-title">${esc(parts.at(-1)||label)}</span>${parts.length>1?`<small class="fc-plan-path-r4">${esc(parts.slice(0,-1).join(' › '))}</small>`:''}`;
     return `<div class="fc-regular-item" data-fc-regular-item="${esc(f.key)}"><div class="fc-regular-label">${heading}</div><div class="fc-regular-entry">${pairField(label,f.key,baseAmount(f),baseCurrency(f),'base')}</div><div class="fc-order-r3">${iconButton('up',tr('Move up','上移'),'data-fc-order="up" data-fc-order-key="'+esc(f.key)+'"'+(i===0?' disabled':''))}${iconButton('down',tr('Move down','下移'),'data-fc-order="down" data-fc-order-key="'+esc(f.key)+'"'+(i===items.length-1?' disabled':''))}</div><button type="button" class="fc-remove-item" data-fc-remove="${esc(f.key)}" aria-label="${esc(tr('Remove ','删除')+label)}" title="${esc(tr('Remove item','删除项目'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/></svg></button></div>`;
    }).join(''):`<p class="fc-regular-empty">${tr('No items yet. Add one below.','暂无项目，可点击下方添加。')}</p>`}</div>
    </div>`;
  }
  function rateField(c){return `<label class="fc-field"><span>1 U = ${c}</span><input type="number" data-fc-rate="${c}" min="0.000000000001" max="100000000" step="any" inputmode="decimal" placeholder="${esc(ratesNow()[c]||'—')}" value="${esc(state.fxOverrides[c]??(c==='THB'?state.rate:null)??'')}"></label>`}
 const fcIcons={up:'<path d="m6 15 6-6 6 6"/>',down:'<path d="m6 9 6 6 6-6"/>',next:'<path d="m10 5 7 7-7 7"/>',summary:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 16v-4M12 16V8M17 16v-6"/>',edit:'<path d="M13 6l5 5M4 20l4-1 12-12-4-4L4 15z"/>',eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',list:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 9v11M3 14h18"/>',fx:'<path d="M3 7h17l-4-4m4 14H3l4 4M20 7l-4 4M3 17l4-4"/>',goal:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',back:'<path d="m14 5-7 7 7 7"/>'};
 function iconButton(icon,label,attrs){return `<button type="button" class="fc-icon-btn" title="${esc(label)}" aria-label="${esc(label)}" ${attrs}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${fcIcons[icon]}</svg></button>`}
 function monthChoice(dates,kind='selected',value=selectedMonth,label=tr('Edit month','调整月份')){return `<details class="fc-choice-picker" data-fc-date-picker="${kind}"><summary aria-label="${esc(label)}">${esc(monthLabel(value))} <span aria-hidden="true">⌄</span></summary><div class="fc-choice-menu">${dates.map(date=>`<button type="button" data-fc-choose-month="${date}" aria-pressed="${date===value}">${esc(monthLabel(date))}${date===value?' ✓':''}</button>`).join('')}</div></details>`}

 function datePartChoice(dates,part,value,label,format){
  const selected=dates.find(d=>part==='year'?d.slice(0,4)===value:d.slice(5)===value);
  const display=format(value);
  return `<details class="fc-choice-picker fc-date-part-r5" data-fc-date-picker="selected-${part}"><summary aria-label="${esc(label+': '+display)}"><span class="fc-date-value-r5">${esc(display)}</span><span aria-hidden="true">⌄</span></summary><div class="fc-choice-menu">${dates.map(date=>`<button type="button" data-fc-choose-month="${esc(date)}" aria-pressed="${date===selected}"><span>${esc(format(part==='year'?date.slice(0,4):date.slice(5)))}</span><span aria-hidden="true">${date===selected?'✓':''}</span></button>`).join('')}</div></details>`;
 }
 function forecastDateControls(dates){
  if(!dates.length||!dates.includes(selectedMonth))return '';
  const [year,month]=selectedMonth.split('-'),years=[...new Set(dates.map(d=>d.slice(0,4)))],months=dates.filter(d=>d.startsWith(year+'-'));
  const yearDates=years.map(y=>dates.includes(y+'-'+month)?y+'-'+month:dates.find(d=>d.startsWith(y+'-')));
  const i=dates.indexOf(selectedMonth),yearLabel=v=>v+(isZh()?'年':''),monthText=v=>isZh()?Number(v)+'月':new Date(2000,Number(v)-1,1).toLocaleDateString(language()==='my'?'my-MM':'en-US',{month:'short'});
  return `<div class="fc-date-controls-r3">${iconButton('back',tr('Previous month','上个月'),'data-fc-month-step="-1"'+(i===0?' disabled':''))}${datePartChoice(yearDates,'year',year,tr('Year','年份'),yearLabel)}${datePartChoice(months,'month',month,tr('Month of year','月份'),monthText)}${iconButton('next',tr('Next month','下个月'),'data-fc-month-step="1"'+(i===dates.length-1?' disabled':''))}</div>`;
 }
 function summaryHTML(dates){return `<div class="fc-summary-controls-r3">${forecastDateControls(dates)}<div class="fc-plan-tabs-r3" role="group" aria-label="${esc(tr('Projected income and expense summary','预计收支汇总'))}">${['income','expense'].map(g=>`<button type="button" class="fc-plan-tab-r3" data-fc-summary-group="${g}" aria-pressed="${g===summaryGroup}"><span>${g==='income'?tr('Income','收入'):tr('Expenses','支出')}</span></button>`).join('')}</div></div><div class="fc-period-r2 fc-summary-period-r3" data-fc-period="${esc(selectedMonth)}"></div>`}
 function monthTable(dates){
  const net=tr('Projected net change','预计净变化'),total=tr('Projected cumulative net','预计累计净额'),ending=tr('Projected month-end assets','预计月末总资产');
  return `<div class="fc-month-overview" tabindex="0"><table><thead><tr><th scope="col">${tr('Month','月份')}</th><th scope="col">${net}</th><th scope="col">${total}</th><th scope="col" title="${esc(tr('Current assets plus projected cumulative net','当前总资产加预计累计净额'))}">${ending}</th><th scope="col">${tr('Actions','操作')}</th></tr></thead><tbody>${dates.map(date=>`<tr data-fc-overview="${date}"><th scope="row">${esc(monthLabel(date))}</th><td data-fc-overview-net data-label="${esc(net)}">—</td><td data-fc-overview-total data-label="${esc(total)}">—</td><td data-fc-overview-assets data-label="${esc(ending)}">—</td><td><div class="fc-row-actions">${iconButton('eye',tr('View month','查看月份'),'data-fc-month-view="'+date+'"')}${iconButton('edit',tr('Edit month','调整月份'),'data-fc-month-edit="'+date+'"')}</div></td></tr>`).join('')}</tbody></table></div>`}
 function validDraft(){const bad=el(ROOT)?.querySelector('.fc-dialog input:invalid');if(bad){bad.reportValidity?.();bad.focus?.({preventScroll:true});return false}return true}
 function showModal(kind,date='',from=''){if(!validDraft())return;if(kind==='plan'&&modal!=='plan')clearPlanDraft();closeForecastPickers();if(date&&range(startKey(),effectiveEnd(startKey())).includes(date))selectedMonth=date;if(!modal){modalOrigin=from;modalReturn=[]}else if(modal!==kind)modalReturn.push(modal);modal=kind;layout();el(ROOT)?.querySelector('.fc-dialog [data-fc-close-modal]')?.focus({preventScroll:true})}
 function closeModal(back=false){if(!validDraft())return;if(modal==='plan')clearPlanDraft();const next=back?(modalReturn.pop()||''):'',origin=modalOrigin;modal=next;if(!next){modalReturn=[];modalOrigin='';}layout();if(next)el(ROOT)?.querySelector('.fc-dialog [data-fc-close-modal]')?.focus({preventScroll:true});else el(ROOT)?.querySelector(origin||'.fc-head-actions summary')?.focus({preventScroll:true})}
 function dailyEditHTML(){const d=dailyInfo(state.dailyMonth);return `<div class="fc-day-edit"><div class="fc-day-edit-copy"><strong>${tr('Salary for the selected month','所选月份工资')}</strong><small>${tr('Edit just this month, or leave it matching your regular salary. Future forecast months are unchanged.','可单独修改本月工资；未设置时沿用常规工资，不改其他月份。')}</small></div>
   <div class="fc-day-edit-control">${pairField(tr('Monthly salary','本月工资'),'salary',d.amount,d.currency,'month',d.selected,d.amount)}<button class="fc-btn alt fc-day-reset" type="button" data-fc-action="reset-day-salary">${tr('Use regular salary','恢复常规工资')}</button></div></div>`}
 function modalHTML(dates,regular,fx,target){
  if(!modal)return '';
  const title=modal==='daily'?tr('Salary for the selected month','所选月份工资')+' · '+monthLabel(dailyInfo(state.dailyMonth).selected):modal==='plan'?tr('Edit monthly plan','编辑月度计划'):modal==='fx'?tr('Forecast exchange rates','预测换算汇率'):modal==='target'?tr('Savings rate target (%)','目标储蓄率 (%)'):modal==='months'?tr('Month-by-month forecast','逐月资产预测'):modal==='summary'?tr('Projected income and expense summary','预计收支汇总'):monthLabel(selectedMonth);
  const content=modal==='daily'?dailyEditHTML():modal==='plan'?regular:modal==='fx'?fx:modal==='target'?target:modal==='months'?monthTable(dates):modal==='summary'?summaryHTML(dates):`<div id="fc-month-list" class="fc-months">${selectedMonth?monthHtml(selectedMonth,dates.indexOf(selectedMonth),modal==='edit'):''}</div>`;
  return `<div class="fc-dialog-overlay"><section class="fc-dialog" data-fc-dialog-kind="${modal}" role="dialog" aria-modal="true" aria-labelledby="fc-dialog-title"><header class="fc-dialog-header"><div class="fc-row-actions">${modalReturn.length?iconButton('back',tr('Back','返回'),'data-fc-back-modal="1"'):''}<h2 id="fc-dialog-title">${esc(title)}</h2></div>${iconButton('close',tr('Close','关闭'),'data-fc-close-modal="1"')}</header><div class="fc-dialog-body"><p class="fc-warning" id="fc-dialog-warning" role="status" hidden></p>${content}</div><footer class="fc-dialog-footer"><small id="fc-dialog-sync-status" role="status" hidden></small>${modal==='plan'&&planDraft?wizardFooter():''}${['plan','fx','target','edit','daily'].includes(modal)&&!(modal==='plan'&&planDraft)?`<small>${tr('Forecast changes are saved using Save settings.','预测调整通过保存设置生效。')}</small><button type="button" class="fc-btn fc-save-primary" data-fc-action="save">${tr('Save settings','保存设置')}</button>`:''}${modal==='plan'&&planDraft?'':`<button type="button" class="fc-btn" data-fc-close-modal="1">${tr('Done','完成')}</button>`}</footer></section></div>`
 }

 function layout(){
  const root=el(ROOT);if(!root)return;
  if(cloud.status==='account-missing'){closeForecastPickers();root.textContent=statusText();return}
  const first=startKey(),end=effectiveEnd(first),max=shift(first,239),dates=range(first,end);
  const oldOverview=root.querySelector('.fc-dialog .fc-month-overview');if(oldOverview)monthScroll=oldOverview.scrollTop;const dialogScroll=root.querySelector('.fc-dialog-body')?.scrollTop||0;
  if(!dates.includes(selectedMonth)){selectedMonth=dates[0]||'';if(['view','edit','summary'].includes(modal))modal=''}
  const regular=modal==='plan'?planEditorHTML():'';
  const target=`<div class="fc-rate-target"><label for="fc-savings-target">${tr('Savings rate target (%)','目标储蓄率 (%)')}</label><input id="fc-savings-target" type="number" min="0" max="100" step="0.1" inputmode="decimal" value="${state.targetSavingsRate}"></div>`;
  const fx=`<p class="fc-muted">${tr('1 USD/U equals the currency shown. Empty uses the saved Exchange rate if available; otherwise enter a local scenario rate.','每个汇率表示 1 U 兑换多少该币种；留空时使用可用的 Exchange 已保存汇率，否则请填写本地预测汇率。')}</p><div class="fc-fx-grid">${CORE_RATES.map(rateField).join('')}</div><div class="fc-extra-rate"><div class="fc-field"><span>${tr('Other currency','其他币种')}</span>${currencyPickerHTML('rate',extraRate,SCENARIO_CURRENCIES.filter(c=>!CORE_RATES.includes(c)),tr('Other currency','其他币种'))}</div>${rateField(extraRate)}</div>`;
  root.innerHTML=`<div class="fc-wrap"${modal?' inert':''}>
    <header class="fc-head"><div><h1>${tr('Future Assets','未来资产')}</h1><p class="fc-muted">${tr('Independent income and spending plan','独立未来收支规划')}</p></div><div class="fc-head-actions">${currencyPickerHTML('view',state.viewCurrency,['GLOBAL',...viewCodes()],tr('Forecast display currency','预测显示币种'))}${planningLinks()}</div></header>

    <p id="fc-display-warning" class="fc-warning" role="status" hidden></p>
    <div class="fc-stats fc-stats-r2 fc-stats-r3"><div class="fc-stat"><span>${tr('Current Month Total Assets','当月总资产')}</span><strong id="fc-current-assets-r3" title="${esc(tr('Actual Dashboard assets, including receivables','实际总览资产，含应收款'))}">—</strong><small id="fc-assets-status-r3" hidden></small></div><div class="fc-stat"><span>${tr('Projected Monthly Income','预计每月收入')}</span><strong id="fc-start">—</strong></div><div class="fc-stat"><span>${tr('Projected Monthly Expenses','预计每月支出')}</span><strong id="fc-gain">—</strong></div><div class="fc-stat good"><span>${tr('Projected Monthly Net','预计每月净收入')}</span><strong id="fc-saving">—</strong></div><div class="fc-stat"><span>${tr('Projected Ending Assets','预计期末总资产')}</span><strong id="fc-result" title="${esc(tr('Current assets plus projected cumulative net','当月总资产 + 期间预计累计净额'))}">—</strong><small id="fc-result-date">—</small></div></div>
    <section class="fc-panel fc-regular-panel"><div class="fc-regular-intro"><div><h2>${tr('Projected regular monthly income & expenses','预计每月常规收支')}</h2><p class="fc-muted">${tr('Edit your recurring income and expenses. Only this forecast changes.','规划固定收入与支出；不会更改真实账户数据。')}</p></div><div class="fc-row-actions">${iconButton('edit',tr('Edit monthly plan','编辑月度计划'),'data-fc-open-modal="plan"')}${iconButton('fx',tr('Forecast exchange rates','预测换算汇率'),'data-fc-open-modal="fx"')}${iconButton('goal',tr('Savings rate target (%)','目标储蓄率 (%)'),'data-fc-open-modal="target"')}</div></div>
      <div class="fc-breakdown fc-regular-breakdown-r1" aria-label="${esc(tr('Regular monthly cash-flow breakdown','每月常规现金流明细'))}">
       <div><small>${tr('Projected regular income','预计每月收入合计')}</small><strong id="fc-base-income">—</strong><ul class="fc-regular-details-r1" id="fc-base-income-detail"></ul></div>
       <div><small>${tr('Projected regular expenses','预计每月总支出')}</small><strong id="fc-summary-expense-r1">—</strong><ul class="fc-regular-details-r1" id="fc-base-expense-detail-r1"></ul></div>
      </div>
      <div class="fc-savings-goal"><div class="fc-rate-heading"><span>${tr('Projected savings rate','预计储蓄率')}</span><strong id="fc-savings-rate">—</strong><small id="fc-rate-difference">—</small></div><div class="fc-rate-target"><span>${tr('Savings rate target (%)','目标储蓄率 (%)')}</span><strong id="fc-target-summary">${state.targetSavingsRate}%</strong></div><div class="fc-rate-track" role="progressbar" aria-label="${esc(tr('Progress toward target','储蓄率目标进度'))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="fc-savings-progress"><i id="fc-savings-progress-fill"></i></div></div>
      <div class="fc-end-row"><div class="fc-field fc-end-control"><span>${tr('Forecast through (year / month)','预测结束年月（自定义）')}</span>${monthChoice(range(first,max),'end',end,tr('Forecast through (year / month)','预测结束年月（自定义）'))}</div><div class="fc-bar"><span class="fc-range-note" id="fc-range-label">—</span><div class="fc-btns"><button class="fc-btn" type="button" data-fc-action="export">↓ ${tr('Export CSV','导出 CSV')}</button><button class="fc-btn alt" type="button" data-fc-action="reset">${tr('Reset scenario','恢复默认方案')}</button></div></div></div>
      <p class="fc-warning" id="fc-warning" hidden></p>
      <div class="fc-save-bar"><span id="fc-save-status" role="status"></span><div class="fc-save-actions"><button type="button" class="fc-btn alt" data-fc-action="retry-sync" hidden>${tr('Retry sync','重试同步')}</button><button type="button" class="fc-btn alt" data-fc-action="discard">${tr('Discard changes','撤销未保存修改')}</button><button id="fc-save-btn" type="button" class="fc-btn fc-save-primary" data-fc-action="save">✓ ${tr('Save settings','保存设置')}</button></div></div>
    </section>
    <section class="fc-panel fc-month-panel"><div class="fc-monthhead"><div><h2>${tr('Month-by-month forecast','逐月资产预测')}</h2><p>${tr('Choose a month to adjust its individual plan.','选择月份，单独调整该月计划。')}</p></div><div class="fc-row-actions">${forecastDateControls(dates)}${dates.length?iconButton('summary',tr('Projected income and expense summary','预计收支汇总'),'data-fc-open-modal="summary"'):''}${iconButton('list',tr('All months','全部月份'),'data-fc-open-modal="months"')}</div></div>${selectedMonth?monthTable([selectedMonth]):''}</section>
    <p class="fc-footer">${tr('Plan only. Confirmed saves sync to your account; no transactions, budgets or asset balances are changed.','仅供规划。已确认保存的方案同步至账号，不修改交易、预算或资产余额。')}</p>
  </div>${modalHTML(dates,regular,fx,target)}`;
  syncForecastOverlay();
  const overview=root.querySelector('.fc-dialog .fc-month-overview');if(overview)overview.scrollTop=monthScroll;
  const body=root.querySelector('.fc-dialog-body');if(body)body.scrollTop=dialogScroll;
  lastFirst=first;updateOutputs();updateSaveStatus();
 }
 function showWarning(message){for(const id of ['fc-warning','fc-dialog-warning']){const node=el(id);if(node){node.hidden=!message;node.textContent=message||''}}}
 function updateOutputs(){
  if(!active()||!state)return;
  const out=calculate();
  const set=(id,s)=>{const x=el(id);if(x)x.textContent=s};
  const note=out.end<out.first?tr('The selected end month is in the past. Select a later month.','结束月份已经早于预测开始月，请重新选择。'):out.tooLong?tr('Maximum forecast length: 240 months.','最长只能预测240个月。'):!activeOwner?tr('Sign in to edit your plan.','请先登录后编辑规划。'):!out.worth.ready?tr('Plan unavailable.','规划暂不可用。'):out.invalidCcy?tr('Enter a positive saved or scenario rate for ','请设置有效的已保存或模拟汇率：')+out.invalidCcy:!validDisplayRate(out.fx)?tr('Enter a valid display exchange rate for ','请设置有效的显示汇率：')+state.viewCurrency:'';
  showWarning(note);
  const displayWarning=el('fc-display-warning');if(displayWarning){displayWarning.hidden=validDisplayRate(out.fx);displayWarning.textContent=validDisplayRate(out.fx)?'':(validCcy(state.viewCurrency)?tr('Set a local forecast exchange rate for ','请填写本地预测汇率：'):tr('Display exchange rate unavailable for ','显示汇率暂不可用：'))+state.viewCurrency;}
  set('fc-start',!out.invalidCcy?displayMoney(out.normal.incomeU,out.fx):'—');
  set('fc-saving',!out.invalidCcy?displaySigned(out.normal.net,out.fx):'—');
  const rate=out.invalidCcy?null:savingRate(out.normal.incomeU,out.normal.net);
  set('fc-savings-rate',savingsRateText(rate));set('fc-target-summary',state.targetSavingsRate+'%');
  const diff=rate===null?null:rate-state.targetSavingsRate;
  set('fc-rate-difference',diff===null?tr('Add income to calculate the rate','添加收入后可计算储蓄率'):diff>=0?tr('Above target by ','高于目标 ')+diff.toFixed(1)+tr(' percentage points',' 个百分点'):tr('Below target by ','低于目标 ')+Math.abs(diff).toFixed(1)+tr(' percentage points',' 个百分点'));
  const bar=el('fc-savings-progress-fill');if(bar)bar.style.width=rate===null?'0%':Math.max(0,Math.min(100,rate)).toFixed(1)+'%';
  const progress=el('fc-savings-progress');if(progress)progress.setAttribute('aria-valuenow',String(rate===null?0:Math.max(0,Math.min(100,rate))));
  const targetInput=el('fc-savings-target');if(targetInput&&document.activeElement!==targetInput)targetInput.value=state.targetSavingsRate;
  const starting=currentAssets();
   set('fc-current-assets-r3',starting===null?'—':displayMoney(starting,out.fx));
   set('fc-assets-status-r3',starting===null?tr('Assets unavailable','资产暂不可用'):'');const assetStatus=el('fc-assets-status-r3');if(assetStatus)assetStatus.hidden=starting!==null;
   const monthEnd=row=>out.valid&&!out.tooLong&&starting!==null&&Number.isFinite(row?.total)?displayMoney(starting+row.total,out.fx):'—';
   set('fc-result',monthEnd(out.rows.at(-1)));
  set('fc-result-date',out.rows.length?monthLabel(out.end):'—');
  set('fc-gain',!out.invalidCcy?displayMoney(out.normal.expenseU,out.fx):'—');
  set('fc-count',tr('Forecast months: ','预测月数：')+out.rows.length);
  set('fc-range-label',monthLabel(out.first)+' → '+monthLabel(out.end));
  set('fc-base-income',!out.invalidCcy?displayMoney(out.normal.incomeU,out.fx):'—');
  set('fc-summary-expense-r1',!out.invalidCcy?displayMoney(out.normal.expenseU,out.fx):'—');
  for(const f of regularFields()){
   const node=el('fc-base-'+f.key);if(node&&document.activeElement!==node)node.value=baseAmount(f);
  }
  // Use the same enabled regular fields as the editor and retain each native currency.
  function renderRegularDetails(id,income){
   const host=el(id);if(!host)return;
   const rows=regularFields().filter(f=>income?f.type==='income':f.type!=='income').map(f=>{
    const row=document.createElement('li'),name=document.createElement('span'),amount=document.createElement('span');
    name.textContent=String(fieldLabel(f)||'').trim()||tr('Unnamed item','未命名项目');
    const converted=toUSD(baseAmount(f),baseCurrency(f),out.fx),total=income?out.normal.incomeU:out.normal.expenseU;
    amount.textContent=fmt(baseAmount(f))+' '+baseCurrency(f)+(Number.isFinite(converted)&&!out.invalidCcy&&total>0?' · '+(converted/total*100).toFixed(1)+'%':'');
    row.append(name,amount);return row;
   });
   if(!rows.length){const row=document.createElement('li');row.textContent='—';rows.push(row)}
   host.replaceChildren(...rows);
  }
  renderRegularDetails('fc-base-income-detail',true);
  renderRegularDetails('fc-base-expense-detail-r1',false);
  const byDate=new Map(out.rows.map(r=>[r.date,r]));
   // Per-category monthly and accumulated values from scenario inputs only.
   for(const host of el(ROOT)?.querySelectorAll('[data-fc-period]')||[]){
    const current=byDate.get(host.dataset.fcPeriod);
    if(!current||!out.valid){host.textContent='—';continue}
    const through=out.rows.filter(r=>r.date<=current.date);
    const totals={income:through.reduce((n,r)=>n+r.incomeU,0),expense:through.reduce((n,r)=>n+r.expenseU,0)};
    const heading=(label,value)=>`<div><small>${label}</small><strong>${esc(displayMoney(value,out.fx))}</strong></div>`;
    const group=(income)=>{
     const monthly=income?current.incomeU:current.expenseU,overall=income?totals.income:totals.expense;
     const rows=orderedFields(allFields()).filter(f=>income?f.type==='income':f.type!=='income').map(f=>{
      const read=r=>toUSD(r.v[f.key].amount,r.v[f.key].currency,out.fx);
      const amount=read(current),sum=through.reduce((n,r)=>n+read(r),0);
      if(!amount&&!sum&&!f.base)return '';
      const ratio=(n,d)=>d>0?(n/d*100).toFixed(1)+'%':'—';
      return `<li><span class="fc-period-name-r2">${esc(fieldLabel(f))}</span><span>${esc(displayMoney(amount,out.fx))}<small>${ratio(amount,monthly)}</small></span><span>${esc(displayMoney(sum,out.fx))}<small>${ratio(sum,overall)}</small></span></li>`;
     }).filter(Boolean);
     return `<section><h3>${income?tr('Income','收入'):tr('Expenses','支出')}</h3><ul class="fc-period-list-r2"><li class="fc-period-label-r2"><span>${tr('Category','分类')}</span><span>${tr('Projected month','所选月预计')}</span><span>${tr('Projected cumulative','预计累计')}</span></li>${rows.join('')||'<li>—</li>'}</ul></section>`;
    };
    host.innerHTML=`<div class="fc-period-title-r2"><strong>${esc(monthLabel(current.date))}</strong><small>${esc(monthLabel(out.first)+' → '+monthLabel(current.date))}</small></div><div class="fc-period-totals-r2">${heading(tr('Projected cumulative income','预计累计收入'),totals.income)}${heading(tr('Projected cumulative expenses','预计累计支出'),totals.expense)}</div><div class="fc-period-groups-r2">${host.classList.contains('fc-summary-period-r3')?group(summaryGroup==='income'):group(true)+group(false)}</div>`;
   }
  el(ROOT)?.querySelectorAll('[data-fc-overview]').forEach(tr=>{
   const r=byDate.get(tr.dataset.fcOverview),net=tr.querySelector('[data-fc-overview-net]');
   net.textContent=out.valid&&r?displaySigned(r.net,out.fx):'—';
   net.className=out.valid&&r?(r.net>=0?'fc-positive':'fc-negative'):'';
   tr.querySelector('[data-fc-overview-total]').textContent=out.valid&&r?displayMoney(r.total,out.fx):'—';
   tr.querySelector('[data-fc-overview-assets]').textContent=monthEnd(r);
  });
  el('fc-month-list')?.querySelectorAll('[data-fc-card]').forEach(card=>{
   const date=card.dataset.fcCard,row=byDate.get(date);
   if(!row)return;
   const fill=(key,str,cls)=>{const node=card.querySelector(`[data-fc-${key}]`);if(node){node.textContent=out.valid?str:'—';if(cls)node.className=cls}};
   fill('income',displayMoney(row.incomeU,out.fx));
   fill('spending',displayMoney(row.expenseU,out.fx));
    fill('personal',displayMoney(row.personalU,out.fx));
   fill('family',displayMoney(row.familyU,out.fx));
   fill('personal-native',fmt(row.v.personal.amount)+' '+row.v.personal.currency);
   fill('family-native',fmt(row.v.family.amount)+' '+row.v.family.currency);
   fill('net',displaySigned(row.net,out.fx),row.net>=0?'fc-positive':'fc-negative');
   fill('month-rate',tr('Projected savings rate: ','预计储蓄率：')+savingsRateText(savingRate(row.incomeU,row.net)));
   fill('total',displayMoney(row.total,out.fx));
   fill('ending',monthEnd(row));
   const ext=card.querySelector('[data-fc-extra-note]');
   if(ext)ext.textContent=out.valid?tr('Projected extra spending: ','预计额外支出：')+displayMoney(row.extraU,out.fx)+' · '+tr('Projected total spending: ','预计支出合计：')+displayMoney(row.expenseU,out.fx):'—';
   card.querySelectorAll('input[data-fc-field]').forEach(input=>{
    const f=fieldByKey(input.dataset.fcField);if(!f)return;let placeholder=f.base?baseAmount(f):0;
    const currency=card.querySelector(`[data-fc-ccy-field="${f.key}"]`)?.dataset.fcCurrency || card.querySelector(`[data-fc-ccy-field="${f.key}"]`)?.querySelector('.fc-currency-trigger')?.title;
    const orig=f.base?baseCurrency(f):f.ccy;
    if(orig!==currency){const v=convert(placeholder,orig,currency,out.fx);if(Number.isFinite(v))placeholder=Number(v.toFixed(2))}
    input.placeholder=String(placeholder);
   });
  });
  syncDailyPanelVisibility();
  updateDailyPanel();
  mountDashboardDaily();
 }
 function drawChart(out){
  const host=el('fc-chart');if(!host)return;
  if(!out.valid||!validDisplayRate(out.fx)){host.textContent=tr('Waiting for valid assets, rates and date.','请确认资产、汇率和结束年月有效。');return}
  const data=[{date:monthKey(),total:out.worth.total},...out.rows],W=Math.max(300,Math.min(1100,host.clientWidth||900)),H=W<520?175:205,R=28,T=18,B=33;
  let L=72;
  let lo=Math.min(...data.map(x=>x.total)),hi=Math.max(...data.map(x=>x.total));
  if(hi===lo){hi+=1;lo-=1}const gap=(hi-lo)*.07;lo-=gap;hi+=gap;
  const factor=displayRate(out.fx),axisFmt=new Intl.NumberFormat('en-US',W<520?{notation:'compact',maximumFractionDigits:1}:{maximumFractionDigits:0}),ticks=Array.from({length:4},(_,i)=>axisFmt.format((hi-(hi-lo)*i/3)*factor));
  L=Math.min(Math.floor(W*.36),Math.max(45,Math.ceil(Math.max(...ticks.map(t=>t.length))*7+15)));
  const x=i=>L+(W-L-R)*i/Math.max(1,data.length-1),y=v=>T+(H-T-B)*(hi-v)/(hi-lo);
  const points=data.map((v,i)=>`${x(i).toFixed(2)},${y(v.total).toFixed(2)}`),poly=points.join(' '),area=`${L},${H-B} ${poly} ${x(data.length-1).toFixed(2)},${H-B}`;
  const intervals=Math.max(1,Math.min(data.length-1,W<520?3:6));
  const indices=new Set(Array.from({length:intervals+1},(_,i)=>Math.round(i*(data.length-1)/intervals)));
  const labels=data.map((d,i)=>indices.has(i)?`<text x="${x(i)}" y="${H-8}" text-anchor="middle">${esc(d.date.slice(2))}</text>`:'').join('');
  const grid=Array.from({length:4},(_,i)=>{const yy=T+(H-T-B)*i/3,amount=hi-(hi-lo)*i/3;return `<line class="fc-gridline" x1="${L}" x2="${W-R}" y1="${yy}" y2="${yy}"/><text x="${L-7}" y="${yy+3}" text-anchor="end">${esc(axisFmt.format(amount*factor))}</text>`}).join('');
  host.innerHTML=`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(tr('Forecast through ','资产预测截至 ')+monthLabel(out.end)+': '+displayMoney(out.rows.at(-1).total,out.fx))}">${grid}<polygon class="fc-fill" points="${area}"/><polyline class="fc-plot" points="${poly}"/><circle cx="${x(data.length-1)}" cy="${y(data.at(-1).total)}" r="4" fill="var(--uv-accent,#9bb7fb)"/>${labels}</svg>`;
 }
 function exportCSV(){
  const out=calculate();if(!out.valid)return;
  const head=['Month',...allFields().flatMap(f=>[f.key+' amount',f.key+' currency']), 'Total Income U','Personal Expenses U','Family Transfers U','Extra Spending U','Total Expenses U','Monthly Net U','Savings Rate %','Cumulative Net U'];
  const rows=out.rows.map(r=>[r.date,...allFields().flatMap(f=>[r.v[f.key].amount,r.v[f.key].currency]),r.incomeU,r.personalU,r.familyU,r.extraU,r.expenseU,r.net,savingRate(r.incomeU,r.net)??'',r.total]);
  const line=arr=>arr.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',');
  const blob=new Blob(['\ufeff',line(head)+'\r\n',...rows.map(x=>line(x)+'\r\n')],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`MMHVAULT-Forecast-${out.first}-to-${out.end}.csv`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 function numericInput(input){
   if(input.validity.badInput)return;
   const raw=input.value.trim(),num=val(raw);
   if(raw!==''&&num===null){input.setCustomValidity(tr('Enter a valid nonnegative number.','请输入有效的非负数字。'));return}
   input.setCustomValidity('');
   if(input.dataset.fcBase){
    const k=input.dataset.fcBase,f=fieldByKey(k);if(!f?.base)return;
    if(FIELD[k]){state.base[k]=raw===''?0:num;if(k==='salary')state.salaryConfigured=num>0}
    else {const item=state.customItems.find(x=>x.key===k);if(item)item.amount=raw===''?0:num}
   }else if(input.dataset.fcMonth){
    const d=input.dataset.fcMonth,k=input.dataset.fcField;
    if(!validMonth(d)||!fieldByKey(k))return;
    const m=state.months[d]||(state.months[d]={});
    if(raw==='')delete m[k];else m[k]=num;
    if(!Object.keys(m).length)delete state.months[d];
    if(k==='salary'&&raw!==''&&num>0)state.salaryConfigured=true;
   }
   save();syncDailyPanelVisibility();updateOutputs();mountDashboardDaily();
  }
  function onDateChange(e){
   const input=e.target;if(!(input instanceof HTMLSelectElement)||!input.dataset.fcDatePart||!validDraft())return;
   const dates=range(startKey(),effectiveEnd(startKey())),[y,m]=selectedMonth.split('-'),part=input.dataset.fcDatePart;
   let next=part==='year'?input.value+'-'+m:part==='month'?y+'-'+input.value:'';
   if(part==='year'&&!dates.includes(next))next=dates.find(d=>d.startsWith(input.value+'-'));
   if(!dates.includes(next))return;selectedMonth=next;layout();el(ROOT)?.querySelector((modal?'.fc-dialog ':'.fc-wrap ')+`[data-fc-date-part="${part}"]`)?.focus({preventScroll:true});
  }
  function onInput(e){
  const input=e.target;if(!(input instanceof HTMLInputElement))return;
  if(planDraft&&modal==='plan'&&input.dataset.fcWizardName){planDraft.name=input.value.slice(0,48);return}
 if(planDraft&&modal==='plan'&&input.dataset.fcWizardAmount){planDraft.amount=input.value;return}
 if(input.dataset.fcCategorySearch){
   const panel=input.closest('.fc-category-panel-r3'),q=input.value.trim().toLocaleLowerCase();let count=0;
   panel?.querySelectorAll('.fc-category-node-r3').forEach(node=>{node.hidden=!node.textContent.toLocaleLowerCase().includes(q);if(!node.hidden)count++});
   const empty=panel?.querySelector('[data-fc-category-empty]');if(empty)empty.hidden=count!==0;return;
  }
  if(input.dataset.fcLabel){
    const item=state.customItems.find(x=>x.key===input.dataset.fcLabel);
    if(item&&!item.pathKey){item.label=input.value.slice(0,48);save();updateOutputs()}
    return;
   }
   if(input.id==='fc-savings-target'){
    if(input.validity.badInput)return;
    const n=Number(input.value);if(input.value!==''&&Number.isFinite(n)&&n>=0&&n<=100){state.targetSavingsRate=n;input.setCustomValidity('');save();updateOutputs()}
    else input.setCustomValidity(tr('Enter a rate from 0 to 100.','请输入 0 至 100 之间的百分比。'));
    return;
   }
   if(input.dataset.fcBase||input.dataset.fcMonth){numericInput(input);return}
  if(input.dataset.fcRate){const c=input.dataset.fcRate,raw=input.value.trim(),n=val(raw);if(!SCENARIO_CURRENCIES.includes(c))return;
   if(raw!==''&&(!(n>0)||n>1e8)){input.setCustomValidity(tr('Use a positive valid exchange rate.','请输入有效的正数汇率。'));return}
   input.setCustomValidity('');if(raw==='')delete state.fxOverrides[c];else state.fxOverrides[c]=n;
   if(c==='THB')state.rate=null;
   save();updateOutputs();
  }
 }
 function closeCurrencyMenus(except=null){closeForecastPickers(except)}
 function openScenarioRate(c){if(!SCENARIO_CURRENCIES.includes(c))return;if(!CORE_RATES.includes(c))extraRate=c;showModal('fx','','[data-fc-open-modal="fx"]');}
 function chooseCurrency(group,to){
  const baseKey=group.dataset.fcBaseCcy,monthDate=group.dataset.fcMonthCcy,monthKeyField=group.dataset.fcCcyField;
  const key=baseKey||monthKeyField,f=fieldByKey(key);
  if(!f||!validCcy(to))return;
  const before=exchangeRates();
  if(baseKey){
   const from=baseCurrency(f),old=baseAmount(f);
   if(from===to){closeCurrencyMenus();return}
   const next=convert(old,from,to,before);
   if(!Number.isFinite(next)){closeCurrencyMenus();openScenarioRate(before[from]>0?to:from);forecastMessage(tr('Set valid currency rates before switching.','切换币种之前，请先填写有效汇率。'),tr('Currency rates','汇率提示'));return}
   if(FIELD[key]){state.base[key]=Number(next.toFixed(2));state.baseCurrencies[key]=to}else{const item=state.customItems.find(x=>x.key===key);item.amount=Number(next.toFixed(2));item.currency=to}
  }else{
   if(!validMonth(monthDate))return;
   const ccys=state.monthCurrencies[monthDate]||{};
   const oldCcy=ccys[key]||(f.base?baseCurrency(f):f.ccy);
   if(oldCcy===to){closeCurrencyMenus();return}
   const own=state.months[monthDate]||{};
   const old=Object.prototype.hasOwnProperty.call(own,key)?own[key]:(f.base?baseAmount(f):0);
   const next=convert(old,oldCcy,to,before);
   if(!Number.isFinite(next)){closeCurrencyMenus();openScenarioRate(before[oldCcy]>0?to:oldCcy);forecastMessage(tr('Set valid currency rates before switching.','切换币种之前，请先填写有效汇率。'),tr('Currency rates','汇率提示'));return}
   const m=state.months[monthDate]||(state.months[monthDate]={});m[key]=Number(next.toFixed(2));
   ccys[key]=to;state.monthCurrencies[monthDate]=ccys;
  }
  if(key==='salary')state.salaryConfigured=(baseKey?Number(state.base.salary)>0:Number(monthlyValues(monthDate).salary.amount)>0);
  closeCurrencyMenus();save();layout();mountDashboardDaily();
  const selector=baseKey?`[data-fc-base-ccy="${key}"] .fc-currency-trigger`:`[data-fc-month-ccy="${monthDate}"][data-fc-ccy-field="${key}"] .fc-currency-trigger`;
  el(ROOT)?.querySelector(selector)?.focus({preventScroll:true});
 }
 async function onClick(e){
  const root=el(ROOT),btn=e.target.closest('button');
  if(!btn||!root?.contains(btn)||cloud.busy&&['save','discard','reset'].includes(btn.dataset.fcAction))return;
  if(btn.dataset.apCurrency){const picker=btn.closest('.fc-shared-picker');if(!picker)return;const code=btn.dataset.apCurrency,kind=picker.dataset.fcPickerKind;if(!(kind==='view'?(code==='GLOBAL'||validViewCcy(code)):validCcy(code))||!Array.from(picker.querySelector('select').options).some(o=>o.value===code))return;
  if(kind==='view'){if(!activeOwner||activeOwner!==owner())return;const saved=setViewChoice(code);if(!validDisplayRate(exchangeRates())&&SCENARIO_CURRENCIES.includes(state.viewCurrency))openScenarioRate(state.viewCurrency);else{layout();el('fc-view-picker')?.querySelector('summary')?.focus({preventScroll:true})}if(!saved)forecastMessage(tr('Cloud sync unavailable. Changes are not confirmed saved online.','云端同步暂不可用，修改尚未确认保存到云端。'));return}
   if(kind==='rate'){extraRate=code;layout();el(ROOT)?.querySelector('[data-fc-picker-kind="rate"] summary')?.focus({preventScroll:true});return}
   if(kind==='draft'){if(modal==='plan'&&planDraft?.step===2&&activeOwner&&activeOwner===owner()){planDraft.currency=code;wizardRender('[data-fc-picker-kind="draft"] summary')}return}
 if(kind==='field'){const group=picker.closest('.fc-money-pair');if(group)chooseCurrency(group,code);return}
  }

  if(Object.hasOwn(planLabels,btn.dataset.fcPlanPage)){window.setPage?.(btn.dataset.fcPlanPage);return}
  if(btn.dataset.fcOpenModal){const kind=btn.dataset.fcOpenModal;if(['plan','fx','target','months','daily','summary'].includes(kind))showModal(kind,'','[data-fc-open-modal="'+kind+'"]');return}
  if(btn.dataset.fcMonthStep){const dates=range(startKey(),effectiveEnd(startKey())),next=dates[dates.indexOf(selectedMonth)+Number(btn.dataset.fcMonthStep)];if(next&&validDraft()){selectedMonth=next;layout();el(ROOT)?.querySelector((modal?'.fc-dialog ':'.fc-wrap ')+`[data-fc-month-step="${btn.dataset.fcMonthStep}"]:not(:disabled)`)?.focus({preventScroll:true})}return}
  if(btn.dataset.fcSummaryGroup){if(modal==='summary'&&['income','expense'].includes(btn.dataset.fcSummaryGroup)){summaryGroup=btn.dataset.fcSummaryGroup;layout();el(ROOT)?.querySelector(`.fc-dialog [data-fc-summary-group="${summaryGroup}"]`)?.focus({preventScroll:true})}return}
  if(btn.dataset.fcOrder){
   if(modal!=='plan'||planDraft||!activeOwner||activeOwner!==owner()||!validDraft())return;
   const fields=regularFields(),same=fields.filter(f=>planGroup==='income'?f.type==='income':f.type!=='income'),i=same.findIndex(f=>f.key===btn.dataset.fcOrderKey),j=i+(btn.dataset.fcOrder==='up'?-1:1);
   if(i<0||j<0||j>=same.length||!['up','down'].includes(btn.dataset.fcOrder))return;
   const order=fields.map(f=>f.key),a=order.indexOf(same[i].key),b=order.indexOf(same[j].key);[order[a],order[b]]=[order[b],order[a]];state.displayOrder=order;save();layout();el(ROOT)?.querySelector(`[data-fc-order-key="${same[i].key}"][data-fc-order="${btn.dataset.fcOrder}"]:not(:disabled)`)?.focus({preventScroll:true});return;
  }
  if(btn.dataset.fcChooseMonth){const date=btn.dataset.fcChooseMonth,kind=btn.closest('.fc-choice-picker')?.dataset.fcDatePicker;if(kind==='end'&&range(startKey(),shift(startKey(),239)).includes(date)){state.end=date;save()}else if(kind==='daily'&&validMonth(date)&&date>='2020-01'&&date<=monthKey()){state.dailyMonth=date;save()}else if(['selected','selected-year','selected-month'].includes(kind)&&range(startKey(),effectiveEnd(startKey())).includes(date)&&validDraft()){selectedMonth=date}else return;layout();el(ROOT)?.querySelector((modal?'.fc-dialog ':'.fc-wrap ')+'[data-fc-date-picker="'+kind+'"] summary')?.focus({preventScroll:true});return}
  if(btn.dataset.fcMonthView||btn.dataset.fcMonthEdit){const date=btn.dataset.fcMonthView||btn.dataset.fcMonthEdit;if(range(startKey(),effectiveEnd(startKey())).includes(date))showModal(btn.dataset.fcMonthView?'view':'edit',date,btn.dataset.fcMonthView?'[data-fc-month-view="'+date+'"]':'[data-fc-month-edit="'+date+'"]');return}
  if(btn.dataset.fcBackModal){closeModal(true);return}
  if(btn.dataset.fcCloseModal){if(modal==='plan'&&planDraft){clearPlanDraft();wizardRender('[data-fc-category-toggle]');return}closeModal();return}
  if(btn.dataset.fcPlanGroup){
   const group=btn.dataset.fcPlanGroup;
   if(modal!=='plan'||!['income','expense'].includes(group)||!validDraft())return;
   planGroup=group;clearPlanDraft();layout();el(ROOT)?.querySelector('[data-fc-plan-group="'+group+'"]')?.focus({preventScroll:true});return;
  }
  if(btn.dataset.fcCategoryToggle||btn.dataset.fcAdd||btn.dataset.fcCategoryNav||btn.dataset.fcWizardBack||btn.dataset.fcWizardNext){
 if(modal!=='plan'||!activeOwner||activeOwner!==owner())return;
 if(btn.dataset.fcCategoryToggle||btn.dataset.fcAdd){
  if(planDraft||!validDraft()||state.customItems.length>=200)return;
  if(btn.dataset.fcAdd&&btn.dataset.fcAdd!==planGroup)return;
  if(btn.dataset.fcCategoryToggle&&!availablePlanPaths(planGroup)?.length)return;
  beginPlanDraft(btn.dataset.fcAdd?'manual':'category');wizardRender();return;
 }
 const d=planDraft;if(!d)return;
 if(btn.dataset.fcWizardBack){
  if(d.step>1)d.step--;
  else if(d.mode==='category'&&planPath.length)planPath=planPath.length<=2?[]:planPath.slice(0,-1);
  else clearPlanDraft();
  wizardRender();return;
 }
 if(btn.dataset.fcCategoryNav){
  if(d.step!==1||d.mode!=='category')return;
  const level=planLevel(availablePlanPaths(planGroup)||[],planPath);
  if(!level.nodes.some(n=>n.key===btn.dataset.fcCategoryNav))return;
  planPath=JSON.parse(btn.dataset.fcCategoryNav);
  const next=planLevel(availablePlanPaths(planGroup)||[],planPath);
  if(next.leaf&&!next.nodes.length)d.step=2;
  wizardRender(d.step===2?'[data-fc-wizard-amount]':undefined);return;
 }
 const match=d.mode==='category'?planLevel(availablePlanPaths(planGroup)||[],planPath).leaf:null;
 const name=d.mode==='category'?match?.label:d.name.trim();
 if(d.step===1){if(!name){wizardError();return}d.step=2;wizardRender('[data-fc-wizard-amount]');return}
 const amount=val(d.amount);
 if(!name||d.amount.trim()===''||amount===null||!validCcy(d.currency)||!validDraft()){wizardError();return}
 if(d.step===2){d.step=3;wizardRender();return}
 if(d.step!==3||state.customItems.length>=200||d.mode==='category'&&(!match||state.customItems.some(x=>x.pathKey===match.key)))return;
 let key;do{key='custom_'+Date.now().toString(36)+'_'+(++customSequence).toString(36)}while(state.customItems.some(x=>x.key===key));
 state.customItems.push({key,label:name,pathKey:match?.key||'',type:planGroup==='income'?'income':'personal',amount,currency:d.currency});
 clearPlanDraft();save();wizardRender('[data-fc-regular-item="'+key+'"] input');return;
 }
 if(btn.dataset.fcRemove){
   const key=btn.dataset.fcRemove;
   if(FIELD[key]?.base){if(!state.disabledBase.includes(key))state.disabledBase.push(key)}
   else{
    state.customItems=state.customItems.filter(x=>x.key!==key);state.displayOrder=state.displayOrder.filter(k=>k!==key);
    for(const store of [state.months,state.monthCurrencies])for(const d of Object.keys(store)){delete store[d][key];if(!Object.keys(store[d]).length)delete store[d]}
   }
   if(key==='salary')state.salaryConfigured=false;
   save();layout();return;
  }
  if(btn.dataset.fcClearMonth){const date=btn.dataset.fcClearMonth;if(!range(startKey(),effectiveEnd(startKey())).includes(date))return;if(!state.months[date]&&!state.monthCurrencies[date])return;const id=activeOwner,prior=state;if(typeof window.mmhVaultConfirmV740!=='function'||!(await forecastConfirm(tr('Clear forecast changes for this month only? Real transactions remain unchanged.','仅清除本月预测调整？真实交易不会改变。'),tr('Clear month changes','清除本月调整'))))return;if(activeOwner!==id||state!==prior)return;delete state.months[date];delete state.monthCurrencies[date];save();layout();el(ROOT)?.querySelector('[data-fc-clear-month="'+date+'"]')?.focus({preventScroll:true});return}
  const action=btn.dataset.fcAction;
  if(action==='reset-day-salary'){
   const d=dailyInfo(state.dailyMonth).selected;const m=state.months[d],cc=state.monthCurrencies[d];
   if(m){delete m.salary;if(!Object.keys(m).length)delete state.months[d]}
   if(cc){delete cc.salary;if(!Object.keys(cc).length)delete state.monthCurrencies[d]}
   save();layout();return;
  }
  if(action==='save'){
   const bad=el(ROOT)?.querySelector('input:invalid');if(bad){bad.reportValidity?.();bad.focus?.({preventScroll:true});return}
   for(const item of state.customItems)if(!item.label.trim()){const input=el(ROOT)?.querySelector('[data-fc-label="'+item.key+'"]');input?.focus();forecastMessage(tr('Enter a name for every custom item.','请为每个自定义项目填写名称。'),tr('Name required','请填写名称'));return}
   if(modal==='plan'&&planDraft)return;
   if(!dirty&&!cloud.conflict){if(modal)closeModal();await readCloud({force:true});return;}
   if(await persist()){if(modal)closeModal(modal==='fx'&&modalReturn.length>0);forecastMessage(tr('Saved to your account. Other devices sync when opened or refreshed.','已保存至账号，其他设备打开或刷新后同步。'),tr('Saved','保存成功'));}
   return;
  }
  if(action==='discard'){
   const c=cloud;if(dirty&&(typeof window.mmhVaultConfirmV740!=='function'||!(await forecastConfirm(tr('Discard unsaved changes and load the account forecast?','撤销未保存修改并加载云端方案？'),tr('Discard changes','撤销未保存修改')))))return;if(!currentCloud(c))return;if(await readCloud({discard:true,force:true})){if(modal)closeModal();else layout()}return;
  }
  if(action==='retry-sync'){await readCloud({force:true,verifyOnly:!!(dirty||modal)});return}
  if(action==='refresh'){updateOutputs();void readCloud({force:true,verifyOnly:!!(dirty||modal)});return}
  if(action==='export'){exportCSV();return}
  if(action==='reset'){
   const c=cloud;if(typeof window.mmhVaultConfirmV740!=='function'||!(await forecastConfirm(tr('Reset the forecast for this account on all devices? Real transactions remain unchanged.','确定重置此账号所有设备的预测设置？不会改变真实交易。'),tr('Reset forecast','重置资产预测')))||!currentCloud(c)||c.busy)return;
   const previousCurrency=state.viewCurrency;state=defaultState();state.viewCurrency=previousCurrency;save();layout();await persist();
  }
 }
 function resetDailyMonthOnCalendarChange(){const today=monthKey();if(lastDailyCalendar&&today!==lastDailyCalendar&&state)state.dailyMonth='';lastDailyCalendar=today}
 function dateChanged(){syncOwner();resetDailyMonthOnCalendarChange();if(active()){if(lastFirst!==startKey()){layout();return}updateOutputs()}else if(el('dashboard')?.classList.contains('active'))mountDashboardDaily()}
 function stopMidnight(){if(midnightTimer){clearTimeout(midnightTimer);midnightTimer=0}}
 function scheduleMidnight(){stopMidnight();if(!(active()||el('dashboard')?.classList.contains('active'))||document.hidden)return;const now=new Date(),tomorrow=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1,0,0,2);midnightTimer=setTimeout(()=>{midnightTimer=0;dateChanged();scheduleMidnight()},Math.max(1000,tomorrow-now))}
 function onVisible(){syncOwner();resetDailyMonthOnCalendarChange();if(active()){layout();scheduleMidnight();void readCloud({verifyOnly:!!(dirty||modal)})}else{const overlay=el(ROOT)?.querySelector('.fc-dialog-overlay');if(overlay?.hasAttribute('popover')&&overlay.matches(':popover-open'))overlay.hidePopover();closeForecastPickers();modal='';modalReturn=[];modalOrigin='';clearPlanDraft();stopMidnight();if(el('dashboard')?.classList.contains('active'))mountDashboardDaily()}}
 function init(){
  syncPlanningNavV263();
  for(const event of ['mmhvault-language-change','languagechange','mmhvault:page-visible'])window.addEventListener(event,syncPlanningNavV263,{passive:true});
  const root=el(ROOT);if(!root)return;
  watchDashboard();
  // Keep an open picker attached during delayed/native scroll-to-trigger events.
  let pickerScrollFrame=0;
  document.addEventListener('scroll',e=>{
   if(!active()||e.target.closest?.('.fc-shared-menu,.fc-choice-menu'))return;
   cancelAnimationFrame(pickerScrollFrame);
   pickerScrollFrame=requestAnimationFrame(()=>{
    const p=root.querySelector('.fc-shared-picker[open],.fc-choice-picker[open]'),trigger=p?.querySelector('summary');if(!trigger)return;
    const b=trigger.getBoundingClientRect(),vv=window.visualViewport,x=vv?.offsetLeft||0,y=vv?.offsetTop||0;
    let l=x,t=y,r=x+(vv?.width||document.documentElement.clientWidth),bottom=y+(vv?.height||window.innerHeight);
    for(let a=trigger.parentElement;a&&a!==document.body;a=a.parentElement){
     if(a.matches('.fc-dialog-overlay[popover]'))break;
     const s=getComputedStyle(a),q=a.getBoundingClientRect();
     if(/auto|scroll|hidden|clip/.test(s.overflowX)){l=Math.max(l,q.left);r=Math.min(r,q.right)}
     if(/auto|scroll|hidden|clip/.test(s.overflowY)){t=Math.max(t,q.top);bottom=Math.min(bottom,q.bottom)}
    }
    if(b.right<=l||b.left>=r||b.bottom<=t||b.top>=bottom){hideForecastPicker(p);p.open=false;return}
    positionForecastPicker(p);
   });
  },true);
  window.visualViewport?.addEventListener('resize',()=>{const p=root.querySelector('.fc-shared-picker[open],.fc-choice-picker[open]');if(p)positionForecastPicker(p)});
  root.addEventListener('wheel',e=>{if(modal&&e.target.closest('.fc-dialog-overlay')&&!e.target.closest('.fc-dialog-body,.fc-shared-menu,.fc-choice-menu'))e.preventDefault()},{passive:false});
  root.addEventListener('input',onInput);root.addEventListener('change',onDateChange);root.addEventListener('click',onClick);
  root.addEventListener('toggle',e=>{const picker=e.target;if(!picker.matches?.('.fc-shared-picker,.fc-choice-picker'))return;if(picker.open){closeForecastPickers(picker);if(picker.matches('.fc-shared-picker'))setupCurrencyPicker(picker);positionForecastPicker(picker);const selected=picker.querySelector('.fc-choice-menu [aria-pressed="true"]');if(selected){const menu=selected.parentElement;menu.scrollTop=Math.max(0,selected.offsetTop-(menu.clientHeight-selected.offsetHeight)/2)}}else hideForecastPicker(picker)},true);
  document.addEventListener('pointerdown',e=>{const p=e.target.closest?.('#'+ROOT+' .fc-shared-picker,#'+ROOT+' .fc-choice-picker');closeForecastPickers(p||null)},{passive:true});
  document.addEventListener('keydown',e=>{if(!active()||el('mmhVaultDialogV449')?.classList.contains('show'))return;if(e.key==='Tab'&&modal){const dialog=root.querySelector('.fc-dialog');const controls=[...dialog?.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary,[tabindex="0"]')||[]].filter(x=>x.getClientRects().length&&getComputedStyle(x).visibility!=='hidden');if(controls.length){const first=controls[0],last=controls.at(-1);if(e.shiftKey&&(document.activeElement===first||!dialog.contains(document.activeElement))){e.preventDefault();last.focus()}else if(!e.shiftKey&&(document.activeElement===last||!dialog.contains(document.activeElement))){e.preventDefault();first.focus()}}}if(e.key==='Escape'){const picker=root.querySelector('.fc-shared-picker[open],.fc-choice-picker[open]');if(picker){e.preventDefault();closeForecastPickers();picker.querySelector('summary')?.focus({preventScroll:true})}else if(modal==='plan'&&planDraft){e.preventDefault();clearPlanDraft();wizardRender('[data-fc-category-toggle]')}else if(modal&&active()&&!el('mmhVaultDialogV449')?.classList.contains('show')){e.preventDefault();closeModal()}}});
  for(const name of ['mmhvault:page-visible','mmhvault:config-owner-changed','mmhvault:data-loaded','mmhvault:data-change','mmhvault:cache-restored','mmhvault:m004-config-state','mmhvault:category-config-changed','mmhvault:market-updated','mmhvault:exchange-reference-updated','mmhvault-language-change','languagechange']){
   window.addEventListener(name,()=>{if(active()){if(['mmhvault-language-change','languagechange','mmhvault:config-owner-changed'].includes(name))onVisible();else if(['mmhvault:m004-config-state','mmhvault:category-config-changed'].includes(name)){if(!modal||modal==='plan'&&!el(ROOT)?.querySelector('.fc-dialog input:focus, .fc-dialog select:focus, .fc-category-panel-r3 button:focus'))onVisible();else updateOutputs()}else{dateChanged();if(['mmhvault:page-visible','mmhvault:data-loaded','mmhvault:cache-restored'].includes(name))void readCloud({verifyOnly:!!(dirty||modal)})}}else{if(name==='mmhvault:config-owner-changed')syncOwner();if(name==='mmhvault:page-visible'){onVisible()}if(el('dashboard')?.classList.contains('active')){if(['mmhvault-language-change','languagechange'].includes(name)){el('mmhDailyDashboardV13')?.remove()}watchDashboard();scheduleMidnight()}}},{passive:true});
  }
  window.addEventListener('mmhvault:personal-display-currency-changed',()=>{syncOwner();if(active())layout()},{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopMidnight();else onVisible()},{passive:true});
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
  let chartResizeFrame=0;
  window.addEventListener('resize',()=>{if(!active()||!state)return;closeForecastPickers();cancelAnimationFrame(chartResizeFrame);chartResizeFrame=requestAnimationFrame(()=>{if(active()&&state)updateOutputs()})},{passive:true});
  window.addEventListener('pageshow',onVisible,{passive:true});window.addEventListener('focus',()=>{dateChanged();scheduleMidnight();if(active())void readCloud({verifyOnly:!!(dirty||modal)})},{passive:true});
  window.addEventListener('offline',()=>{cloud.lastRead=0;updateSaveStatus()},{passive:true});
  window.addEventListener('online',()=>{syncOwner();if(active())void readCloud({force:true,verifyOnly:!!(dirty||modal)})},{passive:true});
  document.addEventListener('click',e=>{if(e.target.closest('#mmhDailyDashboardV13 [data-mmh-open-daily]')){e.preventDefault();window.setPage?.('forecast')}});
  syncOwner();onVisible();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
