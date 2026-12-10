import pathlib, json
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parent.parent
html=(root/'tests/m004-financial-host-browser.html').read_text()
module=(root/'js/mmhvault-nested-financial-host-m004.mjs').read_text()
fixture=(root/'tests/m004-financial-host-browser.mjs').read_text()
fixture=fixture.replace("import {createM004FinancialHost} from '../js/mmhvault-nested-financial-host-m004.mjs';",'')
html=html.replace("script-src 'self'", "script-src 'nonce-m004offline'").replace('<script type="module" src="./m004-financial-host-browser.mjs"></script>','<script type="module" nonce="m004offline">'+module+'\n{'+fixture+'\nconst result=document.createElement("pre");result.id="qa-result";result.textContent=JSON.stringify(window.run());document.body.append(result);}</script>')
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    for width in (390,820,1280):
        page=b.new_page(viewport={'width':width,'height':900},offline=True);errors=[];requests=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('request',lambda r:requests.append(r.url))
        page.set_content(html)
        result=page.locator('#qa-result');result.wait_for(timeout=5000)
        report=json.loads(result.text_content());report['viewport']=width;report['errors']=errors;report['requests']=requests
        print(json.dumps(report,ensure_ascii=False))
        assert report['total']==report['passed'] and not errors and not requests
        page.close()
    b.close()
