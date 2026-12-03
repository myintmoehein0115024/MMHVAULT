import assert from 'node:assert/strict';
import {createGitDataRestCaller} from './public-market-v2112-git-rest.mjs';
import {DATA_REPOSITORY,DATA_BRANCH,STATE_PATH} from './public-market-v2112-git-store.mjs';
const root='https://api.github.com/repos/'+DATA_REPOSITORY,ref='/git/ref/heads/'+DATA_BRANCH,update='/git/refs/heads/'+DATA_BRANCH,sha='a'.repeat(40);
const token='fixture_only_not_a_real_token';let hits=[],mode='ok';
const fetcher=async(url,opts)=>{hits.push({url,opts});assert.ok(url.startsWith(root+'/git/'));assert.equal(opts.headers.Authorization,'Bearer '+token);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');
 if(mode==='throw')throw Error(token);
 if(mode==='http')return new Response(JSON.stringify({message:token}),{status:422,headers:{'content-type':'application/json'}});
 if(mode==='mime')return new Response('{}',{headers:{'content-type':'text/html'}});
 if(mode==='large')return new Response(' '.repeat(65537),{headers:{'content-type':'application/json'}});
 return new Response('{"ok":true}',{headers:{'content-type':'application/json; charset=utf-8'}});
};
assert.throws(()=>createGitDataRestCaller({repository:'other',token,fetcher}));
assert.throws(()=>createGitDataRestCaller({repository:DATA_REPOSITORY,token:'x\nInjected',fetcher}));
// GitHub installation tokens are opaque. Accept new JWT-style separators/length
// without decoding them; reject all whitespace, controls and header delimiters.
const newer='ghs_12345_'+('A'.repeat(140))+'.'+('B'.repeat(420))+'.'+('C'.repeat(120));
let newerHits=0;
const newerCall=createGitDataRestCaller({repository:DATA_REPOSITORY,token:newer,fetcher:async(url,opts)=>{
 newerHits++;assert.equal(url,root+ref);assert.equal(opts.headers.Authorization,'Bearer '+newer);return new Response('{"ok":true}',{headers:{'content-type':'application/json'}});
}});
assert.deepEqual(await newerCall('GET',ref),{ok:true});assert.equal(newerHits,1);
for(const bad of [newer+'\n',newer+'\r',newer+' ',newer+'\t',newer+';',newer+'é','A'.repeat(8193),'short'])assert.throws(()=>createGitDataRestCaller({repository:DATA_REPOSITORY,token:bad,fetcher}));
const call=createGitDataRestCaller({repository:DATA_REPOSITORY,token,fetcher});
const tree={tree:[{path:STATE_PATH,mode:'100644',type:'blob',sha}]},commit={message:'market data: reserve daily ECB request [00000000-0000-4000-8000-000000000001]',tree:sha,parents:[sha]};
for(const [method,path,body] of [['GET',ref],['GET','/git/commits/'+sha],['GET','/git/trees/'+sha],['GET','/git/blobs/'+sha],['POST','/git/blobs',{content:'null\n',encoding:'utf-8'}],['POST','/git/trees',tree],['POST','/git/commits',commit],['PATCH',update,{sha,force:false}]]){assert.deepEqual(await call(method,path,body),{ok:true})}
assert.equal(hits.length,8);assert.equal(hits[7].opts.body,JSON.stringify({sha,force:false}));
const deny=[['PATCH','/git/refs/heads/main',{sha,force:false}],['PATCH',update,{sha,force:true}],['PATCH',update,{sha,force:false,extra:true}],['GET','/git/ref/heads/main'],['GET',ref+'?x=1'],['GET','https://example.com/'],['GET',ref,{token}],['POST','/git/trees',{tree:[{...tree.tree[0],path:'app.html'}]}],['POST','/git/trees',{...tree,base_tree:sha}],['POST','/git/commits',{...commit,parents:[sha,sha]}],['POST','/git/commits',{...commit,message:'publish app'}],['POST','/git/blobs',{content:'x'.repeat(16385),encoding:'utf-8'}],['DELETE',update],['GET','/git/blobs/../main']];
for(const args of deny)await assert.rejects(()=>call(...args),/scope rejected/);
assert.equal(hits.length,8);
for(mode of ['throw','http','mime','large'])await assert.rejects(()=>call('GET',ref),e=>e.message==='Git data transport failed'&&!e.message.includes(token));
assert.equal(hits.length,12);
console.log('PASS: fixed-repository Git REST transport, only eight scoped operations, forbidden main/force/redirect, credential redaction, bounded response (mock network)');
