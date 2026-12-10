"""Real Chromium offline attachment component QA, not full MMHVAULT or HTTP acceptance."""
import base64, hashlib, json
from io import BytesIO
from PIL import Image
from playwright.sync_api import sync_playwright, expect
PREVIEW='iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJklEQVR4nGMUUDBgoCVgoqnpoxaMWjBqwagFoxaMWjBqwagFVAMAS7QAkK7bklAAAAAASUVORK5CYII='
V070='iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJklEQVR4nGPkUbJgoCVgoqnpoxaMWjBqwagFoxaMWjBqwagFVAMAgiwAlqig/o8AAAAASUVORK5CYII='
HTML='''<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src data: blob:; form-action 'none'; base-uri 'none'"><style>body{margin:0;font:16px system-ui}main{max-width:600px;margin:auto;padding:12px}#preview,#draft{border:1px solid #888;border-radius:12px;padding:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}#preview[hidden],#draft[hidden]{display:none!important}img{width:96px;height:72px;object-fit:contain;border-radius:8px}button{min-height:44px}html.dark{background:#15171c;color:#eee}</style><main><h2>Offline attachment QA</h2><div id="draft"><img id="fixture" alt="Synthetic fixture"></div><div id="preview" hidden></div><button id="open">Open</button><button id="clear">Clear</button><button id="theme">Theme</button><output id="status"></output></main><script>
const $=id=>document.getElementById(id);let generation=0,url=null,finish=null;
function clear(){generation++;$('preview').replaceChildren();$('preview').hidden=true;if(url){URL.revokeObjectURL(url);url=null;}$('status').textContent='cleared';}
async function open(late=false){clear();const g=generation;const data=Uint8Array.from(atob('FIXTURE'),x=>x.charCodeAt(0));if(late)await new Promise(r=>{finish=r});if(g!==generation)return;url=URL.createObjectURL(new Blob([data],{type:'image/png'}));const img=new Image();img.src=url;await img.decode();if(g!==generation)return;$('preview').append(img);$('preview').hidden=false;$('status').textContent='ready';}
$('fixture').src='data:image/png;base64,FIXTURE';$('open').onclick=()=>open();$('clear').onclick=clear;$('theme').onclick=()=>document.documentElement.classList.toggle('dark');
</script>'''.replace('FIXTURE',PREVIEW)
def run():
 checks=[]
 def check(name,value):
  assert value,name;checks.append(name)
 for s in (PREVIEW,V070):
  b=base64.b64decode(s)
  with Image.open(BytesIO(b)) as im:assert im.size==(32,24);im.verify()
 check('both 95-byte PNGs valid and distinct',len(base64.b64decode(PREVIEW))==len(base64.b64decode(V070))==95 and PREVIEW!=V070)
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
  ctx=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=2)
  ctx.set_offline(True)
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(HTML)
  page.locator('#fixture').evaluate('(i)=>i.decode()')
  check('actual V073 embedded PNG decodes',page.locator('#fixture').evaluate('(i)=>[i.naturalWidth,i.naturalHeight]')==[32,24])
  check('mobile component fits width',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  check('tap target height',page.locator('#open').bounding_box()['height']>=44)
  page.click('#open');expect(page.locator("#status")).to_have_text("ready",timeout=3000)
  check('actual Blob preview image rendered',page.locator('#preview img').evaluate('(i)=>[i.naturalWidth,i.naturalHeight]')==[32,24])
  url=page.locator('#preview img').get_attribute('src');page.click('#clear')
  check('preview DOM cleared',page.locator('#preview img').count()==0 and page.locator('#preview').is_hidden())
  check('revoked object URL cannot decode',page.evaluate('(u)=>{const i=new Image();i.src=u;return i.decode().then(()=>false,()=>true)}',url))
  page.evaluate('()=>{open(true)}');page.click('#clear');page.evaluate('()=>finish()');page.wait_for_timeout(100)
  check('late callback cannot restore cleared preview',page.locator('#preview img').count()==0 and page.locator('#preview').is_hidden())
  page.click('#theme');check('dark theme toggles',page.evaluate("document.documentElement.classList.contains('dark')"))
  page.click('#open');expect(page.locator("#status")).to_have_text("ready",timeout=3000)
  check('preview renders in dark theme',page.locator('#preview img').is_visible())
  check('offline CSP is network-denying',"connect-src 'none'" in page.locator('meta[http-equiv="Content-Security-Policy"]').get_attribute('content'))
  check('no uncaught page errors',errors==[])
  ctx.close();desk=browser.new_context(viewport={'width':1280,'height':800});desk.set_offline(True);d=desk.new_page();d.set_content(HTML);d.locator('#fixture').evaluate('(i)=>i.decode()')
  check('desktop component fits width',d.evaluate('document.documentElement.scrollWidth<=innerWidth'))
  desk.close();browser.close()
 print(json.dumps({'passed':len(checks),'checks':checks,'preview_sha256':hashlib.sha256(base64.b64decode(PREVIEW)).hexdigest(),'v070_sha256':hashlib.sha256(base64.b64decode(V070)).hexdigest()}))
if __name__=='__main__':run()
