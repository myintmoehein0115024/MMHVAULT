/* Cashflow V2.0.10: opt-in workspace. No auto-mount, fetch, storage, or database writes. */
import {summarize,project,reconcile} from './mmhvault-cashflow-v2-core.mjs';
import {dateRange,previousRange,trend,actualRange} from './mmhvault-cashflow-v2-periods.mjs?v=2.0.37';
import {analyze,compare,health,history} from './mmhvault-cashflow-v2-analytics.mjs';
import {types as reportTypes,range as reportRange,report as makeReport} from './mmhvault-cashflow-v2-report.mjs?v=net-cashflow-r131';
import * as planKit from './mmhvault-cashflow-v2-planning.mjs?v=b28-r11';
import * as planView from './mmhvault-cashflow-v2-planning-view.mjs';
import {reportContext} from './mmhvault-cashflow-v2-report-context.mjs?v=b28-r11';
import {exportLocal} from './mmhvault-cashflow-v2-report-browser.mjs?v=cfa-layout-r8';
import {reportLogo,reportCell,reportTone,reportChoices,isReportSelected,selectedReport,appendM004ReportSection,attachReportHierarchy,attachReportRecordPaths} from './mmhvault-cashflow-v2-report-format.mjs?v=cfa-layout-r8';
import {enhanceCurrencies,actionIdentity,restoreAction} from './mmhvault-cashflow-v2-presentation.mjs?v=2.0.65.2-m005';
import {summarizeMovements,movementKinds} from './mmhvault-cashflow-v2-movements.mjs';
import {auditMovements} from './mmhvault-cashflow-v2-audit.mjs?v=investment-cash-r132';
import {balanceBridge,cashMovementSummary,splitCashMovement,currentAssetSummary,investmentMovementBreakdown,loanMovementBreakdown} from './mmhvault-cashflow-v2-balance-bridge.mjs?v=asset-cards-r133';
import {investmentReport} from './mmhvault-cashflow-v2-investment.mjs';
import {incomeShare,summaryShares,ratioPercent,ratioFill} from './mmhvault-summary-ratios-v299.mjs';
import {dailyCategoryBudget,expenseDetails} from './mmhvault-analyze-spending-v299.mjs?v=b28-r11';
const D={
 borrowed:['Borrowed funds received','借款到账','လက်ခံရရှိသော ချေးငွေ'],
 repaidToYou:['Loan repayments received','收回借款','ပြန်ရသော ချေးငွေ'],
 lent:['Loans given','借出款项','ချေးပေးငွေ'],
 paidByYou:['Debt repayments paid','偿还借款','ပြန်ဆပ်ငွေ'],
 unclassified:['Other loan movements','其他贷款变动','အခြားချေးငွေ ပြောင်းလဲမှု'],
 internalValuation:["Internal transfer","内部转账","အတွင်းငွေလွှဲ"],
 transferValuationNote:["Actual sent and received amounts are preserved. Only their impact on cash in the display currency is included here, not in income or expenses.","保留实际转出与到账金额，仅将其对显示币种现金余额的影响计入此处，不计入收入或支出。","အမှန်တကယ် လွှဲထုတ်ငွေနှင့် လက်ခံငွေကို မပြောင်းလဲပါ။ ပြသငွေကြေးဖြင့် ငွေသားလက်ကျန်အပေါ် သက်ရောက်မှုကိုသာ ဤနေရာတွင် ထည့်ပြီး ဝင်ငွေ၊ အသုံးစရိတ်တွင် မထည့်ပါ။"],
 cashRounding:["Totals use full precision; displayed amounts are rounded.","汇总按完整精度计算，显示金额已四舍五入。","စုစုပေါင်းကို တိကျသောပမာဏဖြင့်တွက်ပြီး ပြသပမာဏကို ဒသမ အနီးစပ်ဆုံးယူထားသည်။"],
 cashAdjustments:['Cash adjustments','现金调整','ငွေသားချိန်ညှိမှုများ'],
 loanIn:['Loan cash inflows','贷款资金转入','ချေးငွေဝင် / ပြန်ရငွေ'],
 loanOut:['Loan cash outflows','贷款资金转出','ချေးငွေထွက် / ပြန်ဆပ်ငွေ'],
 adjustmentTotal:['Total cash adjustments','现金调整合计','ငွေသားချိန်ညှိမှု စုစုပေါင်း'],
 periodCashNote:["Net cashflow is for the selected period. Current total assets include all accounts, opening balances, current valuations and movements outside that period.","净现金流对应所选期间；当前总资产包含全部账户、期初余额、当前估值及期间外资金变动。","အသားတင်ငွေစီးဆင်းမှုသည် ရွေးထားသောကာလအတွက် ဖြစ်သည်။ လက်ရှိပိုင်ဆိုင်မှုတွင် အကောင့်အားလုံး၊ အစလက်ကျန်၊ လက်ရှိတန်ဖိုးနှင့် ကာလပြင်ပ ပြောင်းလဲမှုများ ပါဝင်သည်။"],
 inflowLabel:['In','转入','ဝင်'],outflowLabel:['Out','转出','ထွက်'],
 loanReceivable:['Current loan receivable','当前借款应收','လက်ရှိရရန်ချေးငွေ'],
 totalAssetsCard:['Current total assets','当前总资产','လက်ရှိ စုစုပေါင်းပိုင်ဆိုင်မှု'],
 pureRatioNote:['(Income − expenses + signed cash adjustments) ÷ income × 100%. Loan movements are excluded.','（收入 − 支出 + 带正负号的现金调整）÷ 收入 × 100%。不含借款变动。','(ဝင်ငွေ − အသုံးစရိတ် + ငွေသားချိန်ညှိမှု) ÷ ဝင်ငွေ × 100%။ ချေးငွေ မပါဝင်ပါ။'],
 monthlyRemaining:['Monthly remaining','当月结余','လစဉ် လက်ကျန်'],
 periodRemaining:['Period remaining','期间结余','ကာလ လက်ကျန်'],
 periodRemainingNote:['Income minus expenses, plus signed cash adjustments and loan movements in the selected period.','所选期间收入减支出，再加带正负号的现金调整和借款资金变动。','ရွေးထားသောကာလ၏ ဝင်ငွေမှ အသုံးစရိတ်နုတ်ပြီး ငွေသားချိန်ညှိမှုနှင့် ချေးငွေပြောင်းလဲမှုတို့ကို ပေါင်းထားသည်။'],
 loanDetails:['Loan movement details','借款资金变动详情','ချေးငွေ ပြောင်းလဲမှု အသေးစိတ်'],

 transferInOut:['Transfer in / out','转入 / 转出','လွှဲဝင် / လွှဲထွက်'],
 otherCash:["Cash adjustments","现金调整","ငွေသားချိန်ညှိမှုများ"],
 investmentData:['Current investment value','当前投资价值','လက်ရှိရင်းနှီးမြှုပ်နှံမှုတန်ဖိုး'],
 adjustedNet:["Net cashflow","净现金流","အသားတင်ငွေစီးဆင်းမှု"],
 cashBalanceNote:['Current cash is the sum of account balances at current display rates. Each account uses recorded inflows minus outflows and investment cash costs. It includes all recorded dates.','当前现金按各账户余额以当前显示汇率折算后合计。账户余额为记录的转入减转出及投资资金成本，包含所有已记录日期。','လက်ရှိငွေသားသည် အကောင့်လက်ကျန်များကို လက်ရှိငွေလဲနှုန်းဖြင့် ပေါင်းထားခြင်းဖြစ်သည်။ အကောင့်လက်ကျန်တွင် မှတ်တမ်းတင်ထားသော အဝင်မှ အထွက်နှင့် ရင်းနှီးမြှုပ်နှံမှုကုန်ကျငွေကို နုတ်ထားသည်။ ရက်စွဲအားလုံး ပါဝင်သည်။'],
 transferMeaning:["Transfers between your own accounts: In is the actual amount received, Out is the actual amount sent. Each currency is shown separately; transfers are not income or expenses.","自己账户之间的转账：转入为实际到账金额，转出为实际转出金额，按原币分别汇总，不计入收入或支出。","မိမိအကောင့်များကြား လွှဲငွေဖြစ်သည်။ အဝင်မှာ အမှန်တကယ်ရရှိငွေ၊ အထွက်မှာ ပို့ငွေဖြစ်သည်။ မူရင်းငွေကြေးအလိုက် ပြပြီး ဝင်ငွေ၊ အသုံးစရိတ်တွင် မထည့်ပါ။"],
 cashDetails:['View movement details','查看资金变动详情','ငွေကြေးပြောင်းလဲမှု အသေးစိတ်ကြည့်ရန်'],
 operatingNet:['Income less expenses','收入减支出','ဝင်ငွေမှ ထွက်ငွေနုတ်'],
 transferExcluded:["Original transfer amounts are shown separately by currency; only the signed cash valuation impact enters cash adjustments.","原币转账金额分币种展示，仅现金估值净影响计入现金调整。","မူရင်းလွှဲငွေကို ငွေကြေးအလိုက် ပြသပြီး ငွေသားတန်ဖိုးအပေါ် အသားတင်သက်ရောက်မှုကိုသာ ငွေသားချိန်ညှိမှုထဲ ထည့်ပါသည်။"],
 cashRateNote:['Amounts use the selected display rate. Transfer amounts remain in their original currencies.','金额按所选显示汇率折算，转账保留原币金额。','ပမာဏများကို ရွေးထားသောနှုန်းဖြင့် ပြောင်းပြီး လွှဲငွေကို မူရင်းငွေကြေးဖြင့် ပြသည်။'],
 cashScopeNote:['Current cash also includes opening balances and movements outside the selected period. Currency valuation may differ.','当前现金还包含期初余额及所选期间以外的变动，汇率估值也可能不同。','လက်ရှိငွေသားတွင် အစလက်ကျန်နှင့် ရွေးထားသောကာလပြင်ပ ပြောင်းလဲမှုများပါဝင်ပြီး ငွေလဲတန်ဖိုးလည်း ကွာနိုင်သည်။'],
 currentCash:['Current cash assets','当前现金资产','လက်ရှိငွေသားပိုင်ဆိုင်မှု'],
 cashUnavailable:['Complete totals require all accounts and categories with verified balances.','完整汇总需要选择全部账户和分类，并核实余额。','စုစုပေါင်းအတွက် အကောင့်နှင့် အမျိုးအစားအားလုံး၏ အတည်ပြုလက်ကျန် လိုအပ်သည်။'],
 rateBasisNote:['Cashflow valuation difference · balance rate minus summary rate, not an expense','收支估值口径差异 · 余额汇率减汇总汇率，不计入支出','ငွေစီးဆင်းမှု တန်ဖိုးနှုန်းကွာခြားချက် · အသုံးစရိတ်မဟုတ်ပါ'],
 flowMismatch:['Cashflow totals could not be verified against account movements.','净现金流与账户收支尚未核实一致。','ငွေစီးဆင်းမှုနှင့် အကောင့်ဝင်ထွက်ငွေကို အတည်မပြုနိုင်သေးပါ။'],
 nativeArchived:['Archived · excluded from current cash','已归档 · 不计入当前现金','မှတ်တမ်းသိမ်းထားသည် · လက်ရှိငွေသားတွင်မပါ'],
 nativeAccounts:['Native account reconciliation','账户原币对账','မူရင်းငွေကြေး အကောင့်စစ်ဆေးမှု'],
 nativeNote:["Account balances use recorded native amounts. Transfers are not income or expenses; their cash valuation impact is included in cash adjustments.","账户余额按记录的原币金额计算。内部转账不是收入或支出，其现金估值影响计入现金调整。","အကောင့်လက်ကျန်ကို မူရင်းပမာဏဖြင့်တွက်သည်။ လွှဲငွေသည် ဝင်ငွေ သို့မဟုတ် အသုံးစရိတ် မဟုတ်ဘဲ ငွေသားတန်ဖိုးအပေါ် သက်ရောက်မှုကို ငွေသားချိန်ညှိမှုတွင် ထည့်ပါသည်။"],
 nativeOpening:['Opening','期初','အစလက်ကျန်'],nativeOrdinary:['Income less expenses','收入减支出','ဝင်ငွေမှ ထွက်ငွေနုတ်'],
 nativeOther:['Other movements','其他变动','အခြားပြောင်းလဲမှုများ'],nativeAfter:['After selected period','所选期间之后','ရွေးထားသောကာလနောက်ပိုင်း'],
 nativeClosing:['Calculated balance','流水计算余额','တွက်ချက်ထားသောလက်ကျန်'],nativeActual:['Current account balance','当前账户余额','လက်ရှိအကောင့်လက်ကျန်'],
 nativeDifference:['Unverified difference','未核实差额','အတည်မပြုရသေးသော ကွာခြားချက်'],
 nativeValuation:['Current cash valuation','当前现金估值','လက်ရှိငွေသားတန်ဖိုး'],
 nativeTransfer:['Transfers in / out by account','各账户原币转入／转出','အကောင့်အလိုက် လွှဲဝင် / လွှဲထွက်'],
 nativeShortfall:['Same-currency transfer differences','同币种转账差额','ငွေကြေးတူ လွှဲငွေကွာခြားချက်'],
 nativeShortNote:['Shortfalls and surpluses are shown separately. Differences may include fees and are already reflected in balances.','少到账与多到账分别显示。差额可能包含手续费，已体现在账户余额中。','လျော့နည်းမှုနှင့် ပိုငွေကို သီးခြားပြသည်။ ကွာခြားမှုတွင် အခကြေးငွေ ပါနိုင်ပြီး လက်ကျန်တွင် ပါဝင်ပြီးဖြစ်သည်။'],
 nativeShort:['Received less','少到账','လက်ခံရရှိမှုနည်း'],nativeSurplus:['Received more','多到账','လက်ခံရရှိမှုများ'],
 nativeWarning:['Balances could not be fully reconciled. Review the account differences below.','余额尚未完全核实，请查看下方账户差额。','လက်ကျန်အပြည့်အစုံ မစစ်နိုင်သေးပါ။ အောက်ရှိ ကွာခြားချက်များကို စစ်ဆေးပါ။'],
 nativeAssetsNote:['Cash is valued from current account balances. Investments and receivables are added at current value.','现金按当前账户余额估值，再加当前投资和应收款。','လက်ရှိအကောင့်လက်ကျန်ကို တန်ဖိုးဖြတ်ပြီး ရင်းနှီးမြှုပ်နှံမှုနှင့် ရရန်ငွေကို ပေါင်းသည်။'],
 nativeNoFx:['Cross-currency transfers retain both actual amounts. Separately recorded fees remain in expenses once.','跨币种转账保留两端实际金额，不计算历史汇率差额。单独记录的手续费仅计入一次支出。','ငွေကြေးမတူသော လွှဲငွေတွင် နှစ်ဖက်၏ အမှန်တကယ်ပမာဏကို သုံးသည်။'],
 balanceTitle:['Balance reconciliation','余额核对','လက်ကျန် စစ်ဆေးခြင်း'],
 balanceSubtitle:['From net cashflow to current assets','从净现金流到当前资产','အသားတင်ငွေစီးဆင်းမှုမှ လက်ရှိပိုင်ဆိုင်မှုသို့'],
 balanceAdjust:['Cash adjustments','现金调整','ငွေသားညှိနှိုင်းမှု'],
 balanceAssets:['Current assets','当前资产','လက်ရှိပိုင်ဆိုင်မှု'],
 balanceAdjustTotal:['Total adjustments','调整合计','ညှိနှိုင်းမှုစုစုပေါင်း'],
 balanceAssetsTotal:['Total assets added','新增资产合计','ထည့်သွင်းပိုင်ဆိုင်မှုစုစုပေါင်း'],
 balanceAdded:['Assets added','加回资产','ထည့်သွင်းသည့်ပိုင်ဆိုင်မှု'],
 balanceOverview:['Current Overview balance','当前概览总资产','လက်ရှိခြုံငုံလက်ကျန်'],

 bridgeStart:['Starting amount','起点金额','အစပမာဏ'],
 bridgeMoves:['Cash adjustments','现金增减项目','ငွေသားအတိုးအလျော့'],
 bridgeAssets:['Add current assets','加上当前资产','လက်ရှိပိုင်ဆိုင်မှု ထည့်ရန်'],
 bridgeEnd:['Total balance','最终总资产','စုစုပေါင်းလက်ကျန်'],
 bridgeZero:['Zero amounts are hidden.','零金额项目已隐藏。','သုညပမာဏများကို ဝှက်ထားသည်။'],
 bridgeInvestWhy:['Purchases, sales and fees','投资买卖及手续费','ဝယ်ယူ၊ ရောင်းချမှုနှင့် အခကြေးငွေ'],
 bridgeAdjustWhy:['Balance corrections recorded in transactions','交易记录中的余额修正','မှတ်တမ်းရှိ လက်ကျန်ပြင်ဆင်မှု'],
 bridgeLoanWhy:['Loan disbursements and repayments','借出与收回应收款','ချေးငွေပေးခြင်းနှင့် ပြန်ရခြင်း'],
 bridgeTransferWhy:['Between accounts, including conversion differences','账户间转账及换汇差额','အကောင့်အချင်းချင်း လွှဲပြောင်းမှုနှင့် ငွေလဲကွာခြားချက်'],
 bridgeFxWhy:['Difference in rates or included accounts','汇率或统计账户范围差异','ငွေလဲနှုန်း သို့မဟုတ် အကောင့်နယ်ပယ် ကွာခြားမှု'],
 bridgePortfolioWhy:['Value still held in investments','目前仍持有的投资价值','လက်ရှိကိုင်ထားသော ရင်းနှီးမြှုပ်နှံမှုတန်ဖိုး'],
 bridgeReceivableWhy:['Money still owed to you','目前尚未收回的借款','ပြန်ရရန်ကျန်သောငွေ'],
 bridgeTitle:['Net cashflow to current balance','净现金流与当前余额核对','အသားတင်ငွေစီးဆင်းမှုနှင့် လက်ရှိလက်ကျန် စစ်ဆေးခြင်း'],
 bridgeOpening:['Recorded cash before period','期初已记录现金','ကာလမတိုင်မီ မှတ်တမ်းတင်ထားသောငွေ'],
 bridgeFx:['Exchange rate and account scope difference','汇率及账户范围差异','ငွေလဲနှုန်းနှင့် အကောင့်နယ်ပယ် ကွာခြားမှု'],
 bridgeOther:['Other recorded movements','其他已记录资金变动','အခြားမှတ်တမ်းတင် ငွေရွှေ့ပြောင်းမှု'],
 bridgeAfter:['Recorded movements after period','期后已记录资金变动','ကာလနောက်ပိုင်း မှတ်တမ်းတင်ငွေ'],
 bridgeCash:['Current cash assets','当前现金资产','လက်ရှိငွေသားပိုင်ဆိုင်မှု'],
 bridgePortfolio:['Current investment value','当前投资估值','လက်ရှိရင်းနှီးမြှုပ်နှံမှုတန်ဖိုး'],
 bridgeReceivable:['Current loan receivable','当前应收借款','လက်ရှိပြန်ရရန်ချေးငွေ'],
 bridgeTotal:['Current Overview balance','当前概览总资产','လက်ရှိခြုံငုံလက်ကျန်'],
 bridgeClamp:['Cash balance floor adjustment','现金余额下限调整','ငွေသားလက်ကျန် အနိမ့်ဆုံးညှိနှိုင်းမှု'],
 bridgeUnexplained:['Unverified difference','未核实差额','အတည်မပြုရသေးသော ကွာခြားချက်'],
 bridgeNote:['Add the movements to net cashflow to reach cash assets, then add investment value and receivables for total assets. Transfer differences may reflect exchange rates or recorded amounts.','净现金流加减各项资金变动得到现金资产，再加投资估值和应收款得到总资产。转账差额可能来自汇率或录入金额。','ငွေရွှေ့ပြောင်းမှုများကို အသားတင်ငွေစီးဆင်းမှုနှင့် ပေါင်းပြီး ရင်းနှီးမြှုပ်နှံမှုနှင့် ပြန်ရရန်ငွေကို ထည့်တွက်ပါ။'],
 bridgeUnavailable:['Balance reconciliation requires all accounts and categories, and complete data and rates.','余额核对需选择全部账户及分类，并确保数据与汇率完整。','စစ်ဆေးရန် အကောင့်အားလုံး၊ ဒေတာနှင့် ငွေလဲနှုန်း အပြည့်အစုံ လိုအပ်သည်။'],
 auditNet:['Net movement','资金净额','အသားတင်ငွေရွှေ့ပြောင်းမှု'],
 auditTitle:['Account movement reconciliation','账户资金变动核对','အကောင့်ငွေရွှေ့ပြောင်းမှု စစ်ဆေးခြင်း'],
 auditInvestment:['Investment cash movements','投资资金变动','ရင်းနှီးမြှုပ်နှံမှု ငွေရွှေ့ပြောင်းမှု'],
 investmentCashIn:['Investment cash inflows','投资资金流入','ရင်းနှီးမြှုပ်နှံမှု ငွေဝင်'],
 investmentCashOut:['Investment cash outflows','投资资金流出','ရင်းနှီးမြှုပ်နှံမှု ငွေထွက်'],
 auditNote:["Selected period and filters. Cash movements are separate from income and expenses. Investment amounts include recorded fees and costs.","按所选期间及筛选显示。资金变动与收入、支出分开统计；投资金额包含已记录的手续费及成本。","ရွေးထားသောကာလနှင့် စစ်ထုတ်မှုအလိုက် ဖြစ်သည်။ ငွေရွှေ့ပြောင်းမှုကို ဝင်ငွေ၊ အသုံးစရိတ်မှ သီးခြားတွက်သည်။ ရင်းနှီးမြှုပ်နှံမှုတွင် မှတ်တမ်းတင်ထားသော အခကြေးငွေနှင့် ကုန်ကျစရိတ်ပါသည်။"],
 auditEntries:['Individual entries','逐笔记录','မှတ်တမ်းတစ်ခုချင်း'],
 auditDate:['Date','日期','ရက်စွဲ'],
 auditNative:['Native amount','原币金额','မူရင်းငွေပမာဏ'],
 auditPartial:['Some amounts are unavailable. Check data or exchange rates before using the totals.','部分金额暂不可用，请检查数据或汇率后再核对合计。','ပမာဏအချို့ မရရှိနိုင်ပါ။ ဒေတာနှင့် ငွေလဲနှုန်းကို စစ်ဆေးပါ။'],
 annualPrior:['Previous year comparison','上年同期对比','ယခင်နှစ်နှင့် နှိုင်းယှဉ်မှု'],
 annualChange:['Change vs previous year','较上年同期变化','ယခင်နှစ်နှင့် ပြောင်းလဲမှု'],
 layoutMonthly:['Monthly spending comparison','月度支出对比','လစဉ် အသုံးစရိတ် နှိုင်းယှဉ်မှု'],
 layoutPrevious:['Previous month','上月支出','ယခင်လ အသုံးစရိတ်'],
 layoutCurrent:['Selected month','本月支出','ရွေးထားသောလ အသုံးစရိတ်'],
 layoutChange:['Change vs previous month','较上月变化','ယခင်လနှင့် ကွာခြားချက်'],
 layoutLess:['Less spent','少支出','အသုံးစရိတ် လျော့နည်းမှု'],
 layoutMore:['More spent','多支出','အသုံးစရိတ် ပိုများမှု'],
 layoutRemaining:['Income − expenses','实际收支结余','ဝင်ငွေ − အသုံးစရိတ်'],
 layoutBudgetRemaining:['Budget remaining','预算剩余','ဘတ်ဂျက် ကျန်ငွေ'],
 layoutSix:['Six-month spending','近6个月支出','၆ လ အသုံးစရိတ်'],
 layoutChanges:['Category spending comparison','分类及子分类月度对比','အမျိုးအစားနှင့် အမျိုးအစားခွဲ လစဉ်နှိုင်းယှဉ်မှု'],
 layoutChildren:['Expand subcategories','展开子分类','အမျိုးအစားခွဲ ဖွင့်ရန်'],
 layoutChildrenUnavailable:['Verified subcategory comparison unavailable','子分类对比暂未核实','အမျိုးအစားခွဲ နှိုင်းယှဉ်မှု မရရှိသေးပါ'],
 layoutAllAccounts:['All accounts, including subaccounts','全部账户（含子账户）','အကောင့်အားလုံး (အကောင့်ခွဲများအပါအဝင်)'],
 layoutFiltered:['Current account/category/currency filters apply','按当前账户、分类及原币筛选','လက်ရှိ အကောင့်၊ အမျိုးအစားနှင့် ငွေကြေး စစ်ထုတ်မှု'],
 layoutMonthBasis:['Calendar months ending in the selected period; current month through today','按所选周期结束日所在自然月统计；当月截至今日','ရွေးထားသောကာလ အဆုံးရက်၏ လအလိုက်၊ ယခုလကို ယနေ့အထိ တွက်ချက်သည်'],
 layoutRhythm:['Cash flow rhythm','现金流节奏','ငွေစီးဆင်းမှု ပျမ်းမျှ'],
 layoutWeekIncome:['Weekly average income','周均收入','အပတ်စဉ် ပျမ်းမျှဝင်ငွေ'],
 layoutWeekExpense:['Weekly average expenses','周均支出','အပတ်စဉ် ပျမ်းမျှအသုံးစရိတ်'],
 layoutMaxExpense:['Largest expense','最大单笔支出','အများဆုံး တစ်ကြိမ် အသုံးစရိတ်'],
 layoutBudget:['Monthly budget vs actual','月度预算与实际','လစဉ် ဘတ်ဂျက်နှင့် အမှန်တကယ် အသုံးစရိတ်'],
 layoutBudgetUnavailable:['No verified budget for this selection','所选月份暂无已核实预算','ရွေးထားသောလအတွက် အတည်ပြုဘတ်ဂျက် မရှိသေးပါ'],
 layoutBudgetBasis:['Current saved budget · all accounts · display currency','当前已保存预算 · 全部账户 · 显示币种','လက်ရှိ သိမ်းထားသောဘတ်ဂျက် · အကောင့်အားလုံး · ပြသငွေကြေး'],
 layoutShare:['Expense share','支出占比','အသုံးစရိတ် အချိုး'],
 layoutSpendingRank:['Expense category ranking','支出分类排行','အသုံးစရိတ် အမျိုးအစား အဆင့်'],
 layoutNoChange:['No change','无变化','ပြောင်းလဲမှု မရှိပါ'],
 m004Daily:['Daily subcategory budget','每日子分类预算','နေ့စဉ် အမျိုးအစားခွဲ ဘတ်ဂျက်'],
 m004DailyGuide:['Current month, all accounts · daily guide, no rollover','本月全部账户 · 每日参考额度，不结转','ယခုလ အကောင့်အားလုံး · နေ့စဉ် သတ်မှတ်ချက်၊ လက်ကျန် မလွှဲပါ'],
 m004DailyLimit:['Daily limit','每日额度','နေ့စဉ် သတ်မှတ်ချက်'],
 m004TodaySpent:['Spent today','今日消费','ယနေ့ အသုံးစရိတ်'],
 m004TodayRemaining:['Today remaining','今日剩余','ယနေ့ ကျန်ငွေ'],
 m004MonthRemaining:['Monthly remaining','本月剩余','ယခုလ ကျန်ငွေ'],
 m004ReportDirect:['Subcategory direct amounts (excluding descendants)','子分类直接金额（不含下级）','အမျိုးအစားခွဲ တိုက်ရိုက်ပမာဏ (အောက်ဆင့်မပါ)'],
 m004Flow:['Subcategory cash flow','子分类现金流','အမျိုးအစားခွဲ ငွေစီးဆင်းမှု'],
 m004ExpenseShare:['Share of expenses','占总支出','စုစုပေါင်း အသုံးစရိတ် အချိုး'],
 m004IncomeShare:['Share of income','占总收入','စုစုပေါင်း ဝင်ငွေ အချိုး'],
 m004Subcategory:['Subcategory spending','子分类消费','အမျိုးအစားခွဲ အသုံးစရိတ်'],
 m004NonAdditive:['Parent amounts include their children. Existing totals are unchanged.','父分类金额包含下级分类，不重复计入原有总额。','မိခင်အမျိုးအစားတွင် အမျိုးအစားခွဲများ ပါဝင်ပြီး မူလစုစုပေါင်း မပြောင်းလဲပါ။'],
 reportOriginalPath:['Original classification','原分类','မူလအမျိုးအစား'],
 m004Archived:['Archived','已归档','သိမ်းဆည်းထားသော'],
 currentCashNote:['Active cash, bank and ordinary wallet accounts · excludes investment and credit accounts · recorded balance, not live bank balance','正常使用的现金、银行及普通钱包账户 · 不含投资及信用账户 · 账面余额，非银行实时余额','ငွေသား၊ ဘဏ်နှင့် ပုံမှန် ပိုက်ဆံအိတ်အကောင့်များ · ရင်းနှီးမြှုပ်နှံမှုနှင့် ခရက်ဒစ်အကောင့် မပါ · စာရင်းလက်ကျန်'],
 dailyBudget:['Daily budget check','每日预算提醒','နေ့စဉ် အသုံးစရိတ် သတိပေးချက်'],dailyLimit:['Daily allowance','每日参考额度','နေ့စဉ် သတ်မှတ်ငွေ'],spentToday:['Spent today','今日已支出','ယနေ့ အသုံးစရိတ်'],dailyOver:['Above daily allowance','超过每日额度','နေ့စဉ် သတ်မှတ်ငွေ ကျော်လွန်သည်'],dailyNote:['Current month · all accounts · budget currency · monthly limit ÷ calendar days','当前月 · 全部账户 · 预算原币 · 月预算 ÷ 当月天数','ယခုလ · အကောင့်အားလုံး · ဘတ်ဂျက်ငွေကြေး · လစဉ် သတ်မှတ်ငွေ ÷ ရက်အရေအတွက်'],spendDetails:['Spending details','消费明细','အသုံးစရိတ် အသေးစိတ်'],spendingShareNote:['Share of total spending · expand a category for records','占总支出的比例 · 展开分类查看记录','စုစုပေါင်း အသုံးစရိတ်အချိုး · အမျိုးအစားကို ဖွင့်ကြည့်ပါ'],currentBalanceNote:['Current account balance is not the period net. View verified balances in Accounts.','当前账户余额不等于本期结余，请在 Accounts 查看实际余额。','လက်ရှိ အကောင့်လက်ကျန်သည် ကာလအတွင်း အသားတင်ငွေနှင့် မတူပါ။ Accounts တွင် ကြည့်ပါ။'],balanceUnavailable:['Current account balance unavailable here','当前账户余额暂不可用','လက်ရှိ အကောင့်လက်ကျန် မရရှိသေးပါ'],

 allocation:['Income allocation','收入分配','ဝင်ငွေ ခွဲဝေမှု'],otherAllocation:['Other expenses','其他支出','အခြား အသုံးစရိတ်'],allocationNote:['Share of income · selected period and filters · expenses only; excludes transfers and investment movements','以收入为分母 · 当前周期及筛选 · 仅收支，不含转账及投资资金变动','ဝင်ငွေ အချိုး · ရွေးထားသောကာလနှင့် စစ်ထုတ်မှု · ငွေလွှဲနှင့် ရင်းနှီးမြှုပ်နှံမှု မပါ'],allocationNoIncome:['No income in this selection; percentages unavailable.','当前范围无收入，不计算占比。','ရွေးထားသောကာလတွင် ဝင်ငွေမရှိ၍ ရာခိုင်နှုန်း မတွက်နိုင်ပါ။'],

 analysisBy:['Analysis by','分析对象','ခွဲခြမ်းစိတ်ဖြာမည့်အရာ'],
 goalSaved:['Saved','已存金额','စုဆောင်းပြီးငွေ'],goalCompleted:['Completed','已完成','ပြီးစီးသည်'],scheduleStatus:['Status','状态','အခြေအနေ'],scheduleType:['Type','类型','အမျိုးအစား'],scheduleTransfer:['Transfer','转账','ငွေလွှဲ'],scheduleWeekly:['Weekly','每周','အပတ်စဉ်'],scheduleMonthly:['Monthly','每月','လစဉ်'],scheduleYearly:['Yearly','每年','နှစ်စဉ်'],scheduleNote:['Scheduled only · not counted as actual cash flow','仅计划收支 · 不计入实际现金流','စီစဉ်ထားသောစာရင်းသာ · အမှန်တကယ် ငွေစီးဆင်းမှုတွင် မပါဝင်ပါ'],goalsNote:['Current saved progress · not historical balances','当前已保存进度 · 非历史余额','လက်ရှိသိမ်းထားသော တိုးတက်မှု · ယခင်လက်ကျန်မဟုတ်ပါ'],
 budgetCurrent:['Current monthly budget','当前月度预算','ယခုလ အသုံးစရိတ်အစီအစဉ်'],budgetUtilization:['Budget utilization','预算使用率','အသုံးစရိတ်အစီအစဉ် အသုံးပြုမှုနှုန်း'],budgetLimit:['Budget limit','预算限额','အသုံးစရိတ် ကန့်သတ်ချက်'],budgetBasis:['Individual expenses only · current month · budget currency','仅个人日常支出 · 当前月 · 预算原币','တစ်ဦးချင်း အသုံးစရိတ်သာ · ယခုလ · မူရင်းငွေကြေး'],budgetCombinedBasis:['Expense + Personal · current month · budget currency','Expense + Personal · 当前月 · 预算原币','Expense + Personal · ယခုလ · မူရင်းငွေကြေး'],
 expenseCount:['Expense records','支出笔数','အသုံးစရိတ် အရေအတွက်'],topThreeShare:['Top 3 categories share','前三支出类别占比','ထိပ်ဆုံး အသုံးစရိတ် ၃ မျိုး အချိုး'],movementCount:['Records','笔数','မှတ်တမ်း အရေအတွက်'],investmentUnavailable:['Investment data source not ready or unavailable','投资数据来源未就绪或不可用','ရင်းနှီးမြှုပ်နှံမှု ဒေတာ မရရှိသေးပါ'],investmentFiltered:['Investment P/L is unavailable with account, category or original-currency filters','账户、类别或原币筛选下暂不显示投资盈亏','အကောင့်၊ အမျိုးအစား သို့မဟုတ် မူရင်းငွေကြေး စစ်ထုတ်မှုတွင် ရင်းနှီးမြှုပ်နှံမှု အမြတ်/အရှုံး မရနိုင်ပါ'],
 reportSelectAll:['Select all','全选','အားလုံးရွေးရန်'],reportContent:['Report content','报表内容','အစီရင်ခံစာ အကြောင်းအရာ'],reportContentHint:['Choose the sections for preview and all exports','勾选需要预览及导出的内容','ကြည့်ရှုရန်နှင့် ထုတ်ယူရန် အပိုင်းများကို ရွေးပါ'],reportExport:['Export','导出','ထုတ်ယူရန်'],reportChoose:['Choose at least one section','请至少勾选一个内容模块','အနည်းဆုံး တစ်ပိုင်း ရွေးပါ'],
 calendarMonthly:['Monthly','按月','လစဉ်'],calendarYearly:['Yearly','按年','နှစ်စဉ်'],calendarPrev:['Previous period','上一期','ယခင်ကာလ'],calendarNext:['Next period','下一期','နောက်ကာလ'],calendarPick:['Select period','选择周期','ကာလရွေးရန်'],
 cashflow:['Cash Flow','现金流','ငွေစီးဆင်းမှု'],analysis:['Analyze','分析','ခွဲခြမ်းစိတ်ဖြာမှု'],overviewNote:['Understand where your money comes from and goes.','了解资金的来源与去向。','ငွေဝင်ငွေထွက်ကို နားလည်ရန်'],filters:['Filters','筛选','စစ်ထုတ်ရန်'],resetFilters:['Reset filters','重置筛选','စစ်ထုတ်မှု ပြန်သတ်မှတ်ရန်'],comparison:['Period comparison','周期对比','ကာလနှိုင်းယှဉ်မှု'],weekly:['Week','周','ပတ်'],selectedPeriod:['Selected period','所选周期','ရွေးထားသောကာလ'],periodDetail:['Period details','周期明细','ကာလအသေးစိတ်'],noPrior:['No records in the prior period','上一周期暂无记录','ယခင်ကာလ မှတ်တမ်းမရှိပါ'],percentagePoints:['pp','个百分点','ရာခိုင်နှုန်းအမှတ်'],incomeLegend:['Income','收入','ဝင်ငွေ'],expenseLegend:['Spending','支出','အသုံးစရိတ်'],
 investmentReport:['Investment P/L','投资盈亏','ရင်းနှီးမြှုပ်နှံမှု အမြတ်/အရှုံး'],investmentNote:['Crypto and gold only · native currencies · current valuation, not historical assets','仅加密资产及黄金 · 原币 · 当前估值，非历史资产','Crypto နှင့် ရွှေသာ · မူရင်းငွေကြေး · လက်ရှိတန်ဖိုး'],holdingCost:['Current holding cost','当前持仓成本','လက်ရှိ ကုန်ကျစရိတ်'],holdingValue:['Current holding value (estimate)','当前持仓估值','လက်ရှိ ခန့်မှန်းတန်ဖိုး'],realized:['Lifetime realized P/L','累计已实现盈亏','စုစုပေါင်း ရရှိပြီး အမြတ်/အရှုံး'],periodRealized:['Period realized P/L','期间已实现盈亏','ကာလအတွင်း ရရှိပြီး အမြတ်/အရှုံး'],unrealized:['Current unrealized P/L','当前未实现盈亏','လက်ရှိ မရရှိသေး အမြတ်/အရှုံး'],lifetimePL:['Lifetime total P/L','累计综合盈亏','စုစုပေါင်း အမြတ်/အရှုံး'],cryptoAsset:['Crypto','加密资产','Crypto'],goldAsset:['Gold','黄金','ရွှေ'],
 movements:['Other account movements','其他账户资金变动','အခြားအကောင့်ငွေရွှေ့ပြောင်းမှု'],transfers:['Internal transfers','内部转账','အတွင်းငွေလွှဲ'],loans:['Loan movements','贷款资金变动','ချေးငွေရွှေ့ပြောင်းမှု'],adjustments:['Data Adjustment','数据调整','ဒေတာညှိနှိုင်းမှု'],inflow:['Account inflow','账户流入','အကောင့်ဝင်ငွေ'],outflow:['Account outflow','账户流出','အကောင့်ထွက်ငွေ'],movementNote:['Separate from income, expenses and investment return','独立于普通收支及投资收益','ပုံမှန်ဝင်ငွေထွက်ငွေနှင့် ရင်းနှီးမြှုပ်နှံမှုအမြတ်မှ သီးခြား'],
 monthGroup:['Month','月','လ'],quarterGroup:['Quarter','季度','သုံးလပတ်'],yearGroup:['Year','年','နှစ်'],
 expenseSplit:['Expense breakdown','支出结构','အသုံးစရိတ်ခွဲခြမ်း'],individual:['Individual expense','个人日常支出','တစ်ဦးချင်းအသုံးစရိတ်'],personal:['Personal / family','个人及家庭支出','ကိုယ်ရေးနှင့် မိသားစုအသုံးစရိတ်'],liveContext:['Current context (not historical)','当前信息（非历史）','လက်ရှိအချက်အလက် (သမိုင်းမဟုတ်)'],goalsCurrent:['Current goals','当前目标','လက်ရှိရည်မှန်းချက်'],recurringCurrent:['Current schedules','当前固定收支','လက်ရှိပုံမှန်စာရင်း'],asOf:['As of','截至','အထိ'],liquid:['Liquid assets','流动资产','ငွေသားပိုင်ဆိုင်မှု'],invested:['Invested assets','投资资产','ရင်းနှီးမြှုပ်နှံပိုင်ဆိုင်မှု'],total:['Total','总额','စုစုပေါင်း'],name:['Name','名称','အမည်'],target:['Target','目标','ရည်မှန်းချက်'],progress:['Progress','进度','တိုးတက်မှု'],frequency:['Frequency','频率','အကြိမ်ရေ'],due:['Next due','下次到期','နောက်သတ်မှတ်ရက်'],paused:['Paused','已暂停','ရပ်ထားသည်'],active:['Active','启用','အသုံးပြုနေသည်'],
 monthly:['Monthly report','月度报表','လစဉ်အစီရင်ခံစာ'],annual:['Annual report','年度报表','နှစ်စဉ်အစီရင်ခံစာ'],incomeExpense:['Income & expense report','收支报表','ဝင်ငွေထွက်ငွေအစီရင်ခံစာ'],accountBalance:['Account balance report','账户余额报表','အကောင့်လက်ကျန်အစီရင်ခံစာ'],categoryReport:['Category report','分类报表','အမျိုးအစားအစီရင်ခံစာ'],reportScope:['Report scope','报表范围','အစီရင်ခံစာအတိုင်းအတာ'],reportSummary:['Report summary','报表摘要','အစီရင်ခံစာအနှစ်ချုပ်'],metric:['Metric','指标','အညွှန်း'],value:['Value','数值','တန်ဖိုး'],unit:['Unit','单位','ယူနစ်'],start:['Start','开始','အစ'],end:['End','结束','အဆုံး'],type:['Type','类型','အမျိုးအစား'],amount:['Amount','金额','ပမာဏ'],share:['Share','占比','အချိုး'],date:['Date','日期','ရက်စွဲ'],records:['Records','记录','မှတ်တမ်းများ'],originalAmount:['Original amount','原始金额','မူလပမာဏ'],assetChange:['Asset change','资产变化','ပိုင်ဆိုင်မှုပြောင်းလဲမှု'],nonCashflowChange:['Non-cashflow change','非现金流变化','အခြားပြောင်းလဲမှု'],missingBalance:['Verified balance snapshots unavailable','缺少已验证余额快照','လက်ကျန်မှတ်တမ်းမရရှိပါ'],exportError:['Export failed or session changed','导出失败或会话已变更','ထုတ်ယူမှု မအောင်မြင်ပါ'],reportType:['Report type','报表类型','အစီရင်ခံစာအမျိုးအစား'],customReport:['Custom report','自定义报表','စိတ်ကြိုက်အစီရင်ခံစာ'],
 accounts:['Account analysis','账户分析','အကောင့်ခွဲခြမ်းစိတ်ဖြာမှု'],currencies:['Currency analysis','币种分析','ငွေကြေးခွဲခြမ်းစိတ်ဖြာမှု'],ranking:['Expense ranking','支出排行','အသုံးစရိတ်အဆင့်'],fixed:['Fixed','固定支出','ပုံသေအသုံးစရိတ်'],variable:['Variable','非固定支出','ပြောင်းလဲအသုံးစရိတ်'],unknown:['Unclassified','未分类','မခွဲခြားရသေး'],spending:['Spending structure','支出结构','အသုံးစရိတ်ဖွဲ့စည်းပုံ'],health:['Financial health','财务健康','ဘဏ္ဍာရေးကျန်းမာရေး'],expenseRatio:['Expense ratio','支出率','အသုံးစရိတ်နှုန်း'],cashRatio:['Cash ratio','现金占比','ငွေသားအချိုး'],investmentRatio:['Investment ratio','投资占比','ရင်းနှီးမြှုပ်နှံမှုအချိုး'],emergencyMonths:['Emergency reserve (months)','应急储备（月）','အရေးပေါ်ရန်ပုံငွေ (လ)'],score:['Health score','健康评分','ကျန်းမာရေးရမှတ်'],delta:['Change','变化','ပြောင်းလဲမှု'],large:['Large expenses','大额消费','အကြီးစားအသုံးစရိတ်'],threshold:['Minimum amount','最低金额','အနည်းဆုံးပမာဏ'],avgExpense:['Average expense','单笔平均支出','ပျမ်းမျှအသုံးစရိတ်'],historyNote:['Verified historical snapshots only','仅显示已验证历史快照','အတည်ပြုပြီး မှတ်တမ်းများသာ'],priorNote:['Prior equal-length period','前一等长周期','ယခင်အလားတူကာလ'],
 summary:['Summary','概览','အနှစ်ချုပ်'],planning:['Planning','规划','အစီအစဉ်'],report:['Report','报表','အစီရင်ခံစာ'],close:['Close','关闭','ပိတ်ရန်'],currency:['Display currency','显示币种','ပြသငွေကြေး'],period:['Period','统计周期','ကာလ'],income:['Total income','总收入','စုစုပေါင်းဝင်ငွေ'],expense:['Total expenses','总支出','စုစုပေါင်းအသုံးစရိတ်'],net:['Net','净额','အသားတင်'],savings:['Savings rate','储蓄率','စုဆောင်းနှုန်း'],trend:['Cashflow trend','现金流趋势','ငွေစီးဆင်းမှုလမ်းကြောင်း'],sources:['Income sources','收入来源','ဝင်ငွေရင်းမြစ်များ'],categories:['Expense categories','支出类别','အသုံးစရိတ်အမျိုးအစား'],balance:['Balance summary','余额汇总','လက်ကျန်အနှစ်ချုပ်'],opening:['Opening balance','期初余额','အစလက်ကျန်'],closing:['Closing balance','期末余额','အဆုံးလက်ကျန်'],change:['Asset change','资产变化','ပိုင်ဆိုင်မှုပြောင်းလဲမှု'],other:['Non-cashflow change','非现金流变化','အခြားပြောင်းလဲမှု'],forecast:['Future assets','未来资产','အနာဂတ်ပိုင်ဆိုင်မှု'],budget:['Budget','预算','အသုံးစရိတ်အစီအစဉ်'],goals:['Goals','目标','ရည်မှန်းချက်များ'],recurring:['Recurring','固定收支','ပုံမှန်ဝင်ငွေထွက်ငွေ'],current:['Current actual assets','当前实际资产','လက်ရှိပိုင်ဆိုင်မှု'],monthlyIncome:['Monthly income','每月收入','လစဉ်ဝင်ငွေ'],monthlyExpense:['Monthly expenses','每月支出','လစဉ်အသုံးစရိတ်'],estimated:['Projected assets','预计资产','ခန့်မှန်းပိုင်ဆိုင်မှု'],monthlyNet:['Monthly net','每月净储蓄','လစဉ်အသားတင်'],used:['Used','已使用','အသုံးပြုပြီး'],remaining:['Remaining','剩余','ကျန်ရှိ'],manage:['Manage','管理','စီမံရန်'],history:['History','历史','မှတ်တမ်း'],details:['Details','详情','အသေးစိတ်'],unavailable:['Data not ready or unavailable','数据未就绪或不可用','ဒေတာမရရှိသေးပါ'],noData:['No records','暂无记录','မှတ်တမ်းမရှိပါ'],missing:['Missing valid rates or invalid data; totals withheld.','缺少有效汇率或数据异常，暂不汇总。','ငွေလဲနှုန်း သို့မဟုတ် ဒေတာမပြည့်စုံပါ။'],projectionNote:['Estimate only · not included in actual balances','仅为预测，不计入实际余额','ခန့်မှန်းချက်သာဖြစ်ပြီး လက်ကျန်တွင်မပါဝင်ပါ'],account:['Account','账户','အကောင့်'],category:['Category','类别','အမျိုးအစား'],all:['All','全部','အားလုံး'],original:['Original currency','原始币种','မူလငွေကြေး'],today:['Today','今天','ယနေ့'],week:['This week','本周','ယခုအပတ်'],month:['This month','本月','ယခုလ'],lastMonth:['Last month','上月','ပြီးခဲ့သောလ'],quarter:['This quarter','本季度','ယခုသုံးလပတ်'],year:['This year','今年','ယခုနှစ်'],lastYear:['Last year','去年','ပြီးခဲ့သောနှစ်'],allTime:['All time','全部时间','အချိန်အားလုံး'],custom:['Custom range','自定义','စိတ်ကြိုက်ကာလ'],day:['Day','日','ရက်'],months:['Months','月数','လများ'],apply:['Apply','应用','အသုံးပြုရန်'],previous:['Previous period','上一周期','ယခင်ကာလ'],print:['Print','打印','ပုံနှိပ်ရန်'],export:['Export CSV','导出 CSV','CSV ထုတ်ရန်'],invalid:['Invalid selection','筛选无效','ရွေးချယ်မှု မမှန်ကန်ပါ']
};
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeNum=v=>typeof v==='number'&&Number.isFinite(v);
const symbols={report:'M7 3h7l4 4v14H7z M14 3v5h5 M10 12h5 M10 16h5',history:'M3 12a9 9 0 1 0 3-7 M3 3v6h6 M12 7v5l3 2',manage:'M4 7h16M4 17h16M8 4v6M16 14v6',details:'M5 5h14v14H5z M9 9h6M9 13h6',close:'M6 6l12 12M18 6L6 18'};
const icon=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="'+symbols[k]+'"/></svg>';
const presets=['today','week','month','lastMonth','quarter','year','lastYear','all','custom'];
// Display preferences only: owner and view scoped, never ledger/filter currencies.
const cashflowPreferenceViewsV265=['summary','analysis','planning','report'];
const cashflowPreferenceKeyV265=(uid,view)=>'mmhvault_personal_display_currency_v265_'+encodeURIComponent(uid)+'_'+view;
export function readPersonalCashflowCurrencyChoiceV265(storage,uid,view,codes){
 if(!uid||!cashflowPreferenceViewsV265.includes(view))return 'GLOBAL';
 try{const saved=storage.getItem(cashflowPreferenceKeyV265(uid,view));if(saved==='GLOBAL'||codes.includes(saved))return saved;
 if(view==='analysis'){const legacy=storage.getItem('mmhvault_analyze_currency_v918_'+uid);if(codes.includes(legacy))return legacy}
 }catch{}
 return 'GLOBAL';
}
export function resolvePersonalCashflowCurrencyV265(storage,uid,view,codes,fallback='USD',choice=readPersonalCashflowCurrencyChoiceV265(storage,uid,view,codes)){
 const valid=c=>codes.includes(c);
 if(!uid||!cashflowPreferenceViewsV265.includes(view))return valid(fallback)?fallback:'USD';
 if(valid(choice))return choice;
 try{const defaults=JSON.parse(storage.getItem('mmhvault_settings_display_v2_'+uid)||'{}');if(valid(defaults?.currency))return defaults.currency}catch{}
 return valid(fallback)?fallback:'USD';
}
export function savePersonalCashflowCurrencyV265(storage,uid,view,code,codes){
 if(!uid||!cashflowPreferenceViewsV265.includes(view)||(code!=='GLOBAL'&&!codes.includes(code)))return false;
 try{storage.setItem(cashflowPreferenceKeyV265(uid,view),code);return true}catch{return false}
}
// Display-only projection; the verified budget, original currency and utilization remain unchanged.
export function displayLayoutBudgetR3(b,target,rate){
 if(!b||!/^[A-Z]{3}$/.test(target)||!/^[A-Z]{3}$/.test(b.currency))return null;
 if(b.currency===target)return b;
 const from=b.currency==='USD'?1:rate(b.currency),to=target==='USD'?1:rate(target);
 if(!safeNum(from)||from<=0||!safeNum(to)||to<=0)return null;
 const ratio=to/from;if(!safeNum(ratio)||ratio<=0)return null;
 const project=(row,fields)=>{const out={...row};for(const field of fields){if(!safeNum(row[field])||!safeNum(row[field]*ratio))return null;out[field]=row[field]*ratio}return out};
 const top=project(b,['total','used','remaining']);if(!top)return null;
 const categories=(b.categories||[]).map(c=>project(c,['amount','used','remaining']));
 if(categories.some(c=>c===null))return null;
 return {...top,currency:target,categories};
}
// Let extra screen width increase point spacing, not the height or font size.
export function cashflowTrendSize(count,availableWidth=0){
 const width=Math.max(420,count*52+70,Number.isFinite(availableWidth)?Math.floor(availableWidth):0);
 return {width,height:Math.min(300,Math.max(242,Math.round(width*.24)))};
}
export function mountCashflowV2(root,adapter){
 if(!root||typeof adapter?.owner!=='function'||typeof adapter?.read!=='function'||typeof adapter?.today!=='function')throw new TypeError('Explicit workspace adapter required');
 const doc=root.ownerDocument,win=doc.defaultView;let owner=null,tab='summary',preset='month',currency='USD',grain='week',custom={},account='',category='',original='',horizon=12,selected='',dialog='',largeThreshold='',reportType='monthly',reportSelection={},reportSections={},reportCurrency='',exportError='',last=null,disposed=false;
 let currencyChoice='GLOBAL',reportCurrencyChoice='GLOBAL',temporaryChoices=Object.create(null);
 let analysisDimension='accounts';let reportMenu='',reportScroll=0;let reportExpanded={},reportPrefMemory=Object.create(null);let exportTicket=null;let filtersOpen=false,calendarKey='',planGrain='month',budgetPeriod='month',budgetKey='',planEdit=null,planConfirm='',planError=false,opener=null,paintedDialog='';
 const lang=()=>adapter.language?.()==='zh'?1:adapter.language?.()==='my'?2:0;
 const tr=k=>D[k]?.[lang()]||k;
 const displayChoices=(codes,effective)=>[...(adapter.releaseReadOnly?[['GLOBAL',effective+' · '+['Default','默认','မူလ'][lang()]]]:[]),...codes.map(c=>[c,c])];
 function choiceFor(uid,view,codes){if(Object.hasOwn(temporaryChoices,view))return temporaryChoices[view];try{return readPersonalCashflowCurrencyChoiceV265(win.localStorage,uid,view,codes)}catch{return 'GLOBAL'}}
 function effectiveFor(uid,view,codes,choice){try{return resolvePersonalCashflowCurrencyV265(win.localStorage,uid,view,codes,'USD',choice)}catch{return codes.includes(choice)?choice:'USD'}}
 function rememberChoice(uid,view,value,codes){let saved=false;try{saved=savePersonalCashflowCurrencyV265(win.localStorage,uid,view,value,codes)}catch{}if(saved)delete temporaryChoices[view];else temporaryChoices[view]=value}
 const reportPrefKeys=['__all','reportSummary','sources','expenseDetails','accounts','balance','investmentReport','priorNote','history','records','budget','goalsCurrent','recurringCurrent'];
 const cleanReportPrefs=x=>Object.fromEntries(reportPrefKeys.filter(k=>typeof x?.[k]==='boolean'&&Object.hasOwn(x,k)).map(k=>[k,x[k]]));
 function loadReportPrefs(){
  reportSections={};reportExpanded={};if(!adapter.releaseReadOnly||!owner||adapter.owner()!==owner)return;
  let saved=reportPrefMemory[reportType];if(!saved)try{saved=JSON.parse(win.localStorage.getItem('mmhvault_report_prefs_r5_'+owner+'_'+reportType)||'null')}catch{}
  reportSections=cleanReportPrefs(saved?.sections);reportExpanded=cleanReportPrefs(saved?.expanded);
 }
 function saveReportPrefs(){
  if(!adapter.releaseReadOnly||!owner||adapter.owner()!==owner)return;
  const saved={sections:cleanReportPrefs(reportSections),expanded:cleanReportPrefs(reportExpanded)};reportPrefMemory[reportType]=saved;
  try{win.localStorage.setItem('mmhvault_report_prefs_r5_'+owner+'_'+reportType,JSON.stringify(saved))}catch{}
 }
 function captureReportExpanded(d){
  if(!adapter.releaseReadOnly||!d||d.querySelector('[data-report-type]')?.dataset.reportType!==reportType||adapter.owner()!==owner)return;
  let changed=false;for(const item of d.querySelectorAll('details[data-report-expand]')){const key=item.dataset.reportExpand;if(!reportPrefKeys.includes(key))continue;const open=item.open===true;if((reportExpanded[key]===true)!==open){reportExpanded={...reportExpanded,[key]:open};changed=true}}
  if(changed)saveReportPrefs();
 }
 function rememberReportToggle(ev){
  const item=ev.target;if(disposed||dialog!=='report'||!item?.matches?.('details[data-report-expand]')||!root.contains(item)||adapter.owner()!==owner||!reportPrefKeys.includes(item.dataset.reportExpand))return;
  reportExpanded={...reportExpanded,[item.dataset.reportExpand]:item.open===true};saveReportPrefs();
 }
 const locale=()=>['en','zh-CN','my-MM'][lang()];
 const currencyMarks=Object.freeze({USD:'$',THB:'฿',MMK:'Ks',EUR:'€',GBP:'£',JPY:'¥',CNY:'CN¥',KRW:'₩',INR:'₹',SGD:'S$',HKD:'HK$',AUD:'A$',CAD:'C$',NZD:'NZ$',TWD:'NT$',MYR:'RM',IDR:'Rp',PHP:'₱',VND:'₫',KHR:'៛',LAK:'₭',BDT:'৳',LKR:'Rs',NPR:'रु',PKR:'Rs',AMD:'֏',GEL:'₾',TRY:'₺',KZT:'₸',MNT:'₮',ILS:'₪',RUB:'₽',AED:'د.إ',SAR:'ر.س',BND:'B$',MOP:'MOP$',XAU:'XAU',BTC:'₿',ETH:'Ξ'});
 const fmt=(v,c=currency)=>{
  if(!safeNum(v))return '—';
  const number=new Intl.NumberFormat(locale(),{maximumFractionDigits:2,minimumFractionDigits:2});
  if(!adapter.releaseReadOnly)return number.format(v)+' '+c;
  const iso=String(c||'').toUpperCase();
  let mark=Object.hasOwn(currencyMarks,iso)?currencyMarks[iso]:iso;
  if(mark===iso&&/^[A-Z]{3}$/.test(iso))try{mark=new Intl.NumberFormat('en',{style:'currency',currency:iso,currencyDisplay:'symbol'}).formatToParts(0).find(p=>p.type==='currency')?.value||iso}catch{}
  if(!mark||mark===iso)return number.format(v)+(iso?' '+iso:'');
  return (v<0||Object.is(v,-0)?'−':'')+mark+number.format(Math.abs(v));
 };
 const pct=v=>safeNum(v)?new Intl.NumberFormat(locale(),{style:'percent',maximumFractionDigits:1}).format(v):'—';
 const btn=(action,k)=>'<button type="button" class="cfv2-icon" data-action="'+e(action)+'" aria-label="'+e(tr(k))+'" title="'+e(tr(k))+'">'+icon(k)+'</button>';
 const sharedFilterIds={"preset":"mmhCfV238Preset","account":"mmhCfV238Account","category":"mmhCfV238Category","original":"mmhCfV238Original"};
 const select=(name,values,value,label)=>'<label><span>'+e(tr(label))+'</span><select'+(adapter.releaseReadOnly&&Object.hasOwn(sharedFilterIds,name)?' id="'+sharedFilterIds[name]+'"':'')+(name==='reportCurrency'?' name="currency"':'')+' data-field="'+name+'">'+values.map(([v,l])=>'<option value="'+e(v)+'"'+(v===value?' selected':'')+'>'+e(l)+'</option>').join('')+'</select></label>';
 const filterSelect=(name,values,value,label)=>{
  if(!adapter.releaseReadOnly)return select(name,values,value,label);
  const selectedLabel=values.find(([v])=>v===value)?.[1]||tr('all');
  return '<div class="cfv2-inline-field"><span>'+e(tr(label))+'</span><details name="'+(name.startsWith('report')?'cfv2-report-pickers':'cfv2-inline-filters')+'" class="cfv2-inline-picker" data-filter-field="'+e(name)+'"><summary aria-label="'+e(tr(label)+': '+selectedLabel)+'">'+e(selectedLabel)+'</summary><div class="cfv2-inline-options" role="group" aria-label="'+e(tr(label))+'">'+values.map(([v,l])=>'<button type="button" data-filter-option="'+e(v)+'" aria-pressed="'+(v===value)+'"><span>'+e(l)+'</span><span aria-hidden="true">'+(v===value?'✓':'')+'</span></button>').join('')+'</div></details><select hidden tabindex="-1" aria-hidden="true" data-field="'+e(name)+'">'+values.map(([v,l])=>'<option value="'+e(v)+'"'+(v===value?' selected':'')+'>'+e(l)+'</option>').join('')+'</select></div>';
 };
 const card=(title,body,action='',kind='details',controls='')=>'<section class="cfv2-card"><header><h2>'+e(tr(title))+'</h2>'+((controls||action)?'<div class="cfv2-card-controls">'+controls+(action?(['periodDetail','spending'].includes(action)?btn(action,kind).replace('aria-label="'+e(tr(kind))+'" title="'+e(tr(kind))+'"','aria-label="'+e(tr(action))+'" title="'+e(tr(action))+'"'):btn(action,kind)):'')+'</div>':'')+'</header>'+body+'</section>';
 const ratioMarkup=(share,kind)=>'<div class="mmh-summary-ratio" data-tone="'+(kind==='negative'?'negative':'positive')+'"><small>'+e(ratioPercent(share,locale()))+'</small><progress max="100" value="'+ratioFill(share)+'" aria-hidden="true"></progress></div>';
 const metric=(k,v,kind='',ratio=undefined)=>'<div class="cfv2-metric '+kind+'"><span>'+e(tr(k))+'</span><strong>'+e(v)+'</strong>'+(ratio===undefined?'':ratioMarkup(ratio,kind))+'</div>';
 const empty=k=>'<p class="cfv2-muted">'+e(tr(k))+'</p>';
 const grains=['day','week','month','quarter','year'];
 const grainControls=()=>'<div class="cfv2-grain-segments" role="group" aria-label="'+e(tr('period'))+'">'+grains.map(k=>'<button type="button" data-action="grain" data-key="'+k+'" aria-pressed="'+(k===grain)+'">'+e(tr(k==='week'?'weekly':k==='day'?k:k+'Group'))+'</button>').join('')+'</div>';
 const tone=(v)=>!safeNum(v)||v===0?'':v>0?'positive':'negative';
 const items=(arr,kind='')=>arr?.length?'<div class="cfv2-list">'+arr.map(x=>'<div><span>'+e(x.name)+'</span><strong class="cfv2-tone '+e(kind)+'">'+e(fmt(x.amount))+'</strong></div>').join('')+'</div>':empty('noData');
 function reset(next){exportTicket=null;reportExpanded={};reportPrefMemory=Object.create(null);temporaryChoices=Object.create(null);currencyChoice=reportCurrencyChoice='GLOBAL';analysisDimension='accounts';owner=next;tab='summary';preset='month';currency='USD';grain='week';filtersOpen=false;calendarKey='';custom={};account=category=original=selected=dialog='';horizon=12;largeThreshold='';reportType='monthly';reportSelection={};reportSections={};reportCurrency='';reportMenu='';reportScroll=0;exportError='';last=null;planGrain='month';budgetPeriod='month';budgetKey='';planEdit=null;planConfirm='';planError=false;opener=null;paintedDialog=''}
 function currentKey(mode,today){return mode==='month'?today.slice(0,7):today.slice(0,4)}
 function calendarBounds(mode,key,today){
  if(!['month','year'].includes(mode)||!key||key>currentKey(mode,today))return null;
  if(!(mode==='month'?/^\d{4}-(0[1-9]|1[0-2])$/:/^\d{4}$/).test(key)||Number(key.slice(0,4))<1900)return null;
  const y=Number(key.slice(0,4)),m=mode==='month'?Number(key.slice(5,7)):12;
  const start=mode==='month'?key+'-01':key+'-01-01',end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
  return dateRange('custom',today,null,{start,end});
 }
 function stepCalendar(mode,key,n,today){
  const y=Number(key.slice(0,4)),m=mode==='month'?Number(key.slice(5,7))-1:0;
  const d=new Date(Date.UTC(y+(mode==='year'?n:0),m+(mode==='month'?n:0),1));
  const next=mode==='month'?d.toISOString().slice(0,7):d.toISOString().slice(0,4);
  return calendarBounds(mode,next,today)?next:null;
 }
 function calendarControls(){
  const today=adapter.today(),mode=['month','year'].includes(preset)?preset:'',key=calendarKey||currentKey(mode,today);
  const toggle='<div class="cfv2-calendar-toggle" role="group" aria-label="'+e(tr('period'))+'">'+['month','year'].map(k=>'<button type="button" data-action="calendar-mode" data-key="'+k+'" aria-pressed="'+(mode===k)+'">'+e(tr(k==='month'?'calendarMonthly':'calendarYearly'))+'</button>').join('')+'</div>';
  if(!mode)return toggle;
  const prev=stepCalendar(mode,key,-1,today),next=stepCalendar(mode,key,1,today);
  const arrow=(n,label,enabled,glyph)=>'<button type="button" data-action="calendar-step" data-key="'+n+'" aria-label="'+e(tr(label))+'" title="'+e(tr(label))+'"'+(enabled?'':' disabled')+'>'+glyph+'</button>';
  const input='<input type="'+(mode==='month'?'month':'number')+'" data-field="calendarKey" lang="'+e(locale())+'" aria-label="'+e(tr('calendarPick'))+'" value="'+e(key)+'" min="'+(mode==='month'?'1900-01':'1900')+'" max="'+e(currentKey(mode,today))+'"'+(mode==='year'?' step="1"':'')+'>';
  return toggle+'<div class="cfv2-calendar-nav">'+arrow(-1,'calendarPrev',prev,'‹')+input+arrow(1,'calendarNext',next,'›')+'</div>';
 }
 function snapshot(){
  const uid=adapter.owner();if(uid!==owner)reset(uid);
  if(!uid)return null;
  const source=adapter.read();if(adapter.owner()!==uid||source?.owner!==uid||source.ready!==true||!Array.isArray(source.rows)||source.rows.some(r=>r?.user_id!==uid))return null;
  const codes=[...new Set(['USD',...(source.currencies||[])])].filter(c=>/^[A-Z]{3}$/.test(c));
  if(adapter.releaseReadOnly){
   currencyChoice=choiceFor(uid,tab,codes);currency=effectiveFor(uid,tab,codes,currencyChoice);
   if(dialog==='report'){reportCurrencyChoice=choiceFor(uid,'report',codes);reportCurrency=effectiveFor(uid,'report',codes,reportCurrencyChoice)}
  }else if(!codes.includes(currency))currency='USD';
  const today=adapter.today(),range=(calendarKey&&['month','year'].includes(preset)?calendarBounds(preset,calendarKey,today):null)||dateRange(preset,today,source.earliest,custom),scope={...range,currency,accounts:account?[account]:[],categories:category?[category]:[],originalCurrencies:original?[original]:[]};
  const args={rows:source.rows,scope,accountRate:source.accountRate,displayRate:source.displayRate,groupOf:source.groupOf,isLinkedInvestment:source.isLinkedInvestment};
  const movements=summarizeMovements(args),investmentSource=source.investmentSource?.(),investment=investmentReport({owner:uid,source:investmentSource,scope,today});
  const audit=tab==='summary'?auditMovements({...args,owner:uid,investmentSource}):null;
  const data=summarize(args),prev=!adapter.releaseReadOnly?summarize({...args,scope:{...scope,...previousRange(range)}}):null,series=data.complete?trend(data.included,range,grain):[];
  const cashSnapshot=tab==='summary'&&data.complete?source.reconciliation?.():null;
  const bridge=tab==='summary'&&data.complete?balanceBridge({scope,net:data.totals.net,displayRate:source.displayRate,
   snapshot:cashSnapshot,investmentSource,groupOf:source.groupOf,isLinkedInvestment:source.isLinkedInvestment,accountRate:source.accountRate,owner:uid}):null;
  const factor=scope.currency==='USD'?1:source.displayRate(scope.currency);
  const cashMovement=cashMovementSummary(bridge,source.accountRate,factor),cashSplit=splitCashMovement(cashMovement),cashAssets=currentAssetSummary(cashSnapshot,factor);
  const analytics=analyze(data,{fixedOf:source.fixedOf,largeThreshold:largeThreshold.trim()!==''?Number(largeThreshold):null});
  const comparison=prev?compare(data.totals,prev.totals):null;
  const plan=source.planning?.(currency)||null,configured=source.configured?.()||null;
  const normalized=planKit.validPlan(plan);
  // Release views only need health when its details dialog is opened.
  let healthData=null;
  if(!adapter.releaseReadOnly||dialog==='health'){
   const target=normalized?plan.goals.find(g=>g.kind==='savingsRate')?.target:null;
   const hs={...(source.healthInputs?.(currency)||{}),...(target!=null?{savingsTarget:target}:{})};
   const months=[];let anchor=today;
   for(let i=0;i<3;i++){const p=dateRange('lastMonth',anchor);months.unshift(summarize({...args,scope:{...p,currency,accounts:[],categories:[],originalCurrencies:[]}}));anchor=p.start;}
   healthData=health({...hs,threeMonths:months});
  }
  const historyData=history({rows:source.verifiedHistory?.(),owner:uid,currency,rate:source.displayRate(currency)});
  const balances=source.balances?.(scope)||{};
  const currentAssets=source.currentAssets?.(currency)??null;
  const currentCashBalance=tab==='analysis'?source.currentCashBalance?.(currency)??null:null;
  const bal=reconcile({opening:balances.opening,closing:balances.closing,net:data.totals.net});
  let planModel=null,dailyBudget=null;
  if(normalized){
   const actual=(period,key,c)=>{const r=planKit.bounds(period,key);if(!r||r.start>today)return null;return summarize({...args,scope:{...actualRange(r,today),currency:c,accounts:[],categories:[],originalCurrencies:[]}})};
   const bk=budgetKey||(budgetPeriod==='year'?today.slice(0,4):today.slice(0,7)),b=plan.budgets.find(x=>x.period===budgetPeriod&&x.key===bk);
   if(tab==='analysis'){
    const current=plan.budgets.find(x=>x.period==='month'&&x.key===today.slice(0,7));
    if(current?.categories?.some(x=>x.amount>0))dailyBudget=dailyCategoryBudget(current,actual('month',current.key,current.currency),today);
   }
   const goals=plan.goals.map(g=>{const period=g.kind==='annualSavings'?'year':'month',key=g.kind==='savingsRate'?today.slice(0,7):g.key,c=g.kind==='savingsRate'?currency:g.currency;return {...g,...planKit.goalStatus(g,actual(period,key,c))}});
   planModel={forecast:planKit.forecast(plan,{opening:currentAssets,today,months:horizon,currency,rate:source.displayRate,accountRate:source.accountRate}),budget:b?{...b,...planKit.budgetStatus(b,actual(b.period,b.key,b.currency))}:null,goals,recurring:planKit.recurringMonth(plan.recurring,today.slice(0,7),currency,source.displayRate,source.accountRate)};
  }
  let reportModel=null;
  if(dialog==='report'){const sel={month:today.slice(0,7),year:today.slice(0,4),start:range.start,end:range.end,...reportSelection};try{const rc=codes.includes(reportCurrency)?reportCurrency:currency,rr=actualRange(reportRange(reportType,sel,range,today),today),rs={...scope,...rr,currency:rc},rd=summarize({...args,scope:rs}),ra=analyze(rd,{fixedOf:source.fixedOf}),rb=source.balances?.(rs)||{};const reportActual=(period,key,c)=>{const r=planKit.bounds(period,key);if(!r||r.start>today)return null;return summarize({...args,scope:{...actualRange(r,today),currency:c,accounts:[],categories:[],originalCurrencies:[]}})};const context=reportContext({scope:rs,today,plan:source.planning?.(rc)||null,actual:reportActual,prior:summarize({...args,scope:{...rs,...previousRange(rs)}}),currentAssets:source.currentAssets?.(rc)??null,healthInputs:source.healthInputs?.(rc)});if(context?.budgets){const converted=context.budgets.map(b=>displayLayoutBudgetR3(b,rc,source.displayRate));context.budgets=converted.some(b=>b===null)?null:converted;}reportModel=makeReport({context,investment:investmentReport({owner:uid,source:investmentSource,scope:rs,today}),movements:summarizeMovements({...args,scope:rs}),type:reportType,scope:rs,data:rd,analytics:ra,balances:reconcile({...rb,net:rd.totals.net}),history:history({rows:source.verifiedHistory?.(),owner:uid,currency:rc,rate:source.displayRate(rc)}),label:tr});let verified=null;try{verified=win.MMHV11HierarchyLive?.readM004FinancialRollup?.(source,rs,rd);reportModel=appendM004ReportSection(reportModel,verified,uid,tr);reportModel=attachReportHierarchy(reportModel,verified,uid,tr)}catch{/* keep original report */}reportModel=attachReportRecordPaths(reportModel,rd,source,verified,uid,row=>win.MMHV11HierarchyLive?.readM004HistoryPath?.(row),tr)}catch{reportModel=null}}
  let layoutMonths=null;
  if(adapter.releaseReadOnly&&tab==='analysis'&&preset!=='year'){
   const anchor=new Date(range.end+'T00:00:00Z');
   const monthStart=n=>new Date(Date.UTC(anchor.getUTCFullYear(),anchor.getUTCMonth()+n,1)).toISOString().slice(0,10);
   const history=Array.from({length:6},(_,i)=>{
    const start=monthStart(i-5),end=new Date(Date.parse(monthStart(i-4)+'T00:00:00Z')-86400000).toISOString().slice(0,10);
    const bounds={...scope,start,end:end>today?today:end};
    return {key:start.slice(0,7),bounds,data:summarize({...args,scope:bounds})};
   });
   const lastTwo=history.slice(-2);
   const hierarchy=lastTwo.map(x=>{if(!x.data.complete)return null;try{
    const rows=win.MMHV11HierarchyLive?.readM004Analysis?.(source,x.bounds,x.data);
    return Array.isArray(rows)&&rows.every(r=>['Expense','Personal'].includes(r.group)&&typeof r.category==='string'&&Array.isArray(r.path)&&r.path.length>0&&r.path.every(p=>typeof p==='string')&&safeNum(r.total)&&r.total>=0)?rows:null;
   }catch{return null}});
   layoutMonths={history,previous:lastTwo[0],current:lastTwo[1],hierarchy};
  }
  let annualPrior=null,annualPriorRange=null;
  if(adapter.releaseReadOnly&&tab==='analysis'&&preset==='year'){
   const startYear=Number(range.start.slice(0,4))-1;
   const endMonth=Number(range.end.slice(5,7)),endDay=Number(range.end.slice(8,10));
   const lastDay=new Date(Date.UTC(startYear,endMonth,0)).getUTCDate();
   annualPriorRange={start:String(startYear)+'-01-01',end:String(startYear)+'-'+String(endMonth).padStart(2,'0')+'-'+String(Math.min(endDay,lastDay)).padStart(2,'0')};
   annualPrior=summarize({...args,scope:{...scope,...annualPriorRange}});
  }
  let m004Analysis=null,m004Daily=null,m004Flow=null;
  if(!adapter.releaseReadOnly&&tab==='summary'&&data.complete===true)try{m004Flow=win.MMHV11HierarchyLive?.readM004FinancialRollup?.(source,scope,data)??null}catch{}
  if(!adapter.releaseReadOnly&&tab==='analysis'&&data.complete===true)try{m004Daily=root.ownerDocument.defaultView.MMHV11HierarchyLive?.readM004Daily?.(source,today,currency)??null}catch{}
  if(!adapter.releaseReadOnly&&tab==='analysis'&&data.complete===true)try{m004Analysis=root.ownerDocument.defaultView.MMHV11HierarchyLive?.readM004Analysis?.(source,scope,data)??null}catch{}
  if(adapter.owner()!==uid||source.isCurrent?.()===false)return null;
  return {bridge,cashSnapshot,cashMovement,cashSplit,cashAssets,audit,layoutMonths,annualPrior,annualPriorRange,m004Analysis,m004Daily,m004Flow,source,codes,range,scope,data,movements,investment,prev,series,bal,plan,planModel,configured,currentAssets,currentCashBalance,analytics,comparison,healthData,historyData,reportModel,dailyBudget};
 }

 // R9: inspect the already-computed display series; no new reads or calculations.
 function trendFields(r,expenseOnly){
  return expenseOnly?[[tr('expenseLegend'),fmt(r.expense),'expense']]:[[tr('incomeLegend'),fmt(r.income),'income'],[tr('expenseLegend'),fmt(r.expense),'expense'],[tr('operatingNet'),fmt(r.net),'net']];
 }
 function trendAttrs(r,expenseOnly){
  const fields=trendFields(r,expenseOnly);
  return ' data-cfv2-trend-point="" data-period="'+e(r.key)+'" data-values="'+e(JSON.stringify(fields))+'" aria-label="'+e([r.key,...fields.map(([label,value])=>label+' '+value)].join(' · '))+'" aria-pressed="false"';
 }
 const trendTip=()=>'<div class="cfv2-trend-cross" hidden aria-hidden="true"><i class="cfv2-trend-vline"></i><i class="cfv2-trend-hline"></i><span class="cfv2-trend-date"></span></div><div class="cfv2-trend-tip" hidden role="status" aria-live="polite"></div>';
 function bindTrendInspect(box,isCurrent){
  const tip=box.querySelector('.cfv2-trend-tip'),cross=box.querySelector('.cfv2-trend-cross');
  if(!tip||!cross)return;
  const vertical=cross.querySelector('.cfv2-trend-vline'),horizontal=cross.querySelector('.cfv2-trend-hline'),date=cross.querySelector('.cfv2-trend-date');
  const getHits=()=>[...box.querySelectorAll('[data-cfv2-trend-point]')];
  let pinned=null,active=null,pointerKind='';
  const point=target=>{const p=target?.closest?.('[data-cfv2-trend-point]');return p&&box.contains(p)?p:null};
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,Math.max(lo,hi)));
  function clear(){if(active)active.removeAttribute('data-trend-active');if(pinned)pinned.setAttribute('aria-pressed','false');active=null;pinned=null;tip.hidden=true;cross.hidden=true;tip.replaceChildren()}
  function show(p,ev){
   if(!isCurrent()||!p||!box.contains(p)){clear();return}
   if(active!==p||tip.hidden){
    let fields;try{fields=JSON.parse(p.dataset.values)}catch{clear();return}
    if(active)active.removeAttribute('data-trend-active');active=p;p.setAttribute('data-trend-active','true');
    const heading=doc.createElement('strong');heading.className='cfv2-trend-period';heading.textContent=p.dataset.period;
    const rows=fields.map(([label,value,kind])=>{const row=doc.createElement('div'),name=doc.createElement('span'),amount=doc.createElement('b');row.className='cfv2-trend-row';name.textContent=label;amount.textContent=value;amount.className='cfv2-trend-'+kind;row.append(name,amount);return row});
    tip.replaceChildren(heading,...rows);date.textContent=p.dataset.period;tip.hidden=false;cross.hidden=false;
   }
   const bounds=box.getBoundingClientRect(),target=p.getBoundingClientRect();
   const sx=box.scrollLeft,sy=box.scrollTop,w=box.clientWidth,h=box.clientHeight;
   const hits=getHits();if(!hits.length){clear();return}
   const first=hits[0].getBoundingClientRect(),last=hits[hits.length-1].getBoundingClientRect();
   const x=clamp(target.left+target.width/2-bounds.left,0,w);
   const top=clamp(target.top-bounds.top,0,h),bottom=clamp(target.bottom-bounds.top-20,top,h);
   const y=clamp(Number.isFinite(ev?.clientY)?ev.clientY-bounds.top:(top+bottom)/2,top,bottom);
   const left=clamp(first.left-bounds.left,0,w),right=clamp(last.right-bounds.left,left,w);
   vertical.style.cssText='left:'+(sx+x)+'px;top:'+(sy+top)+'px;height:'+(bottom-top)+'px';
   horizontal.style.cssText='left:'+(sx+left)+'px;top:'+(sy+y)+'px;width:'+(right-left)+'px';
   const dw=date.offsetWidth,dh=date.offsetHeight;
   date.style.left=(sx+clamp(x-dw/2,4,w-dw-4))+'px';
   date.style.top=(sy+clamp(bottom+2,0,h-dh-2))+'px';
   const tw=tip.offsetWidth,th=tip.offsetHeight;
   const px=x+14+tw<=w-4?x+14:x-14-tw;
   const py=y+12+th<=h-4?y+12:y-12-th;
   tip.style.left=(sx+clamp(px,4,w-tw-4))+'px';
   tip.style.top=(sy+clamp(py,4,h-th-4))+'px';
  }
  function toggle(p,ev){if(!isCurrent()){clear();return}if(pinned===p){clear();return}if(pinned)pinned.setAttribute('aria-pressed','false');pinned=p;p.setAttribute('aria-pressed','true');show(p,ev)}
  box.addEventListener('pointerdown',ev=>{pointerKind=ev.pointerType});
  box.addEventListener('pointermove',ev=>{if(ev.pointerType!=='mouse'||pinned)return;const p=point(ev.target);if(p)show(p,ev);else clear()});
  box.addEventListener('pointerleave',ev=>{if(ev.pointerType==='mouse'&&!pinned)clear()});
  box.addEventListener('focusin',ev=>{const p=point(ev.target);if(p&&!pinned&&pointerKind!=='touch')show(p)});
  box.addEventListener('focusout',ev=>{if(!pinned&&!point(ev.relatedTarget))clear()});
  box.addEventListener('click',ev=>{const p=point(ev.target),kind=ev.pointerType||pointerKind;pointerKind='';if(!p){clear();return}if(ev.detail===0||kind==='touch'||kind==='pen')toggle(p,ev.detail===0?undefined:ev);else{if(pinned)clear();show(p,ev)}});
  box.addEventListener('keydown',ev=>{pointerKind='';const p=point(ev.target);if(ev.key==='Escape'){clear();ev.preventDefault();ev.stopPropagation()}else if(p&&['ArrowLeft','ArrowRight'].includes(ev.key)){ev.preventDefault();if(pinned)clear();const hits=getHits(),i=hits.indexOf(p),next=hits[clamp(i+(ev.key==='ArrowLeft'?-1:1),0,hits.length-1)];next?.focus();if(next)show(next)}else if(p&&p.tagName.toLowerCase()!=='button'&&['Enter',' '].includes(ev.key)){ev.preventDefault();if(!ev.repeat)toggle(p)}});
  box.addEventListener('scroll',clear,{passive:true});box.addEventListener('cfv2-trend-clear',clear);
 }
 function chart(series,inspect=false){
  if(!series.length)return empty('noData');
  const max=Math.max(1,...series.map(x=>Math.max(x.income,x.expense)));
  return '<div class="cfv2-chart-scroll'+(inspect?' cfv2-trend-inspect':'')+'"><div class="cfv2-chart">'+series.map(b=>'<button type="button"'+(inspect?trendAttrs(b,false):' data-action="point" data-key="'+e(b.key)+'" title="'+e(b.key+' · '+tr('income')+' '+fmt(b.income)+' · '+tr('expense')+' '+fmt(b.expense))+'" aria-label="'+e(b.key+' '+fmt(b.net))+'"')+'><span class="cfv2-bars"><i style="height:'+Math.max(0,b.income/max*100)+'%"></i><i style="height:'+Math.max(0,b.expense/max*100)+'%"></i></span><small>'+e(b.key)+'</small></button>').join('')+'</div>'+(inspect?trendTip():'')+'</div>';
 }
 function detailTable(headers,rows){return '<div class="cfv2-separated-table"><table role="table"><thead role="rowgroup"><tr role="row">'+headers.map(k=>'<th role="columnheader" scope="col">'+e(tr(k))+'</th>').join('')+'</tr></thead><tbody role="rowgroup">'+rows.map(row=>'<tr role="row">'+row.map((cell,i)=>'<td role="cell" data-label="'+e(tr(headers[i]))+'">'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
 function amountCell(v,kind,c=currency){return '<strong class="cfv2-tone '+e(kind)+'">'+e(fmt(v,c))+'</strong>'}
 function dimension(rows,by=analysisDimension){return rows?.length?detailTable([by==='accounts'?'account':'currency','incomeLegend','expenseLegend'],rows.map(r=>[e(r.name),amountCell(r.income,'positive'),amountCell(r.expense,'negative')])):empty('noData')}
 function rank(rows){return rows?.length?detailTable(['category','date','account','amount'],rows.map(r=>[e(r.category),e(r.date),e(r.account),amountCell(r.amount,'negative')])):empty('noData')}
 function historyList(rows){return rows?.length?'<div class="cfv2-list">'+rows.map(r=>'<div><span>'+e(r.date)+'</span><strong>'+e(fmt(r.amount))+'</strong></div>').join('')+'</div>':empty('unavailable')}
 function healthPanel(h){return '<div class="cfv2-metrics">'+metric('score',h.score===null?'—':h.score+' / 100','accent')+metric('expenseRatio',pct(h.expenseRatio),'negative')+metric('cashRatio',pct(h.cashRatio),'')+metric('investmentRatio',pct(h.investmentRatio))+metric('emergencyMonths',safeNum(h.emergencyMonths)?h.emergencyMonths.toFixed(1):'—')+'</div>'}
 function categoryBars(rows){return rows?.length?'<div class="cfv2-list">'+rows.map(r=>'<div><span>'+e(r.name)+'<progress max="100" value="'+Math.max(0,Math.min(100,(r.share??0)*100))+'"></progress></span><strong class="cfv2-tone negative">'+e(fmt(r.amount))+' <small>· '+e(pct(r.share))+'</small></strong></div>').join('')+'</div>':empty('noData')}
 function analysisPanel(s){const a=s.analytics;if(!a)return empty('missing');
  const dimensionPicker=filterSelect('analysisDimension',['accounts','currencies'].map(k=>[k,tr(k)]),analysisDimension,'analysisBy');
  return card('analysisBy',dimension(a[analysisDimension]),'','details',dimensionPicker)+card('health',healthPanel(s.healthData));
 }
 function spendingPanel(s){const a=s.analytics;if(!a)return empty('missing');return '<div class="cfv2-metrics">'+metric('fixed',fmt(a.fixed.fixed),'negative')+metric('variable',fmt(a.fixed.variable),'negative')+metric('unknown',fmt(a.fixed.unknown))+metric('avgExpense',fmt(a.averageExpense),'negative')+metric('individual',fmt(s.data.totals.individual),'negative')+metric('personal',fmt(s.data.totals.personal),'negative')+'</div>';
 }
 function configuredPlanning(s){
  const valid=!!s.planModel&&planKit.validPlan(s.plan),p=valid?s.plan:{budgets:[],goals:[],recurring:[]},m=s.planModel,cards=[];
  if(p.budgets.length){const b=m.budget;
   const current=b?'<p class="cfv2-muted">'+e(b.key+' · '+tr(b.basis==='expense-personal'?'budgetCombinedBasis':'budgetBasis'))+'</p><div class="cfv2-metrics">'+metric('budgetLimit',fmt(b.total,b.currency))+metric('used',fmt(b.used,b.currency),'negative')+metric('remaining',fmt(b.remaining,b.currency),tone(b.remaining))+metric('budgetUtilization',pct(b.ratio),b.over?'negative':'')+'</div>'+(safeNum(b.ratio)?'<progress max="100" value="'+Math.max(0,Math.min(100,b.ratio*100))+'"></progress>':'')+(b.categories.length?detailTable(['category','budgetLimit','used','remaining'],b.categories.map(c=>[e(c.group?c.category+' · '+c.group:c.category),amountCell(c.amount,'',b.currency),amountCell(c.used,'negative',b.currency),amountCell(c.remaining,tone(c.remaining),b.currency)])):''):'';
   const other=p.budgets.filter(x=>!b||x.id!==b.id);
   cards.push(card(b&&adapter.releaseReadOnly?'budgetCurrent':'budget',current+(other.length?detailTable(['period','budgetLimit'],other.map(x=>[e(x.key+' · '+tr(x.period+'Group')),amountCell(x.total,'',x.currency)])):'')))}
  if(p.goals.length)cards.push(card('goals','<div class="cfv2-list">'+m.goals.map(g=>'<div><span>'+e(g.name)+'</span><strong>'+e(g.kind==='savingsRate'?pct(g.progress)+' / '+pct(g.target):fmt(g.progress,g.currency)+' / '+fmt(g.target,g.currency))+'</strong></div>').join('')+'</div>'));
  if(p.recurring.length)cards.push(card('recurring','<div class="cfv2-list">'+m.recurring.rows.map(r=>'<div><span>'+e(r.name)+'</span><strong class="cfv2-tone '+(r.kind==='income'?'positive':r.kind==='expense'?'negative':'')+'">'+e(fmt(r.amount,r.currency))+'</strong></div>').join('')+'</div>'));
  const live=s.configured;
  if(live?.goals?.length&&!p.goals.length)cards.push(card('goalsCurrent','<p class="cfv2-muted">'+e(tr('goalsNote'))+'</p>'+detailTable(['name','goalSaved','target','progress','due','scheduleStatus'],live.goals.map(g=>[e(g.name),amountCell(g.progress,'positive',g.currency),amountCell(g.target,'',g.currency),e(pct(g.progress/g.target)),e(g.due||'—'),e(tr(g.status==='completed'?'goalCompleted':'active'))]))));
  if(live?.recurring?.length&&!p.recurring.length){
   const native=(account,value,kind)=>{const c=s.source.accountRate?.(account)?.currency;return c?amountCell(value,kind,c):'—'};
   const type=r=>tr(r.type==='Income'?'incomeLegend':r.type==='Expense'?'expenseLegend':'scheduleTransfer');
   const frequency=r=>tr({weekly:'scheduleWeekly',monthly:'scheduleMonthly',yearly:'scheduleYearly'}[r.frequency]);
   cards.push(card('recurringCurrent','<p class="cfv2-muted">'+e(tr('scheduleNote'))+'</p>'+detailTable(['name','scheduleType','inflow','outflow','frequency','due','scheduleStatus'],live.recurring.map(r=>[e(r.name),e(type(r)),r.toAccount?native(r.toAccount,r.to,'positive'):'—',r.fromAccount?native(r.fromAccount,r.from,'negative'):'—',e(frequency(r)),e(r.due),e(tr(r.status))]))));
  }
  return cards.length?'<div class="cfv2-configured-grid">'+cards.join('')+'</div>':'';
 }
 function movementPanel(m,detail=false){const note='<p class="cfv2-muted">'+e(tr('movementNote'))+'</p>';return note+detailTable(detail?['type','movementCount','inflow','outflow','net']:['type','movementCount','net'],movementKinds.map(k=>{const v=m.groups[k];return [e(tr(k)),e(v.count),...(detail?[amountCell(v.inflow,'positive'),amountCell(v.outflow,'negative')]:[]),amountCell(v.net,tone(v.net))]}))}
 function investmentPanel(m,detail=false){if(!m)return empty('unavailable');const metrics=detail?[['periodRealized','periodRealized'],['holdingCost','cost'],['holdingValue','value'],['realized','realized'],['unrealized','unreal'],['lifetimePL','total']]:[['periodRealized','periodRealized'],['unrealized','unreal'],['lifetimePL','total']];return '<p class="cfv2-muted">'+e(tr('investmentNote')+' · '+m.asOf)+'</p>'+detailTable(['metric',...m.rows.map(r=>tr(r.asset==='Gold'?'goldAsset':'cryptoAsset')+' · '+r.currency)],metrics.map(([label,key])=>[e(tr(label)),...m.rows.map(r=>amountCell(r[key],['cost','value'].includes(key)?'':tone(r[key]),r.currency))]));}
 const currencyCountries={USD:'US',THB:'TH',MMK:'MM',EUR:'EU',GBP:'GB',JPY:'JP',CNY:'CN',RMB:'CN',KRW:'KR',INR:'IN',SGD:'SG',HKD:'HK',AUD:'AU',CAD:'CA',NZD:'NZ',TWD:'TW',MYR:'MY',IDR:'ID',PHP:'PH',VND:'VN',KHR:'KH',LAK:'LA',BDT:'BD',LKR:'LK',NPR:'NP',PKR:'PK',TRY:'TR',RUB:'RU',AED:'AE',SAR:'SA',BND:'BN',MOP:'MO',ILS:'IL',KZT:'KZ',MNT:'MN',GEL:'GE',AMD:'AM'};
 const currencyMark=c=>{const iso=String(c||'').toUpperCase(),country=currencyCountries[iso];const flag=country?String.fromCodePoint(...[...country].map(ch=>127397+ch.charCodeAt(0))):(currencyMarks[iso]||'');return '<span class="cf-currency-mark"><span aria-hidden="true">'+e(flag)+'</span> '+e(iso)+'</span>'};
 const signedCash=v=>safeNum(v)?(v>0?'+':v<0?'−':'')+fmt(Math.abs(v)):'—';
 const cashTone=v=>safeNum(v)&&v!==0?(v<0?'negative':'positive'):'';
 const cashRow=(k,v,cls='',signed=true)=>'<div class="cf-simple-row '+cls+'"><span>'+e(tr(k))+'</span><strong class="'+cashTone(v)+'">'+e(signed?signedCash(v):fmt(v))+'</strong></div>';
 const cashCurrency=s=>'<div class="cf-cash-currency">'+e(tr('currency'))+' · '+currencyMark(s.scope.currency)+'</div>';
 const cashCents=v=>Math.sign(v)*Math.round(Math.abs(v)*100);
 function cashDetails(s){
  const m=s.cashMovement,split=s.cashSplit,inv=investmentMovementBreakdown(m,s.audit);
  const investmentRows=inv&&inv.inflow>0&&inv.outflow>0?cashRow('investmentCashIn',inv.inflow)+cashRow('investmentCashOut',-inv.outflow):'';
  return '<div class="cf-cash-details">'+cashCurrency(s)+
   '<h3>'+e(tr('cashAdjustments'))+'</h3>'+cashRow('auditInvestment',m?.investment)+(investmentRows?'<div class="cf-loan-breakdown">'+investmentRows+'</div>':'')+cashRow('adjustments',m?.adjustments)+
   (m?.other?cashRow('nativeOther',m.other):'')+cashRow('internalValuation',m?.transfers)+
   cashRow('adjustmentTotal',split?.adjustment,'cf-cash-highlight cf-cash-net')+
   (!split?'<p>'+e(tr('cashUnavailable'))+'</p>':'')+'</div>';
 }
 function loanDetails(s){
  const m=s.cashMovement,split=s.cashSplit,loans=loanMovementBreakdown(m,s.audit),parts=s.audit?.groups.find(g=>g.kind==='loans')?.loanParts;
  const partsValid=loans&&parts&&Object.values(parts).every(safeNum)&&Math.abs(Object.values(parts).reduce((a,b)=>a+b,0)-m.loans)<=Math.max(1e-8,Math.abs(m.loans)*1e-12);
  const loanRows=partsValid?['borrowed','repaidToYou','lent','paidByYou','unclassified'].filter(k=>parts[k]!==0).map(k=>cashRow(k,parts[k])).join(''):
   loans?cashRow('loanIn',loans.inflow)+cashRow('loanOut',-loans.outflow):'';
  return '<div class="cf-cash-details">'+cashCurrency(s)+loanRows+cashRow('loans',split?.loan,'cf-cash-highlight cf-cash-net')+
   (preset==='year'?cashRow('loanReceivable',s.cashAssets?.receivable,'cf-cash-highlight',false):'')+
   (!split?'<p>'+e(tr('cashUnavailable'))+'</p>':'')+'</div>';
 }
 function kpis(s){
  const t=s.data.totals,shares=summaryShares(t,s.data.complete),split=s.cashSplit,assets=s.cashAssets;
  const detail=(action,label)=>'<button type="button" class="cf-simple-detail-button" data-action="'+action+'" aria-haspopup="dialog" aria-label="'+e(tr(label))+'" title="'+e(tr(label))+'"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="4" width="14" height="16" rx="2"/><path d="M9 9h6M9 13h6M9 17h3"/></svg></button>';
  // All percentages use selected-period ordinary income; no fabricated ratio
  // when income or the verified amount is unavailable. Annual assets remain
  // current all-account valuations; monthly remaining is exclusively period flow.
  const annual=preset==='year',share=v=>s.data.complete?incomeShare(v,t.income):null;
  const custom=(k,v,cls,kind='',button='',title='',signed=false)=>'<div class="cfv2-metric '+cls+' '+kind+'"'+(title?' title="'+e(title)+'"':'')+'><span>'+e(tr(k))+'</span><strong>'+e(signed?signedCash(v):fmt(v))+'</strong>'+ratioMarkup(share(v),kind)+button+'</div>';
  // The pure remaining share excludes loans. Cash adjustments already carry
  // their cash-flow sign, so adding them subtracts outflows exactly once.
  const pure= s.data.complete&&split&&[t.income,t.expense,split.adjustment].every(safeNum)?t.income-t.expense+split.adjustment:null;
  const pureRatio=()=>{
   const kind=safeNum(pure)&&pure<0?'negative':'positive';
   return ratioMarkup(share(pure),kind).replace('<small>','<small class="cf-ratio-trigger" role="button" tabindex="0" aria-expanded="false" aria-describedby="cfv2-pure-ratio-tip">').replace('</small>','</small><span id="cfv2-pure-ratio-tip" class="cf-ratio-tooltip" role="tooltip">'+e(tr('pureRatioNote'))+'</span>');
  };
  const withPure=(k,v,kind)=>'<div class="cfv2-metric cf-simple-total '+kind+'"><span>'+e(tr(k))+'</span><strong>'+e(fmt(v))+'</strong>'+pureRatio()+'</div>';
  const cards=[metric('income',fmt(t.income),'positive',shares.income),metric('expense',fmt(t.expense),'negative',shares.expense),
   custom('otherCash',split?.adjustment,'cf-simple-other',cashTone(split?.adjustment),detail('cashDetails','cashDetails'),'',true)];
  if(annual){
   cards.push(metric('investmentData',fmt(assets?.investment),'positive',share(assets?.investment)),
    custom('loanReceivable',assets?.receivable,'cf-simple-loan','positive',detail('loanDetails','loanDetails')),
    withPure('totalAssetsCard',assets?.total,'positive'));
  }else{
   // Show the loan card for activity even when repayments offset the outflow.
   if(s.audit?.groups?.some(g=>g.kind==='loans'&&g.count>0)||safeNum(split?.loan)&&split.loan!==0)
    cards.push(custom('loans',split?.loan,'cf-simple-loan',cashTone(split?.loan),detail('loanDetails','loanDetails'),'',true));
   cards.push(withPure(preset==='month'||preset==='lastMonth'?'monthlyRemaining':'periodRemaining',split?.net,cashTone(split?.net)));
  }
  return '<div class="cfv2-metrics cfv2-kpis cf-simple-kpis" data-cfv2-count="'+cards.length+'">'+cards.join('')+'</div>';
 }
 function comparePanel(s){
  if(!s.data.complete||!s.prev.complete)return empty('missing');
  const rows=[['income','income'],['expense','expense'],['operatingNet','net'],['savings','savingsRate']];
  return '<p class="cfv2-muted">'+e(tr('priorNote')+' · '+previousRange(s.range).start+' – '+previousRange(s.range).end+(!s.prev.included.length?' · '+tr('noPrior'):''))+'</p><div class="cfv2-report-table"><table><thead><tr>'+['metric','previous','delta'].map(k=>'<th>'+e(tr(k))+'</th>').join('')+'</tr></thead><tbody>'+rows.map(([label,key])=>{const f=key==='savingsRate'?pct:fmt,hasPrior=s.prev.included.length>0,delta=s.comparison[key].delta;return '<tr><td>'+e(tr(label))+'</td><td>'+e(hasPrior?f(s.prev.totals[key]):'—')+'</td><td class="cfv2-tone '+(hasPrior?tone(key==='expense'?-delta:delta):'')+'">'+e(!hasPrior||!safeNum(delta)?'—':key==='savingsRate'?(delta*100).toFixed(1)+' '+tr('percentagePoints'):fmt(delta))+'</td></tr>'}).join('')+'</tbody></table></div>';
 }
 function periodDetails(s){const {series,data}=s;return series.length?'<div class="cfv2-report-table"><table role="table"><thead role="rowgroup"><tr role="row">'+['period','incomeLegend','expenseLegend','operatingNet'].map(k=>'<th role="columnheader" scope="col">'+e(tr(k))+'</th>').join('')+'</tr></thead><tbody role="rowgroup">'+series.map(r=>'<tr role="row"><td role="cell" data-label="'+e(tr('period'))+'">'+e(r.key)+'</td><td role="cell" data-label="'+e(tr('incomeLegend'))+'" class="cfv2-tone positive">'+e(fmt(r.income))+'</td><td role="cell" data-label="'+e(tr('expenseLegend'))+'" class="cfv2-tone negative">'+e(fmt(r.expense))+'</td><td role="cell" data-label="'+e(tr('operatingNet'))+'" class="cfv2-tone '+tone(r.net)+'">'+e(fmt(r.net))+'</td></tr>').join('')+'</tbody></table></div>':empty(data.complete?'noData':'missing');}
 function layoutRhythm(s){
  if(!s.data.complete)return empty('missing');
  const days=(Date.parse(s.range.end+'T00:00:00Z')-Date.parse(s.range.start+'T00:00:00Z'))/86400000+1,t=s.data.totals;
  const expenses=s.data.included.filter(r=>r.kind==='expense'&&r.amount>0);
  return '<div class="cfv2-metrics">'+metric('layoutWeekIncome',fmt(t.income*7/days),'positive')+metric('layoutWeekExpense',fmt(t.expense*7/days),'negative')+metric('layoutMaxExpense',fmt(expenses.reduce((m,r)=>Math.max(m,r.amount),0)),'negative')+metric('avgExpense',fmt(s.analytics?.averageExpense),'negative')+'</div>';
 }
 function layoutTrendSvg(series,expenseOnly=false,compact=false,availableWidth=0){
  if(!series.length)return null;
  const values=series.flatMap(x=>expenseOnly?[x.expense]:[x.income,x.expense,x.net]).filter(safeNum);
  if(!values.length)return null;
  const low=Math.min(0,...values),high=Math.max(1,...values),span=high-low;
  const {width:W,height:H}=compact?cashflowTrendSize(series.length,availableWidth):{width:Math.max(460,series.length*64+78),height:220},top=12,bottom=H-35,left=58,step=(W-left-12)/series.length,bw=Math.min(23,step*.25),y=v=>bottom-(v-low)*(bottom-top)/span;
  const bars=series.map((r,i)=>{
   const x=left+step*(i+.5);
   const bar=(v,dx,cls)=>safeNum(v)?'<rect class="'+cls+'" x="'+(x+dx)+'" y="'+Math.min(y(0),y(v))+'" width="'+bw+'" height="'+Math.abs(y(0)-y(v))+'" rx="3"></rect>':'';
   const text=series.length>18&&i%Math.ceil(series.length/12)!==0?'':'<text x="'+x+'" y="'+(H-13)+'" text-anchor="middle">'+e(r.key)+'</text>';
   return (expenseOnly?bar(r.expense,-bw/2,'cf-layout-expense-only'):bar(r.income,-bw-2,'cf-layout-income')+bar(r.expense,2,'cf-layout-expense'))+text;
  }).join('');
  const points=series.map((r,i)=>safeNum(r.net)?(left+step*(i+.5))+','+y(r.net):null);
  const line=!expenseOnly&&points.every(Boolean)?'<polyline class="cf-layout-net" points="'+points.join(' ')+'"/>'+points.map(p=>'<circle class="cf-layout-dot" cx="'+p.split(',')[0]+'" cy="'+p.split(',')[1]+'" r="3"/>').join(''):'';
  const ticks=Array.from({length:5},(_,i)=>low+i*span/4).map(v=>'<line class="cf-layout-grid" x1="'+left+'" x2="'+(W-12)+'" y1="'+y(v)+'" y2="'+y(v)+'"/><text x="'+(left-4)+'" y="'+(y(v)+4)+'" text-anchor="end">'+e(new Intl.NumberFormat(locale(),{notation:'compact',maximumFractionDigits:1}).format(v))+'</text>').join('');
  const hits=series.map((r,i)=>'<rect class="cfv2-trend-hit" x="'+(left+step*i)+'" y="'+top+'" width="'+step+'" height="'+(H-top)+'" rx="3" tabindex="0" focusable="true" role="button"'+trendAttrs(r,expenseOnly)+'/>' ).join('');
  return '<svg viewBox="0 0 '+W+' '+H+'" width="'+W+'" height="'+H+'" style="min-width:'+W+'px;'+(compact?'--cf-trend-height:'+H+'px;':'')+'" role="group" aria-label="'+e(tr(expenseOnly?'layoutSix':'trend'))+'">'+ticks+bars+line+hits+'</svg>';
 }
 function layoutTrend(series,expenseOnly=false,compact=false){
  if(!series.length)return empty('noData');
  const svg=layoutTrendSvg(series,expenseOnly,compact);
  return svg?'<div class="cf-layout-chart cfv2-trend-inspect"'+(compact?' data-cf-compact-trend':'')+'>'+svg+trendTip()+'</div>':empty('missing');
 }
 function expenseRanking(data,rows){
  if(!data.complete)return empty('missing');
  const total=data.totals.expense;
  if(!safeNum(total))return empty('missing');
  // Match the two-decimal amounts shown by fmt, keeping source amounts unchanged.
  const cents=v=>Number(new Intl.NumberFormat('en-US',{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2}).format(v).replace('.',''));
  const displayed=(rows||[]).reduce((n,r)=>n+cents(r.amount),0);
  const difference=cents(total)-displayed;
  const raw=(rows||[]).reduce((n,r)=>n+r.amount,0);
  const rounding=Number.isSafeInteger(difference)&&difference!==0&&Math.abs(raw-total)<=Math.max(1e-8,Math.abs(total)*1e-12);
  const roundingLabel=['Rounding difference','四舍五入差额','ဂဏန်းဝိုင်းခြင်း ကွာခြားချက်'][lang()];
  return categoryBars(rows)+(rounding?'<div class="cfv2-list"><div><span>'+e(roundingLabel)+'</span><strong>'+e(fmt(difference/100))+'</strong></div></div>':'')+
   '<div class="cfv2-list"><div><strong>'+e(tr('expense'))+'</strong><strong class="cfv2-tone negative">'+e(fmt(total))+'</strong></div></div>';
 }
 function summary(s){
  const {data,series}=s,point=series.find(x=>x.key===selected);
  const notice=data.complete?'':'<p role="status" class="cfv2-warning">'+e(tr('missing'))+' ('+data.issues.length+')</p>'+card('original','<div class="cfv2-list">'+data.original.map(x=>'<div><span>'+e(x.currency)+'</span><strong>'+e(fmt(x.income,x.currency)+' / '+fmt(x.expense,x.currency))+'</strong></div>').join('')+'</div>');
  const legend='<div class="cfv2-legend"><span>'+e(tr('incomeLegend'))+'</span><span>'+e(tr('expenseLegend'))+'</span>'+(adapter.releaseReadOnly?'<span class="cf-layout-net-legend">'+e(tr('operatingNet'))+'</span>':'')+'</div>';
  if(adapter.releaseReadOnly){
   const ranking=s.analytics?.categories;
   return notice+'<div class="cf-layout-flow cf-responsive-flow"><div class="cf-layout-main">'+card('trend',legend+(series.length>60?chart(series,true):layoutTrend(series,false,true)),'periodDetail','details',grainControls())+card('layoutRhythm',layoutRhythm(s))+card('layoutSpendingRank','<div class="cf-responsive-ranking">'+expenseRanking(data,ranking)+'</div>')+'</div></div>';
  }
  const trendBody='<div class="cfv2-chart-head">'+legend+'</div>'+chart(series)+(point?'<p class="cfv2-muted">'+e(point.key+' · '+tr('income')+' '+fmt(point.income)+' · '+tr('expense')+' '+fmt(point.expense)+' · '+tr('operatingNet')+' '+fmt(point.net))+'</p>':'');
  return notice+'<div class="cfv2-overview-grid">'+card('trend',trendBody,'periodDetail','details',grainControls())+card('ranking',rank(s.analytics?.ranked?.slice(0,8)),'ranking')+'</div>'+m004FlowPanel(s);
 }
 function incomeAllocationPanel(s){
  const rows=analyzeIncomeAllocation(s.data);
  if(!rows)return empty('missing');
  return '<div class="cfv2-income-allocation">'+rows.map(r=>'<div class="cfv2-metric '+(r.key==='income'?'positive':r.key==='remaining'?tone(r.amount):'negative')+'"><span>'+e(tr(r.key))+'</span><strong>'+e(fmt(r.amount))+'</strong>'+ratioMarkup(r.share,r.key==='income'||r.key==='remaining'&&r.amount>=0?'positive':'negative')+'</div>').join('')+'</div><p class="cfv2-muted">'+e(tr('allocationNote'))+'</p>'+(rows[0].amount===0?'<p class="cfv2-muted">'+e(tr('allocationNoIncome'))+'</p>':'');
 }
 function dailyBudgetPanel(s){
  const d=s.dailyBudget;if(!d?.rows.length)return '';
  const excess=d.rows.filter(x=>x.over===true);
  const warning=excess.length?'<p class="cfv2-warning" role="status">'+e(tr('dailyOver')+' · '+excess.map(x=>x.category+' +'+fmt(-x.remaining,d.currency)).join(' · '))+'</p>':'';
  return card('dailyBudget','<p class="cfv2-muted">'+e(d.date+' · '+tr('dailyNote')+' ('+d.days+')')+'</p>'+warning+(!d.complete?empty('missing'):'')+detailTable(['category','budgetLimit','dailyLimit','spentToday','remaining'],d.rows.map(x=>[e(x.group?x.category+' · '+x.group:x.category),amountCell(x.monthly,'',d.currency),amountCell(x.limit,'',d.currency),amountCell(x.spent,x.over?'negative':'',d.currency),amountCell(x.remaining,tone(x.remaining),d.currency)])));
 }
 function expenseDetailsPanel(s){
  const groups=expenseDetails(s.data);
  if(!groups)return card('categories',empty('missing'));
  if(!groups.length)return card('categories',empty('noData'));
  const count=groups.reduce((n,g)=>n+g.rows.length,0),topShare=groups.slice(0,3).reduce((n,g)=>n+(g.share??0),0);
  const insight='<div class="cfv2-metrics cfv2-spend-insights">'+metric('expenseCount',String(count))+metric('topThreeShare',ratioPercent(topShare,locale()))+'</div>';
  return card('categories',insight+'<p class="cfv2-muted">'+e(tr('spendingShareNote'))+'</p><div class="cfv2-expense-details">'+groups.map(g=>'<details data-expense-group="'+e(g.category)+'"><summary><span>'+e(g.category)+' <small>· '+e(String(g.rows.length))+'</small></span><strong class="cfv2-tone negative">'+e(fmt(g.amount))+' <small>· '+e(ratioPercent(g.share,locale()))+'</small></strong><progress aria-hidden="true" max="100" value="'+ratioFill(g.share)+'"></progress></summary>'+detailTable(['date','account','amount'],g.rows.map(row=>[e(row.date),e(row.account),amountCell(row.amount,'negative')]))+'</details>').join('')+'</div>','spending');
 }
 function m004FlowPanel(s){
  const roll=s.m004Flow;if(roll?.status!=='complete'||roll.owner!==s.source.owner||roll.currency!==s.scope.currency||!Array.isArray(roll.nodes))return '';
  const index=new Map(roll.nodes.map(n=>[n.key,n])),rows=[];
  for(const n of roll.nodes){
   if(!['Income','Expense','Personal'].includes(n.group)||n.count===0)continue;
   if(!Number.isFinite(n.total)||n.total<0||typeof n.name!=='string')return '';
   const path=[n.name];let parent=n.parent;
   while(parent!==null){const p=index.get(parent);if(!p||path.length>=64||p.group!==n.group||p.category!==n.category)return '';path.unshift(p.name);parent=p.parent}
   const label=[n.group,n.category,...path].join(' / ')+(n.archived?' · '+tr('m004Archived'):'');
   rows.push([e(label),amountCell(n.total,n.group==='Income'?'positive':'negative')]);
  }
  return rows.length?card('m004Flow','<p class="cfv2-muted">'+e(tr('m004NonAdditive'))+'</p>'+detailTable(['category','amount'],rows)):'';
 }
 function m004DailyPanel(s){
  const r=s.m004Daily;if(r?.status!=='ready'||!r.nonAdditive||!Array.isArray(r.rows)||!r.rows.length)return '';
  return card('m004Daily','<p class="cfv2-muted">'+e(r.date+' · '+tr('m004DailyGuide'))+'</p>'+detailTable(['category','m004DailyLimit','m004TodaySpent','m004TodayRemaining','m004MonthRemaining'],r.rows.map(x=>[e([x.group,...x.path].join(' / ')),amountCell(x.limit),amountCell(x.spent,'negative'),amountCell(x.remaining,tone(x.remaining)),amountCell(x.monthlyRemaining,tone(x.monthlyRemaining))])));
 }
 function m004AnalysisPanel(s){
  if(!Array.isArray(s.m004Analysis)||!s.m004Analysis.length)return '';
  return card('m004Subcategory','<p class="cfv2-muted">'+e(tr('m004NonAdditive'))+'</p>'+detailTable(['category','amount','m004ExpenseShare','m004IncomeShare'],s.m004Analysis.map(r=>[e([r.group,r.category,...r.path].join(' / ')+(r.archived?' · '+tr('m004Archived'):'')),amountCell(r.total,'negative'),e(ratioPercent(r.share,locale())),e(ratioPercent(r.incomeShare,locale()))])));
 }
 function layoutMonthComparison(s){
  const m=s.layoutMonths;if(!m)return empty('missing');
  const a=m.previous.data,b=m.current.data,ready=a.complete&&b.complete;
  const delta=ready?b.totals.expense-a.totals.expense:null,relative=ready&&a.totals.expense>0?delta/a.totals.expense:null;
  const change=delta===null?'—':delta===0?tr('layoutNoChange'):tr(delta<0?'layoutLess':'layoutMore')+' '+fmt(Math.abs(delta));
  const filtered=['accounts','categories','originalCurrencies'].some(k=>s.scope[k]?.length);
  const dates=x=>'<small class="cf-layout-dates">'+e(x.bounds.start+' – '+x.bounds.end)+'</small>';
  return '<div class="cfv2-metrics cf-layout-month-pair">'+metric('layoutPrevious',fmt(a.totals.expense),'negative')+metric('layoutCurrent',fmt(b.totals.expense),'negative')+'</div><div class="cf-layout-date-pair">'+dates(m.previous)+dates(m.current)+'</div><div class="cf-layout-change cfv2-tone '+(delta===null?'':tone(-delta))+'"><strong>'+e(change)+'</strong><span>'+e(pct(relative))+'</span></div><p class="cfv2-muted">'+e(tr(filtered?'layoutFiltered':'layoutAllAccounts'))+' · '+e(tr('layoutMonthBasis'))+'</p>';
 }
 function layoutMonthlyCategories(s){
  const m=s.layoutMonths;if(!m?.previous.data.complete||!m.current.data.complete)return empty('missing');
  const groupMap=data=>{const map=new Map();for(const row of data.included){if(row.kind!=='expense')continue;const k=JSON.stringify([row.group,row.category]);map.set(k,(map.get(k)||0)+row.amount)}return map};
  const a=groupMap(m.previous.data),b=groupMap(m.current.data),keys=[...new Set([...a.keys(),...b.keys()])].sort((x,y)=>x.localeCompare(y,locale()));
  const hierReady=m.hierarchy.every(rows=>Array.isArray(rows)&&new Set(rows.map(r=>JSON.stringify([r.group,r.category,...r.path]))).size===rows.length);
  const childMap=rows=>new Map(rows.map(r=>[JSON.stringify([r.group,r.category,...r.path]),r]));
  const ha=hierReady?childMap(m.hierarchy[0]):new Map(),hb=hierReady?childMap(m.hierarchy[1]):new Map();
  const childKeys=[...new Set([...ha.keys(),...hb.keys()])];
  const money=(x,cls='')=>'<span class="cfv2-tone '+cls+'">'+e(fmt(x))+'</span>';
  const values=(p,c)=>money(p)+money(c)+'<span class="cfv2-tone '+tone(p-c)+'">'+e(fmt(c-p))+'<small>'+e(p>0?pct((c-p)/p):'—')+'</small></span>';
  const header='<div class="cf-layout-compare-row cf-layout-compare-head"><span>'+e(tr('category'))+'</span><span>'+e(tr('layoutPrevious'))+'</span><span>'+e(tr('layoutCurrent'))+'</span><span>'+e(tr('delta'))+'</span></div>';
  return !keys.length?empty('noData'):'<div class="cf-layout-compare">'+header+keys.map(k=>{
   const [group,name]=JSON.parse(k),p=a.get(k)||0,c=b.get(k)||0;
   const children=childKeys.filter(ck=>{const [g,n]=JSON.parse(ck);return g===group&&n===name}).sort((x,y)=>x.localeCompare(y,locale()));
   const label=e(name)+' <small>'+e(group)+'</small>';
   const row='<span>'+label+'</span>'+values(p,c);
   if(!children.length)return '<div class="cf-layout-compare-row">'+row+'</div>';
   return '<details data-expense-group="'+e('monthly:'+k)+'"><summary class="cf-layout-compare-row" title="'+e(tr('layoutChildren'))+'">'+row+'</summary>'+children.map(ck=>{
    const path=JSON.parse(ck).slice(2),pr=ha.get(ck)?.total||0,cu=hb.get(ck)?.total||0;
    return '<div class="cf-layout-compare-row cf-layout-child"><span>'+e(path.join(' / '))+'</span>'+values(pr,cu)+'</div>';
   }).join('')+'</details>';
  }).join('')+'</div>'+(!hierReady?'<p class="cfv2-muted">'+e(tr('layoutChildrenUnavailable'))+'</p>':'')+(hierReady?'<p class="cfv2-muted">'+e(tr('m004NonAdditive'))+'</p>':'');
 }
 function layoutBudgetModel(s){
  const m=s.layoutMonths,b=s.planModel?.budget;
  if(!m||!b||b.period!=='month'||b.key!==m.current.key||['accounts','categories','originalCurrencies'].some(k=>s.scope[k]?.length)||!safeNum(b.used)||!safeNum(b.remaining)||!safeNum(b.total))return null;
  return b;
 }
 function layoutDonut(data,a){
  if(!data.complete)return empty('missing');
  const rows=a?.categories||[],total=data.totals.expense;
  if(!rows.length||!safeNum(total)||total<=0)return empty('noData');
  const colors=['#629bea','#72c4ab','#e8ae65','#a59be0','#df91a6','#83b7c9','#a7aebd'];
  const visible=rows.length<=7?rows:[...rows.slice(0,6),{name:tr('otherAllocation'),amount:rows.slice(6).reduce((n,r)=>n+r.amount,0)}];
  let edge=0;const segments=visible.map((r,i)=>{const start=edge;edge=i===visible.length-1?100:Math.min(100,edge+r.amount/total*100);return colors[i]+' '+start+'% '+edge+'%'});
  return '<div class="cf-layout-donut-grid"><div class="cf-layout-donut" style="background:conic-gradient('+segments.join(',')+')"><div><small>'+e(tr('expenseLegend'))+'</small><strong>'+e(fmt(total))+'</strong></div></div><div class="cf-layout-donut-legend">'+visible.map((r,i)=>'<div><i style="background:'+colors[i]+'"></i><span>'+e(r.name)+'</span><strong>'+e(fmt(r.amount))+'<small>'+e(pct(r.amount/total))+'</small></strong></div>').join('')+'</div></div>';
 }
 function annualAnalysis(s){
  const data=s.data,prior=s.annualPrior,a=analyze(data),t=data.totals;
  const delta=data.complete&&prior?.complete?t.expense-prior.totals.expense:null;
  const relative=delta!==null&&prior.totals.expense>0?delta/prior.totals.expense:null;
  const kpi='<div class="cfv2-metrics cfv2-kpis">'+metric('expenseRatio',pct(a?.expenseRatio),'negative')+metric('annualChange',pct(relative),delta===null?'':tone(-delta))+metric('income',fmt(t.income),'positive')+metric('layoutRemaining',fmt(t.net),tone(t.net))+'</div>';
  const points=data.complete?trend(data.included,s.range,'month'):[];
  const comparison='<p class="cfv2-muted">'+e(s.annualPriorRange.start+' – '+s.annualPriorRange.end)+'</p>'+detailTable(['income','expense','operatingNet'],[[amountCell(prior?.totals.income,'positive'),amountCell(prior?.totals.expense,'negative'),amountCell(prior?.totals.net)]]);
  return (!data.complete?'<p role="status" class="cfv2-warning">'+e(tr('missing'))+'</p>':'')+kpi+'<div class="cf-layout-analysis-grid">'+card('expenseSplit',layoutDonut(data,a))+card('trend',points.length?layoutTrend(points,true):empty('missing'))+card('annualPrior',comparison)+'</div>'+card('categories',categoryBars(a?.categories));
 }
 function layoutAnalysis(s){
  if(preset==='year')return annualAnalysis(s);
  const m=s.layoutMonths;if(!m)return empty('missing');
  const data=m.current.data,prior=m.previous.data,t=data.totals,verifiedBudget=layoutBudgetModel(s),b=displayLayoutBudgetR3(verifiedBudget,currency,s.source.displayRate),a=analyze(data);
  const delta=data.complete&&prior.complete?t.expense-prior.totals.expense:null,relative=delta!==null&&prior.totals.expense>0?delta/prior.totals.expense:null;
  const remaining=data.complete?t.net:null;
  const kpi='<div class="cfv2-metrics cfv2-kpis">'+metric('expenseRatio',pct(a?.expenseRatio),'negative')+metric('budgetUtilization',pct(verifiedBudget?.ratio),verifiedBudget?.over?'negative':'')+metric('layoutChange',pct(relative),delta===null?'':tone(-delta))+metric('layoutRemaining',fmt(remaining),tone(remaining))+'</div>';
  const budget=b?card('layoutBudget','<div class="cfv2-metrics">'+metric('budgetLimit',fmt(b.total,b.currency))+metric('used',fmt(b.used,b.currency),'negative')+metric('layoutBudgetRemaining',fmt(b.remaining,b.currency),tone(b.remaining))+metric('budgetUtilization',pct(b.ratio),b.over?'negative':'')+'</div><p class="cfv2-muted">'+e(tr('layoutBudgetBasis')+' · '+b.currency)+'</p>'+((b.categories||[]).length?detailTable(['category','budgetLimit','used','remaining'],b.categories.map(c=>[e(c.category+(c.group?' · '+c.group:'')),amountCell(c.amount,'',b.currency),amountCell(c.used,'negative',b.currency),amountCell(c.remaining,tone(c.remaining),b.currency)])):'') ):card('layoutBudget',empty(verifiedBudget?'missing':'layoutBudgetUnavailable'));
  const history=m.history.map(x=>({key:x.key,expense:x.data.complete?x.data.totals.expense:null,income:x.data.complete?x.data.totals.income:null,net:x.data.complete?x.data.totals.net:null}));
  return (data.complete?'':'<p role="status" class="cfv2-warning">'+e(tr('missing'))+'</p>')+kpi+'<div class="cf-layout-analysis-grid">'+card('expenseSplit',layoutDonut(data,a))+card('layoutMonthly',layoutMonthComparison(s))+card('layoutSix',layoutTrend(history,true))+budget+'</div>'+card('layoutChanges',layoutMonthlyCategories(s));
 }
 function analysisPage(s){
  if(adapter.releaseReadOnly)return layoutAnalysis(s);
  const bal=s.bal;
  return (s.data.complete?'':'<p role="status" class="cfv2-warning">'+e(tr('missing'))+'</p>')+card('allocation',incomeAllocationPanel(s))+card('currentCash',metric('currentCash',fmt(s.currentCashBalance),safeNum(s.currentCashBalance)?tone(s.currentCashBalance):'')+'<p class="cfv2-muted">'+e(tr('currentCashNote'))+'</p>'+(!safeNum(s.currentCashBalance)?empty('currentBalanceNote'):''))+dailyBudgetPanel(s)+m004DailyPanel(s)+expenseDetailsPanel(s)+m004AnalysisPanel(s)+'<div class="cfv2-overview-grid">'+card('comparison',comparePanel(s))+card('sources',items(s.data.incomeSources,'positive'))+'</div>'+analysisPanel(s)+configuredPlanning(s)+
   '<div class="cfv2-pair">'+card('movements',movementPanel(s.movements),'movements')+card('investmentReport',s.investment?investmentPanel(s.investment):empty(['accounts','categories','originalCurrencies'].some(k=>s.scope[k]?.length)?'investmentFiltered':'investmentUnavailable'),s.investment?'investmentReport':'')+'</div>'+
   ([bal.opening,bal.closing,bal.change,bal.nonCashflowChange,s.currentAssets].some(safeNum)||s.historyData?.length?card('balance','<div class="cfv2-metrics">'+metric('opening',fmt(bal.opening))+metric('closing',fmt(bal.closing))+metric('change',fmt(bal.change),tone(bal.change))+metric('other',fmt(bal.nonCashflowChange))+'</div>'+metric('current',fmt(s.currentAssets)),'balance','history'):'');
 }
 function planContext(s){
  const today=adapter.today(),bk=budgetKey||(budgetPeriod==='year'?today.slice(0,4):today.slice(0,7));
  const text=(en,zh,my)=>[en,zh,my][lang()];
  return {l:lang(),fmt,card,codes:s.codes,currency,today,budgetPeriod,grain:planGrain,writable:adapter.planningMode==='synthetic'&&typeof adapter.writePlanning==='function',
   horizonControl:'<label>'+e(tr('months'))+'<input data-field="planHorizon" type="number" min="1" max="240" step="1" value="'+horizon+'"></label>'+select('planPreset',[...new Set([1,3,6,12,36,60,horizon])].sort((a,b)=>a-b).map(n=>[String(n),String(n)]),String(horizon),'months'),
   grainControl:select('planGrain',['month','year'].map(k=>[k,tr(k+'Group')]),planGrain,'period'),
   budgetControl:select('budgetPeriod',['month','year'].map(k=>[k,tr(k+'Group')]),budgetPeriod,'period')+'<label>'+e(text('Budget period','预算周期','ဘတ်ဂျက်ကာလ'))+'<input data-field="budgetKey" type="'+(budgetPeriod==='year'?'number':'month')+'" '+(budgetPeriod==='year'?'min="1900" max="2299" step="1"':'')+' value="'+e(bk)+'"></label>'};
 }
 function planning(s){
  if(s.planModel)return planView.panel(planContext(s),s.planModel);
  const p=s.plan||{},f=p.forecast||{},b=p.budget||{},g=p.goals,r=p.recurring;
  let forecast=null;try{forecast=project({opening:f.opening,months:horizon,monthlyIncome:f.monthlyIncome,monthlyExpense:f.monthlyExpense})}catch{}
  const values=forecast?.points||[],low=Math.min(0,...values.map(x=>x.amount)),high=Math.max(1,...values.map(x=>x.amount)),span=high-low;
  const graph=values.length?'<svg class="cfv2-line" viewBox="0 0 600 140" role="img" aria-label="'+e(tr('forecast'))+'"><polyline fill="none" stroke="currentColor" stroke-width="2" points="'+values.map((x,i)=>(10+i*580/(values.length-1))+','+(130-(x.amount-low)*120/span)).join(' ')+'"/></svg>':'';
  const forecastBody='<p class="cfv2-muted">'+e(tr('projectionNote'))+'</p><div class="cfv2-metrics">'+metric('current',fmt(f.opening))+metric('monthlyIncome',fmt(f.monthlyIncome))+metric('monthlyExpense',fmt(f.monthlyExpense))+metric('estimated',fmt(values.at(-1)?.amount))+'</div>'+select('horizon',[1,3,6,12,36,60].map(n=>[String(n),String(n)]),String(horizon),'months')+graph;
  const budgetBody='<div class="cfv2-metrics">'+metric('budget',fmt(b.total))+metric('used',fmt(b.used))+metric('remaining',fmt(safeNum(b.total)&&safeNum(b.used)?b.total-b.used:null))+'</div>'+(safeNum(b.total)&&b.total>0&&safeNum(b.used)?'<progress max="100" value="'+Math.max(0,Math.min(100,b.used/b.total*100))+'"></progress><small>'+e(pct(b.used/b.total))+'</small>':'');
  const list=(arr)=>Array.isArray(arr)?items(arr):empty('unavailable');
  return card('forecast',forecastBody,'forecast','manage')+'<div class="cfv2-pair">'+card('budget',budgetBody,'budget','manage')+card('goals',list(g),'goals','manage')+'</div>'+card('recurring','<div class="cfv2-metrics">'+metric('monthlyIncome',fmt(r?.income))+metric('monthlyExpense',fmt(r?.expense))+metric('monthlyNet',fmt(safeNum(r?.income)&&safeNum(r?.expense)?r.income-r.expense:null))+'</div>'+list(r?.rows),'recurring','manage');
 }
 function modal(s){
  if(!dialog)return '';
  let body='',title=dialog;
  if(dialog.startsWith('plan-')&&s.planModel){const section=dialog.slice(5);title=section==='trend'?'forecast':section;body=planView.dialog(planContext(s),s.planModel,s.plan,section,planEdit,planConfirm,planError)}
  else if(dialog==='report'){
   const choices=reportChoices(s.reportModel,locale()),m=selectedReport(s.reportModel,reportSections,locale()),sel={month:adapter.today().slice(0,7),year:adapter.today().slice(0,4),start:s.range.start,end:s.range.end,...reportSelection};
   const field=(k,type)=>'<label class="cfv2-rp-date"><span>'+e(tr(k==='month'?'calendarMonthly':k==='year'?'calendarYearly':k))+'</span><input type="'+type+'" data-field="report-'+k+'" lang="'+e(locale())+'"'+(k==='year'?' min="1900" max="2099" step="1"':'')+' value="'+e(sel[k])+'"></label>';
   const monthly=()=>{const parts=/^\d{4}-\d{2}$/.test(sel.month)?sel.month.split('-'):adapter.today().slice(0,7).split('-');const months=Array.from({length:12},(_,i)=>[String(i+1).padStart(2,'0'),(['en','zh-CN','my-MM'][lang()]==='my-MM'?['ဇန်နဝါရီ','ဖေဖော်ဝါရီ','မတ်','ဧပြီ','မေ','ဇွန်','ဇူလိုင်','ဩဂုတ်','စက်တင်ဘာ','အောက်တိုဘာ','နိုဝင်ဘာ','ဒီဇင်ဘာ'][i]:new Intl.DateTimeFormat(locale(),{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2020,i,1))))]);return '<div class="cfv2-rp-date"><span>'+e(tr('calendarMonthly'))+'</span><div class="cfv2-rp-month-parts"><input type="number" min="1900" max="2099" step="1" data-field="report-month-year" aria-label="'+e(tr('calendarYearly'))+'" value="'+e(parts[0])+'">'+filterSelect('report-month-part',months,parts[1],'calendarMonthly')+'</div></div>'};
    const controls=filterSelect('reportType',reportTypes.map(k=>[k,tr(k==='category'?'categoryReport':k==='custom'?'customReport':k)]),reportType,'reportType')+(reportType==='monthly'?monthly():reportType==='annual'?field('year','number'):reportType==='custom'?field('start','date')+field('end','date'):'')+ '<div class="cfv2-rp-currency"><span>'+e(tr('currency'))+'</span>'+select('reportCurrency',displayChoices(s.codes,s.codes.includes(reportCurrency)?reportCurrency:currency),adapter.releaseReadOnly?reportCurrencyChoice:(s.codes.includes(reportCurrency)?reportCurrency:currency),'currency')+'</div>';
   const selector=choices.length?'<details class="cfv2-inline-picker cfv2-rp-content" data-report-picker="content"><summary aria-label="'+e(tr('reportContent'))+'"><span>'+e(tr('reportContent'))+'</span><small data-report-count>'+String(m.sections.length-1)+' / '+choices.length+'</small></summary><div class="cfv2-inline-options cfv2-rp-menu"><p>'+e(tr('reportContentHint'))+'</p><div class="cfv2-rp-checks"><label class="cfv2-rp-select-all"><input type="checkbox" data-field="report-select-all"'+(choices.every(x=>isReportSelected(x,reportSections))?' checked':'')+'><span>'+e(tr('reportSelectAll'))+'</span></label>'+choices.map(x=>'<label><input type="checkbox" data-field="report-section" value="'+e(x.key)+'"'+(isReportSelected(x,reportSections)?' checked':'')+'><span>'+e(x.name)+'</span></label>').join('')+'</div></div></details>':'';
   const buttons='<details class="cfv2-inline-picker cfv2-rp-export" data-report-picker="export"><summary>'+e(tr('reportExport'))+'</summary><div class="cfv2-inline-options cfv2-rp-menu" role="group" aria-label="'+e(tr('reportExport'))+'"><p data-report-export-note'+(m?.exportable?' hidden':'')+'>'+e(tr(!m?'invalid':!s.reportModel.exportable?(m.warning||'missing'):'reportChoose'))+'</p>'+['PDF','XLSX','CSV','PNG','Print'].map((v,i)=>'<button type="button" data-action="export-report" data-key="'+['pdf','xlsx','csv','image','print'][i]+'"'+(m?.exportable?'':' disabled')+'><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="'+(v==='Print'?'M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7z':'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4')+'"/></svg><span>'+e(v==='Print'?tr('print'):v)+'</span></button>').join('')+'</div></details>';
   const preview=section=>{
    const cell=(r,i)=>e(reportCell(section,r,i,locale())),heading='<h2>'+e(section.key==='expenseSplit'&&section.keys.includes('category')?(lang()===1?'支出分类明细':lang()===2?'အသုံးစရိတ် အမျိုးအစား အသေးစိတ်':'Expense category details'):section.name)+'</h2>';
    if(section.key==='reportScope')return '<section class="cfv2-rp-scope">'+heading+'<div>'+section.rows.slice(1).filter((r,i)=>i<3||r[1]!==tr('all')).map(r=>'<span><small>'+e(r[0])+'</small> '+e(r[1]??'—')+'</span>').join('')+'</div></section>';
    if(section.key==='reportSummary')return '<section class="cfv2-rp-summary">'+heading+'<div class="cfv2-rp-kpis">'+section.rows.map(r=>'<div class="cfv2-rp-kpi cfv2-rp-'+reportTone(section,r,1)+(typeof r[1]==='number'&&r[1]<0?' cfv2-rp-negative':'')+'"><small>'+e(r[0])+'</small><strong>'+cell(r,1)+'</strong>'+(r[2]==='ratio'?'':'<small>'+e(r[2])+'</small>')+'</div>').join('')+'</div></section>';
    const unit=section.keys.indexOf('unit'),uniformUnit=unit>=0&&section.rows.length>0&&section.rows.every(r=>r[unit]===m.scope.currency),indices=section.keys.map((_,i)=>i).filter(i=>!uniformUnit||i!==unit);
    const table='<div class="cfv2-report-table cfv2-rp-centered'+(['records','expenseDetails'].includes(section.key)?' cfv2-rp-wide':'')+'"><table role="table"><thead role="rowgroup"><tr role="row">'+indices.map(i=>'<th role="columnheader" scope="col">'+e(section.headers[i])+'</th>').join('')+'</tr></thead><tbody role="rowgroup">'+section.rows.map((r,ri)=>'<tr role="row"'+(section.rowKinds?.[ri]==='total'?' class="cfv2-rp-category-total"':'')+'>'+indices.map(i=>{const v=r[i],key=section.keys[i],share=key==='share'&&typeof v==='number'&&Number.isFinite(v),tone=reportTone(section,r,i),blank=v==null&&(/^(subcategory|historicalCategory|categoryTotal|directAmount)/.test(key)||section.key==='expenseDetails'&&key==='share');return '<td role="cell" data-label="'+e(section.headers[i])+'" class="'+(typeof v==='number'?'cfv2-rp-number ':'')+'cfv2-rp-'+tone+(key==='category'?' cfv2-rp-category':'')+'">'+(blank?'':share?'<span class="cfv2-rp-share-value">'+cell(r,i)+'</span>':cell(r,i))+'</td>'}).join('')+'</tr>').join('')+'</tbody></table></div>';
    if(section.key==='records'||['history','investmentReport','priorNote','budget','goalsCurrent','recurringCurrent'].includes(section.key))return '<details class="cfv2-rp-section cfv2-rp-detail" data-report-expand="'+e(section.key)+'"'+(reportExpanded[section.key]===true?' open':'')+'><summary>'+heading+'<small>'+section.rows.length+'</small></summary>'+(section.rows.length?table:empty('noData'))+'</details>';
    if(section.keys.join(',')==='metric,value,unit')return '<section class="cfv2-rp-section">'+heading+'<div class="cfv2-rp-list">'+section.rows.map(r=>'<div><span>'+e(r[0])+'</span><strong>'+cell(r,1)+(r[1]!=null&&r[2]&&r[2]!=='ratio'?' <small>'+e(r[2])+'</small>':'')+'</strong></div>').join('')+'</div></section>';
    return '<section class="cfv2-rp-section cfv2-rp-'+e(section.key)+'">'+heading+(section.rows.length?table:empty('noData'))+'</section>';
   };
   const sections=m?.sections||[];
   body='<div class="cfv2-rp-controls" data-report-type="'+e(reportType)+'">' +controls+'</div><div class="cfv2-rp-controls cfv2-rp-actions">'+selector+buttons+'</div><div data-report-preview>'+(exportError?'<p role="alert">'+e(tr('exportError'))+'</p>':'')+(m?sections.filter(x=>['reportSummary','reportScope'].includes(x.key)).map(preview).join('')+'<div class="cfv2-rp-sections">'+sections.filter(x=>!['reportSummary','reportScope'].includes(x.key)).map(preview).join('')+'</div>'+(!s.reportModel.exportable?empty(m.warning||'missing'):!m.exportable?'<p class="cfv2-muted">'+e(tr('reportChoose'))+'</p>':''):empty('invalid'))+'</div>';
  }
  else if(dialog==='periodDetail')body=periodDetails(s);
  else if(dialog==='trend')body=chart(s.series)+'<div class="cfv2-list">'+s.series.map(r=>'<div><span>'+e(r.key)+'</span><strong>'+e(fmt(r.income)+' / '+fmt(r.expense)+' / '+fmt(r.net)+' · '+pct(r.savingsRate))+'</strong></div>').join('')+'</div>';
  else if(dialog==='sources')body=items(s.data.incomeSources);
  else if(dialog==='categories')body=categoryBars(s.analytics?.categories);
  else if(dialog==='accounts')body=dimension(s.analytics?.accounts,'accounts');
  else if(dialog==='currencies')body=dimension(s.analytics?.currencies,'currencies');
  else if(dialog==='ranking')body='<label class="cfv2-rank-threshold">'+e(tr('threshold'))+' ('+e(currency)+')<input type="number" min="0.01" step="any" data-field="largeThreshold" value="'+e(largeThreshold)+'"></label>'+rank(s.analytics?.large??s.analytics?.ranked);
  else if(dialog==='spending')body=spendingPanel(s);
  else if(dialog==='health')body=healthPanel(s.healthData);
  else if(dialog==='cashDetails')body=cashDetails(s);
  else if(dialog==='loanDetails')body=loanDetails(s);
  else if(dialog==='movements')body=movementPanel(s.movements,true);
  else if(dialog==='investmentReport')body=investmentPanel(s.investment,true);
  else if(dialog==='balance')body='<div class="cfv2-metrics">'+metric('opening',fmt(s.bal.opening))+metric('closing',fmt(s.bal.closing))+metric('change',fmt(s.bal.change))+metric('other',fmt(s.bal.nonCashflowChange))+'</div><p class="cfv2-muted">'+e(tr('historyNote'))+'</p>'+historyList(s.historyData);
  else body=empty('unavailable');
  return '<dialog class="cfv2-dialog" data-cfv2-dialog data-cfv2-kind="'+e(dialog)+'" aria-label="'+e(tr(title))+'"><header>'+(dialog==='report'?'<div class="cfv2-rp-brand"><img src="'+reportLogo+'" alt="" width="32" height="32"><div><strong>MMHVAULT</strong><h2>'+e(tr(title))+'</h2></div></div>':'<h2>'+e(tr(title))+'</h2>') +btn('close','close')+'</header><div class="cfv2-dialog-body">'+body+'</div></dialog>';
 }
 function syncReportAll(d){const all=d?.querySelector('[data-field=report-select-all]');if(!all)return;const items=Array.from(d.querySelectorAll('[data-field=report-section]'));const n=items.filter(x=>x.checked).length;all.checked=items.length>0&&n===items.length;all.indeterminate=n>0&&n<items.length}
 function refreshReportSelection(d){
  if(!d||dialog!=='report'||!last?.reportModel)return;
  captureReportExpanded(d);
  const next=doc.createElement('template');next.innerHTML=modal(last);
  const preview=d.querySelector('[data-report-preview]'),replacement=next.content.querySelector('[data-report-preview]');
  if(preview&&replacement)preview.replaceChildren(...replacement.childNodes);
  const count=d.querySelector('[data-report-count]'),newCount=next.content.querySelector('[data-report-count]');
  if(count&&newCount)count.textContent=newCount.textContent;
  const note=d.querySelector('[data-report-export-note]'),newNote=next.content.querySelector('[data-report-export-note]');
  if(note&&newNote){note.hidden=newNote.hidden;note.textContent=newNote.textContent}
  const selected=selectedReport(last.reportModel,reportSections,locale());
  d.querySelectorAll('[data-action=export-report]').forEach(b=>{b.disabled=!selected?.exportable});
  d.querySelectorAll('[data-field=report-section]').forEach(box=>{const choice=reportChoices(last.reportModel,locale()).find(x=>x.key===box.value);if(choice)box.checked=isReportSelected(choice,reportSections)});
  syncReportAll(d);
 }
 const reportPickerKey=p=>p.dataset.reportPicker||p.dataset.filterField||(p.closest('.cfv2-rp-currency')?'currency':'');
 function captureCustomDraft(){
  if(!adapter.releaseReadOnly||preset!=='custom'||!owner||adapter.owner()!==owner)return null;
  const form=root.querySelector('[data-cfv2-range]'),start=form?.querySelector('[name=start]'),end=form?.querySelector('[name=end]');
  if(!start||!end)return null;
  return {owner,start:start.value,end:end.value,committedStart:start.defaultValue,committedEnd:end.defaultValue};
 }
 function restoreCustomDraft(draft,s){
  if(!draft||!adapter.releaseReadOnly||preset!=='custom'||owner!==draft.owner||adapter.owner()!==owner||s?.source.owner!==owner)return;
  const form=root.querySelector('[data-cfv2-range]'),start=form?.querySelector('[name=start]'),end=form?.querySelector('[name=end]');
  if(!start||!end||start.defaultValue!==draft.committedStart||end.defaultValue!==draft.committedEnd)return;
  start.value=draft.start;end.value=draft.end;
 }
 let trendObserver=null;
 function paint(){
  if(disposed)return;trendObserver?.disconnect();trendObserver=null;exportTicket=null;const customDraft=captureCustomDraft();const prior=root.querySelector('[data-cfv2-dialog]'),priorOwner=owner,priorDialog=paintedDialog,priorScroll=prior?.querySelector('.cfv2-dialog-body')?.scrollTop??reportScroll;
  if(priorDialog==='report'&&dialog==='report'&&prior){reportMenu=Array.from(prior.querySelectorAll('.cfv2-rp-controls details[open]')).map(reportPickerKey).find(Boolean)||'';reportScroll=priorScroll;}
  const priorMenuScroll=priorDialog==='report'?(prior?.querySelector('.cfv2-rp-content .cfv2-rp-menu')?.scrollTop||0):0;
  const priorField=priorDialog==='report'&&prior?.contains(doc.activeElement)?doc.activeElement.dataset.field:'';const priorCheckbox=priorDialog==='report'&&priorField==='report-section'?doc.activeElement.value:'';
  if(priorDialog==='report'&&priorOwner===owner)captureReportExpanded(prior);
  if(prior?.open)prior.close();
  const expenseScopeKey=s=>s?JSON.stringify([s.source.owner,s.scope.start,s.scope.end,s.scope.currency,s.scope.accounts,s.scope.categories,s.scope.originalCurrencies]):'';
  const previousExpenseScope=expenseScopeKey(last),expandedExpenses=new Set(Array.from(root.querySelectorAll('details[data-expense-group][open]')).map(x=>x.dataset.expenseGroup));
  last=null;let s;try{s=snapshot()}catch{s=null}
  if(!s){exportTicket=null;opener=null;paintedDialog='';if(adapter.releaseReadOnly){dialog='';reportMenu='';reportScroll=0;exportError='';filtersOpen=false;}root.innerHTML='<div class="cfv2"><p role="status">'+e(tr('unavailable'))+'</p></div>';return}
  last=s;const opts=(a)=>[['',tr('all')],...(a||[]).map(v=>[String(v),String(v)])];
  const isFlow=tab!=='planning';
  const filters=filterSelect('preset',presets.map(k=>[k,tr(k==='all'?'allTime':k)]),preset,'period')+filterSelect('account',opts(s.source.accounts),account,'account')+filterSelect('category',opts(s.source.categories),category,'category')+filterSelect('original',opts(s.codes),original,'original')+(adapter.releaseReadOnly?'<button type="button" data-action="reset-filters">'+e(tr('resetFilters'))+'</button>':'');
  const filterButton='<button type="button" data-action="filters" aria-expanded="'+filtersOpen+'" aria-controls="cfv2-advanced-filters">'+e(tr('filters'))+([account,category,original].filter(Boolean).length?' ('+[account,category,original].filter(Boolean).length+')':'')+'</button>';
  const controls='<div class="cfv2-filters">'+select('currency',displayChoices(s.codes,currency),adapter.releaseReadOnly?currencyChoice:currency,'currency')+(isFlow?calendarControls()+filterButton:'')+'</div>';
  const toolbarCurrency='<div class="cfv2-currency-anchor"><label><select class="cfv2-toolbar-currency" data-field="currency" aria-label="'+e(tr('currency'))+'" title="'+e(tr('currency'))+'">'+displayChoices(s.codes,currency).map(([c,label])=>'<option value="'+e(c)+'"'+(c===(adapter.releaseReadOnly?currencyChoice:currency)?' selected':'')+'>'+e(label)+'</option>').join('')+'</select></label></div>';
  const toolbar='<div class="cfv2-toolbar-controls">'+(isFlow?calendarControls()+'<div class="cfv2-filter-anchor">'+filterButton+'<div id="cfv2-advanced-filters" class="cfv2-filters" '+(filtersOpen?'':'hidden')+'>'+filters+'</div></div>':'')+toolbarCurrency+(isFlow?btn('report','report'):'')+'</div>';
  const heading='<div class="cfv2-title"><div><h1>'+e(tr('cashflow'))+'</h1><p class="cfv2-muted">'+e(tr('overviewNote'))+'</p></div>'+controls+'</div>';
  const nav='<header class="cfv2-top'+(adapter.releaseReadOnly?' cfv2-toolbar':'')+'"><div role="group" class="cfv2-tabs">'+(adapter.releaseReadOnly?['summary','analysis']:['summary','analysis','planning']).map(k=>'<button type="button" data-action="tab" data-key="'+k+'" aria-pressed="'+(tab===k)+'">'+e(tr(k==='summary'?'cashflow':k))+'</button>').join('')+'</div>'+(adapter.releaseReadOnly?toolbar:(isFlow?btn('report','report'):''))+'</header>';
  const customFields=isFlow&&preset==='custom'?'<form data-cfv2-range><input type="date" name="start" aria-label="'+e(tr('start'))+'" value="'+e(custom.start)+'" required><input type="date" name="end" aria-label="'+e(tr('end'))+'" value="'+e(custom.end)+'" required><button>'+e(tr('apply'))+'</button></form>':'';
  const visibleRange=adapter.releaseReadOnly&&tab==='analysis'&&preset==='month'&&s.layoutMonths?s.layoutMonths.current.bounds:s.range;
  root.innerHTML='<div class="cfv2">'+(adapter.releaseReadOnly?'':heading)+nav+(isFlow?(adapter.releaseReadOnly?'':'<div id="cfv2-advanced-filters" class="cfv2-filters" '+(filtersOpen?'':'hidden')+'>'+filters+'</div>')+customFields+'<p class="cfv2-muted cfv2-range">'+e(visibleRange.start+' – '+visibleRange.end)+'</p>'+(tab==='summary'?kpis(s)+summary(s):analysisPage(s)):planning(s))+modal(s)+'</div>';
  restoreCustomDraft(customDraft,s);
  if(previousExpenseScope===expenseScopeKey(s))for(const item of root.querySelectorAll('details[data-expense-group]'))item.open=expandedExpenses.has(item.dataset.expenseGroup);
  const paintedRoot=root.firstElementChild,paintOwner=owner;const currentPaint=()=>!disposed&&root.firstElementChild===paintedRoot&&owner===paintOwner&&adapter.owner()===paintOwner;const currentCurrency=()=>currentPaint()&&last?.source.owner===paintOwner&&last.source.isCurrent?.()!==false;
  for(const chart of root.querySelectorAll('.cfv2-trend-inspect'))bindTrendInspect(chart,()=>currentCurrency()&&!dialog);
  const compactChart=root.querySelector('[data-cf-compact-trend]');
  if(compactChart){
   const resizeTrend=()=>{
    if(!currentCurrency()||!compactChart.clientWidth)return;
    const svg=compactChart.querySelector('svg'),size=cashflowTrendSize(s.series.length,compactChart.clientWidth);
    if(!svg||svg.getAttribute('width')===String(size.width)&&svg.getAttribute('height')===String(size.height))return;
    const next=layoutTrendSvg(s.series,false,true,compactChart.clientWidth);
    if(!next)return;
    compactChart.dispatchEvent(new win.Event('cfv2-trend-clear'));svg.outerHTML=next;
   };
   resizeTrend();
   if(typeof win.ResizeObserver==='function'){trendObserver=new win.ResizeObserver(resizeTrend);trendObserver.observe(compactChart)}
  }
  const ratioTrigger=root.querySelector('.cf-ratio-trigger');
  if(ratioTrigger){
   const toggleHint=()=>{if(currentCurrency()&&!dialog)ratioTrigger.setAttribute('aria-expanded',String(ratioTrigger.getAttribute('aria-expanded')!=='true'))};
   ratioTrigger.addEventListener('click',toggleHint);
   ratioTrigger.addEventListener('keydown',ev=>{if(['Enter',' '].includes(ev.key)){ev.preventDefault();if(!ev.repeat)toggleHint()}else if(ev.key==='Escape'){ratioTrigger.setAttribute('aria-expanded','false');ev.preventDefault();ev.stopPropagation()}});
  }
  enhanceCurrencies(adapter.releaseReadOnly?root.querySelector('.cfv2-currency-anchor'):root,win.MMHCurrencyPickerV3,{labelFor:select=>tr(select.dataset.field==='original'?'original':'currency'),canChange:currentCurrency});
  const d=root.querySelector('[data-cfv2-dialog]');if(d){const dialogKind=dialog;const currentDialog=()=>currentPaint()&&dialog===dialogKind&&d.open===true&&root.querySelector('[data-cfv2-dialog]')===d;if(adapter.releaseReadOnly&&dialog==='report')enhanceCurrencies(d,win.MMHCurrencyPickerV3,{labelFor:()=>tr('currency'),canChange:()=>currentDialog()&&currentCurrency()});d.addEventListener('cancel',ev=>{ev.preventDefault();if(!currentDialog())return;if(adapter.releaseReadOnly&&!canUseAction(d,'close'))return;exportTicket=null;dialog='';reportMenu='';reportScroll=0;paint()},{once:true});d.showModal();if(dialog==='report'){syncReportAll(d);const pickers=Array.from(d.querySelectorAll('.cfv2-rp-controls details'));const restore=pickers.find(p=>reportPickerKey(p)===reportMenu);if(restore&&priorOwner===owner)restore.open=true;for(const picker of pickers){picker.addEventListener('toggle',()=>{if(!currentDialog()||!d.contains(picker))return;if(picker.open)for(const other of pickers)if(other!==picker)other.open=false});picker.addEventListener('keydown',ev=>{if(currentDialog()&&d.contains(picker)&&ev.key==='Escape'&&picker.open){ev.preventDefault();ev.stopPropagation();picker.open=false;reportMenu='';picker.querySelector('summary')?.focus({preventScroll:true})}})}d.addEventListener('click',ev=>{if(!currentDialog()||!d.contains(ev.target))return;for(const picker of pickers)if(picker.open&&!picker.contains(ev.target))picker.open=false});if(priorOwner===owner){d.querySelector('.cfv2-dialog-body').scrollTop=reportScroll;if(!doc.hidden&&priorCheckbox&&reportMenu==='content')Array.from(d.querySelectorAll('[data-field=report-section]')).find(x=>x.value===priorCheckbox)?.focus({preventScroll:true});if(reportMenu==='content'){const menu=d.querySelector('.cfv2-rp-content .cfv2-rp-menu');if(menu)menu.scrollTop=priorMenuScroll}}}if(priorOwner===owner&&priorDialog===dialog){if(dialog==='report'&&!doc.hidden&&priorField&&/^report(?:Type|-(?:month(?:-year|-part)?|year|start|end)|Currency)$/.test(priorField)){const field=Array.from(d.querySelectorAll('[data-field]')).find(x=>x.dataset.field===priorField);if(field&&!field.disabled)field.focus({preventScroll:true})}d.querySelector('.cfv2-dialog-body').scrollTop=priorScroll}}else if(priorDialog&&priorOwner===owner){restoreAction(root,opener);opener=null}paintedDialog=dialog;
 }
 function canUseAction(target,action){
  if(!adapter.releaseReadOnly)return true;
  if(disposed||!target||!root.contains(target)||!owner||adapter.owner()!==owner||target.disabled)return false;
  const modal=root.querySelector('[data-cfv2-dialog]');
  if(dialog){
   if(modal?.open!==true||modal.dataset.cfv2Kind!==dialog||!modal.contains(target))return false;
   if(action==='close')return true;
   if(!((dialog==='report'&&['option','export-report'].includes(action))||(dialog==='trend'&&action==='point')))return false;
  }else if(target.closest('[data-cfv2-dialog]')||['close','export-report'].includes(action))return false;
  if(last?.source.owner!==owner||last.source.isCurrent?.()===false)return false;
  if(action==='option'){const picker=target.closest('[data-filter-field]');if(!picker?.open||picker.closest('[hidden]'))return false}
  if(action==='export-report'&&(!target.closest('details[data-report-picker=export]')?.open||!['pdf','xlsx','csv','image','print'].includes(target.dataset.key)))return false;
  return true;
 }
 async function download(format){
  const uid=owner,guarded=adapter.releaseReadOnly;
  if(guarded&&exportTicket)return;
  const ticket={};if(guarded)exportTicket=ticket;
  const active=()=>!guarded||(!disposed&&exportTicket===ticket&&owner===uid&&adapter.owner()===uid&&dialog==='report'&&root.querySelector('[data-cfv2-dialog]')?.open===true);
  try{const expectedDirect=reportChoices(last?.reportModel,locale()).some(s=>s.key==='expenseDetails'&&s.includesDirect&&isReportSelected(s,reportSections));const fresh=snapshot();if(!active()||!fresh?.reportModel?.exportable||fresh.source.owner!==uid||adapter.owner()!==uid)throw Error('Report unavailable');if(dialog!=='report')throw Error('Report closed');const selected=selectedReport(fresh.reportModel,reportSections,locale());if(!selected?.exportable||expectedDirect&&!selected.sections.some(s=>s.key==='expenseDetails'&&s.includesDirect))throw Error('Report incomplete');await exportLocal(win,selected,format,()=>active()&&adapter.owner()===uid&&fresh.source.isCurrent?.()!==false&&adapter.read()?.owner===uid);if(active())exportError=''}catch{if(active()){exportError='failed';paint()}}finally{if(exportTicket===ticket)exportTicket=null}
 }
 function click(ev){
  if(adapter.releaseReadOnly&&(disposed||!ev.target||!root.contains(ev.target)))return;
  const option=ev.target.closest('[data-filter-option]');
  if(adapter.releaseReadOnly&&option&&root.contains(option)){
   if(adapter.owner()!==owner||last?.source.isCurrent?.()===false){paint();return}
   if(!canUseAction(option,'option'))return;
   const picker=option.closest('[data-filter-field]'),field=picker?.dataset.filterField;
   const source=picker?.parentElement?.querySelector('select[data-field]');
   if(!source||source.dataset.field!==field||!(Object.hasOwn(sharedFilterIds,field)||(field==='analysisDimension'&&tab==='analysis'&&picker.closest('.cfv2-card-controls'))||(['reportType','report-month-part'].includes(field)&&dialog==='report'&&picker.closest('[data-cfv2-kind=report]')))||!Array.from(source.options).some(o=>o.value===option.dataset.filterOption))return;
   if(!canChangeField(source))return;
   const priorOwner=owner;picker.open=false;source.value=option.dataset.filterOption;change({target:source});
   if(disposed||owner!==priorOwner||adapter.owner()!==priorOwner)return;
   root.querySelector('[data-filter-field="'+field+'"] summary')?.focus({preventScroll:true});return;
  }
  const b=ev.target.closest('[data-action]');if(!b||!root.contains(b)||adapter.owner()!==owner){if(adapter.owner()!==owner)paint();return}
  const a=b.dataset.action,k=b.dataset.key;if(!canUseAction(b,a))return;if(!dialog&&!['tab','point','filters','reset-filters','calendar-mode','calendar-step','grain'].includes(a))opener=actionIdentity(b);
  if(a.startsWith('plan-')&&last?.planModel){
   planError=false;
   if(['plan-forecast','plan-budget','plan-goals','plan-recurring','plan-trend'].includes(a)){dialog=a;planEdit=null;planConfirm=''}
   else if(a==='plan-edit'){planEdit=k;planConfirm=''}
   else if(a==='plan-back'){planEdit=null;planConfirm=''}
   else if(a==='plan-delete'){planConfirm=k}
   else if(a==='plan-confirm'||a==='plan-toggle'){
    try{const s=snapshot(),section=dialog.slice(5),key=k;if(!s?.planModel||!planContext(s).writable)throw Error('Read only');
     let next;if(section==='forecast'){const f=s.plan.forecast;next=planKit.editPlan(s.plan,{section:'forecast',action:'replace',value:{...f,rows:f.rows.filter(r=>r.id!==key),overrides:f.overrides.filter(r=>r.id!==key)}})}
     else next=planKit.editPlan(s.plan,{section:section==='budget'?'budgets':section,action:a==='plan-toggle'?'toggle':'delete',id:key});
     savePlan(s,next);planConfirm='';planEdit=null;
    }catch{planError=true}
   }
   paint();return;
  }
  if(a==='grain'&&grains.includes(k)){grain=k;selected='';paint();root.querySelector('[data-action=grain][data-key='+k+']')?.focus({preventScroll:true});return}else if(a==='calendar-mode'&&['month','year'].includes(k)){preset=k;calendarKey='';grain=k==='month'?'week':'month';selected=''}else if(a==='calendar-step'&&['month','year'].includes(preset)&&['-1','1'].includes(k)){const today=adapter.today(),next=stepCalendar(preset,calendarKey||currentKey(preset,today),Number(k),today);if(next)calendarKey=next;selected=''}else if(a==='reset-filters'&&adapter.releaseReadOnly){if(last?.source.isCurrent?.()===false){paint();return}preset='month';calendarKey='';custom={};account=category=original=selected='';grain='week';filtersOpen=true;paint();root.querySelector('[data-action=reset-filters]')?.focus({preventScroll:true});return}else if(a==='filters'){if(adapter.releaseReadOnly){if(dialog)return;if(last?.source.isCurrent?.()===false){paint();return}const panel=root.querySelector('#cfv2-advanced-filters');if(panel){if(filtersOpen)closeToolbarFilters();else{filtersOpen=true;panel.hidden=false;b.setAttribute('aria-expanded','true')}return}}filtersOpen=!filtersOpen}else if(a==='tab'){tab=k;dialog='';filtersOpen=false}else if(a==='point'){selected=k}else if(a==='close'){exportTicket=null;dialog='';reportMenu='';reportScroll=0}else if(a==='export-report'){if(b.disabled||(adapter.releaseReadOnly&&exportTicket)||!selectedReport(last?.reportModel,reportSections,locale())?.exportable)return;const picker=b.closest('details');if(picker){picker.open=false;reportMenu='';picker.querySelector('summary')?.focus({preventScroll:true})}download(k);return}else if(['forecast','budget','goals','recurring'].includes(a)&&adapter.openModule){adapter.openModule(a);return}else {if(a==='report'){exportTicket=null;reportCurrency=currency;loadReportPrefs();reportMenu='';reportScroll=0;exportError=''}dialog=a}
  paint();
 }
 function canChangeField(target){
  if(!adapter.releaseReadOnly)return true;
  if(disposed||!target||!root.contains(target)||!owner||adapter.owner()!==owner||last?.source.owner!==owner||last.source.isCurrent?.()===false||target.disabled)return false;
  const field=target.dataset?.field;if(!field)return false;
  const modal=root.querySelector('[data-cfv2-dialog]'),reportField=field==='reportType'||field==='reportCurrency'||field.startsWith('report-');
  if(reportField)return dialog==='report'&&modal?.open===true&&modal.dataset.cfv2Kind==='report'&&modal.contains(target);
  if(dialog)return modal?.open===true&&modal.contains(target)&&dialog!=='report';
  return !target.closest('[data-cfv2-dialog]');
 }
 function change(ev){
  if(adapter.releaseReadOnly&&(disposed||!ev.target||!root.contains(ev.target)))return;
  if(adapter.owner()!==owner||last?.source.isCurrent?.()===false){paint();return}
  if(!canChangeField(ev.target))return;
  const f=ev.target.dataset.field,v=ev.target.value;if(!f)return;
  if(f==='report-section'||f==='report-select-all'){
   const d=ev.target.closest('[data-cfv2-kind=report]'),choices=reportChoices(last?.reportModel,locale());
   if(dialog!=='report'||!d||!choices.length)return;
   if(f==='report-select-all'){reportSections={__all:ev.target.checked===true,...Object.fromEntries(choices.map(x=>[x.key,ev.target.checked===true]))}}
   else{if(!choices.some(x=>x.key===v))return;reportSections={...reportSections,[v]:ev.target.checked===true}}
   saveReportPrefs();exportError='';refreshReportSelection(d);return
  }
  const source=ev.target,previousOwner=owner,restoreSharedFocus=adapter.releaseReadOnly&&source.id===(f==='currency'?'mmhCfV238Currency':sharedFilterIds[f])&&doc.activeElement===source.nextElementSibling&&source.nextElementSibling?.classList.contains('mmh-shared-trigger-v217');
  if(f==='currency'){if(!last?.codes.includes(v)&&!(adapter.releaseReadOnly&&v==='GLOBAL'))return;if(adapter.releaseReadOnly)rememberChoice(owner,tab,v,last.codes);else currency=v}else if(f==='calendarKey'){if(calendarBounds(preset,v,adapter.today()))calendarKey=v}else if(f==='preset'){calendarKey='';preset=v;grain=['today','week'].includes(v)?'day':['month','lastMonth'].includes(v)?'week':'month';if(v==='custom')custom=last?.range||dateRange('month',adapter.today())}
  else if(f==='planHorizon'||f==='planPreset'){const n=Number(v);if(Number.isInteger(n)&&n>=1&&n<=240)horizon=n}else if(f==='planGrain')planGrain=v;else if(f==='budgetPeriod'){budgetPeriod=v;budgetKey=''}else if(f==='budgetKey'){if(planKit.bounds(budgetPeriod,v))budgetKey=v}else if(f==='analysisDimension'){if(['accounts','currencies'].includes(v))analysisDimension=v}else if(f==='grain'){if(grains.includes(v))grain=v}else if(f==='account')account=v;else if(f==='category')category=v;else if(f==='original')original=v;else if(f==='horizon')horizon=Number(v);else if(f==='largeThreshold')largeThreshold=v;else if(f==='reportCurrency'){if(last?.codes.includes(v)||(adapter.releaseReadOnly&&v==='GLOBAL')){if(adapter.releaseReadOnly)rememberChoice(owner,'report',v,last.codes);else reportCurrency=v}exportError=''}else if(f==='reportType'){if(reportTypes.includes(v)){captureReportExpanded(root.querySelector('[data-cfv2-kind=report]'));reportType=v;loadReportPrefs()}exportError=''}else if(f==='report-month-year'||f==='report-month-part'){const [y,m]=(reportSelection.month||adapter.today().slice(0,7)).split('-');const next=f==='report-month-year'?v+'-'+m:y+'-'+v;if(/^\d{4}-(0[1-9]|1[0-2])$/.test(next)&&Number(next.slice(0,4))>=1900&&Number(next.slice(0,4))<=2099)reportSelection={...reportSelection,month:next};exportError=''}else if(f.startsWith('report-')){reportSelection={...reportSelection,[f.slice(7)]:v};exportError=''}selected='';paint();
  if(f==='reportCurrency'&&previousOwner===owner){const d=root.querySelector('[data-cfv2-kind=report]');(d?.querySelector('.cfv2-currency summary')||d?.querySelector('[data-field=reportCurrency]'))?.focus({preventScroll:true})}
  if(adapter.releaseReadOnly&&f==='currency'&&previousOwner===owner){(root.querySelector('.cfv2-currency-anchor summary')||root.querySelector('.cfv2-currency-anchor select'))?.focus({preventScroll:true})}
  if(restoreSharedFocus&&win.requestAnimationFrame){
   const next=doc.getElementById(source.id);
   if(next&&root.contains(next))win.requestAnimationFrame(()=>win.requestAnimationFrame(()=>{
    if(disposed||owner!==previousOwner||adapter.owner()!==previousOwner||last?.source.isCurrent?.()===false||dialog||doc.activeElement!==doc.body||!next.isConnected||!root.contains(next))return;
    const trigger=next.nextElementSibling;
    if(trigger?.classList.contains('mmh-shared-trigger-v217')&&!trigger.disabled&&trigger.getClientRects().length)trigger.focus({preventScroll:true});
   }));
  }
 }
 function savePlan(s,next){
  if(adapter.planningMode!=='synthetic'||typeof adapter.writePlanning!=='function'||adapter.owner()!==owner||s.source.owner!==owner||adapter.read()?.owner!==owner||!planKit.validPlan(next))throw Error('Planning unavailable');
  if(adapter.writePlanning(next,owner)!==true||adapter.owner()!==owner)throw Error('Planning not saved');
 }
 function submitPlan(ev){
  ev.preventDefault();
  try{
   const s=snapshot(),form=ev.target,{section,command,key}=form.dataset;if(!s?.planModel||!planContext(s).writable||dialog!=='plan-'+section)throw Error('Read only');
   const f=new win.FormData(form),str=k=>String(f.get(k)??'').trim(),num=k=>str(k)===''?NaN:Number(str(k)),optional=k=>str(k)===''?null:num(k),id=key||win.crypto.randomUUID(),kind=str('kind'),currencyCode=str('currency');
   if(!['mode','clearOverride'].includes(command)&&!s.codes.includes(currencyCode))throw Error('Invalid currency');
   let next;
   if(section==='forecast'){
    const old=s.plan.forecast;
    if(command==='mode')next=planKit.editPlan(s.plan,{section,action:'replace',value:{...old,mode:str('mode')==='manual'?'manual':'recurring'}});
    else if(command==='override'||command==='clearOverride'){
     const row=old.rows.find(r=>r.id===str('rowId')),month=str('month');if(!row||!planKit.bounds('month',month))throw Error('Invalid override');
     const overrides=old.overrides.filter(r=>r.id!==row.id||r.month!==month);
     if(command==='override')overrides.push({...row,month,amount:num('amount'),currency:currencyCode});
     next=planKit.editPlan(s.plan,{section,action:'replace',value:{...old,overrides}});
    }
    else {const row={id,name:str('name'),kind,amount:num('amount'),currency:currencyCode};const rows=command==='update'?old.rows.map(r=>r.id===id?row:r):[...old.rows,row];next=planKit.editPlan(s.plan,{section,action:'replace',value:{...old,rows,overrides:old.overrides.map(r=>r.id===id?{...r,kind}:r)}})}
   }else{
    const target=section==='budget'?'budgets':section,prior=s.plan[target].find(r=>r.id===key);
    let value;
    if(section==='budget'){const cats=f.getAll('category'),amounts=f.getAll('amount');value={id,period:kind,key:str('month'),currency:currencyCode,total:num('total'),categories:cats.map((c,i)=>({category:String(c).trim(),raw:String(amounts[i]).trim()})).filter(x=>x.category||x.raw).map(x=>({category:x.category,amount:x.raw===''?NaN:Number(x.raw)}))}}
    else if(section==='goals')value={id,name:str('name'),kind,target:num('target')/(kind==='savingsRate'?100:1),currency:currencyCode,key:str('month'),progress:optional('progress'),due:str('due')||null};
    else if(section==='recurring')value={...prior,id,name:str('name'),kind,amount:num('amount'),currency:currencyCode,frequency:str('frequency'),start:str('start'),end:str('end')||null,paused:prior?.paused??false};
    else throw Error('Unknown section');
    next=planKit.editPlan(s.plan,{section:target,action:command,id:key,value});
   }
   savePlan(s,next);planEdit=null;planConfirm='';planError=false;
  }catch{planError=true}
  paint();
 }
 function canSubmitCustomRange(form){
  if(!adapter.releaseReadOnly)return true;
  return !disposed&&!dialog&&preset==='custom'&&!!owner&&adapter.owner()===owner&&last?.source.owner===owner&&last.source.isCurrent?.()!==false&&root.querySelector('[data-cfv2-range]')===form&&root.contains(form);
 }
 function submit(ev){if(ev.target.matches('[data-cfv2-plan]')){submitPlan(ev);return}if(!ev.target.matches('[data-cfv2-range]'))return;ev.preventDefault();if(!canSubmitCustomRange(ev.target))return;const f=new win.FormData(ev.target),next={start:f.get('start'),end:f.get('end')};try{dateRange('custom',adapter.today(),null,next)}catch{if(!canSubmitCustomRange(ev.target))return;const form=ev.target,end=form.querySelector('[name=end]');end.setCustomValidity(tr('invalid'));const clear=event=>{if(!event.target.matches('[name=start],[name=end]'))return;end.setCustomValidity('');form.removeEventListener('input',clear);form.removeEventListener('change',clear)};form.addEventListener('input',clear);form.addEventListener('change',clear);end.reportValidity();return}if(!canSubmitCustomRange(ev.target))return;custom=next;paint()}
 const events=['mmhvault:m004-config-state','mmhvault-language-change','mmhvault:config-owner-changed','mmhvault:data-state','mmhvault:data-loading','mmhvault:data-error','mmhvault:data-loaded','mmhvault:data-change','mmhvault:cache-restored','mmhvault:sync-complete','mmhvault:category-config-changed','mmhvault:exchange-reference-updated','mmhvault:theme-mode-changed','mmhvault:budget-changed','mmhvault:market-updated'];
 function closeToolbarFilters(){
  filtersOpen=false;
  const panel=root.querySelector('#cfv2-advanced-filters'),button=root.querySelector('[data-action="filters"]');
  if(panel){for(const picker of panel.querySelectorAll('details[open]'))picker.open=false;panel.hidden=true;}
  if(button)button.setAttribute('aria-expanded','false');
 }
 function reconcileToolbar(ev){
  const hint=root.querySelector('.cf-ratio-trigger[aria-expanded=true]');if(hint&&!hint.contains(ev.target))hint.setAttribute('aria-expanded','false');
  for(const chart of root.querySelectorAll('.cfv2-trend-inspect'))if(!chart.contains(ev.target)||adapter.owner()!==owner)chart.dispatchEvent(new win.Event('cfv2-trend-clear'));
  if(!adapter.releaseReadOnly||disposed||dialog||adapter.owner()!==owner)return;
  const dimensionPicker=tab==='analysis'&&!dialog?root.querySelector('.cfv2-card-controls [data-filter-field="analysisDimension"][open]'):null;
  if(dimensionPicker&&!dimensionPicker.contains(ev.target))dimensionPicker.open=false;
  const currencyAnchor=root.querySelector('.cfv2-currency-anchor');
  if(!currencyAnchor)return;
  const insideCurrency=currencyAnchor.contains(ev.target);
  const insideFilter=!!ev.target.closest?.('.cfv2-filter-anchor')&&root.contains(ev.target);
  if(insideCurrency&&filtersOpen)closeToolbarFilters();
  if(!insideCurrency){const picker=currencyAnchor.querySelector('details[open]');if(picker)picker.open=false}
  if(!insideCurrency&&!insideFilter&&filtersOpen)closeToolbarFilters();
 }
 function dismissToolbar(ev){
  if(!adapter.releaseReadOnly||disposed||!root.contains(ev.target))return;
  if(ev.type==='keydown'&&ev.key==='Escape'&&!ev.defaultPrevented&&tab==='analysis'&&!dialog){
   const dimensionPicker=ev.target.closest?.('.cfv2-card-controls [data-filter-field="analysisDimension"][open]');
   if(dimensionPicker&&root.contains(dimensionPicker)){ev.preventDefault();dimensionPicker.open=false;dimensionPicker.querySelector('summary')?.focus({preventScroll:true});return}
  }
  if(ev.type==='keydown'&&ev.key==='Escape'&&filtersOpen&&!ev.defaultPrevented&&!dialog){
   const picker=ev.target.closest('#cfv2-advanced-filters .cfv2-inline-picker[open]');if(picker&&root.contains(picker)){ev.preventDefault();picker.open=false;picker.querySelector('summary')?.focus({preventScroll:true});return}
   ev.preventDefault();closeToolbarFilters();root.querySelector('[data-action="filters"]')?.focus({preventScroll:true});
  }
 }
 root.addEventListener('toggle',rememberReportToggle,true);root.addEventListener('click',click);root.addEventListener('change',change);root.addEventListener('submit',submit);root.addEventListener('keydown',dismissToolbar);doc.addEventListener('click',reconcileToolbar,true);events.forEach(k=>win.addEventListener(k,paint));const resume=()=>{if(!doc.hidden&&dialog==='report')paint()};doc.addEventListener('visibilitychange',resume);paint();
 return {refresh:paint,destroy(){if(disposed)return;disposed=true;trendObserver?.disconnect();trendObserver=null;exportTicket=null;last=null;root.removeEventListener('toggle',rememberReportToggle,true);root.removeEventListener('click',click);root.removeEventListener('change',change);root.removeEventListener('submit',submit);root.removeEventListener('keydown',dismissToolbar);doc.removeEventListener('click',reconcileToolbar,true);events.forEach(k=>win.removeEventListener(k,paint));doc.removeEventListener('visibilitychange',resume);root.replaceChildren()}};
}

// Read-only allocation projection of the existing Cash Flow totals; no accounting changes.
export function analyzeIncomeAllocation(data){
 const t=data?.totals;
 if(data?.complete!==true||!t||![t.income,t.individual,t.personal,t.expense,t.net].every(Number.isFinite)||[t.income,t.individual,t.personal,t.expense].some(v=>v<0))return null;
 const tolerance=Math.max(1e-8,Math.max(...[t.income,t.expense,t.individual,t.personal,Math.abs(t.net)])/1e12);
 if(Math.abs(t.individual+t.personal-t.expense)>tolerance||Math.abs(t.income-t.expense-t.net)>tolerance)return null;
 const share=value=>incomeShare(value,t.income);
 return [{key:'income',amount:t.income,share:share(t.income)},{key:'individual',amount:t.individual,share:share(t.individual)},{key:'otherAllocation',amount:t.personal,share:share(t.personal)},{key:'remaining',amount:t.net,share:share(t.net)}];
}



