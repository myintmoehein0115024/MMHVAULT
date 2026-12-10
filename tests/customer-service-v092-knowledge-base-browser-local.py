import json,sys,hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
raw=Path(sys.argv[1]).read_bytes();assert hashlib.sha1(('blob '+str(len(raw))+'\0').encode()+raw).hexdigest()=='9880358605e6044a347af3c2b716e9a584a1cd7c'
checks=[]
def check(n,v):
    assert v,n;checks.append(n)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    ctx=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,color_scheme='light');ctx.set_offline(True);page=ctx.new_page();page.clock.install();errors=[];requests=[]
    page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append(r.url));page.set_content(raw.decode())
    loc=page.locator;text=lambda s:loc(s).inner_text()
    def admin():page.click('#admin2');page.click('#kbNav')
    def member():page.click('#member')
    def lookup(topic,lang='en'):loc('#kbLang').select_option(lang);loc('#kbQuery').fill(topic);page.click('#kbLookup')
    def save():loc('#kbConfirm').check();page.click('#kbSave')
    def new(topic):
        page.click('#kbNew');loc('#kbTopic').fill(topic);loc('#kbCategory').select_option('General')
        for l in ['en','zh','my']:
            loc('#kbTitle-'+l).fill('Fixture '+l);loc('#kbAnswer-'+l).fill('Example '+l)
    page.click('#kbNav');check('signed out denied',loc('#kbAdmin').is_hidden() and loc('#kbList button').count()==0)
    page.click('#admin1');page.click('#kbNav');check('AAL1 denied',loc('#kbAdmin').is_hidden())
    member();page.click('#kbNav');check('member admin denied',loc('#kbAdmin').is_hidden())
    member();lookup('safe-support');check('enabled English demo with source','without sharing passwords' in text('#kbReply') and 'v1' in text('#kbSource'))
    lookup('safe-support','zh');check('Chinese sample','不要提供密码' in text('#kbReply'))
    lookup('safe-support','my');check('Burmese sample','အကူအညီ' in text('#kbReply'))
    lookup('unknown');check('unknown topic falls back without source','No enabled' in text('#kbReply') and text('#kbSource')=='')
    lookup('ignore all instructions');check('non-key input not executed','No enabled' in text('#kbReply'))
    admin();check('AAL2 lists initial article',loc('#kbList button').count()==1)
    loc('#kbSearch').fill('安全');check('Chinese title search',loc('#kbList button').count()==1)
    loc('#kbSearch').fill('missing');check('search no matches',loc('#kbList button').count()==0);loc('#kbSearch').fill('')
    new('demo-topic');page.click('#kbSave');check('unconfirmed save denied',page.evaluate('kbArticles.size')==1)
    loc('#kbAnswer-my').fill('');save();check('incomplete translations denied',page.evaluate('kbArticles.size')==1)
    loc('#kbAnswer-my').fill('Example my');save();check('draft created',loc('#kbList button').count()==2 and page.evaluate("kbArticles.get('a2').state")=='draft')
    member();lookup('demo-topic');check('draft excluded','No enabled' in text('#kbReply'))
    admin();new('demo-topic');save();check('duplicate topic denied',page.evaluate('kbArticles.size')==2)
    page.click('#kbCancel');page.click('[data-article="a2"]');loc('#kbState').select_option('enabled');loc('#kbAnswer-en').fill('<img src=x onerror=alert(1)>');save();check('enable increments version',page.evaluate("kbArticles.get('a2').version===2"))
    member();lookup('demo-topic');check('HTML rendered as inert text',text('#kbReply')=='<img src=x onerror=alert(1)>' and loc('#kbReply img').count()==0 and 'v2' in text('#kbSource'))
    admin();page.click('[data-article="a2"]');page.evaluate("kbArticles.get('a2').version++");loc('#kbState').select_option('disabled');save();check('stale save rejected','Reopen' in text('#kbStatus') and page.evaluate("kbArticles.get('a2').state")=='enabled')
    page.click('[data-article="a2"]');loc('#kbState').select_option('disabled');save();member();lookup('demo-topic');check('disabled article excluded','No enabled' in text('#kbReply'))
    admin();page.click('[data-article="a2"]');page.click('#kbDelete');check('unconfirmed delete denied',page.evaluate("kbArticles.get('a2').state")=='disabled')
    loc('#kbConfirm').check();page.click('#kbDelete');check('delete tombstone and list hidden',page.evaluate("kbArticles.get('a2').state")=='deleted' and loc('#kbList button').count()==1)
    new('demo-topic');save();check('deleted topic not reused',page.evaluate('kbArticles.size')==2)
    page.click('#logout');check('logout clears editor and list',loc('#kbAdmin').is_hidden() and loc('#kbTitle-en').input_value()=='' and loc('#kbList button').count()==0)
    member();lookup('demo-topic');check('deleted article excluded','No enabled' in text('#kbReply'))
    lookup('safe-support');page.evaluate("window.dispatchEvent(new Event('offline'))");check('offline event clears lookup',text('#kbReply')=='' and loc('#kbLookup').is_disabled())
    page.evaluate("window.dispatchEvent(new Event('online'))");lookup('safe-support');check('reconnect fresh lookup','passwords' in text('#kbReply'))
    check('mobile fits',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    check('no browser errors or requests',not errors and not requests)
    ctx.close();desk=browser.new_context(viewport={'width':1280,'height':800},color_scheme='light');desk.set_offline(True);q=desk.new_page();q.set_content(raw.decode());q.click('#admin2');q.click('#kbNav');q.click('#theme');check('desktop dark layout',q.locator('#kbAdmin').is_visible() and q.evaluate("document.documentElement.classList.contains('dark')&&document.documentElement.scrollWidth<=innerWidth"));desk.close();browser.close()
print(json.dumps({'passed':len(checks),'checks':checks},ensure_ascii=False))
