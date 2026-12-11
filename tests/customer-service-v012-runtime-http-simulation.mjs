async function regressionHttpAdapter(source){
 // Minimal HTTP primitive simulation; actual Deno transport not tested here.
 class Response {constructor(body,opts){this.body=body;this.status=opts.status;this.headers=opts.headers}}
 class URL {constructor(url){const m=/^https:\/\/[^/]+([^?]*)(\?.*)?$/.exec(url);if(!m)throw Error("bad URL");this.pathname=m[1];this.search=m[2]||""}}
 class TextDecoder {decode(bytes){if(bytes.some(b=>b>127))throw Error("fixture supports ASCII only");return String.fromCharCode(...bytes)}}
 const H=new Function("Response","URL","TextDecoder",source.replace("export {createHttpAdapter,createRestrictedExecutor,validateConfig,regressionRuntime};","")+"\nreturn createHttpAdapter;")(Response,URL,TextDecoder);
 const pass=[],check=(n,v)=>{if(!v)throw Error(n);pass.push(n)},origin="https://preview.invalid",url="https://edge.invalid/functions/v1/mmh-cs-v012-trial/list";let now=1000,dispatch=[],cancelled=0,release=0;
 const config={enabled:true,origin,deadline:2000,now:()=>now,endpoint:async p=>{dispatch.push(p);return {status:200,body:{ok:true,data:{}}}}};
 const request=({path=url,method="POST",headers={},chunks=[new Uint8Array([123,125])],afterRead}={})=>{
  const h={origin,"content-type":"application/json",authorization:"Bearer "+"a".repeat(40),...headers};let i=0;
  return {method,url:path,headers:{get:k=>h[k.toLowerCase()]??null},body:{getReader:()=>({read:async()=>{if(afterRead)afterRead();return i<chunks.length?{done:false,value:chunks[i++]}:{done:true}},cancel:async()=>{cancelled++},releaseLock:()=>{release++}})}};
 };
 const h=H(config);
 check("disabled without configuration",(await H()(request())).status===503);
 check("wrong origin denied",(await h(request({headers:{origin:"https://other.invalid"}}))).status===403);
 check("unknown route",(await h(request({path:url.replace("/list","/private")}))).status===404);
 check("query string rejected",(await h(request({path:url+"?x=1"}))).status===404);
 check("preflight permitted",(await h(request({method:"OPTIONS",headers:{"access-control-request-method":"POST","access-control-request-headers":"authorization,apikey,content-type"}}))).status===204);
 check("preflight unknown header denied",(await h(request({method:"OPTIONS",headers:{"access-control-request-method":"POST","access-control-request-headers":"x-test"}}))).status===403);
 check("wrong method",(await h(request({method:"GET"}))).status===400);
 check("wrong media type",(await h(request({headers:{"content-type":"text/plain"}}))).status===400);
 check("no token",(await h(request({headers:{authorization:""}}))).status===401);
 check("declared oversized",(await h(request({headers:{"content-length":"12001"}}))).status===413);
 check("stream limit",(await h(request({chunks:[new Uint8Array(7000),new Uint8Array(6000)]}))).status===413&&cancelled===1);
 check("nothing dispatched before validation",dispatch.length===0);
 const ok=await h(request());
 check("exact route and CORS",ok.status===200&&ok.headers["Access-Control-Allow-Origin"]===origin&&dispatch[0].path==="/api/customer-service/list"&&dispatch[0].body==="{}");
 check("gateway stripped prefix",(await h(request({path:url.replace("/functions/v1","")}))).status===200&&dispatch.length===2);
 check("stream expiry gate",(await h(request({afterRead:()=>{now=2001}}))).status===503&&dispatch.length===2);
 check("expired cannot dispatch",(await h(request())).status===503&&dispatch.length===2);
 check("body reader released",release===4);
 return pass;
}
export {regressionHttpAdapter};
