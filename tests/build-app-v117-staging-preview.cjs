/* Candidate for the existing protected Pages project only. Do not run or deploy without separate approval. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),out=path.join(root,'dist','app-v117-staging');
const origin='https://maintenance-m004-save-integr.mmhvault-app-v117-staging.pages.dev';
const stage='https://ldivswlhtgmznzwhzsoi.supabase.co';
const prod='https://vrypucmyrztxgiqhjspd.supabase.co';
const branch='maintenance/m004-save-integration-next';
const pins=JSON.parse(fs.readFileSync(path.join(__dirname,'m004-full-staging-assets.json'),'utf8'));
// Reuse the existing protected Pages build command's variable; do not add credentials or fall back.
const key=process.env.MMH_V117_STAGING_PUBLISHABLE_KEY||'';
function ensure(ok,msg){if(!ok)throw Error(msg)}
function replaceOne(s,a,b){ensure(s.split(a).length===2,'Source marker changed');return s.replace(a,b)}
function main(){
 ensure(process.env.CF_PAGES==='1'&&process.env.CF_PAGES_BRANCH===branch,'Wrong build environment');
 const u=new URL(process.env.CF_PAGES_URL||'');ensure(u.protocol==='https:'&&u.hostname.endsWith('.mmhvault-app-v117-staging.pages.dev')&&u.pathname==='/'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash,'Wrong preview host');
 // Require a separately verified staging publishable key, never a secret/service-role key.
 // No value in source, logs or committed artifacts. A publishable key is intentionally public in the served client.
 ensure(/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key),'Staging public key not provided');
 ensure(!fs.existsSync(out),'Output already exists');
 const files=new Map();
 for(const [name,pin] of Object.entries(pins)){
  ensure((name==='app.html'||name==='login.html')||/^(?:js|css|images|exchange-v2|assets\/personal-fonts-v265)\/[\w./-]+$/.test(name),'Unexpected asset path');
  ensure(!name.split('/').includes('..'),'Unexpected parent path');
  const f=path.join(root,name);ensure(fs.lstatSync(f).isFile(),'Not a regular file');
  const b=fs.readFileSync(f);const hash=crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
  ensure(hash===pin,'Asset pin mismatch: '+name);files.set(name,b);
 }
 let html=files.get('app.html').toString('utf8');
 html=replaceOne(html,'const SUPABASE_URL="'+prod+'";','const SUPABASE_URL="'+stage+'";');
 const old=html.match(/const SUPABASE_KEY="sb_publishable_[A-Za-z0-9_-]+";/g);ensure(old?.length===1&&!old[0].includes(key),'Public key source mismatch');
 html=replaceOne(html,old[0],'const SUPABASE_KEY='+JSON.stringify(key)+';');
 html=replaceOne(html,'const db=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);','if(location.origin!=='+JSON.stringify(origin)+'||SUPABASE_URL!=='+JSON.stringify(stage)+')throw Error("Staging origin required");\nconst db=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);');
 html=html.replaceAll('href="'+prod+'"','href="'+stage+'"');
 html=replaceOne(html,'<head>','<head>\n<script>if(location.origin!=='+JSON.stringify(origin)+'){location.replace("about:blank");throw Error("Staging preview origin required")}</script>');
 // Do not install PWA or push workers in this acceptance build.
 html=html.replace(/<link[^>]*rel=["']manifest["'][^>]*>/gi,'');
 ensure(html.includes('const SUPABASE_URL="'+stage+'";')&&!html.includes(old[0]),'Unsafe client configuration');
 const guard=files.get('js/mmhvault-v11-manage-hierarchy-live.mjs').toString('utf8');ensure(guard.includes("const M004_NATIVE_BUILD_TARGET='staging';"),'Wrong M004 target');
 files.set('app.html',Buffer.from(html));
 // Existing native email/MFA sign-in page, restricted to this staging origin.
 let login=files.get('login.html').toString('utf8');
 login=replaceOne(login,"const SUPABASE_URL='"+prod+"';","const SUPABASE_URL='"+stage+"';");
 const loginKey=login.match(/const SUPABASE_KEY='sb_publishable_[A-Za-z0-9_-]+';/g);
 ensure(loginKey?.length===1&&!loginKey[0].includes(key),'Login key source mismatch');
 login=replaceOne(login,loginKey[0],'const SUPABASE_KEY='+JSON.stringify(key)+';');
 login=replaceOne(login,'const db=window.supabase?supabase.createClient(SUPABASE_URL,SUPABASE_KEY):null;','if(location.origin!=='+JSON.stringify(origin)+'||SUPABASE_URL!=='+JSON.stringify(stage)+')throw Error("Staging login origin required");\nconst db=window.supabase?supabase.createClient(SUPABASE_URL,SUPABASE_KEY):null;');
 login=replaceOne(login,'<head>','<head>\n<script>if(location.origin!=='+JSON.stringify(origin)+'){location.replace("about:blank");throw Error("Staging login origin required")}</script>');
 login=login.replace(/<link[^>]*rel=["']manifest["'][^>]*>/gi,'');
 // The separate username pilot invokes a production endpoint. Never load it in the staging acceptance build.
 login=replaceOne(login,'<script src="./js/mmhvault-n10-a7-69-username.js?v=login-v2-visual-20261125"></script>','');
 login=replaceOne(login,"function nextTargetV160(){const next=new URLSearchParams(location.search).get('next');return next==='business.html'||next==='username-setup.html'?next:'app.html'}","function nextTargetV160(){return 'app.html'}");
 ensure(!login.includes(prod)&&!login.includes('mmhvault-n10-a7-69-username.js'),'Production login path remains');
 files.set('login.html',Buffer.from(login));
 // Index contains no login or external redirect. The operator navigates to the staged app.
 files.set('index.html',Buffer.from('<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>M004 isolated acceptance</title><h1>MMHVAULT M004 — Auth-Staging only</h1><p>Authorized synthetic test members only. Do not use a production account.</p><a href="./login.html">Open isolated APP</a>'));
 files.set('_headers',Buffer.from('/*\n  Cache-Control: no-store\n  X-Robots-Tag: noindex, nofollow, noarchive\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: connect-src \'self\' '+stage+' wss://ldivswlhtgmznzwhzsoi.supabase.co; worker-src \'none\'; object-src \'none\'; frame-ancestors \'none\'; form-action \'self\'; base-uri \'self\'\n'));
 ensure(!fs.existsSync(out),'Output already exists');
 fs.mkdirSync(out,{recursive:true});
 for(const [name,b] of files){const dest=path.join(out,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,b,{flag:'wx'})}
 console.log('M004 staging candidate built: '+files.size+' verified/derived files. No production API connection allowed by connect-src.');
}
try{main()}catch(e){console.error('M004 isolated build stopped:',e.message);process.exitCode=1}
