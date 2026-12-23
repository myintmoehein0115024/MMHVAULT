/* MMHVAULT P9.54 — currency-safe fit for read-only values, without mutating amount data.
 * No network, no finance calculations, no HTML rewrites, no storage or auth changes.
 */
(()=>{'use strict';
  const SELECTORS=[
    '#cashflow-analyze .cfa-budget-comparison b',
    '#cashflow-analyze .cfa-card>strong',
    '#cashflow-analyze .cfa-mini-card>strong',
    '#cashflow-analyze .cfa-breakdown-value b',
    '#reports .report-kpi-v115>strong', '#reports .report-mini-v115 b',
    '#reports .report-compare-row-v115>b', '#reports .report-category-amount-v115',
    '#reports .report-category-row-v115 b', '#reports .report-goal-row-v115 b',
    '#dashboard .mmh-networth-value', '#dashboard .mmh-command-stat b',
    '#dashboard .mmh-mini-metrics b','#dashboard .pf-kpi-value-v500',
    '#dashboard .pf-kpi-v500 strong','#dashboard .data-center-stat-v380 b',
    '#transactions .tx-mobile-amount-v371', '#transactions .mmh-history-amount-summary',
    '#invest .mmh-ui-kpi strong','#invest .mmh-overview-field b',
    '#accounts-page .am-summary>strong','#accounts-page .am-summary-grid b',
    '#accounts-page .am-row-value','#exchange .exchange-converter-result .value',
    '#cashflow-analyze .cfa-money', '#rateCards strong',
    '.cashflow-card-v371 .value','.fin-health-card .value',
    '.mmh-life-fund-card b','.mmh-life-spending-card b',
    '.life-fund-card b','.life-spending-card b','.mmh-fund-amount',
    '.lf-amount','.li-money','.li-kpi strong','.li-kpi b',
    '.ls-metrics strong','.ls-metrics b',
    '#cashflow-analyze .budget-kpi-v110 strong',
    '#dashboard .budget-kpi-v110 strong',
    ':is(#dashboard,#transactions,#invest,#accounts-page,#cashflow-analyze,#reports,#exchange,#analyze,#settings) :is([class*="-amount"],[class*="-balance"],[class*="-value"],[class*="-metric"])',
    'body.mmh-p954-business .kpi b', 'body.mmh-p954-business .metric b',
    'body.mmh-p954-business .activity-amount', 'body.mmh-p954-business .statement-balance',
    'body.mmh-p954-business .reorder-metric b'
  ].join(',');
  // Match formatted amount / percentage outputs only. Never touch notes, labels, user inputs.
  const looksNumeric=s=>/(?:[$฿¥￥]|\b(?:USD|THB|MMK|RMB|CNY|K)\b|\d[\d,.]*\s?%)/i.test(s)||/^[+−\-]?\s*[\d,.]+(?:\s*[A-Z]{0,3})?$/.test(s);
  const tracked=new Set();const pending=new Set();const trackedByParent=new WeakMap(),parentByElement=new WeakMap();
  const routeScopes=new Set();let scheduled=false,fullRescan=false;
  const canvas=document.createElement('canvas');const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const visible=el=>el.isConnected&&el.getClientRects().length>0&&el.getBoundingClientRect().width>0;
  function findSpace(el){
    const p=el.parentElement;if(!p)return 0;
    const style=getComputedStyle(el);const r=el.getBoundingClientRect();
    if((style.display==='block'||style.display==='grid'||style.display==='flex')&&el.clientWidth>0){return el.clientWidth;}
    const ps=getComputedStyle(p);const pr=p.getBoundingClientRect();
    let free=p.clientWidth-parseFloat(ps.paddingLeft||0)-parseFloat(ps.paddingRight||0);
    if(ps.display.includes('flex')||ps.display.includes('grid')){
      let sibling=0;
      for(const n of p.children){if(n===el||getComputedStyle(n).display==='none')continue;
        sibling+=n.getBoundingClientRect().width;
      }
      free-=sibling+Math.max(0,p.children.length-1)*parseFloat(ps.columnGap||ps.gap||0);
      // For flex-shrink layouts use parent's measured available space, not overflowing child size.
    }else if(r.width>0&&r.width<=free){free=Math.min(free,r.width)}
    // Cashflow breakdown b shares space with a fixed percent chip and the category label.
    if(el.matches('#cashflow-analyze .cfa-breakdown-value b')){
      const row=p.parentElement;const rs=row&&getComputedStyle(row);
      if(row&&rs&&rs.display.includes('flex')){
        const label=row.firstElementChild;const badge=p.querySelector('.cfa-breakdown-rate');
        const rest=(label?.getBoundingClientRect().width||0)+(badge?.getBoundingClientRect().width||0)+22;
        free=Math.min(free,Math.max(25,row.clientWidth-rest));
      }
    }
    return Math.max(0,free);
  }
  function widthAt(el,size,text){
    const st=getComputedStyle(el);
    ctx.font=`${st.fontStyle} ${st.fontWeight} ${size}px ${st.fontFamily}`;
    const raw=ctx.measureText(text).width;
    const letter=parseFloat(getComputedStyle(el).letterSpacing);return raw*1.075+(Number.isFinite(letter)?Math.max(0,letter)*Math.max(0,text.length-1):0)+2.5;
  }
  function fit(el){
    if(!visible(el))return;
    const text=el.textContent.trim();
    if(!text||text.length>80||!looksNumeric(text))return;
    el.classList.add('mmh-money-fit-p954');
    // Read the stylesheet's natural font for the current breakpoint/currency, not the last fitted size.
    el.style.removeProperty('font-size');
    const style=getComputedStyle(el),base=parseFloat(style.fontSize),space=findSpace(el);
    if(!(base>0&&space>3))return;
    const min=Math.min(base,window.innerWidth<=375?11.5:12);
    let low=min,high=base,result=base;
    if(widthAt(el,base,text)>space){
      result=min;
      for(let i=0;i<10;i++){const mid=(low+high)/2;
        if(widthAt(el,mid,text)<=space){result=mid;low=mid}else high=mid;
      }
    }
    el.style.setProperty('font-size',`${Math.max(min,result).toFixed(2)}px`,'important');
    // P9.56: font-canvas estimates can differ from actual glyph layout by
    // 1–3 CSS px (especially tabular digits on Chromium/WebKit).  Inspect the
    // painted element after applying the font size; no amount may be clipped.
    const measuredOverflow=el.clientWidth>0&&el.scrollWidth>el.clientWidth+0.5;
    const tooWide=widthAt(el,min,text)>space+1||measuredOverflow;
    el.dataset.mmhFitOverflow=tooWide?'1':'0';
    if(tooWide&&el.matches('#cashflow-analyze .cfa-budget-comparison b')){
      const grid=el.closest('.cfa-budget-comparison');
      if(grid){
        const klass=!grid.classList.contains('mmh-p954-expanded')
          ?'mmh-p954-expanded':'mmh-p955-single-column';
        if(!grid.classList.contains(klass)){
          grid.classList.add(klass);
          grid.querySelectorAll('b').forEach(x=>register(x,true));
          plan();
        }
      }
    }
    if(tooWide&&el.matches('#reports .report-kpi-v115>strong')){
      const grid=el.closest('.report-kpis-v115');
      if(grid&&!grid.classList.contains('mmh-p955-single-column')){
        grid.classList.add('mmh-p955-single-column');
        grid.querySelectorAll('.report-kpi-v115>strong').forEach(x=>register(x,true));
        plan();
      }
    }
  }
  // R167: keep only connected, eligible amount controls. Weak parent mappings
  // do not replace explicit ResizeObserver teardown when a group becomes empty.
  const live=el=>!!el?.isConnected&&!!document.body?.contains(el)&&!!el.matches?.(SELECTORS);
  function unlinkParent(el){
    const p=parentByElement.get(el);if(!p)return;
    parentByElement.delete(el);
    const group=trackedByParent.get(p);if(!group)return;
    group.delete(el);
    if(!group.size){trackedByParent.delete(p);resize.unobserve(p);}
  }
  function unregister(el){pending.delete(el);tracked.delete(el);unlinkParent(el);}
  function register(el,refit=false){
    if(!live(el)){if(tracked.has(el))unregister(el);return false;}
    const wasTracked=tracked.has(el),p=el.parentElement,old=parentByElement.get(el);
    const moved=p!==old;
    if(moved){
      unlinkParent(el);
      if(p){
        let group=trackedByParent.get(p);
        if(!group){group=new Set();trackedByParent.set(p,group);resize.observe(p);}
        group.add(el);parentByElement.set(el,p);
      }
    }
    tracked.add(el);
    if(!wasTracked||moved||refit)pending.add(el);
    return true;
  }
  function scan(root,refit=false){
    if(!root)return;
    if(root.nodeType===1&&(tracked.has(root)||root.matches?.(SELECTORS)))register(root,refit);
    root.querySelectorAll?.(SELECTORS).forEach(el=>register(el,refit));
  }
  function retireRemoved(root){
    if(!tracked.size||root.nodeType!==1)return;
    // A DOM move yields removal and addition records in the same batch. Check
    // final connectivity and parent at delivery; do not tear down a live move.
    const reconcile=el=>{if(tracked.has(el)){if(live(el))register(el,true);else unregister(el);}};
    reconcile(root);
    // Selectors containing page ancestors no longer match detached subtrees.
    // Inspect removed descendants by identity, not by their old selector path.
    root.querySelectorAll?.('*').forEach(reconcile);
  }
  const resize=new ResizeObserver(entries=>{
    for(const e of entries)for(const el of [...(trackedByParent.get(e.target)||[])]){
      if(!live(el)){unregister(el);continue;}
      register(el,true);
    }
    plan();
  });
  function resetGrid(grid){
    grid.classList.remove('mmh-p954-expanded','mmh-p955-single-column');
    const selector=grid.matches('.cfa-budget-comparison')?'b':'.report-kpi-v115>strong';
    grid.querySelectorAll(selector).forEach(el=>register(el,true));
  }
  function rescanNow(){
    for(const el of tracked)if(!live(el))unregister(el);
    document.querySelectorAll('.cfa-budget-comparison.mmh-p954-expanded,.cfa-budget-comparison.mmh-p955-single-column,.report-kpis-v115.mmh-p955-single-column').forEach(resetGrid);
    scan(document,true);
  }
  function plan(){
    if(scheduled||document.hidden||(!pending.size&&!fullRescan&&!routeScopes.size))return;
    scheduled=true;
    requestAnimationFrame(()=>{
      try{
        if(document.hidden)return;
        // Do not measure/write font layouts before the R165 navigation first paint.
        if(typeof mmhNavPaintPendingR165==='function'&&mmhNavPaintPendingR165())return;
        if(fullRescan){fullRescan=false;rescanNow();routeScopes.clear();}
        else{
          for(const page of routeScopes)if(page.isConnected&&(page.classList.contains('active')||getComputedStyle(page).display!=='none'))scan(page,true);
          routeScopes.clear();
        }
        const todo=Array.from(pending);pending.clear();
        const pageVisibility=new WeakMap();
        for(const el of todo)try{
          if(!live(el)){unregister(el);continue;}
          if(parentByElement.get(el)!==el.parentElement)register(el);
          const page=el.closest('.page');
          if(page){
            if(!pageVisibility.has(page))pageVisibility.set(page,page.classList.contains('active')||getComputedStyle(page).display!=='none');
            if(!pageVisibility.get(page))continue;
          }
          fit(el);
        }catch(e){/* malformed widget should not interrupt the page */}
      }finally{scheduled=false;plan();}
    });
  }
  function start(){if(document.body?.classList.contains('business-app'))document.body.classList.add('mmh-p954-business');
    if(document.querySelector('.business-shell,.business-app,#businessDashboard'))document.body.classList.add('mmh-p954-business');
    scan(document);plan();
    function resetValueLayout(el,grids){
      if(!live(el))return;
      const budget=el.closest('.cfa-budget-comparison');
      if(budget)grids.add(budget);
      const report=el.closest('.report-kpis-v115');
      if(report)grids.add(report);
      register(el,true);
    }
    const observer=new MutationObserver(records=>{
      const removed=new Set(),added=new Set(),grids=new Set();
      for(const m of records){
        if(m.type==='characterData'){
          let p=m.target.parentElement;
          while(p&&p!==document.body&&!p.matches?.(SELECTORS))p=p.parentElement;
          if(p?.matches?.(SELECTORS))resetValueLayout(p,grids);
        }else{
          if(m.target.matches?.(SELECTORS))resetValueLayout(m.target,grids);
          for(const n of m.removedNodes)if(n.nodeType===1)removed.add(n);
          for(const n of m.addedNodes){
            if(n.nodeType===1)added.add(n);
            else if(n.nodeType===3&&n.parentElement?.matches?.(SELECTORS))resetValueLayout(n.parentElement,grids);
          }
        }
      }
      removed.forEach(retireRemoved);
      if(removed.size)for(const page of routeScopes)if(!page.isConnected)routeScopes.delete(page);
      added.forEach(n=>{if(n.isConnected&&document.body.contains(n))scan(n);});
      grids.forEach(grid=>{if(grid.isConnected)resetGrid(grid);});
      plan();
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true});
    // Existing controls that were hidden are refit when their route is shown.
    const routeObserver=new MutationObserver(records=>{
      for(const m of records)if(m.target.isConnected)routeScopes.add(m.target);
      plan();
    });
    document.querySelectorAll('.page').forEach(page=>routeObserver.observe(page,{attributes:true,attributeFilter:['class','hidden']}));
    const rescan=()=>{fullRescan=true;plan();};
    window.addEventListener('resize',rescan,{passive:true});
    window.addEventListener('orientationchange',rescan,{passive:true});
    window.addEventListener('mmhvault-language-change',rescan);
    window.addEventListener('languagechange',rescan);
    document.addEventListener('change',event=>{if(event.target.matches?.('select,[type=number],[type=month]'))rescan()},true);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)plan()},{passive:true});
    // Diagnostic entry for read-only responsive QA, not a finance API.
    window.mmhRefitAmountsP954=rescan;
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
