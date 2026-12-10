import tempfile,threading,json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from service import LocalDemo

def run(output):
    checks=[]
    def ck(name,fn):fn();checks.append(name)
    with tempfile.TemporaryDirectory() as tmp:
        server=LocalDemo(Path(tmp)/'browser.db');t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
        try:
            with sync_playwright() as p:
                browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);errors=[];external=[]
                contexts=[browser.new_context(viewport={'width':390,'height':844},color_scheme='dark'),browser.new_context(viewport={'width':1440,'height':900},color_scheme='light'),browser.new_context(viewport={'width':1024,'height':768})];a,g,b=[x.new_page() for x in contexts]
                for page in (a,g,b):
                    page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:external.append(r.url) if not r.url.startswith(server.origin+'/') else None)
                def login(page,identity):
                    page.goto(server.origin+'/support');page.locator('#identity').select_option(identity);page.locator('#signin').click();expect(page.locator('#who')).to_have_text(identity);expect(page.locator('#refresh')).to_be_enabled()
                a.goto(server.origin+'/app-entry');a.get_by_role('link',name='Customer Service & Chat').click();ck('APP entry navigates to support',lambda:expect(a).to_have_url(server.origin+'/support'))
                login(a,'member-a');login(g,'lead');login(b,'member-b');ck('independent browser sessions',lambda:expect(b.locator('#who')).to_have_text('member-b'))
                a.locator('#new').click();a.locator('#topic').fill('Browser test case');a.locator('#first').fill('Fictional message from member A');a.locator('#createBtn').click();ck('member creates case',lambda:expect(a.locator('#messages')).to_contain_text('Fictional message from member A'));expect(a.locator('#refresh')).to_be_enabled()
                g.locator('#refresh').click();ck('staff discovers new case',lambda:expect(g.locator('#queue')).to_contain_text('Browser test case'));g.locator('#queue button').click();expect(g.locator('#actions')).to_contain_text('Assign to agent');g.get_by_role('button',name='Assign to agent').click();expect(g.locator('#meta')).to_have_text('human · human');expect(g.locator('#refresh')).to_be_enabled();ck('supervisor assignment',lambda:expect(g.locator('#composer')).to_be_hidden())
                g.locator('#logout').click();expect(g.locator('#who')).to_have_text('Signed out');login(g,'agent');g.locator('#queue button').click();expect(g.locator('#send')).to_be_enabled();g.locator('#body').fill('STAFF INTERNAL TEST');g.locator('#note').click();ck('agent internal note',lambda:expect(g.locator('#messages')).to_contain_text('STAFF INTERNAL TEST'));expect(g.locator('#send')).to_be_enabled()
                g.locator('#body').fill('Fictional answer from support');g.locator('#send').click();ck('agent reply',lambda:expect(g.locator('#messages')).to_contain_text('Fictional answer from support'));expect(g.locator('#refresh')).to_be_enabled()
                a.locator('#refresh').click();ck('member sees agent response',lambda:expect(a.locator('#messages')).to_contain_text('Fictional answer from support'));ck('member cannot see note',lambda:expect(a.locator('#messages')).not_to_contain_text('STAFF INTERNAL TEST'));expect(a.locator('#refresh')).to_be_enabled()
                b.locator('#refresh').click();expect(b.locator('#refresh')).to_be_enabled();ck('other member queue empty',lambda:expect(b.locator('#queue button')).to_have_count(0));ck('other member cannot see reply',lambda:expect(b.locator('#messages')).not_to_contain_text('Fictional answer from support'))
                a.locator('#body').fill('Follow-up question');a.locator('#send').click();expect(a.locator('#messages')).to_contain_text('Follow-up question');expect(a.locator('#refresh')).to_be_enabled();g.locator('#refresh').click();ck('agent sees followup',lambda:expect(g.locator('#messages')).to_contain_text('Follow-up question'));expect(g.locator('#refresh')).to_be_enabled()
                assert a.evaluate('document.documentElement.scrollWidth<=innerWidth');checks.append('390px mobile no horizontal overflow');assert g.evaluate('document.documentElement.scrollWidth<=innerWidth');checks.append('desktop no horizontal overflow')
                a.screenshot(path=str(output/'v012-member-mobile.png'),full_page=True);g.screenshot(path=str(output/'v012-agent-desktop.png'),full_page=True)
                g.get_by_role('button',name='Resolve').click();expect(g.locator('#meta')).to_have_text('resolved · human');expect(g.locator('#refresh')).to_be_enabled();a.locator('#refresh').click();expect(a.locator('#meta')).to_have_text('resolved · human');ck('resolved read only',lambda:expect(a.locator('#composer')).to_be_hidden());expect(a.locator('#refresh')).to_be_enabled();a.reload();expect(a.locator('#who')).to_have_text('member-a');ck('reload restores session and saved case',lambda:expect(a.locator('#queue')).to_contain_text('Browser test case'));a.locator('#logout').click();ck('signout clears view',lambda:expect(a.locator('#workspace')).to_be_hidden());assert not errors,errors;checks.append('no page errors');assert not external,external;checks.append('no external requests');browser.close()
        finally:server.shutdown();server.server_close();t.join()
    assert not Path(tmp).exists();checks.append('temporary browser database removed');return checks
if __name__=='__main__':
    checks=run(Path('/mnt/data'));print(json.dumps({'passed':len(checks),'checks':checks},indent=2))
