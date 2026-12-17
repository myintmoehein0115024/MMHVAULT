// Offline source freshness audit for the 24 historical knowledge drafts.
// Run in a local Git checkout: node tests/customer-service-v013-source-freshness.mjs <full commit SHA>
// Or run synthetic unit regressions: node tests/customer-service-v013-source-freshness.mjs --self-test
// No network, database, publication, auth or AI calls. Exact text is not semantic verification.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
function auditCatalog(catalog, historical, current, currentCommit) {
  const sha = s => typeof s === "string" && /^[a-f0-9]{40}$/.test(s);
  if (!sha(currentCommit) || !Array.isArray(catalog) || catalog.length !== 24) throw Error("invalid catalog or commit");
  const seen = new Set();
  const lines = file => {
    if (!file || !sha(file.sha) || typeof file.content !== "string" || !file.content.length || file.git_lfs_pointer) throw Error("missing full evidence");
    return file.content.replace(/\r\n/g,"\n").split("\n");
  };
  const results = catalog.map(a => {
    if (!a || !/^[a-z][a-z0-9-]{0,63}$/.test(a.id) || seen.has(a.id) || a.state !== "draft" || a.publication_allowed !== false || a.review_required !== true || Object.keys(a.content || {}).sort().join(",") !== "en,my,zh") throw Error("invalid draft");
    seen.add(a.id);
    const s=a.source;
    if (!s || !sha(s.commit) || !sha(s.git_blob) || typeof s.path !== "string" || !s.path || !Number.isInteger(s.line_start) || !Number.isInteger(s.line_end) || s.line_start<1 || s.line_end<s.line_start || !Array.isArray(s.anchors) || !s.anchors.length || s.anchors.some(x=>typeof x!=="string"||!x)) throw Error("invalid source");
    const old=historical[s.path], next=current[s.path], before=lines(old), after=lines(next);
    if (old.sha !== s.git_blob || old.ref !== s.commit || next.ref !== currentCommit || s.line_end>before.length) throw Error("source pin mismatch");
    const excerpt=before.slice(s.line_start-1,s.line_end), oldText=excerpt.join("\n");
    if (!oldText.trim() || s.anchors.some(x=>!oldText.includes(x))) throw Error("historical anchors mismatch: "+a.id);
    let occurrences=[];
    if (old.sha===next.sha) {
      if(old.content!==next.content) throw Error("inconsistent blob evidence");
      occurrences=[s.line_start];
    } else {
      for (let i=0;i+excerpt.length<=after.length;i++) {
        if (after[i]===excerpt[0] && excerpt.every((l,j)=>l===after[i+j])) occurrences.push(i+1);
      }
    }
    const now=after.join("\n");
    const missingAnchors=s.anchors.filter(x=>!now.includes(x));
    const status=old.sha===next.sha?"same-blob":occurrences.length===1?"exact-excerpt":occurrences.length>1?"ambiguous-excerpt":"changed-excerpt";
    return {id:a.id,category:a.category,source:{path:s.path,historicalCommit:s.commit,historicalBlob:s.git_blob,historicalRange:[s.line_start,s.line_end],currentCommit,currentBlob:next.sha,currentRange:occurrences.length===1?[occurrences[0],occurrences[0]+excerpt.length-1]:null},status,exactMatches:occurrences.length,missingAnchors,reviewRequired:true,publicationAllowed:false,semanticVerified:false};
  });
  const counts=Object.fromEntries(["same-blob","exact-excerpt","ambiguous-excerpt","changed-excerpt"].map(x=>[x,results.filter(r=>r.status===x).length]));
  return {schema:1,currentCommit,articleCount:results.length,languageCount:results.length*3,counts,reviewRequired:true,publicationAllowed:false,semanticVerified:false,articles:results};
}
export {auditCatalog};
function readGit(ref,path) {
  if (!/^[a-f0-9]{40}$/.test(ref) || !/^[a-zA-Z0-9_./-]+$/.test(path) || path.startsWith("/") || path.split("/").some(s=>!s||s===".."||s===".")) throw Error("unsafe Git object reference");
  const spec=ref+":"+path;
  const opts={encoding:"utf8",maxBuffer:20*1024*1024,stdio:["ignore","pipe","pipe"]};
  const sha=execFileSync("git",["rev-parse","--verify",spec],opts).trim();
  if(!/^[a-f0-9]{40}$/.test(sha)) throw Error("Git blob unavailable");
  const content=execFileSync("git",["cat-file","blob",sha],opts);
  return {sha,content,ref};
}
function readCatalog(admin) {
  const rows=admin.split(/\r?\n/).map(l=>l.trim()).filter(l=>l.startsWith("const catalog=[")&&l.endsWith("];"));
  if(rows.length!==1) throw Error("catalog marker missing or ambiguous");
  return JSON.parse(rows[0].slice("const catalog=".length,-1));
}
function runAt(commit) {
  if(!/^[a-f0-9]{40}$/.test(commit)) throw Error("use immutable full commit SHA");
  const catalog=readCatalog(readGit(commit,"admin.html").content), old=Object.create(null), current=Object.create(null);
  for(const a of catalog) {
    const s=a.source;
    if(!s) throw Error("missing source");
    if(old[s.path]&&old[s.path].ref!==s.commit) throw Error("multiple historical refs for path; update audit explicitly");
    if(!old[s.path]) old[s.path]=readGit(s.commit,s.path);
    if(!current[s.path]) current[s.path]=readGit(commit,s.path);
  }
  return auditCatalog(catalog,old,current,commit);
}
export {readCatalog,runAt};
function selfTest() {
  const oldRef="a".repeat(40),head="b".repeat(40),oldSha="c".repeat(40),newSha="d".repeat(40);
  const a={id:"draft-0",category:"Fixture",state:"draft",publication_allowed:false,review_required:true,content:{zh:{title:"模拟",answer:"模拟"},en:{title:"Test",answer:"Test"},my:{title:"စမ်းသပ်",answer:"စမ်းသပ်"}},source:{path:"guide.html",commit:oldRef,git_blob:oldSha,line_start:2,line_end:3,anchors:["first","second"]}};
  const rows=Array.from({length:24},(_,i)=>({...a,id:"draft-"+i}));
  const old={"guide.html":{ref:oldRef,sha:oldSha,content:"header\nfirst\nsecond\nfooter"}};
  const cur=(content,sha=newSha,ref=head)=>({"guide.html":{ref,sha,content}});
  const audit=(now,items=rows,before=old)=>auditCatalog(items,before,now,head);
  let n=0;const check=(name,f)=>{f();n++;console.log("PASS "+name)};
  const reject=(name,fn,re)=>check(name,()=>assert.throws(fn,re));
  check("same blob is pinned",()=>assert.equal(audit(cur(old["guide.html"].content,oldSha)).counts["same-blob"],24));
  check("exact excerpt re-located",()=>assert.deepEqual(audit(cur("extra\nheader\nfirst\nsecond\nfooter")).articles[0].source.currentRange,[3,4]));
  check("changed excerpt detected despite all anchors being present",()=>{const r=audit(cur("first\nextra\nsecond"));assert.equal(r.counts["changed-excerpt"],24);assert.deepEqual(r.articles[0].missingAnchors,[])});
  check("missing anchors distinguished",()=>assert.deepEqual(audit(cur("first")).articles[0].missingAnchors,["second"]));
  check("duplicate excerpt is ambiguous; no current range claimed",()=>{const r=audit(cur("first\nsecond\nfirst\nsecond")).articles[0];assert.equal(r.status,"ambiguous-excerpt");assert.equal(r.source.currentRange,null)});
  check("all outputs remain nonpublished, unverified and review required",()=>{const r=audit(cur("first\nsecond"));assert.equal(r.languageCount,72);assert.ok(r.articles.every(a=>a.reviewRequired&&!a.publicationAllowed&&!a.semanticVerified));assert.ok(!r.publicationAllowed&&!r.semanticVerified&&r.reviewRequired)});
  reject("wrong catalog count",()=>audit(cur("first\nsecond"),rows.slice(1)),/catalog/);
  reject("duplicate article",()=>audit(cur("first\nsecond"),[rows[0],...rows.slice(0,23)]),/draft/);
  reject("published item denied",()=>audit(cur("first\nsecond"),[{...rows[0],publication_allowed:true},...rows.slice(1)]),/draft/);
  reject("non-draft item denied",()=>audit(cur("first\nsecond"),[{...rows[0],state:"reviewed"},...rows.slice(1)]),/draft/);
  reject("missing language denied",()=>audit(cur("first\nsecond"),[{...rows[0],content:{zh:a.content.zh,en:a.content.en}},...rows.slice(1)]),/draft/);
  reject("absent source denied",()=>audit({}),/missing full evidence/);
  reject("current ref mismatch denied",()=>audit(cur("first\nsecond",newSha,oldRef)),/source pin/);
  reject("historical blob mismatch denied",()=>audit(cur("first\nsecond"),rows,{"guide.html":{...old["guide.html"],sha:newSha}}),/source pin/);
  reject("historical range mismatch denied",()=>audit(cur("first\nsecond"),[{...rows[0],source:{...a.source,line_end:100}},...rows.slice(1)]),/source pin/);
  reject("historical anchors mismatch denied",()=>audit(cur("first\nsecond"),[{...rows[0],source:{...a.source,anchors:["absent"]}},...rows.slice(1)]),/historical anchors/);
  reject("same hash but inconsistent bytes denied",()=>audit(cur("different",oldSha)),/inconsistent blob/);
  check("catalog extracted as JSON without execution",()=>assert.deepEqual(readCatalog("const catalog="+JSON.stringify(rows)+";\n"),rows));
  reject("ambiguous catalog marker rejected",()=>readCatalog("const catalog=[];\nconst catalog=[];"),/ambiguous/);
  check("CRLF lines preserve exact comparison",()=>assert.equal(audit(cur("header\r\nfirst\r\nsecond\r\nfooter")).counts["exact-excerpt"],24));
  console.log(n+" synthetic assertions passed");
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv[2]==="--self-test"&&process.argv.length===3) selfTest();
  else if(process.argv.length===3) console.log(JSON.stringify(runAt(process.argv[2]),null,2));
  else throw Error("Provide --self-test or exact full commit SHA");
}
