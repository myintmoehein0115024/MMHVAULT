'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const locales=[['en','/features/'],['zh-CN','/features/zh/'],['my','/features/my/']];
const host='https://mmhvault.com';
const file=p=>p.slice(1)+'index.html';
const text=s=>s.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#x27;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');
function staticChecks(){
 const sitemap=read('sitemap.xml');const locations=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
 assert.equal(locations.length,10);assert.equal(new Set(locations).size,10);
 for(const p of ['/','/about/','/register/','/privacy.html','/terms.html','/security.html','/business/'])assert(locations.includes(host+p));
 assert(!locations.some(url=>/\/(?:app|login|admin|username-setup|business-legacy|business-v2|api|auth)\b/.test(url)));
 const robots=read('robots.txt');for(const a of ['OAI-SearchBot','Googlebot','Bingbot','*'])assert(robots.includes('User-agent: '+a+'\n'));
 assert(robots.includes('Allow: /\n')&&robots.includes('Disallow: /api/\n')&&robots.includes('Sitemap: '+host+'/sitemap.xml'));
 const exact=[...locales,['x-default','/features/']];
 for(const [lang,url] of locales){
  const page=read(file(url));assert(page.includes('<html lang="'+lang+'">'));assert.equal((page.match(/<h1\b/g)||[]).length,1);
  assert.equal((page.match(/rel="canonical"/g)||[]).length,1);assert(page.includes('rel="canonical" href="'+host+url+'"'));
  assert(page.includes('property="og:url" content="'+host+url+'"'));assert(!/<meta[^>]+noindex/i.test(page));
  assert(locations.includes(host+url));const sm=sitemap.match(new RegExp('<url>\\s*<loc>'+host+url+'</loc>[\\s\\S]*?</url>'))[0];
  for(const [lc,link] of exact){assert(page.includes('rel="alternate" hreflang="'+lc+'" href="'+host+link+'"'));assert(sm.includes('hreflang="'+lc+'" href="'+host+link+'"'))}
  const data=JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const faq=data['@graph'].find(n=>n['@type']==='FAQPage');assert.equal(faq.inLanguage,lang);assert.equal(faq.mainEntity.length,5);
  const shown=[...page.matchAll(/<details class="seo-faq-item">\s*<summary[^>]*>([^<]+)<\/summary>\s*<p[^>]*>([^<]+)<\/p><\/details>/g)];
  assert.equal(shown.length,5);
  for(let i=0;i<5;i++){assert.equal(text(shown[i][1]),faq.mainEntity[i].name);assert.equal(text(shown[i][2]),faq.mainEntity[i].acceptedAnswer.text)}
  assert.equal((page.match(/<a data-lang-choice=/g)||[]).length,3);assert(!/<(?:form|input)\b/i.test(page));
 }
 const home=read('index.html');assert(home.includes('id="landing-market"'));assert(home.includes('public-gold-reuse-v2112.mjs?v=update-time-r2'));assert(home.includes('public-fx-crypto-reference-v2112.mjs?v=fx-cache-recovery-r1'));
 for(const p of ['app.html','login.html','admin.html','admin-analytics.html','ai-chat.html','username-setup.html','business.html','business-legacy.html','business-v2/index.html']){
  assert(/<meta[^>]+name=["']robots["'][^>]+noindex/i.test(read(p).slice(0,350000)),p+' loses noindex')
 }
 console.log('SEO R1 canonical, hreflang, FAQ parity, public sitemap, private-shell noindex and market markup checks passed');
}
async function browserChecks(){
 const playwright=require('playwright');const browser=await playwright[process.env.MMH_SETTINGS_BROWSER==='webkit'?'webkit':'chromium'].launch({headless:true});
 const allowed=new Set(['/','/index.html','/features/','/features/zh/','/features/my/','/about/']);
 const mime={'.html':'text/html; charset=utf-8','.webp':'image/webp','.png':'image/png','.mjs':'text/javascript; charset=utf-8','.css':'text/css','.js':'text/javascript; charset=utf-8'};
 // Only candidate public HTML and required static assets; no app, auth, admin or production APIs.
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');let p=url.pathname;
  if(allowed.has(p)){if(p.endsWith('/'))p+='index.html'}
  else if(!/^\/(?:images\/[a-zA-Z0-9_.-]+\.(?:png|webp)|landing-assets\/public-(?:gold-reuse|fx-crypto-reference)-v2112\.mjs|favicon\.png|apple-touch-icon\.png)$/.test(p)){res.writeHead(404);res.end();return}
  const full=path.join(root,p.slice(1));if(!fs.existsSync(full)){res.writeHead(404);res.end();return}
  res.setHeader('Content-Type',mime[path.extname(full)]||'application/octet-stream');res.end(fs.readFileSync(full));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 let count=0;const errs=[];
 async function context(opt){const c=await browser.newContext(opt);await c.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());return c}
 try{
  for(const viewport of [{width:1440,height:900},{width:390,height:844}])for(const scheme of ['dark','light'])for(const [lang,url] of locales){
   const c=await context({viewport,colorScheme:scheme});const p=await c.newPage();p.on('pageerror',e=>errs.push(e.message));
   try{
    await p.goto(origin+url);assert.equal(await p.locator('html').getAttribute('lang'),lang);
    assert.equal(await p.locator('html').getAttribute('data-theme'),scheme);assert(await p.locator('h1').isVisible());
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow '+lang);
    await p.locator('#faq details summary').first().click();assert.notEqual(await p.locator('#faq details').first().getAttribute('open'),null);
    await p.locator('#langToggle').click();const dest=lang==='my'?'zh':'my';await p.locator('a[data-lang-choice="'+dest+'"]').click();await p.waitForURL(origin+'/features/'+dest+'/');
    assert.equal(await p.locator('html').getAttribute('lang'),dest==='zh'?'zh-CN':'my');assert.equal(await p.locator('html').getAttribute('data-theme'),scheme);
    count++;
   }finally{await c.close()}
  }
  for(const [lang,url] of locales){const c=await context({javaScriptEnabled:false});try{const p=await c.newPage();await p.goto(origin+url);assert.equal(await p.locator('html').getAttribute('lang'),lang);assert.equal(await p.locator('#faq summary').count(),5)}finally{await c.close()}}
  const c=await context({});try{const p=await c.newPage();p.on('pageerror',e=>errs.push(e.message));await p.goto(origin+'/');await p.locator('#langToggle').click();await p.locator('[data-lang-choice="zh"]').click();assert.equal(await p.locator('#features a').first().getAttribute('href'),'/features/zh/');assert.equal(await p.locator('#landing-market').count(),1);await p.locator('#features a').first().click();await p.waitForURL(origin+'/features/zh/')}finally{await c.close()}
  assert.deepEqual(errs,[]);console.log('SEO R1 browser cases passed: '+count+' locale/theme/viewport, 3 no-JS, 1 landing locale link; external network blocked');
 }finally{await browser.close();await new Promise(r=>server.close(r))}
}
staticChecks();
if(!process.argv.includes('--static-only'))browserChecks().catch(e=>{console.error(e);process.exitCode=1});
