// MMHVAULT Personal V2.0.112 — isolated Gold Auth-Staging preflight only.
// No server, deployment, account creation, provider call or actual login.
// Browser runner NOT implemented. Do not serve these generated pages yet.
// Future runner must enforce classifyRequest before any outbound request,
// use pinned local assets and server-verified exact test identity/AAL2,
// and supply mock finance reads without sending them to staging.
// CSP deliberately blocks real REST. Resolve mock interception locally,
// not by weakening CSP. No production account or public preview.
export const candidate='2330f8b25633e04fc95467a4f2e413763206f76f';
export const legacyLoginRef='aa2a820a5af29baebd31092ebfe4e63d580b5bde';
export const appBlob='dfdcb97576cda3bb2e1841871ffc14404e094f7b';
export const loginBlob='155abfce01e6ef84fd250397ec7ab6e00430341f';
export const origin='http://127.0.0.1:8769';
export const staging='https://ldivswlhtgmznzwhzsoi.supabase.co';
const production='https://vrypucmyrztxgiqhjspd.supabase.co';
const sdk='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/dist/umd/supabase.js';
const sdkLocal='/qa-assets/supabase-2.57.4.js';
const xlsx='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
const csp=["default-src 'none'","base-uri 'none'","form-action 'self'","script-src 'self' 'unsafe-inline'","style-src 'self' 'unsafe-inline'","connect-src 'self' "+['token','user','logout','factors','factors/'].map(p=>staging+'/auth/v1/'+p).join(' '),"img-src 'self' data: blob:","font-src 'self' data:","object-src 'none'","frame-src 'none'","worker-src 'none'","manifest-src 'none'"].join('; ');
const safety='<meta http-equiv="Content-Security-Policy" content="'+csp+'"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="mmhvault-gold-qa" content="synthetic-only">';
function replaceOnce(s,from,to){if(s.split(from).length!==2)throw Error('exact QA anchor changed');return s.replace(from,to);}
export function prepareAppPreview(source,key){
 if(!/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(key))throw Error('staging publishable key required');
 const keys=[...source.matchAll(/const SUPABASE_KEY="(sb_publishable_[A-Za-z0-9_-]+)";/g)];
 if(keys.length!==1||keys[0][1]===key)throw Error('must not use production key');
 if(/<meta[^>]*Content-Security-Policy|<base\b/i.test(source))throw Error('unexpected CSP or base');
 let html=replaceOnce(source,'const SUPABASE_URL="'+production+'";','const SUPABASE_URL="'+staging+'";');
 html=replaceOnce(html,keys[0][0],'const SUPABASE_KEY="'+key+'";');
 html=replaceOnce(html,'const MMH_GOLD_SHARED_ENABLED_V2112=false;','const MMH_GOLD_SHARED_ENABLED_V2112=true;');
 html=replaceOnce(html,sdk,sdkLocal);
 html=replaceOnce(html,xlsx,'/qa-assets/xlsx-0.18.5.js');
 html=html.replace(/<link\b[^>]*rel=["'](?:dns-prefetch|preconnect|manifest|apple-touch-icon)["'][^>]*>/gi,'');
 html=replaceOnce(html,'</head>',safety+'</head>');
 // Retain original production-vs-staging release guard (hostname comparison).
 if(html.includes(keys[0][1]))throw Error('production key remains');
 return html;
}
export function prepareLoginPreview(source,key,email){
 if(!/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(key)||! /^[A-Za-z0-9._+-]*v117qa[A-Za-z0-9._+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/i.test(email))throw Error('dedicated staging account required');
 let html=replaceOnce(source,'__AUTH_STAGING_PUBLISHABLE_KEY__',key);
 html=replaceOnce(html,sdk,sdkLocal);
 const old=html.match(/<meta http-equiv="Content-Security-Policy" content="[^"]+">/g);
 if(old?.length!==1)throw Error('legacy CSP anchor changed');
 html=replaceOnce(html,old[0],safety);
 html=replaceOnce(html,"if(!/^[^@\\s]*v117qa[^@\\s]*@[^@\\s]+\\.[^@\\s]+$/i.test(testEmail)){","if(testEmail.toLowerCase()!=="+JSON.stringify(email.toLowerCase())+"){");
 // This QA requires an existing verified MFA factor; do not bypass assurance.
 html=replaceOnce(html,"if(level.currentLevel!=='aal2'&&level.nextLevel!=='aal1')","if(level.currentLevel!=='aal2')");
 if(html.includes(production)||/\/functions\/v1\/|signUp\s*\(|resetPasswordForEmail\s*\(/i.test(html))throw Error('unexpected login endpoint');
 return html;
}
const uuid='[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const factor=new RegExp('^/auth/v1/factors/'+uuid+'/(challenge|verify)$','i');
export function classifyRequest(method,url,assets=new Set()){
 let u;try{u=new URL(url)}catch{return 'deny'}
 if(u.username||u.password||u.hash)return 'deny';
 if(u.origin===origin){
  if(method!=='GET'&&method!=='HEAD')return 'deny';
  if(u.pathname==='/v1/public-market-reference'&&!u.search)return 'synthetic-gold';
  if(assets.has(u.pathname))return 'pinned-local-asset';
  return 'deny';
 }
 if(u.origin!==staging)return 'deny';
 const p=u.pathname;
 // This classification is NOT permission to forward to the staging REST API.
 if(/^\/rest\/v1\/(?:transactions|investments|custom_investments|crypto_wallet_movements|personal_configuration|exchange_rates)$/.test(p)&&method==='GET')return 'synthetic-finance-read';
 if(p==='/auth/v1/token'&&['POST','OPTIONS'].includes(method)&&['password','refresh_token'].includes(u.searchParams.get('grant_type'))&&[...u.searchParams.keys()].length===1)return 'staging-auth';
 if(p==='/auth/v1/logout'&&['POST','OPTIONS'].includes(method)&&u.search==='?scope=local')return 'staging-auth';
 if((p==='/auth/v1/user'||p==='/auth/v1/factors')&&['GET','OPTIONS'].includes(method)&&!u.search)return 'staging-auth';
 if(factor.test(p)&&['POST','OPTIONS'].includes(method)&&!u.search)return 'staging-auth';
 return 'deny';
}
export function syntheticQuote(now){
 if(!Number.isSafeInteger(now)||now<=1000)throw Error('clock required');
 return {version:1,fetchedAt:now,fx:null,gold:{source:'Gold API',symbol:'XAU',unit:'USD/troy oz',at:now-1000,price:2000}};
}
