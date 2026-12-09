"""M005 isolated real Chromium regression. Requires existing Python Playwright/Chromium.
Run locally from repo root; no installation, deployment, accounts or external network.
Fixture renderer mimics the shared API, not the complete APP renderer.
"""
from playwright.sync_api import sync_playwright
from pathlib import Path
import hashlib
import os
src=(Path(__file__).resolve().parents[1]/'js/mmhvault-cashflow-v2-presentation.mjs').read_bytes()
assert hashlib.sha1(b'blob '+str(len(src)).encode()+b'\0'+src).hexdigest()=='002fce14dbcbeff1a0d1ff349f31e07f8c47926d'
html='''<!doctype html><meta charset=utf-8><main id="root">
<label id="host"><span>Display currency</span><select data-field="currency" id="sel"><option value="">All currencies</option><option value="USD" selected>USD</option><option value="THB">THB</option><option value="MMK" disabled>MMK</option><optgroup label="Restricted" disabled><option value="JPY">JPY</option></optgroup></select></label>
<label id="disabledHost"><select data-field="original" disabled><option>USD</option></select></label><fieldset disabled><label id="fieldsetHost"><select name="currency"><option>USD</option></select></label></fieldset>
</main>'''
fixture='''window.count=0;window.fail=false;window.allowed=true;window.events=0;
const api={flag:()=>'',render({select,search,list,group,label}){window.count++;if(window.fail)throw Error('fixture renderer failed');group.querySelector('label').textContent='Search';const render=()=>{list.replaceChildren();for(const o of select.options){if(!o.value||!o.value.includes(search.value.toUpperCase()))continue;const b=document.createElement('button');b.type='button';b.dataset.apCurrency=o.value;b.textContent=o.value;list.append(b)}};search.oninput=render;render()}};
window.enhanced=enhanceCurrencies(document.querySelector('#root'),api,{canChange:()=>window.allowed});document.querySelector('#sel').addEventListener('change',()=>window.events++);window.currencyAllowed=currencyAllowed;'''
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
 total=0
 for width,height,theme in [(390,844,'light'),(1440,900,'dark')]:
  page=b.new_page(viewport={'width':width,'height':height},color_scheme=theme)
  errors=[];requests=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('request',lambda r:requests.append(r.url))
  page.route('**/*',lambda r:r.abort())
  page.set_content(html)
  page.add_script_tag(type='module',content=src.decode()+'\n'+fixture)
  page.wait_for_function('window.enhanced!==undefined')
  def check(v,label):
   global total
   assert v,(width,theme,label)
   total+=1
  E=page.evaluate;L=page.locator
  check(E('window.enhanced===1'),'one active picker enhanced')
  check(L('#host').is_hidden() and L('#disabledHost').is_visible() and L('#fieldsetHost').is_visible(),'disabled native controls untouched')
  check(L('.cfv2-currency summary').get_attribute('aria-label')=='Display currency: USD','compact label')
  check(E("!currencyAllowed(document.querySelector('#sel'),'JPY')&&!currencyAllowed(document.querySelector('#sel'),'MMK')"),'disabled option and optgroup rejected')
  L('summary').click();page.wait_for_function('window.count===2')
  check(L('[data-ap-currency=MMK]').is_disabled() and L('[data-ap-currency=JPY]').is_disabled(),'disabled buttons')
  L('input[type=search]').fill('JPY');check(L('[data-ap-currency=JPY]').is_disabled(),'search retains disabled state')
  L('input[type=search]').fill('THB');L('[data-ap-currency=THB]').click()
  check(E("document.querySelector('#sel').value==='THB'&&window.events===1"),'one change')
  check(E("document.activeElement.tagName==='SUMMARY'&&!document.querySelector('details').open"),'focus restored')
  L('summary').click();page.wait_for_function('window.count===3')
  L('[data-cfv2-currency-clear]').click();check(E("document.querySelector('#sel').value===''&&window.events===2"),'clear option')
  E("document.querySelector('#sel').value='USD';document.querySelector('#sel').dispatchEvent(new Event('change',{bubbles:true}))")
  check(L('summary').inner_text()=='USD','native change sync')
  L('summary').click();page.wait_for_function('window.count===4')
  L('input[type=search]').focus();page.keyboard.press('Escape');check(E("!document.querySelector('details').open&&document.activeElement.tagName==='SUMMARY'"),'escape focus')
  E('window.allowed=false');L('summary').click();page.wait_for_function("!document.querySelector('details').open");check(E('window.count===4'),'stale open rejected')
  E('window.allowed=true');L('summary').click();page.wait_for_function('window.count===5')
  E("document.querySelector('#sel').disabled=true;document.querySelector('[data-ap-currency=THB]').click()")
  check(E("document.querySelector('#sel').value==='USD'&&window.events===3"),'disabled late selection rejected')
  E("document.querySelector('#sel').disabled=false;document.querySelector('details').open=false")
  page.wait_for_timeout(50)
  E('window.fail=true');L('summary').click();page.wait_for_function("!document.querySelector('details')")
  check(L('#host').is_visible() and E("document.activeElement.id==='sel'"),'failure native fallback and focus')
  check(not errors and not requests,'no page errors or network')
  page.close()
 print('PASS',total,'actual Chromium checks')
 b.close()
