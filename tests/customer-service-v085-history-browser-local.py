"""Offline browser component + real local SQLite fixture via Playwright binding.
Run with exact V083 and V084 files as arguments. No listener or external requests.
"""
import hashlib, json, subprocess, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

SERVER_SHA='a2f96887c0bf5f3ec9ccb2c694450537a0acb3b9'
UI_SHA='d2f069bd25c1a9a2276bbac1640e48ec906de714'
def source(path,sha):
    b=Path(path).read_bytes()
    assert hashlib.sha1(('blob '+str(len(b))+'\0').encode()+b).hexdigest()==sha
    return b.decode()
BRIDGE='''
import {createInterface} from 'node:readline';
const f=open(process.argv[2],'synthetic-only');f.setup();
const tokens={m1:f.fixtureSession('m1'),m2:f.fixtureSession('m2'),s1:f.fixtureSession('s1')};
async function call(c,route,extra={},body=null){
 if(!['m1','m2','s1'].includes(c.session))throw Error('fixture only');
 const r=await f.handle(new Request(origin+route,{method:'POST',headers:{origin,authorization:'Bearer '+tokens[c.session],'x-fixture-thread':c.thread,...extra,...(body===null?{}:{'content-type':'application/json'})},...(body===null?{}:{body:JSON.stringify(body)})}));return {status:r.status,data:await r.json()};
}
for(let i=0;i<55;i++){const actor=i%2?'s1':'m1';const r=await call({session:actor,thread:'t1'},'/send',{}, {op:'browser-'+i,rev:i+1,kind:'text',body:i===40?'<img src=x onerror=alert(1)>':'Synthetic message '+(i+1)+' '+('long example '.repeat(i%4))});assert.equal(r.status,200)}
console.log(JSON.stringify({ready:true}));
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
 try{const x=JSON.parse(line);let result;
 if(x.action==='new')result=await call({session:'s1',thread:'t1'},'/send',{}, {op:'browser-new',rev:56,kind:'text',body:'New synthetic message'});
 else if(x.action==='reassign'){f.run("UPDATE thread SET staff='s2',rev=rev+1 WHERE id='t1'");result={ok:true};}
 else if(x.action==='request'&&['/history','/read'].includes(x.route))result=await call(x.context,x.route,x.headers);
 else throw Error('invalid fixture command');
 console.log(JSON.stringify(result));}catch{console.log(JSON.stringify({status:500,data:{code:'fixture_error'}}))}
}f.close();
'''
HTML='''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src data:; form-action 'none'; base-uri 'none'"><title>Offline history QA</title><style>
*{box-sizing:border-box}body{margin:0;font:15px system-ui;background:#edf2f7;color:#162437}main{max-width:800px;margin:auto;padding:12px;height:100dvh;display:flex;flex-direction:column;gap:8px}header{display:flex;justify-content:space-between;align-items:center;gap:8px}h1{font-size:18px;margin:0}nav,footer{display:flex;flex-wrap:wrap;gap:6px}button{font:inherit;min-height:44px;border:1px solid #66758a;border-radius:8px;padding:7px;background:#fff;color:#162437}button:disabled{opacity:.5}#history{flex:1;min-height:0;overflow:auto;overflow-anchor:none;border:1px solid #a5b1c2;border-radius:12px;background:white;padding:10px;display:flex;flex-direction:column;gap:8px}.msg{flex:none;max-width:86%;padding:9px 12px;border-radius:12px;background:#e3ebf5;overflow-wrap:anywhere;align-self:flex-start}.member{background:#d9eee6;align-self:flex-end}.meta{font-size:11px;color:#526070;display:block;margin-bottom:4px}#status{min-height:20px}html.dark{color-scheme:dark}html.dark body{background:#141c29;color:#e4eaf3}html.dark #history{background:#202b3b}html.dark .msg{background:#35465d}html.dark .member{background:#245044}html.dark .meta{color:#d2d9e3}html.dark button{background:#243145;color:#f1f5f9}
</style><main><header><h1>History · synthetic QA</h1><button id="theme">Theme</button></header><nav><button id="m1">Member 1</button><button id="m2">Member 2</button><button id="s1">Staff 1</button><button id="offline">Offline</button><button id="logout">Logout</button></nav><div id="status" role="status"></div><section id="history" aria-label="Chat messages"></section><footer><button id="refresh">Refresh</button><button id="older">Older messages</button><button id="read">Mark visible read</button></footer></main><script>
CONTROLLER
const $=id=>document.getElementById(id),historyBox=$('history');let current=null,online=true,viewGeneration=0;
const ui=createHistoryUI((context,route,headers)=>fixtureBridge({action:'request',context,route,headers}),{mode:'synthetic-only'});
function render(){const s=ui.state();$('status').textContent=s.status+' · Unread '+s.unread;historyBox.replaceChildren();for(const m of s.messages){const el=document.createElement('article');el.className='msg '+m.authorRole;el.dataset.seq=String(m.seq);const meta=document.createElement('span');meta.className='meta';meta.textContent=m.authorRole+' · '+m.seq;el.append(meta,document.createTextNode(m.body));historyBox.append(el)}$('older').disabled=s.status!=='ready'||!s.nextCursor;$('read').disabled=s.status!=='ready'||!s.messages.length;$('refresh').disabled=!current||!online||s.status==='loading';}
async function action(kind){const g=viewGeneration,top=historyBox.getBoundingClientRect().top;let anchor=null,offset=0;if(kind==='older'){anchor=[...historyBox.children].find(el=>el.getBoundingClientRect().bottom>top);if(anchor)offset=anchor.getBoundingClientRect().top-top;}
let promise;if(kind==='read'){const bottom=historyBox.getBoundingClientRect().bottom;const seen=[...historyBox.children].filter(el=>el.getBoundingClientRect().top>=top&&el.getBoundingClientRect().bottom<=bottom);if(!seen.length)return;promise=ui.markRead(Number(seen.at(-1).dataset.seq));}else promise=kind==='older'?ui.older():ui.refresh();
$('refresh').disabled=$('older').disabled=$('read').disabled=true;const result=await promise;if(g!==viewGeneration||result==='stale')return;const pos=historyBox.scrollTop;render();if(kind==='older'&&anchor&&result==='ready'){const found=historyBox.querySelector('[data-seq="'+anchor.dataset.seq+'"]');if(found)historyBox.scrollTop+=found.getBoundingClientRect().top-top-offset;}else if(kind==='refresh'&&result==='ready')historyBox.scrollTop=historyBox.scrollHeight;else if(kind==='read')historyBox.scrollTop=pos;}
function select(actor,thread){viewGeneration++;current={actor,thread,session:actor};ui.select(current);render();if(online)void action('refresh')}
$('m1').onclick=()=>select('m1','t1');$('m2').onclick=()=>select('m2','t2');$('s1').onclick=()=>select('s1','t1');$('refresh').onclick=()=>action('refresh');$('older').onclick=()=>action('older');$('read').onclick=()=>action('read');$('offline').onclick=()=>{viewGeneration++;online=!online;ui.setOnline(online);$('offline').textContent=online?'Offline':'Reconnect';render();if(online&&current)void action('refresh')};$('logout').onclick=()=>{viewGeneration++;current=null;ui.logout();render()};$('theme').onclick=()=>document.documentElement.classList.toggle('dark');render();
</script></html>'''

def run():
    server=source(sys.argv[1],SERVER_SHA); controller=source(sys.argv[2],UI_SHA)
    assert server.endswith('await test();\n')
    controller=controller[controller.index('export function createHistoryUI'):controller.index('async function run(){')].replace('export function ','function ',1)
    checks=[]
    def check(n,ok):
        assert ok,n;checks.append(n)
    with tempfile.TemporaryDirectory(prefix='mmh-v085-') as td:
        d=Path(td);bridge=d/'bridge.mjs';bridge.write_text(server.removesuffix('await test();\n')+BRIDGE)
        proc=subprocess.Popen(['node',str(bridge),str(d/'fixture.db')],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        try:
            assert json.loads(proc.stdout.readline())=={'ready':True}
            def rpc(x):
                proc.stdin.write(json.dumps(x)+'\n');proc.stdin.flush();return json.loads(proc.stdout.readline())
            with sync_playwright() as p:
                browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
                ctx=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=2);ctx.set_offline(True)
                page=ctx.new_page();errors=[];requests=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append(r.url));page.expose_binding('fixtureBridge',lambda _,x:rpc(x));page.set_content(HTML.replace('CONTROLLER',controller));
                ready=lambda:expect(page.locator('#status')).to_have_text(__import__('re').compile(r'^ready'))
                count=lambda:page.locator('#history article').count()
                seqs=lambda:page.locator('#history article').evaluate_all('(els)=>els.map(e=>Number(e.dataset.seq))')
                check('default closed with empty DOM',count()==0 and page.locator('#refresh').is_disabled())
                page.click('#m1');ready();check('real DOM latest 20 through SQLite bridge',seqs()==list(range(37,57)))
                check('unread 27 shown',page.locator('#status').inner_text()=='ready · Unread 27')
                check('mobile viewport fits',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
                check('touch control height',all(x['height']>=44 for x in [page.locator('#older').bounding_box(),page.locator('#refresh').bounding_box(),page.locator('#read').bounding_box()]))
                check('text injection rendered as text',page.get_by_text('<img src=x onerror=alert(1)>',exact=False).count()==1 and page.locator('#history img').count()==0)
                page.locator('#history').evaluate('(e)=>e.scrollTop=123');anchor=page.locator('#history').evaluate('(e)=>{const t=e.getBoundingClientRect().top;const x=[...e.children].find(x=>x.getBoundingClientRect().bottom>t);return [x.dataset.seq,x.getBoundingClientRect().top-t]}')
                page.click('#older');ready();check('older page prepended',seqs()==list(range(17,57)))
                delta=page.locator('[data-seq="'+anchor[0]+'"]').evaluate('(e)=>e.getBoundingClientRect().top-e.parentElement.getBoundingClientRect().top')-anchor[1];check('actual mobile scroll anchor within 2px',abs(delta)<=2)
                page.click('#older');ready();check('complete 55 messages ordered',seqs()==list(range(2,57)) and page.locator('#older').is_disabled())
                page.locator('#history').evaluate('(e)=>e.scrollTop=e.scrollHeight');page.click('#read');ready();check('visible read action updates actual DB',page.locator('#status').inner_text()=='ready · Unread 0')
                page.click('#theme');check('dark mode actual DOM',page.evaluate("document.documentElement.classList.contains('dark')"))
                page.click('#refresh');ready();assert rpc({'action':'new'})['status']==200
                page.click('#older');expect(page.locator('#status')).to_have_text('refresh_required · Unread 0');check('stale cursor clears old DOM',count()==0)
                page.click('#refresh');ready();check('manual refresh shows latest unique message',seqs()==list(range(38,58)) and page.locator('#status').inner_text()=='ready · Unread 1')
                page.click('#offline');expect(page.locator('#status')).to_have_text('offline · Unread 0');check('offline hides DOM',count()==0 and page.locator('#refresh').is_disabled())
                page.click('#offline');ready();check('reconnect fresh data',seqs()==list(range(38,58)))
                page.click('#m2');ready();check('switch member clears other content',count()==0 and page.locator('#status').inner_text()=='ready · Unread 0')
                page.click('#s1');ready();check('assigned staff loads current history',count()==20)
                assert rpc({'action':'reassign'})['ok'];page.click('#refresh');expect(page.locator('#status')).to_have_text('denied · Unread 0');check('reassigned staff loses rendered history',count()==0)
                page.click('#logout');check('logout clears rendered messages',count()==0 and page.locator('#status').inner_text()=='closed · Unread 0')
                check('no uncaught browser errors',not errors);check('no browser network requests',not requests)
                ctx.close();desk=browser.new_context(viewport={'width':1280,'height':800});desk.set_offline(True);q=desk.new_page();q.expose_binding('fixtureBridge',lambda _,x:rpc(x));q.set_content(HTML.replace('CONTROLLER',controller));q.click('#m1');expect(q.locator('#status')).to_have_text(__import__('re').compile(r'^ready'));check('desktop layout fits and renders',q.evaluate('document.documentElement.scrollWidth<=innerWidth') and q.locator('#history article').count()==20);desk.close();browser.close()
        finally:
            proc.stdin.close();proc.wait(timeout=10);assert proc.returncode==0,proc.stderr.read()
    check('temporary fixture cleaned',not d.exists())
    print(json.dumps({'passed':len(checks),'checks':checks,'mobile_anchor_delta_px':delta}))
if __name__=='__main__':run()
