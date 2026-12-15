// Run manually with Node 22+: node tests/guest-support-r35-run.mjs
// No network, credentials, real database or paid CI. Real native Request/FormData parser,
// Node crypto and Buffer, but still fake SQL, human-verification and employee authorization.
import {runBidirectionalFixture} from './guest-support-r35-bidirectional-fixture.mjs';
function makeRequest({url,origin,site,cookie,body={},multipart=false}){
 const headers={};
 if(origin)headers.origin=origin;
 if(site)headers['sec-fetch-site']=site;
 if(cookie)headers.cookie=cookie;
 let payload;
 if(multipart){
  payload=new FormData();
  for(const [k,v] of Object.entries(body)){
   if(k==='photos')for(const f of v)payload.append('photos',new Blob([f.bytes],{type:f.type}),'fixture.png');
   else payload.append(k,v);
  }
 }else{headers['Content-Type']='application/json';payload=JSON.stringify(body)}
 return new Request(url,{method:'POST',headers,body:payload});
}
const report=await runBidirectionalFixture({makeRequest,rateKey:Buffer.alloc(32,1)});
console.log(JSON.stringify({fixtureOnly:true,nativeHttp:true,actualDatabase:false,...report},null,2));
