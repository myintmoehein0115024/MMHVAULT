// Offline QA model; no production auth, persistence, signed provenance or network.
function catalogTools(){
 const PIN="f3538e45a60599ea8b5b8bc4b63bb27b834446f67740a3593d36a94484e7cff7",COMMIT="50febe9d891888988039a30d3260ee438db84b0f";
 const fail=x=>{throw Error(x)};
 function decode64(s){let a=[],acc=0,bits=0;const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";for(const c of s.replace(/\s/g,"").replace(/=+$/,"")){let n=alphabet.indexOf(c);if(n<0)fail("base64");acc=(acc<<6)|n;bits+=6;if(bits>=8){bits-=8;a.push((acc>>bits)&255)}}return a}
 function sha256(bytes){let h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],k=[],p=2;while(k.length<64){let prime=true;for(let i=2;i*i<=p;i++)if(p%i===0){prime=false;break}if(prime)k.push(((Math.cbrt(p)%1)*4294967296)>>>0);p++}let a=Array.from(bytes),len=a.length*8;a.push(128);while(a.length%64!==56)a.push(0);for(let i=7;i>=0;i--)a.push(Math.floor(len/256**i)&255);const rr=(x,n)=>(x>>>n)|(x<<(32-n));for(let o=0;o<a.length;o+=64){let w=[];for(let i=0;i<16;i++){let j=o+i*4;w[i]=(a[j]<<24)|(a[j+1]<<16)|(a[j+2]<<8)|a[j+3]}for(let i=16;i<64;i++){let x=w[i-15],y=w[i-2];w[i]=(w[i-16]+(rr(x,7)^rr(x,18)^(x>>>3))+w[i-7]+(rr(y,17)^rr(y,19)^(y>>>10)))|0}let [A,B,C,D,E,F,G,H]=h;for(let i=0;i<64;i++){let t1=(H+(rr(E,6)^rr(E,11)^rr(E,25))+((E&F)^(~E&G))+k[i]+w[i])|0,t2=((rr(A,2)^rr(A,13)^rr(A,22))+((A&B)^(A&C)^(B&C)))|0;H=G;G=F;F=E;E=(D+t1)|0;D=C;C=B;B=A;A=(t1+t2)|0}h=h.map((v,i)=>(v+[A,B,C,D,E,F,G,H][i])|0)}return h.map(v=>(v>>>0).toString(16).padStart(8,"0")).join("")}
 function strictJSON(s){
  let i=0;
  const ws=()=>{while(i<s.length&&/[ \t\r\n]/.test(s[i]))i++};
  const str=()=>{const start=i++;while(i<s.length){const c=s[i++];if(c==="\\"){i++;continue}if(c==='"')return JSON.parse(s.slice(start,i))}fail("json-string")};
  function value(depth){if(depth>30)fail("json-depth");ws();const c=s[i];if(c==='"'){str();return}if(c==="{"){i++;ws();const keys=new Set();if(s[i]==="}"){i++;return}while(true){ws();if(s[i]!=='"')fail("json-key");const key=str();if(keys.has(key))fail("duplicate-key");keys.add(key);ws();if(s[i++]!==":")fail("json-colon");value(depth+1);ws();const sep=s[i++];if(sep==="}")return;if(sep!==",")fail("json-separator")}}if(c==="["){i++;ws();if(s[i]==="]"){i++;return}while(true){value(depth+1);ws();const sep=s[i++];if(sep==="]")return;if(sep!==",")fail("json-separator")}}const t=s.slice(i).match(/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/);if(!t)fail("json-value");i+=t[0].length}
  value(0);ws();if(i!==s.length)fail("json-tail");return JSON.parse(s)
 }
 const exact=(o,k)=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join("|")===k.split(" ").sort().join("|");
 const str=(x,n)=>typeof x==="string"&&x.trim().length>0&&x.length<=n;
 const hex=x=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x);
 const langs=["en","zh","my"],paths=new Set(["app.html","business.html","business-legacy.html","business-v2/index.html","register/index.html","login.html","security.html","privacy.html"]);
 function validate(d){
  if(!exact(d,"schema_version mode source_commit prior_catalog_blob verification articles")||d.schema_version!==1||d.mode!=="draft-only"||d.source_commit!==COMMIT||!hex(d.prior_catalog_blob)||!str(d.verification,2000)||!Array.isArray(d.articles)||d.articles.length!==24)fail("catalog-schema");
  const ids=new Set(),sources=new Set();let anchors=0;
  for(const a of d.articles){
   if(!exact(a,"id category state publication_allowed review_required validation source content")||typeof a.id!=="string"||!/^[a-z][a-z0-9-]{0,79}$/.test(a.id)||!str(a.category,120)||a.state!=="draft"||a.publication_allowed!==false||a.review_required!==true||a.validation!=="source-markup-only")fail("draft-policy");
   if(ids.has(a.id))fail("duplicate-id");ids.add(a.id);
   const s=a.source;
   if(!exact(s,"commit path git_blob line_start line_end anchors")||s.commit!==COMMIT||!paths.has(s.path)||!hex(s.git_blob)||!Number.isSafeInteger(s.line_start)||!Number.isSafeInteger(s.line_end)||s.line_start<1||s.line_end<s.line_start||s.line_end-s.line_start>1000||!Array.isArray(s.anchors)||s.anchors.length<1||s.anchors.length>20||s.anchors.some(x=>!str(x,500))||new Set(s.anchors).size!==s.anchors.length)fail("source-schema");
   const key=JSON.stringify([s.commit,s.path,s.git_blob,s.line_start,s.line_end,[...s.anchors].sort()]);if(sources.has(key))fail("duplicate-source");sources.add(key);anchors+=s.anchors.length;
   if(!exact(a.content,"en zh my")||langs.some(l=>!exact(a.content[l],"title answer")||!str(a.content[l].title,300)||!str(a.content[l].answer,5000)))fail("language")
  }
  if(anchors!==98)fail("anchor-count");return d;
 }
 function preflight(bytes){if(!bytes||!Number.isInteger(bytes.length)||bytes.length<1||bytes.length>200000)fail("size");const raw=Array.from(bytes);if(raw.some(b=>!Number.isInteger(b)||b<0||b>255))fail("bytes");if(sha256(raw)!==PIN)fail("digest");const text=decodeURIComponent(raw.map(b=>"%"+b.toString(16).padStart(2,"0")).join(""));return validate(strictJSON(text))}
 const clone=x=>JSON.parse(JSON.stringify(x));
 function createModel(){
  let role="out",epoch=0,current=true,pending=null,imported=null,revision=0;
  const clear=()=>{epoch++;pending=null};
  function switchRole(r){if(!["out","admin","staff","member"].includes(r))fail("role");role=r;clear()}
  function precheck(bytes,token){if(role!=="admin"||token!==epoch)fail("denied");pending=null;if(!current)fail("source-stale");const d=preflight(bytes);pending={epoch,d};return {articles:d.articles.length,languages:72,anchors:98,sha:PIN}}
  function save(confirm,token){if(role!=="admin"||token!==epoch)fail("denied");if(!current)fail("source-stale");if(!pending||pending.epoch!==epoch||confirm!==true)fail("confirmation");if(imported){pending=null;return "duplicate"}imported=pending.d;pending=null;revision++;return "saved-drafts"}
  function invalidate(token){if(role!=="admin"||token!==epoch)fail("denied");current=false;clear()}
  function view(){return {role,epoch,current,revision,pending:role==="admin"&&!!pending,articles:role==="admin"||role==="staff"&&current?clone(imported?.articles||[]):[]}}
  function preview(id,lang,token){if(token!==epoch||!langs.includes(lang))fail("denied");if(role==="member")return {kind:"fallback",answer:{en:"No approved knowledge is available. Please contact human support. No ticket was created.",zh:"当前没有已审核发布的知识，请选择人工客服。未创建工单。",my:"အတည်ပြုထုတ်ပြန်ထားသော အချက်အလက် မရှိသေးပါ။ လူကိုယ်တိုင် ကူညီပေးမည့် ဝန်ဆောင်မှုကို ဆက်သွယ်ပါ။"}[lang]};if(!["admin","staff"].includes(role)||!current)fail("denied");const a=imported?.articles.find(x=>x.id===id);if(!a)fail("not-found");return {kind:"unreviewed-draft-preview",answer:a.content[lang].answer,source:a.source.path,commit:a.source.commit}}
  return {switchRole,clear,precheck,save,invalidate,view,preview}
 }
 return {PIN,COMMIT,decode64,sha256,strictJSON,validate,preflight,createModel};
}
export { catalogTools };
