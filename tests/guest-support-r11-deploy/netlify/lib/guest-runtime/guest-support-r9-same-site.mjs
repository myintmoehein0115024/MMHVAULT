// R9: alternative same-site subdomain boundary for a static GitHub Pages main site.
// Candidate only. No deployment, DNS, credential or production configuration.
const ROUTES=new Set(['start','resume','history','send','photo','revoke']);
const HEADERS={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'};
const reply=(status,error,headers={})=>({status,headers:{...HEADERS,'Content-Type':'application/json; charset=utf-8',...headers},body:{ok:false,error}});
const normalizeOrigin=s=>typeof s==='string'&&/^https:\/\/[a-z0-9.-]+$/i.test(s)?s.toLowerCase():null;
export function createSameSiteBoundary({siteDomain,pageOrigin,apiOrigin,handle,enabled=false}){
 if(typeof siteDomain!=='string'||!/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(siteDomain)||typeof handle!=='function')throw Error('invalid_config');
 const page=normalizeOrigin(pageOrigin),api=normalizeOrigin(apiOrigin);
 if(!page||!api||page!==pageOrigin||api!==apiOrigin||page===api||page!=='https://'+siteDomain||!api.endsWith('.'+siteDomain))throw Error('invalid_same_site_config');
 const cors={'Access-Control-Allow-Origin':page,'Access-Control-Allow-Credentials':'true','Cross-Origin-Resource-Policy':'same-site'};
 return async req=>{
  if(!enabled)return reply(503,'guest_support_unavailable');
  if(req?.targetOrigin!==api||!ROUTES.has(req.route))return reply(404,'not_found');
  if(req.origin!==page||req.fetchSite!=='same-site')return reply(403,'origin_denied');
  if(req.method==='OPTIONS'){
   const headers=String(req.requestHeaders||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
   if(req.requestMethod!=='POST'||headers.some(x=>!['content-type','accept'].includes(x)))return reply(403,'preflight_denied',cors);
   return {status:204,headers:{...HEADERS,...cors,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type, Accept'},body:null};
  }
  if(req.method!=='POST')return reply(405,'method_not_allowed',{...cors,Allow:'POST, OPTIONS'});
  if(req.bodyTooLarge)return reply(413,'request_too_large',cors);
  try{
   // Only after the stricter, exact same-site boundary passes, adapt to R3's internal same-origin contract.
   const response=await handle({...req,origin:page,fetchSite:'same-origin'});
   if(!response||typeof response.status!=='number'||!response.headers)return reply(502,'guest_support_unavailable',cors);
   const h={};
   for(const [key,value] of Object.entries(response.headers)){
    const lower=key.toLowerCase();
    if(['content-type','content-disposition','content-security-policy','allow','set-cookie'].includes(lower))h[key]=value;
   }
   if(h['Set-Cookie']||h['set-cookie']){
    const c=h['Set-Cookie']||h['set-cookie'];
    // Accept only the host-only credential emitted by R3; no Domain attribute or alternate cookies.
    if(typeof c!=='string'||!/^__Host-mmh_guest_support=(?:[a-f0-9]{64})?; Path=\/; Max-Age=(?:0|15552000); Secure; HttpOnly; SameSite=Strict$/.test(c))return reply(502,'guest_support_unavailable',cors);
   }
   return {...response,headers:{...h,...HEADERS,...cors}};
  }catch{return reply(502,'guest_support_unavailable',cors)}
 };
}
export function createSameSiteFetch({siteDomain,pageOrigin,apiOrigin,fetcher=globalThis.fetch}){
 if(typeof fetcher!=='function'||pageOrigin!=='https://'+siteDomain||normalizeOrigin(apiOrigin)!==apiOrigin||!apiOrigin.endsWith('.'+siteDomain)||apiOrigin===pageOrigin)throw Error('invalid_same_site_config');
 return (path,options)=>{
  if(typeof path!=='string'||!/^\/api\/guest-support\/(start|resume|history|send|photo|revoke)$/.test(path))throw Error('invalid_route');
  if(options?.method!=='POST')throw Error('invalid_method');
  const headers={};for(const [k,v] of Object.entries(options.headers||{}))if(['content-type','accept'].includes(k.toLowerCase()))headers[k]=v;
  return fetcher(apiOrigin+path,{method:'POST',headers,body:options.body,credentials:'include',mode:'cors',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
 };
}
export async function runSameSiteTests(){
 const page='https://example.test',api='https://support.example.test',base={siteDomain:'example.test',pageOrigin:page,apiOrigin:api};
 let count=0,calls=0,badCookie=false;const ck=(a,b)=>{if(a!==b)throw Error('expected '+b+' got '+a);count++};
 const handle=async req=>{calls++;ck(req.origin,page);ck(req.fetchSite,'same-origin');return {status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/json','Set-Cookie':badCookie?'bad=1; Domain=example.test':'__Host-mmh_guest_support='+'a'.repeat(64)+'; Path=/; Max-Age=15552000; Secure; HttpOnly; SameSite=Strict'},body:{ok:true}}};
 const h=createSameSiteBoundary({...base,handle,enabled:true});const req={targetOrigin:api,origin:page,fetchSite:'same-site',route:'resume',method:'POST'};
 ck((await createSameSiteBoundary({...base,handle})(req)).status,503);
 ck((await h({...req,targetOrigin:page})).status,404);
 ck((await h({...req,route:'staff'})).status,404);
 ck((await h({...req,origin:'https://evil.example.test'})).status,403);
 ck((await h({...req,fetchSite:'cross-site'})).status,403);
 ck((await h({...req,origin:'null'})).status,403);
 ck((await h({...req,method:'GET'})).status,405);
 ck((await h({...req,bodyTooLarge:true})).status,413);
 const pre=await h({...req,method:'OPTIONS',requestMethod:'POST',requestHeaders:'content-type, accept'});ck(pre.status,204);ck(pre.headers['Access-Control-Allow-Origin'],page);ck(calls,0);
 ck((await h({...req,method:'OPTIONS',requestMethod:'POST',requestHeaders:'authorization'})).status,403);
 const res=await h(req);ck(res.status,200);ck(res.headers['Access-Control-Allow-Origin'],page);ck(res.headers['Access-Control-Allow-Credentials'],'true');ck(res.headers['Cross-Origin-Resource-Policy'],'same-site');ck(res.headers['Cache-Control'],'no-store, private');ck(res.headers['Set-Cookie'].includes('Domain='),false);ck(calls,1);
 badCookie=true;ck((await h(req)).status,502);
 let sent;const fetcher=createSameSiteFetch({...base,fetcher:async(url,opts)=>{sent={url,opts};return {ok:true}}});
 await fetcher('/api/guest-support/resume',{method:'POST',headers:{Accept:'application/json',Authorization:'ignored'},body:'{}'});
 ck(sent.url,api+'/api/guest-support/resume');ck(sent.opts.credentials,'include');ck(sent.opts.mode,'cors');ck(sent.opts.headers.Authorization,undefined);ck(sent.opts.redirect,'error');
 try{await fetcher('//bad.invalid/',{method:'POST'});throw Error('unexpected')}catch(e){ck(e.message,'invalid_route')}
 try{createSameSiteFetch({...base,apiOrigin:'https://example.test.evil.invalid',fetcher:()=>{}});throw Error('unexpected')}catch(e){ck(e.message,'invalid_same_site_config')}
 return count;
}
