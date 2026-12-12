/* Candidate-scoped V2 Personal release gate; no deployment or credentials.
 * Legacy Landing remains the default. Only the approved V2.0.71 Personal
 * branch, exact reviewed base and strictly bounded diff can use V2 checks.
 * Any unexpected path or runtime change fails closed; do not broaden by default.
 */
'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const base='c73c94455dd36d8ad769bfe508a03dd92afe4140';
const personalBranch='personal/v2.0.71-settings-device-guide';
const runtime={
 'app.html':'666a1e4a07fa024be16e0c0b728d4d0f9e2b23d0',
 'images/mmhvault-install-desktop-v271.webp':'f86ffdaaab968d26ca37ad7720c69abfa4f3f6c6',
 'images/mmhvault-install-android-chrome-v271.webp':'569c7068953bd45cf46a8d80d8f9069c966e7aca',
 'images/mmhvault-install-ipad-v271.webp':'5b44c7bd1361b04bc19fd765d1ac27cc47752974',
 'images/mmhvault-install-ios-v271.webp':'14df6b3199ff962a1b4f15bce7fd88703cd9f952',
 'images/mmhvault-personal-v2-icon-180.png':'c4634e36bcea842cd723fa98e8a97bd0877edef1',
 'images/mmhvault-personal-v2-icon-192.png':'a098b3738f7d60cef098940422778e92438c627d',
 'images/mmhvault-personal-v2-icon-512.png':'712d9a9c93840d3787726721e49a779ab6cee44f'
};
const replacements={
 'index.html':[['/images/mmhvault-personal-v2-icon-180.png','/apple-touch-icon.png?v=pwa24-20261029'],['./mmh-manifest-v2.webmanifest?v=personal-v271','./mmh-manifest-v2.webmanifest']],
 'login.html':[['/images/mmhvault-personal-v2-icon-180.png','/apple-touch-icon.png?v=pwa24-20261029'],['./mmh-manifest-v2.webmanifest?v=personal-v271','./mmh-manifest-v2.webmanifest']],
 'mmh-manifest-v2.webmanifest':[['./images/mmhvault-personal-v2-icon-192.png','./images/icon-192.png?v=pwa26-20261029'],['./images/mmhvault-personal-v2-icon-512.png','./images/icon-512.png?v=pwa26-20261029']]
};
const allowed=new Set([...Object.keys(runtime),...Object.keys(replacements),
 'docs/PERSONAL_DEVELOPMENT_HANDOFF.md',
 'tests/personal-settings-currency-v265.mjs',
 'tests/personal-settings-details-browser-v267.mjs',
 'tests/personal-settings-font-browser-v265.mjs',
 'tests/personal-settings-home-browser-v266.mjs',
 'tests/personal-settings-install-browser-v265.mjs',
 'landing-assets/personal-v271-release-scope.cjs',
 'landing-assets/personal-v271-public-browser.cjs',
 '.github/workflows/landing-release-check.yml'
]);
const git=(...args)=>execFileSync('git',args,{maxBuffer:64*1024*1024});
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
function classify(event,head,baseSha,paths){
 if(event!=='pull_request'||head!==personalBranch)return 'legacy';
 assert.equal(baseSha,base,'Personal V2.0.71 base advanced: re-review required');
 assert(paths.length>0&&paths.every(p=>allowed.has(p)),'Personal V2.0.71 out-of-scope path: '+paths.filter(p=>!allowed.has(p)).join(', '));
 assert([...Object.keys(runtime),...Object.keys(replacements)].every(p=>paths.includes(p)),'Incomplete reviewed Personal candidate');
 return 'personal-v271';
}
function selfTest(){
 const paths=[...Object.keys(runtime),...Object.keys(replacements)];
 assert.equal(classify('pull_request',personalBranch,base,paths),'personal-v271');
 assert.equal(classify('pull_request','release/landing-seo-pwa-test',base,paths),'legacy');
 assert.equal(classify('push',personalBranch,base,paths),'legacy');
 for(const path of ['business.html','business/index.html','robots.txt','sitemap.xml','landing-assets/landing-release-check.cjs','production.sql','.github/workflows/deploy.yml'])assert.throws(()=>classify('pull_request',personalBranch,base,[...paths,path]));
 assert.throws(()=>classify('pull_request',personalBranch,'0'.repeat(40),paths));
 assert.throws(()=>classify('pull_request',personalBranch,base,paths.slice(1)));
}

// Owner-approved V2.0.110 Landing gate: exact reviewed branch, base and paths.
const landing110Base='f5be35432a282fc27f8ff916d92b43b10e58660f';
const landing110Branch='personal/v2.0.110-landing-contact';
const landing110Paths=["index.html","landing-assets/personal-v271-release-scope.cjs",".github/workflows/landing-release-check.yml","landing-assets/personal-v2110-contact-browser.cjs","docs/PERSONAL_DEVELOPMENT_HANDOFF.md"];
const landing110Blobs={'index.html':'9be49b0c8e6afb84366bbb89315fce20597779cc','landing-assets/personal-v2110-contact-browser.cjs':'35f9319fa19efe69c9c91fcd5a43b0ba36e3b3d7'};
function verifyLanding110Scope(event,head,baseSha,paths){
 assert.equal(event,'pull_request');
 assert.equal(head,landing110Branch);
 assert.equal(baseSha,landing110Base,'V2.0.110 base advanced: re-review required');
 assert.deepEqual([...paths].sort(),[...landing110Paths].sort(),'V2.0.110 exact reviewed path scope required');
 return 'personal-v2110';
}
function testLanding110Scope(){
 assert.equal(verifyLanding110Scope('pull_request',landing110Branch,landing110Base,landing110Paths),'personal-v2110');
 for(const path of ['app.html','admin.html','business/index.html','login.html','register/index.html','robots.txt','sitemap.xml','mmh-manifest-v2.webmanifest','production.sql','.github/workflows/deploy.yml'])assert.throws(()=>verifyLanding110Scope('pull_request',landing110Branch,landing110Base,[...landing110Paths,path]));
 assert.throws(()=>verifyLanding110Scope('push',landing110Branch,landing110Base,landing110Paths));
 assert.throws(()=>verifyLanding110Scope('pull_request','other-branch',landing110Base,landing110Paths));
 assert.throws(()=>verifyLanding110Scope('pull_request',landing110Branch,'0'.repeat(40),landing110Paths));
 assert.throws(()=>verifyLanding110Scope('pull_request',landing110Branch,landing110Base,landing110Paths.slice(1)));
}
function verifyLanding110(event,head,baseSha){
 assert.equal(baseSha,landing110Base,'V2.0.110 base advanced: re-review required');
 git('merge-base','--is-ancestor',landing110Base,'HEAD');
 const paths=git('diff','--no-renames','--name-only','-z',landing110Base,'HEAD').toString('utf8').split('\0').filter(Boolean);
 const mode=verifyLanding110Scope(event,head,baseSha,paths);
 for(const [path,expected] of Object.entries(landing110Blobs))assert.equal(blob(fs.readFileSync(path)),expected,'Reviewed V2.0.110 file changed: '+path);
 return mode;
}
testLanding110Scope();

// Candidate-scoped V2.0.111 Landing gate: exact reviewed branch, base and paths.
const landing111Base='786de8b8d7e4586e0688598016ff53df1e0526b3';
const landing111Branch='personal/v2.0.111-landing-market-board';
const landing111Paths=["index.html","docs/PERSONAL_DEVELOPMENT_HANDOFF.md","landing-assets/personal-v271-release-scope.cjs",".github/workflows/landing-release-check.yml","landing-assets/personal-v2111-market-browser.cjs"];
const landing111Blobs={"index.html":"61e9c4bfb7a81f2560c07d70f6ac87464e75f6c3","landing-assets/personal-v2111-market-browser.cjs":"5e882f45a57c0e61b1807adeeacfcf12d44825f2"};
function verifyLanding111Scope(event,head,baseSha,paths){
 assert.equal(event,'pull_request');
 assert.equal(head,landing111Branch);
 assert.equal(baseSha,landing111Base,'V2.0.111 base advanced: re-review required');
 assert.deepEqual([...paths].sort(),[...landing111Paths].sort(),'V2.0.111 exact reviewed path scope required');
 return 'personal-v2111';
}
function testLanding111Scope(){
 assert.equal(verifyLanding111Scope('pull_request',landing111Branch,landing111Base,landing111Paths),'personal-v2111');
 for(const path of ['app.html','admin.html','business/index.html','login.html','register/index.html','robots.txt','sitemap.xml','mmh-manifest-v2.webmanifest','production.sql','.github/workflows/deploy.yml'])assert.throws(()=>verifyLanding111Scope('pull_request',landing111Branch,landing111Base,[...landing111Paths,path]));
 assert.throws(()=>verifyLanding111Scope('push',landing111Branch,landing111Base,landing111Paths));
 assert.throws(()=>verifyLanding111Scope('pull_request','other-branch',landing111Base,landing111Paths));
 assert.throws(()=>verifyLanding111Scope('pull_request',landing111Branch,'0'.repeat(40),landing111Paths));
 assert.throws(()=>verifyLanding111Scope('pull_request',landing111Branch,landing111Base,landing111Paths.slice(1)));
}
function verifyLanding111(event,head,baseSha){
 assert.equal(baseSha,landing111Base,'V2.0.111 base advanced: re-review required');
 git('merge-base','--is-ancestor',landing111Base,'HEAD');
 const paths=git('diff','--no-renames','--name-only','-z',landing111Base,'HEAD').toString('utf8').split('\0').filter(Boolean);
 const mode=verifyLanding111Scope(event,head,baseSha,paths);
 for(const [path,expected] of Object.entries(landing111Blobs))assert.equal(blob(fs.readFileSync(path)),expected,'Reviewed V2.0.111 file changed: '+path);
 return mode;
}
testLanding111Scope();

// V2.0.112 UI-only release candidate: separate from archived live-data work.
const landing112UiBase='b177b6f94fb39d11a365543d25f352af4715a81a',landing112UiBranch='personal/v2.0.112-landing-ui-only';
const landing112UiPaths=["index.html","landing-assets/personal-v2112-ui-browser.cjs","landing-assets/personal-v271-release-scope.cjs",".github/workflows/landing-release-check.yml","docs/PERSONAL_DEVELOPMENT_HANDOFF.md"];
const landing112UiBlobs={"index.html":"6a1bf4b6b1ba9893b69490e925ea309d88c2a618","landing-assets/personal-v2112-ui-browser.cjs":"195be074ecabb453b28f1eed1af188356769a44b"};
function verifyLanding112UiScope(event,head,baseSha,paths){
 assert.equal(event,'pull_request');assert.equal(head,landing112UiBranch);assert.equal(baseSha,landing112UiBase);
 assert.deepEqual([...paths].sort(),[...landing112UiPaths].sort());
 return 'personal-v2112-ui';
}
function verifyLanding112Ui(event,head,baseSha){
 git('merge-base','--is-ancestor',landing112UiBase,'HEAD');
 const paths=git('diff','--no-renames','--name-only','-z',landing112UiBase,'HEAD').toString('utf8').split('\0').filter(Boolean);
 const mode=verifyLanding112UiScope(event,head,baseSha,paths);
 for(const [path,expected] of Object.entries(landing112UiBlobs))assert.equal(blob(fs.readFileSync(path)),expected,'Reviewed UI-only file changed: '+path);
 return mode;
}
assert.equal(verifyLanding112UiScope('pull_request',landing112UiBranch,landing112UiBase,landing112UiPaths),'personal-v2112-ui');
for(const path of ['app.html','admin.html','business.html','business/index.html','login.html','sw.js','landing-assets/public-market-v2112-client.mjs','production.sql','.github/workflows/deploy.yml'])assert.throws(()=>verifyLanding112UiScope('pull_request',landing112UiBranch,landing112UiBase,[...landing112UiPaths,path]));
assert.throws(()=>verifyLanding112UiScope('pull_request',landing112UiBranch,'0'.repeat(40),landing112UiPaths));
assert.throws(()=>verifyLanding112UiScope('push',landing112UiBranch,landing112UiBase,landing112UiPaths));
assert.throws(()=>verifyLanding112UiScope('pull_request',landing112UiBranch,landing112UiBase,landing112UiPaths.slice(1)));

// Gold-only V2.0.112 candidate: exact base, scope and reviewed runtime/test blobs.
const goldBase='981bb4b18b4958800982ee7c80f4c7194e5192d4',goldBranch='personal/v2.0.112-landing-gold-release-r1';
const goldPaths=["index.html","landing-assets/public-gold-reuse-v2112.mjs","landing-assets/public-gold-reuse-v2112.test.mjs","landing-assets/public-gold-reuse-v2112.browser.cjs","landing-assets/personal-v271-release-scope.cjs",".github/workflows/landing-release-check.yml","docs/PERSONAL_DEVELOPMENT_HANDOFF.md"];
const goldBlobs={"index.html":"58d75ca271d33ba7913cd11ecb42c5625adeac4c","landing-assets/public-gold-reuse-v2112.mjs":"7838f28b1fc6636bfc3d3a00920831e7aa894d84","landing-assets/public-gold-reuse-v2112.test.mjs":"232fb607f153cb51dffe3c597a71cffe1669b466","landing-assets/public-gold-reuse-v2112.browser.cjs":"bb46f6108ff8a53e88d52e07812925bf0d8336b9"};
function goldScope(event,head,baseSha,paths){
 assert.equal(event,'pull_request');assert.equal(head,goldBranch);assert.equal(baseSha,goldBase,'Gold base advanced: re-review required');
 assert.deepEqual([...paths].sort(),[...goldPaths].sort(),'Gold release scope mismatch');return 'personal-v2112-gold';
}
assert.equal(goldScope('pull_request',goldBranch,goldBase,goldPaths),'personal-v2112-gold');
for(const path of ['app.html','admin.html','business-v2/index.html','login.html','sw.js','landing-assets/public-fx-reuse-v2112.mjs','production.sql','.github/workflows/deploy.yml'])assert.throws(()=>goldScope('pull_request',goldBranch,goldBase,[...goldPaths,path]));
assert.throws(()=>goldScope('pull_request',goldBranch,'0'.repeat(40),goldPaths));
assert.throws(()=>goldScope('pull_request',goldBranch,goldBase,goldPaths.slice(1)));
function verifyGold(event,head,baseSha){
 git('merge-base','--is-ancestor',goldBase,'HEAD');
 const paths=git('diff','--no-renames','--name-only','-z',goldBase,'HEAD').toString('utf8').split('\0').filter(Boolean);
 const mode=goldScope(event,head,baseSha,paths);
 for(const [path,expected] of Object.entries(goldBlobs))assert.equal(blob(fs.readFileSync(path)),expected,'Gold reviewed blob changed: '+path);
 return mode;
}

// Public reference candidate: exact reviewed base, scope and bytes.
const refBase='a7224cbec7aad8f5b032eb79924df77673b1797c',refBranch='personal/v2.0.112-landing-reference-release-r1';
const refPaths=["index.html","landing-assets/public-fx-crypto-reference-v2112.mjs","landing-assets/public-fx-crypto-reference-v2112.test.mjs","landing-assets/public-fx-crypto-reference-v2112.browser.cjs","landing-assets/personal-v271-release-scope.cjs",".github/workflows/landing-release-check.yml","docs/PERSONAL_DEVELOPMENT_HANDOFF.md"];
const refBlobs={"index.html":"64de4a94658bfffb1783da13a5a0cb9764dfb58c","landing-assets/public-fx-crypto-reference-v2112.mjs":"12e5fb7fd9d389ee3514348b50eff0f3e85b3684","landing-assets/public-fx-crypto-reference-v2112.test.mjs":"e77fa81d0c8df89c8eb2a8c4d2e7b17ff18cf95b","landing-assets/public-fx-crypto-reference-v2112.browser.cjs":"9575cdb5601960b1ef84e92a3437486ff78a5151"};
function refScope(event,head,baseSha,paths){
 assert.equal(event,'pull_request');assert.equal(head,refBranch);assert.equal(baseSha,refBase,'Reference base advanced: re-review required');
 assert.deepEqual([...paths].sort(),[...refPaths].sort(),'Reference release scope mismatch');return 'personal-v2112-reference';
}
assert.equal(refScope('pull_request',refBranch,refBase,refPaths),'personal-v2112-reference');
for(const path of ['app.html','admin.html','business-v2/index.html','login.html','sw.js','landing-assets/public-gold-reuse-v2112.mjs','production.sql','.github/workflows/deploy.yml'])assert.throws(()=>refScope('pull_request',refBranch,refBase,[...refPaths,path]));
assert.throws(()=>refScope('pull_request',refBranch,'0'.repeat(40),refPaths));
assert.throws(()=>refScope('pull_request',refBranch,refBase,refPaths.slice(1)));
function verifyReference(event,head,baseSha){
 git('merge-base','--is-ancestor',refBase,'HEAD');
 const paths=git('diff','--no-renames','--name-only','-z',refBase,'HEAD').toString('utf8').split('\0').filter(Boolean);
 const mode=refScope(event,head,baseSha,paths);
 for(const [path,expected] of Object.entries(refBlobs))assert.equal(blob(fs.readFileSync(path)),expected,'Reference reviewed blob changed: '+path);
 return mode;
}

// Reference resilience: exact candidate-only scope, previous gates unchanged.
const resilienceBase='53b3da963d083c9d8f993af47dabeadea2edae94',resilienceBranch='personal/v2.0.112-landing-reference-resilience-r1';
const resiliencePaths=["landing-assets/public-fx-crypto-reference-v2112.mjs","landing-assets/public-fx-crypto-reference-v2112.test.mjs","landing-assets/public-fx-crypto-reference-v2112.browser.cjs","landing-assets/personal-v271-release-scope.cjs",".github/workflows/landing-release-check.yml","docs/PERSONAL_DEVELOPMENT_HANDOFF.md"];
const resilienceBlobs={"landing-assets/public-fx-crypto-reference-v2112.mjs":"d36911fec3fbfe412288415e64f63afe2d7f2103","landing-assets/public-fx-crypto-reference-v2112.test.mjs":"b36f5f00a45e8fd024d38474c71a210fff5febfc","landing-assets/public-fx-crypto-reference-v2112.browser.cjs":"90716655974ef1fb1633787b0ba3f2e73c1f94c0","index.html":"64de4a94658bfffb1783da13a5a0cb9764dfb58c","landing-assets/public-gold-reuse-v2112.mjs":"7838f28b1fc6636bfc3d3a00920831e7aa894d84","landing-assets/public-gold-reuse-v2112.test.mjs":"232fb607f153cb51dffe3c597a71cffe1669b466"};
function resilienceScope(event,head,baseSha,paths){
 assert.equal(event,'pull_request');assert.equal(head,resilienceBranch);assert.equal(baseSha,resilienceBase,'Resilience base advanced: re-review required');
 assert.deepEqual([...paths].sort(),[...resiliencePaths].sort(),'Resilience release scope mismatch');return 'personal-v2112-reference';
}
assert.equal(resilienceScope('pull_request',resilienceBranch,resilienceBase,resiliencePaths),'personal-v2112-reference');
for(const path of ['index.html','app.html','admin.html','business-v2/index.html','login.html','sw.js','landing-assets/public-gold-reuse-v2112.mjs','production.sql','.github/workflows/deploy.yml'])assert.throws(()=>resilienceScope('pull_request',resilienceBranch,resilienceBase,[...resiliencePaths,path]));
assert.throws(()=>resilienceScope('pull_request',resilienceBranch,'0'.repeat(40),resiliencePaths));
assert.throws(()=>resilienceScope('push',resilienceBranch,resilienceBase,resiliencePaths));
assert.throws(()=>resilienceScope('pull_request','other',resilienceBase,resiliencePaths));
assert.throws(()=>resilienceScope('pull_request',resilienceBranch,resilienceBase,resiliencePaths.slice(1)));
function verifyResilience(event,head,baseSha){
 git('merge-base','--is-ancestor',resilienceBase,'HEAD');
 const paths=git('diff','--no-renames','--name-only','-z',resilienceBase,'HEAD').toString('utf8').split('\0').filter(Boolean);
 const mode=resilienceScope(event,head,baseSha,paths);
 for(const [path,expected] of Object.entries(resilienceBlobs))assert.equal(blob(fs.readFileSync(path)),expected,'Resilience reviewed blob changed: '+path);
 return mode;
}

// Landing update time: exact reviewed branch, base, paths and display/runtime test blobs.
const timeBase='9adbcb56ec7d519d791aff0555a7cdae88d981fa',timeBranch='personal/v2.0.112-landing-update-time-r3';
const timePaths=["index.html","landing-assets/public-fx-crypto-reference-v2112.mjs","landing-assets/public-gold-reuse-v2112.mjs","landing-assets/public-fx-crypto-reference-v2112.test.mjs","landing-assets/public-fx-crypto-reference-v2112.browser.cjs","landing-assets/personal-v271-release-scope.cjs",".github/workflows/landing-release-check.yml","docs/PERSONAL_DEVELOPMENT_HANDOFF.md"];
const timeBlobs={"index.html":"20015e8e0a12fbc96f8c824ad497b947b4337ee3","landing-assets/public-fx-crypto-reference-v2112.mjs":"9f222f8f628cea085b7db96218a349896ad4a79d","landing-assets/public-gold-reuse-v2112.mjs":"1258ccd1510aa635d1cc1ad13871c8de5fcb47f1","landing-assets/public-fx-crypto-reference-v2112.test.mjs":"90e076d154b5630f4659409631552dd71531f16b","landing-assets/public-fx-crypto-reference-v2112.browser.cjs":"639bbc33b3f59299abb1c8d9bfab4405a886eaed","landing-assets/public-gold-reuse-v2112.test.mjs":"232fb607f153cb51dffe3c597a71cffe1669b466"};
function timeScope(event,head,baseSha,paths){
 assert.equal(event,'pull_request');assert.equal(head,timeBranch);assert.equal(baseSha,timeBase,'Update-time base advanced: re-review required');
 assert.deepEqual([...paths].sort(),[...timePaths].sort(),'Update-time scope mismatch');return 'personal-v2112-reference';
}
assert.equal(timeScope('pull_request',timeBranch,timeBase,timePaths),'personal-v2112-reference');
for(const p of ['app.html','admin.html','business-v2/index.html','login.html','sw.js','production.sql','.github/workflows/deploy.yml'])assert.throws(()=>timeScope('pull_request',timeBranch,timeBase,[...timePaths,p]));
assert.throws(()=>timeScope('pull_request',timeBranch,'0'.repeat(40),timePaths));
assert.throws(()=>timeScope('push',timeBranch,timeBase,timePaths));
assert.throws(()=>timeScope('pull_request','other',timeBase,timePaths));
assert.throws(()=>timeScope('pull_request',timeBranch,timeBase,timePaths.slice(1)));
function verifyTime(event,head,baseSha){
 git('merge-base','--is-ancestor',timeBase,'HEAD');
 const paths=git('diff','--no-renames','--name-only','-z',timeBase,'HEAD').toString('utf8').split('\0').filter(Boolean);
 const mode=timeScope(event,head,baseSha,paths);
 for(const [p,expected] of Object.entries(timeBlobs))assert.equal(blob(fs.readFileSync(p)),expected,'Update-time reviewed blob changed: '+p);
 return mode;
}

// FX daily comparison candidate: exact reviewed scope.
const fxChangeBase='bce5a34558fcd487bb15031e2042b0dc1634ef87',fxChangeBranch='personal/v2.0.112-landing-fx-cache-recovery';
const fxChangePaths=["index.html","landing-assets/public-fx-crypto-reference-v2112.mjs","landing-assets/public-fx-crypto-reference-v2112.test.mjs","landing-assets/public-fx-crypto-reference-v2112.browser.cjs","landing-assets/personal-v271-release-scope.cjs",".github/workflows/landing-release-check.yml","docs/PERSONAL_DEVELOPMENT_HANDOFF.md"];
const fxChangeBlobs={"index.html":"cbadb8737c61da4c252827576b1ca1e099531c8e","landing-assets/public-fx-crypto-reference-v2112.mjs":"710d392d191520a4789095b8ceecc4f858c5fd48","landing-assets/public-fx-crypto-reference-v2112.test.mjs":"147565a045c8f1c0897f69b1bd438fd8479cd7f9","landing-assets/public-fx-crypto-reference-v2112.browser.cjs":"50ba3ac6c4464a494c43bc09654746a2dee46afc","landing-assets/public-gold-reuse-v2112.mjs":"1258ccd1510aa635d1cc1ad13871c8de5fcb47f1","landing-assets/public-gold-reuse-v2112.test.mjs":"232fb607f153cb51dffe3c597a71cffe1669b466"};
// Only previously existing, isolated Business display files can advance on main.
// No shared path, file addition/removal, rename, executable or symlink change is accepted.
const fxChangeBusinessPaths=['business-v2/assets/business.css','business-v2/assets/business.js','business-v2/index.html'];
function fxChangeBaseDelta(raw){
 if(raw==='')return;
 const parts=raw.split('\0');assert.equal(parts.pop(),'','Malformed base diff');
 assert.equal(parts.length%2,0,'Malformed base diff');
 const seen=new Set();
 for(let i=0;i<parts.length;i+=2){
  const meta=parts[i],p=parts[i+1];
  assert.match(meta,/^:100644 100644 [a-f0-9]{40} [a-f0-9]{40} M$/,'Unsafe main change');
  assert.ok(fxChangeBusinessPaths.includes(p)&&!seen.has(p),'Unexpected main path: '+p);
  seen.add(p);
 }
}
function fxChangeScope(event,head,baseSha,paths,baseDelta){
 assert.equal(event,'pull_request');assert.equal(head,fxChangeBranch);assert.match(baseSha,/^[a-f0-9]{40}$/);
 assert.deepEqual([...paths].sort(),[...fxChangePaths].sort(),'FX Change scope mismatch');
 fxChangeBaseDelta(baseDelta);
 return 'personal-v2112-reference';
}
const fxEmpty='\0'.slice(1);
const fxMockRaw=':100644 100644 '+'a'.repeat(40)+' '+'b'.repeat(40)+' M\0';
assert.equal(fxChangeScope('pull_request',fxChangeBranch,fxChangeBase,fxChangePaths,fxEmpty),'personal-v2112-reference');
assert.equal(fxChangeScope('pull_request',fxChangeBranch,'1'.repeat(40),fxChangePaths,fxMockRaw+fxChangeBusinessPaths[0]+'\0'),'personal-v2112-reference');
for(const p of ['app.html','admin.html','business-v2/index.html','login.html','sw.js','production.sql','.github/workflows/deploy.yml'])assert.throws(()=>fxChangeScope('pull_request',fxChangeBranch,fxChangeBase,[...fxChangePaths,p],fxEmpty));
for(const p of ['index.html','app.html','admin.html','_config.yml','landing-assets/public-fx-crypto-reference-v2112.mjs','business-v2/unknown.js','.github/workflows/deploy.yml'])assert.throws(()=>fxChangeBaseDelta(fxMockRaw+p+'\0'));
for(const meta of [fxMockRaw.replace('100644 100644','100644 100755'),fxMockRaw.replace('100644 100644','100644 120000'),fxMockRaw.replace(' M\0',' A\0'),fxMockRaw.replace(' M\0',' D\0'),fxMockRaw.replace(' M\0',' R100\0')])assert.throws(()=>fxChangeBaseDelta(meta+fxChangeBusinessPaths[0]+'\0'));
assert.throws(()=>fxChangeBaseDelta(fxMockRaw+fxChangeBusinessPaths[0]));
assert.throws(()=>fxChangeBaseDelta(fxMockRaw+fxChangeBusinessPaths[0]+'\0'+fxMockRaw+fxChangeBusinessPaths[0]+'\0'));
assert.throws(()=>fxChangeScope('push',fxChangeBranch,fxChangeBase,fxChangePaths,fxEmpty));
assert.throws(()=>fxChangeScope('pull_request','other',fxChangeBase,fxChangePaths,fxEmpty));
assert.throws(()=>fxChangeScope('pull_request',fxChangeBranch,fxChangeBase,fxChangePaths.slice(1),fxEmpty));
function verifyFxChange(event,head,baseSha){
 const headSha=process.env.MMH_GATE_PR_SHA||'';
 assert.match(baseSha,/^[a-f0-9]{40}$/);assert.match(headSha,/^[a-f0-9]{40}$/);
 const parents=git('rev-list','--parents','-n','1','HEAD').toString('utf8').trim().split(' ');
 assert.deepEqual(parents.slice(1),[baseSha,headSha],'CI must validate actual PR merge tree');
 git('merge-base','--is-ancestor',fxChangeBase,baseSha);
 git('merge-base','--is-ancestor',fxChangeBase,headSha);
 const diffPaths=(a,b)=>git('diff','--no-renames','--name-only','-z',a,b).toString('utf8').split('\0').filter(Boolean);
 const raw=git('diff','--no-renames','--raw','--no-abbrev','-z',fxChangeBase,baseSha).toString('utf8');
 // An unchanged base produces an empty raw diff.
 const delta=raw||'';
 const mode=fxChangeScope(event,head,baseSha,diffPaths(baseSha,'HEAD'),delta);
 assert.deepEqual(diffPaths(fxChangeBase,headSha).sort(),[...fxChangePaths].sort(),'Unexpected PR head paths');
 for(const p of fxChangePaths)assert.deepEqual(git('rev-parse','HEAD:'+p),git('rev-parse',headSha+':'+p),'Merged candidate path differs: '+p);
 for(const p of fxChangeBusinessPaths)assert.deepEqual(git('rev-parse','HEAD:'+p),git('rev-parse',baseSha+':'+p),'Business path changed by merge: '+p);
 for(const [p,expected] of Object.entries(fxChangeBlobs))assert.equal(blob(fs.readFileSync(p)),expected,'FX Change reviewed blob changed: '+p);
 return mode;
}

// Unified reference release: exact candidate and protected predecessor hashes.
const cryptoReleaseBase="2c9a209897c8c337dd208d094b084d2c198d401f",cryptoReleaseBranch="personal/v2.0.112-landing-crypto-reference-release";
const cryptoReleasePaths=Object.freeze({"index.html":"M","landing-assets/public-fx-crypto-reference-v2112.mjs":"M","landing-assets/public-fx-crypto-reference-v2112.browser.cjs":"M","landing-assets/public-crypto-reference-candidate.mjs":"A","landing-assets/public-crypto-reference-candidate.test.mjs":"A","landing-assets/public-crypto-reference-landing-v2112.mjs":"A","landing-assets/public-crypto-reference-landing-v2112.test.mjs":"A","landing-assets/public-crypto-reference-mutual-exclusion.test.mjs":"A","landing-assets/public-crypto-reference-landing-v2112.browser.cjs":"A","landing-assets/personal-v271-release-scope.cjs":"M",".github/workflows/landing-release-check.yml":"M","docs/PERSONAL_DEVELOPMENT_HANDOFF.md":"M"});
const cryptoReleaseBlobs=Object.freeze({"index.html":"7ea68788a55cfe8ad2a428a4bb4ffe40813d4d50","landing-assets/public-fx-crypto-reference-v2112.mjs":"af0a22e4866b034fbfec9557b4b1f6a803bcad0f","landing-assets/public-crypto-reference-candidate.mjs":"605cb852a25b9975989f5223d9c517ccb25bfa79","landing-assets/public-crypto-reference-candidate.test.mjs":"d948c6754b94c9051204869c6d2a3643024a2e8b","landing-assets/public-crypto-reference-landing-v2112.mjs":"b6e6889aa214cc63f965cd9e1f62d598f29cecb6","landing-assets/public-crypto-reference-landing-v2112.test.mjs":"92e4bad31c620ac85bf9261ae9110bd5295959d7","landing-assets/public-crypto-reference-mutual-exclusion.test.mjs":"aadb34db1e9f56249a03260c5e02fdcf09d3c220","landing-assets/public-crypto-reference-landing-v2112.browser.cjs":"4a0df119d25a20f30eeea3ec59180050d34e9eb3","landing-assets/public-fx-crypto-reference-v2112.browser.cjs":"c7c126d54110668336d9aadd2c3517b1cfcabfd2","landing-assets/public-fx-crypto-reference-v2112.test.mjs":"147565a045c8f1c0897f69b1bd438fd8479cd7f9","landing-assets/public-gold-reuse-v2112.mjs":"1258ccd1510aa635d1cc1ad13871c8de5fcb47f1","landing-assets/public-gold-reuse-v2112.test.mjs":"232fb607f153cb51dffe3c597a71cffe1669b466","landing-assets/public-gold-reuse-v2112.browser.cjs":"bb46f6108ff8a53e88d52e07812925bf0d8336b9"});
function cryptoReleaseScope(event,head,baseSha,raw,baseDelta){
 assert.equal(event,'pull_request');assert.equal(head,cryptoReleaseBranch);assert.match(baseSha,/^[a-f0-9]{40}$/);
 fxChangeBaseDelta(baseDelta);
 const parts=raw.split('\0');assert.equal(parts.pop(),'','Malformed candidate diff');assert.equal(parts.length%2,0,'Malformed candidate diff');
 const seen=new Set();
 for(let i=0;i<parts.length;i+=2){
  const p=parts[i+1],status=Object.hasOwn(cryptoReleasePaths,p)?cryptoReleasePaths[p]:null;
  assert.ok(status&&!seen.has(p),'Unexpected candidate path: '+p);
  const re=status==='A'?/^:000000 100644 0{40} [a-f0-9]{40} A$/:/^:100644 100644 [a-f0-9]{40} [a-f0-9]{40} M$/;
  assert.match(parts[i],re,'Unsafe candidate file: '+p);seen.add(p);
 }
 assert.equal(seen.size,Object.keys(cryptoReleasePaths).length,'Incomplete exact candidate scope');
 return 'personal-v2112-crypto-reference';
}
const cryptoMockRaw=Object.entries(cryptoReleasePaths).map(([p,s])=>(s==='A'?':000000 100644 '+'0'.repeat(40):':100644 100644 '+'a'.repeat(40))+' '+'b'.repeat(40)+' '+s+'\0'+p+'\0').join('');
assert.equal(cryptoReleaseScope('pull_request',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw,''),'personal-v2112-crypto-reference');
assert.equal(cryptoReleaseScope('pull_request',cryptoReleaseBranch,'1'.repeat(40),cryptoMockRaw,fxMockRaw+fxChangeBusinessPaths[0]+'\0'),'personal-v2112-crypto-reference');
for(const [event,head,baseSha,raw,delta] of [
 ['push',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw,''],
 ['pull_request','other',cryptoReleaseBase,cryptoMockRaw,''],
 ['pull_request',cryptoReleaseBranch,'bad',cryptoMockRaw,''],
 ['pull_request',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw.slice(0,-1),''],
 ['pull_request',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw.replace('100644 100644','100644 120000'),''],
 ['pull_request',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw.replace('000000 100644','000000 100755'),''],
 ['pull_request',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw.replace('index.html\0','admin.html\0'),''],
 ['pull_request',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw+fxMockRaw+'index.html\0',''],
 ['pull_request',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw.split('\0').slice(2).join('\0'),''],
 ['pull_request',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw,fxMockRaw+'app.html\0'],
 ['pull_request',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw,fxMockRaw+'landing-assets/public-gold-reuse-v2112.mjs\0'],
 ['pull_request',cryptoReleaseBranch,cryptoReleaseBase,cryptoMockRaw,fxMockRaw.replace(' M\0',' D\0')+fxChangeBusinessPaths[0]+'\0']
])assert.throws(()=>cryptoReleaseScope(event,head,baseSha,raw,delta));
function verifyCryptoRelease(event,head,baseSha){
 const headSha=process.env.MMH_GATE_PR_SHA||'';
 assert.match(baseSha,/^[a-f0-9]{40}$/);assert.match(headSha,/^[a-f0-9]{40}$/);
 const parents=git('rev-list','--parents','-n','1','HEAD').toString('utf8').trim().split(' ');
 assert.deepEqual(parents.slice(1),[baseSha,headSha],'Actual PR merge tree required');
 git('merge-base','--is-ancestor',cryptoReleaseBase,baseSha);
 git('merge-base','--is-ancestor',cryptoReleaseBase,headSha);
 const raw=(a,b)=>git('diff','--no-renames','--raw','--no-abbrev','-z',a,b).toString('utf8');
 const delta=raw(cryptoReleaseBase,baseSha);
 const mode=cryptoReleaseScope(event,head,baseSha,raw(baseSha,'HEAD'),delta);
 cryptoReleaseScope(event,head,baseSha,raw(cryptoReleaseBase,headSha),delta);
 for(const p of Object.keys(cryptoReleasePaths))assert.deepEqual(git('rev-parse','HEAD:'+p),git('rev-parse',headSha+':'+p),'Candidate merge changed: '+p);
 for(const p of fxChangeBusinessPaths)assert.deepEqual(git('rev-parse','HEAD:'+p),git('rev-parse',baseSha+':'+p),'Business merge changed: '+p);
 for(const [p,expected] of Object.entries(cryptoReleaseBlobs))assert.equal(blob(fs.readFileSync(p)),expected,'Reviewed blob changed: '+p);
 return mode;
}

function verify(){
 const event=process.env.MMH_GATE_EVENT||'';
 const head=process.env.MMH_GATE_HEAD||'';
 if(head===cryptoReleaseBranch)return verifyCryptoRelease(event,head,process.env.MMH_GATE_BASE||'');
 if(event==='pull_request'&&head===fxChangeBranch)return verifyFxChange(event,head,process.env.MMH_GATE_BASE||'');
 if(event==='pull_request'&&head===timeBranch)return verifyTime(event,head,process.env.MMH_GATE_BASE||'');
 if(event==='pull_request'&&head===resilienceBranch)return verifyResilience(event,head,process.env.MMH_GATE_BASE||'');
 if(event==='pull_request'&&head===refBranch)return verifyReference(event,head,process.env.MMH_GATE_BASE||'');
 if(event==='pull_request'&&head===goldBranch)return verifyGold(event,head,process.env.MMH_GATE_BASE||'');
 if(event==='pull_request'&&head===landing112UiBranch)return verifyLanding112Ui(event,head,process.env.MMH_GATE_BASE||'');
 if(event==='pull_request'&&head===landing111Branch)return verifyLanding111(event,head,process.env.MMH_GATE_BASE||'');
 if(event==='pull_request'&&head===landing110Branch)return verifyLanding110(event,head,process.env.MMH_GATE_BASE||'');
 if(event!=='pull_request'||head!==personalBranch)return 'legacy';
 const baseSha=process.env.MMH_GATE_BASE||'';
 assert.equal(baseSha,base,'Personal V2.0.71 base advanced: re-review required');
 git('merge-base','--is-ancestor',base,'HEAD');
 const paths=git('diff','--no-renames','--name-only','-z',base,'HEAD').toString('utf8').split('\0').filter(Boolean);
 const mode=classify(event,head,baseSha,paths);
 for(const [path,expected] of Object.entries(runtime))assert.equal(blob(fs.readFileSync(path)),expected,'Reviewed Personal runtime changed: '+path);
 for(const [path,changes] of Object.entries(replacements)){
  let restored=fs.readFileSync(path,'utf8');
  for(const [after,before] of changes){
   assert.equal(restored.split(after).length,2,path+' reviewed PWA reference count');
   restored=restored.replace(after,before);
  }
  assert.deepEqual(Buffer.from(restored),git('show',base+':'+path),path+' unexpected non-PWA change');
 }
 return mode;
}
selfTest();
if(require.main===module){
 const mode=verify();
 process.stdout.write(mode+'\n');
}
