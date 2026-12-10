"""Offline unified list/history browser fixture. No deployable auth or network."""
import hashlib, json, subprocess, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

SHAS=['a2f96887c0bf5f3ec9ccb2c694450537a0acb3b9','d2f069bd25c1a9a2276bbac1640e48ec906de714','e1edf46e5fbd49b5db2d7c19c3abb4dc84a17198']
def source(path,sha):
    b=Path(path).read_bytes();assert hashlib.sha1(('blob '+str(len(b))+'\0').encode()+b).hexdigest()==sha
    return b.decode()
BRIDGE='''
const f=open(process.argv[3],'synthetic-only');f.setup();
const tokens={m1:f.fixtureSession('m1'),s1:f.fixtureSession('s1'),s2:f.fixtureSession('s2')};
f.run("INSERT INTO thread VALUES('t3','m1','s1',1,1)");
async function call(session,route,thread=null,extra={},body=null){
 const r=await f.handle(new Request('https://fixture.invalid'+route,{method:'POST',headers:{origin:'https://fixture.invalid',authorization:'Bearer '+tokens[session],...(thread?{'x-fixture-thread':thread}:{}),...extra,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}));return {status:r.status,data:await r.json()};
}
for(const [thread,body] of [['t1','First thread only'],['t3','Third thread only']])assert.equal((await call('s1','/send',thread,{}, {op:'seed',rev:1,kind:'text',body})).status,200);
console.log(JSON.stringify({ready:true}));
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
 try{const x=JSON.parse(line);let r;
 if(x.action==='new')r=await call('s1','/send','t1',{}, {op:'new',rev:2,kind:'text',body:'New fixture message'});
 else if(x.action==='reassign'){f.run("UPDATE thread SET staff='s2',rev=rev+1 WHERE id='t1'");r={ok:true};}
 else if(x.action==='request'&&['m1','s1','s2'].includes(x.session)&&['/list','/history','/read'].includes(x.route))r=await call(x.session,x.route,x.thread,x.headers);
 else throw Error('invalid fixture command');console.log(JSON.stringify(r));
 }catch{console.log(JSON.stringify({status:500,data:{code:'fixture_error'}}))}
}f.close();
'''
HTML='''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'"><title>Unified chat QA</title><style>
*{box-sizing:border-box}body{margin:0;font:15px system-ui;background:#edf2f7;color:#182538}main{height:100dvh;max-width:1100px;margin:auto;padding:12px;display:flex;flex-direction:column;gap:8px}header,nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap}h1{font-size:18px;margin:0}button{min-height:44px;font:inherit;padding:8px;border:1px solid #66758a;border-radius:8px;background:white;color:inherit}button:disabled{opacity:.5}.panes{display:grid;grid-template-columns:260px minmax(0,1fr);gap:8px;flex:1;min-height:0}aside,section{background:white;border:1px solid #a5b1c2;border-radius:12px;padding:10px;min-height:0;display:flex;flex-direction:column;gap:8px}#threads,#messages{overflow:auto;min-height:0;flex:1}#threads button{display:block;width:100%;text-align:left;margin-bottom:6px}article{margin:8px 0;padding:10px;border-radius:8px;background:#e1ebf5;overflow-wrap:anywhere}#back{display:none}html.dark{color-scheme:dark}html.dark body{background:#141c29;color:#e4eaf3}html.dark aside,html.dark section,html.dark button{background:#243145}html.dark article{background:#35465d}@media(max-width:600px){.panes{grid-template-columns:1fr}section{display:none}.chat aside{display:none}.chat section{display:flex}#back{display:block}}
</style><main><header><h1>Customer service · QA</h1><button id="theme">Theme</button></header><nav><button id="m1">Member</button><button id="s1">Staff</button><button id="logout">Logout</button></nav><div class="panes" id="panes"><aside><div id="listStatus" role="status"></div><div id="threads"></div></aside><section><button id="back">Conversations</button><div id="chatStatus" role="status"></div><div id="messages"></div><button id="read">Mark latest read</button><button id="older">Older</button></section></div></main><script>
LIST_CONTROLLER
HISTORY_CONTROLLER
const $=id=>document.getElementById(id);let session=null,thread=null,gen=0,chatGen=0,timer=null,online=true,visible=true,working=false;
const request=(c,route,headers)=>fixtureBridge({action:'request',session:c.session,thread:c.thread,route,headers});
const list=createListSync(c=>request(c,'/list',{}),{mode:'synthetic-only',now:()=>Math.floor(performance.now())});
const chat=createHistoryUI(request,{mode:'synthetic-only'});
function renderChat(){const s=chat.state();$('chatStatus').textContent=s.status+' · Unread '+s.unread;$('messages').replaceChildren();for(const m of s.messages){const a=document.createElement('article');a.textContent=m.body;$('messages').append(a)}$('read').disabled=s.status!=='ready'||!s.messages.length;$('older').disabled=s.status!=='ready'||!s.nextCursor;}
function resetChat(){chatGen++;thread=null;chat.logout();$('panes').classList.remove('chat');renderChat()}
function renderList(){const s=list.state();$('listStatus').textContent=s.status;$('threads').replaceChildren();for(const t of s.threads){const b=document.createElement('button');b.dataset.thread=t.thread;b.textContent=t.thread+' · Unread '+t.unread;b.onclick=()=>selectThread(t.thread);$('threads').append(b)}}
async function chatAction(kind){const g=gen,c=chatGen;const s=chat.state();const r=await (kind==='read'?chat.markRead(s.messages.at(-1)?.seq):kind==='older'?chat.older():chat.refresh());if(g!==gen||c!==chatGen||r==='stale')return;renderChat();if(r==='denied')resetChat()}
function selectThread(t){if(!session||!online||!visible||!list.state().threads.some(x=>x.thread===t))return;chatGen++;thread=t;chat.select({actor:session,session,thread});$('panes').classList.add('chat');renderChat();void chatAction('refresh')}
async function tick(){if(!session||!online||!visible||working)return;working=true;const g=gen;try{const r=await list.tick();if(g!==gen)return;if(r==='limited'||r==='blocked'||r==='stale')return;renderList();if(r!=='ready'){resetChat();if(r==='denied')stop();return}if(thread){const row=list.state().threads.find(t=>t.thread===thread);if(!row)resetChat();else if(row.revision!==chat.state().revision||row.unread!==chat.state().unread)await chatAction('refresh')}}finally{if(g===gen)working=false}}
function stop(){if(timer!==null){clearInterval(timer);timer=null}}
function start(){stop();if(session&&online&&visible){timer=setInterval(()=>void tick(),11000);void tick()}}
function select(s){gen++;working=false;stop();resetChat();session=s;list.select({session:s});renderList();start()}
function pause(){gen++;working=false;stop();resetChat();list.setOnline(online);list.setVisible(visible);renderList();start()}
function logout(){gen++;working=false;stop();session=null;list.logout();resetChat();renderList()}
$('m1').onclick=()=>select('m1');$('s1').onclick=()=>select('s1');$('logout').onclick=logout;$('back').onclick=resetChat;$('theme').onclick=()=>document.documentElement.classList.toggle('dark');$('read').onclick=()=>void chatAction('read');$('older').onclick=()=>void chatAction('older');
window.addEventListener('offline',()=>{online=false;pause()});window.addEventListener('online',()=>{online=true;pause()});document.addEventListener('visibilitychange',()=>{visible=!document.hidden;pause()});window.addEventListener('pagehide',logout);renderList();renderChat();
</script></html>'''

def run():
    server,hist,ls=[source(p,s) for p,s in zip(sys.argv[1:4],SHAS)]
    # Reuse exact V086 backend adaptation, no copied SQL or new live route.
    prefix=ls[ls.index(' const raw=readFileSync'):ls.index(' const dir=mkdtempSync')]
    imports=ls[:ls.index('// Offline synthetic')]
    list_fn=ls[ls.index('const positive='):ls.index('async function main(){')].replace('export function ','function ',1)
    hist_fn=hist[hist.index('export function createHistoryUI'):hist.index('async function run(){')].replace('export function ','function ',1)
    html=HTML.replace('LIST_CONTROLLER',list_fn).replace('HISTORY_CONTROLLER',hist_fn)
    checks=[]
    def check(n,v):assert v,n;checks.append(n)
    with tempfile.TemporaryDirectory(prefix='mmh-v087-') as td:
        d=Path(td);p=d/'bridge.mjs';p.write_text(imports+"import {createInterface} from 'node:readline';\n"+prefix+BRIDGE)
        proc=subprocess.Popen(['node',str(p),sys.argv[1],str(d/'fixture.db')],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        try:
            assert json.loads(proc.stdout.readline())=={'ready':True}
            calls=[]
            def rpc(x):
                calls.append(x);proc.stdin.write(json.dumps(x)+'\n');proc.stdin.flush();return json.loads(proc.stdout.readline())
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);ctx=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True);ctx.set_offline(True)
                page=ctx.new_page();page.clock.install();errors=[];requests=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append(r.url));page.expose_binding('fixtureBridge',lambda _,x:rpc(x));page.set_content(html)
                row=lambda t:page.locator('[data-thread="'+t+'"]');msg=page.locator('#messages');ready=lambda:expect(page.locator('#listStatus')).to_have_text('ready');advance=lambda ms:page.clock.run_for(ms)
                check('default empty',page.locator('#threads button').count()==0 and msg.inner_text()=='')
                page.click('#m1');ready();check('member list scoped',page.locator('#threads button').count()==2 and row('t1').inner_text()=='t1 · Unread 1')
                page.click('[data-thread="t1"]');expect(msg).to_have_text('First thread only');check('mobile chat hides list',not page.locator('aside').is_visible())
                page.click('#read');expect(page.locator('#chatStatus')).to_have_text('ready · Unread 0');advance(12000);expect(row('t1')).to_have_text('t1 · Unread 0');check('list reflects DB read on timer',True)
                page.click('#back');check('back clears history',msg.inner_text()=='' and page.locator('aside').is_visible())
                page.click('[data-thread="t3"]');expect(msg).to_have_text('Third thread only');check('switch no old content',True)
                page.click('#back');page.click('[data-thread="t1"]');expect(msg).to_have_text('First thread only');assert rpc({'action':'new'})['status']==200;advance(12000);expect(msg).to_contain_text('New fixture message');check('timer updates selected history',msg.locator('article').count()==2)
                page.evaluate("window.dispatchEvent(new Event('offline'))");check('offline clears both views',msg.inner_text()=='' and page.locator('#threads button').count()==0);n=len(calls);advance(30000);check('offline stops timer calls',len(calls)==n)
                page.evaluate("window.dispatchEvent(new Event('online'))");ready();check('online restores list',row('t1').count()==1)
                page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))");n=len(calls);advance(30000);check('hidden clears and pauses',len(calls)==n and page.locator('#threads button').count()==0)
                page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'))");ready();check('visible refreshes list',row('t1').count()==1)
                page.click('#s1');advance(20000);ready();check('staff list scoped',page.locator('#threads button').count()==2);page.click('[data-thread="t1"]');expect(msg).to_contain_text('New fixture message');assert rpc({'action':'reassign'})['ok'];advance(30000);expect(row('t1')).to_have_count(0);check('reassignment clears selected chat',msg.inner_text()=='')
                page.click('#theme');check('dark toggle',page.evaluate("document.documentElement.classList.contains('dark')"));check('mobile width',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
                page.evaluate("window.dispatchEvent(new Event('pagehide'))");n=len(calls);advance(30000);check('pagehide clears and stops calls',len(calls)==n and page.locator('#threads button').count()==0 and msg.inner_text()=='');check('no browser network or errors',not requests and not errors);ctx.close()
                desk=browser.new_context(viewport={'width':1280,'height':800});desk.set_offline(True);q=desk.new_page();q.expose_binding('fixtureBridge',lambda _,x:rpc(x));q.set_content(html);q.click('#m1');expect(q.locator('#listStatus')).to_have_text('ready');q.click('[data-thread="t1"]');expect(q.locator('#messages')).to_contain_text('New fixture message');check('desktop both panes visible',q.locator('aside').is_visible() and q.locator('section').is_visible());q.click('#logout');check('desktop logout clears',q.locator('#messages').inner_text()=='' and q.locator('#threads button').count()==0);desk.close();browser.close()
        finally:
            proc.stdin.close();proc.wait(timeout=10);assert proc.returncode==0,proc.stderr.read()
    check('temporary fixture removed',not d.exists());print(json.dumps({'passed':len(checks),'checks':checks}))
if __name__=='__main__':run()
