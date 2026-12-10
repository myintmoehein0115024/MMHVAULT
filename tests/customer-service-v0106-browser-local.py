import base64, hashlib, json, re, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
# Local Chromium QA only: substitute synthetic catalog and matching digest in memory.
root=Path(__file__).parent
src=Path(sys.argv[1]).read_text() if len(sys.argv)>1 else (root.parent/'previews/customer-service-v0106-catalog-browser-qa.html').read_text()
src=re.sub(r'PINNED="[A-Za-z0-9+/=]+"','PINNED="__CATALOG__"',src)
commit='50febe9d891888988039a30d3260ee438db84b0f'
a=[]
for i in range(24):
 a.append(dict(id=f'demo-{i:02}',category=['Transactions','Security'][i%2],state='draft',publication_allowed=False,review_required=True,validation='source-markup-only',source=dict(commit=commit,path='app.html',git_blob='a'*40,line_start=i+1,line_end=i+1,anchors=[f'anchor-{i}-{j}' for j in range(5 if i<2 else 4)]),content={l:dict(title=f'{prefix} {i:02}',answer=f'{prefix} answer {i:02}') for l,prefix in [('en','Sample'),('zh','示例'),('my','နမူနာ')]}))
raw=json.dumps(dict(schema_version=1,mode='draft-only',source_commit=commit,prior_catalog_blob='b'*40,verification='synthetic only',articles=a),ensure_ascii=False).encode()
assert sum(len(x['source']['anchors']) for x in a)==98
pin=hashlib.sha256(raw).hexdigest()
html=src.replace('f3538e45a60599ea8b5b8bc4b63bb27b834446f67740a3593d36a94484e7cff7',pin).replace('__CATALOG__',base64.b64encode(raw).decode())
checks={}
def check(name, cond): checks[name]=bool(cond)
with tempfile.TemporaryDirectory() as tmp:
 path=Path(tmp)/'qa.html';path.write_text(html)
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
  page=browser.new_page(viewport={'width':1280,'height':900},color_scheme='light')
  errors=[]; requests=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('request',lambda r:requests.append(r.url))
  page.set_content(html);page.set_default_timeout(3000)
  L=page.locator
  def role(r): L('#role').select_option(r)
  def load(): L('#load').click()
  def save(): L('#confirm').check(); L('#save').click()
  def status(): return L('#status').inner_text()
  check('signed-out tools hidden',not L('#adminTools').is_visible())
  role('admin');check('admin tools visible',L('#adminTools').is_visible())
  check('save initially disabled',L('#save').is_disabled())
  load();check('preflight positive','Verified pinned' in status())
  check('confirmation required',L('#save').is_disabled())
  save();check('24 drafts displayed',L('#articleCount').inner_text()=='24' and L('#articles button').count()==24)
  check('72 variants displayed',L('#languageCount').inner_text()=='72')
  load();save();check('duplicate no-op','Already imported' in status() and L('#articleCount').inner_text()=='24')
  L('#articles button').first.click();check('English body','Sample answer 00' in L('#articleBody').inner_text())
  L('#lang').select_option('zh');check('Chinese body','示例 answer 00' in L('#articleBody').inner_text())
  L('#lang').select_option('my');check('Burmese body','နမူနာ answer 00' in L('#articleBody').inner_text())
  L('#search').fill('no matches');check('filter empty',L('#articles button').count()==0);check('filtered detail cleared',L('#articleBody').inner_text()=='')
  L('#search').fill('');L('#category').select_option('Security');check('category filter',L('#articles button').count()==12);L('#category').select_option('')
  L('#articles button').first.click();L('#theme').click();check('dark theme',page.evaluate("document.documentElement.classList.contains('dark')"));L('#theme').click();check('light theme',page.evaluate("document.documentElement.classList.contains('light')"))
  for width in [320,375,390,768,1280]:
   page.set_viewport_size({'width':width,'height':850}); check(f'viewport {width} no overflow',page.evaluate('document.documentElement.scrollWidth <= innerWidth'))
  page.set_viewport_size({'width':1280,'height':900})
  L('#file').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':raw+b' '});expect(L("#status")).to_contain_text("digest");check('tampered file rejected',L('#save').is_disabled())
  L('#file').set_input_files({'name':'good.json','mimeType':'application/json','buffer':raw});expect(L("#status")).to_contain_text("Verified pinned");check('actual file preflight',L('#fingerprint').inner_text().startswith('SHA-256'))
  # Simulate cancellation by browser file-input empty change; native picker itself is not tested.
  L('#file').set_input_files([]);check('empty file clears pending',L('#fingerprint').inner_text()=='')
  load();L('#file').dispatch_event('cancel');check('cancel event clears pending',L('#fingerprint').inner_text()=='' and L('#save').is_disabled())
  L('#file').set_input_files({'name':'large.json','mimeType':'application/json','buffer':b'x'*200001});expect(L('#status')).to_contain_text('size');check('oversize blocked',L('#save').is_disabled() and not L('#file').is_disabled())
  # Instrument the browser's file-read promise to force a stale completion, without relaxing CSP.
  page.evaluate("""() => {window.originalRead=Blob.prototype.arrayBuffer;Blob.prototype.arrayBuffer=function(){return new Promise(resolve=>{window.finishRead=()=>window.originalRead.call(this).then(resolve)})}}""")
  L('#file').set_input_files({'name':'delayed.json','mimeType':'application/json','buffer':raw});check('pending read disables save',L('#save').is_disabled() and L('#file').is_disabled())
  role('staff');page.evaluate('() => window.finishRead()');page.wait_for_timeout(150)
  check('late read cannot restore admin state',L('#fingerprint').inner_text()=='' and not L('#adminTools').is_visible())
  page.evaluate('() => {Blob.prototype.arrayBuffer=window.originalRead}')
  role('admin');load();L('#chatNav').click();L('#kbNav').click();check('navigation cancels pending',L('#fingerprint').inner_text()=='' and L('#save').is_disabled())
  load();page.evaluate("() => window.dispatchEvent(new Event('pagehide'))");check('pagehide signs out and clears',L('#role').input_value()=='out' and L('#fingerprint').inner_text()=='')
  role('admin');
  load();role('staff');check('role switch clears pending',L('#fingerprint').inner_text()=='');check('staff import hidden',not L('#adminTools').is_visible())
  L('#chatNav').click();check('reply requires topic',L('#reply').is_disabled());L('#topic').select_option('demo-00');L('#chatLang').select_option('zh');L('#reply').click();check('staff draft preview labeled','UNREVIEWED DRAFT PREVIEW' in L('#citation').inner_text() and '示例 answer 00' in L('#answer').inner_text())
  role('member');check('role switch clears reply',L('#answer').inner_text()=='');check('member topic hidden',not L('#topic').is_visible());L('#reply').click();check('member fallback','当前没有已审核发布的知识' in L('#answer').inner_text() and 'No live retrieval' in L('#citation').inner_text())
  role('admin');L('#kbNav').click();L('#invalidate').click();check('stale history kept',L('#articleCount').inner_text()=='24');check('stale load disabled',L('#load').is_disabled());L('#chatNav').click();check('stale reply disabled',L('#reply').is_disabled())
  role('staff');check('stale staff catalog hidden',L('#articleCount').inner_text()=='0');role('out');check('signed-out reply disabled',L('#reply').is_disabled())
  check('no JS errors',not errors);check('no external requests',not requests);browser.close()
print(json.dumps({'passed':sum(checks.values()),'total':len(checks),'failures':[k for k,v in checks.items() if not v],'checks':checks},ensure_ascii=False,indent=2))
if not all(checks.values()): sys.exit(1)
