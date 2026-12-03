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

// Candidate-scoped V2.0.112 Landing gate: exact reviewed branch, base and paths.
const landing112Base='b177b6f94fb39d11a365543d25f352af4715a81a';
const landing112Branch='personal/v2.0.112-public-market-data';
const landing112Paths=[".github/workflows/landing-release-check.yml","docs/PERSONAL_DEVELOPMENT_HANDOFF.md","index.html","landing-assets/personal-v2112-market-browser.cjs","landing-assets/personal-v271-release-scope.cjs","landing-assets/public-market-v2112-cache.mjs","landing-assets/public-market-v2112-cache.test.mjs","landing-assets/public-market-v2112-client.mjs","landing-assets/public-market-v2112-probe.mjs","landing-assets/public-market-v2112.mjs","landing-assets/public-market-v2112.test.mjs","landing-assets/public-market-v2112-worker.mjs","tests/public-market-v2112-runtime-fixture.mjs","tests/public-market-v2112-runtime.test.mjs","tests/public-market-v2112-cloud-once.mjs","tests/public-market-v2112-cloud-once-fixture.mjs","tests/public-market-v2112-cloud-once.test.mjs","tests/public-market-v2112-cron-once.mjs","tests/public-market-v2112-cron-once-fixture.mjs","tests/public-market-v2112-cron-once.test.mjs","tests/public-market-v2112-trigger-probe.mjs","tests/public-market-v2112-trigger-probe-fixture.mjs","landing-assets/public-market-v2112-static-fx.mjs","landing-assets/public-market-v2112-static-fx.test.mjs","landing-assets/public-market-v2112-ecb-only.mjs","landing-assets/public-market-v2112-ecb-only.test.mjs","landing-assets/public-market-v2112-snapshot-artifact.mjs","landing-assets/public-market-v2112-snapshot-artifact.test.mjs","landing-assets/public-market-v2112-daily-fx.mjs","landing-assets/public-market-v2112-daily-fx.test.mjs","landing-assets/public-market-v2112-git-store.mjs","landing-assets/public-market-v2112-git-store.test.mjs","landing-assets/public-market-v2112-transport-probe.cjs","landing-assets/public-market-v2112-shared-reader.mjs","landing-assets/public-market-v2112-shared-reader.test.mjs","landing-assets/public-market-v2112-reference-panel.mjs","landing-assets/public-market-v2112-git-rest.mjs","landing-assets/public-market-v2112-git-rest.test.mjs","landing-assets/public-market-v2112-git-read-probe.mjs","landing-assets/public-market-v2112-git-write-probe.mjs"];
const landing112Blobs={"index.html":"ad39c63ad9ef335cf97a3a333710ef0f1ce4fee0","landing-assets/personal-v2111-market-browser.cjs":"5e882f45a57c0e61b1807adeeacfcf12d44825f2","landing-assets/public-market-v2112.mjs":"5dd5d3f32e272ece313a42e6b576e33cc2a74557","landing-assets/public-market-v2112.test.mjs":"037a5443df03f752a2131cf574017b4182f7d74e","landing-assets/public-market-v2112-probe.mjs":"1300af851b96865fe17c150c72f24ef6ab7a777d","landing-assets/public-market-v2112-cache.mjs":"f1657f04d684046c2b04da4a8dfb345449c0a1ea","landing-assets/public-market-v2112-cache.test.mjs":"59ee92a5241e7f53c64350fd593d4648f6b6c9fc","landing-assets/public-market-v2112-client.mjs":"affbd94cf3807b700218399d84e8a388857c370d","landing-assets/personal-v2112-market-browser.cjs":"666cd779b1dd2a540676b582bfd23c22df670e86","landing-assets/public-market-v2112-worker.mjs":"449ac26606a853f06ebaabe7929f8db493c1963b","tests/public-market-v2112-runtime-fixture.mjs":"51e1ac29c8e02d0c8919fd0b70f37ba0d51a23d3","tests/public-market-v2112-runtime.test.mjs":"6693a7782c6f85ab38d7b17f1be378576caec81c","tests/public-market-v2112-cloud-once.mjs":"5fa03482a4fdf7c32eb6165e0879bdd6d7c75900","tests/public-market-v2112-cloud-once-fixture.mjs":"83bb09ea0d5d7a2bdf66f75ff7425d0cd95a63d5","tests/public-market-v2112-cloud-once.test.mjs":"c5264a4dc5253e0c61c6b484ea4d4012f61e1f40","tests/public-market-v2112-cron-once.mjs":"06c292e39b7f816fdb61a7c49306bf92b8f50447","tests/public-market-v2112-cron-once-fixture.mjs":"f679ba42813e138c9f7636b088adb42c5ffdd4a7","tests/public-market-v2112-cron-once.test.mjs":"7032f066ff3a2b58bb24d14d206ae05fa1caaad2","tests/public-market-v2112-trigger-probe.mjs":"e4909adbf89bf479c5e32ac65a15327963b3e3c1","tests/public-market-v2112-trigger-probe-fixture.mjs":"924a16b6168aa567a0d4ac50b8e313fd6d92beb8","landing-assets/public-market-v2112-static-fx.mjs":"b956f8e2c92231412af0487eee85afe6147f94f7","landing-assets/public-market-v2112-static-fx.test.mjs":"6779000b032d028d8da3614433e0541afcee5548","landing-assets/public-market-v2112-ecb-only.mjs":"bb781c4be8d5e91069fb1dcee41cd5b3b303dbf8","landing-assets/public-market-v2112-ecb-only.test.mjs":"9d582e4d1261960d02e08bbf5dfc36ffefbd64b3","landing-assets/public-market-v2112-snapshot-artifact.mjs":"d9197bac55ea32bf8b7f1020ba76dfd268f0346b","landing-assets/public-market-v2112-snapshot-artifact.test.mjs":"65570a846c9a7d2a6c96257719f95dbd13ad19d3","landing-assets/public-market-v2112-daily-fx.mjs":"6657d7e4c912f1110f825af8d4b1325f35ff2fb6","landing-assets/public-market-v2112-daily-fx.test.mjs":"085fe44b8efbb81229db98863b876d72d25172f9","landing-assets/public-market-v2112-git-store.mjs":"3e7ba2912fa399e4e0c2b806c855d503f0fe7afb","landing-assets/public-market-v2112-git-store.test.mjs":"cf5817e1d2e7acb395c19b4892dc269a09215aaa","landing-assets/public-market-v2112-transport-probe.cjs":"6a9d81378f71fc4de8ab949424f4e1f853e495df","landing-assets/public-market-v2112-shared-reader.mjs":"f4994ccf49604da718611a90e88602fa770ca0c5","landing-assets/public-market-v2112-shared-reader.test.mjs":"f3e62263c51003189cde417c33faf4d5cf1d9673","landing-assets/public-market-v2112-reference-panel.mjs":"d924f9f62a0126380edfbf5215a047394c868089","landing-assets/public-market-v2112-git-rest.mjs":"a9ec383772e7d91dd0d2d467c144aa17c3d6ac05","landing-assets/public-market-v2112-git-rest.test.mjs":"e042c88cd9019d0311f46fd7df01e9fca43dc25e","landing-assets/public-market-v2112-git-read-probe.mjs":"1ef4102a33828a83f4acd73a616abe5d04de1d99","landing-assets/public-market-v2112-git-write-probe.mjs":"aa93a939c08e2709cf86dd8ee51632986c915d56"};
function verifyLanding112Scope(event,head,baseSha,paths){
 assert.equal(event,'pull_request');
 assert.equal(head,landing112Branch);
 assert.equal(baseSha,landing112Base,'V2.0.112 base advanced: re-review required');
 assert.deepEqual([...paths].sort(),[...landing112Paths].sort(),'V2.0.112 exact reviewed path scope required');
 return 'personal-v2112';
}
function testLanding112Scope(){
 assert.equal(verifyLanding112Scope('pull_request',landing112Branch,landing112Base,landing112Paths),'personal-v2112');
 for(const path of ['app.html','admin.html','business/index.html','login.html','register/index.html','robots.txt','sitemap.xml','mmh-manifest-v2.webmanifest','production.sql','.github/workflows/deploy.yml'])assert.throws(()=>verifyLanding112Scope('pull_request',landing112Branch,landing112Base,[...landing112Paths,path]));
 assert.throws(()=>verifyLanding112Scope('push',landing112Branch,landing112Base,landing112Paths));
 assert.throws(()=>verifyLanding112Scope('pull_request','other-branch',landing112Base,landing112Paths));
 assert.throws(()=>verifyLanding112Scope('pull_request',landing112Branch,'0'.repeat(40),landing112Paths));
 assert.throws(()=>verifyLanding112Scope('pull_request',landing112Branch,landing112Base,landing112Paths.slice(1)));
}
function verifyLanding112(event,head,baseSha){
 assert.equal(baseSha,landing112Base,'V2.0.112 base advanced: re-review required');
 git('merge-base','--is-ancestor',landing112Base,'HEAD');
 const paths=git('diff','--no-renames','--name-only','-z',landing112Base,'HEAD').toString('utf8').split('\0').filter(Boolean);
 const mode=verifyLanding112Scope(event,head,baseSha,paths);
 for(const [path,expected] of Object.entries(landing112Blobs))assert.equal(blob(fs.readFileSync(path)),expected,'Reviewed V2.0.112 file changed: '+path);
 return mode;
}
testLanding112Scope();

function verify(){
 const event=process.env.MMH_GATE_EVENT||'';
 const head=process.env.MMH_GATE_HEAD||'';
 if(event==='pull_request'&&head===landing112Branch)return verifyLanding112(event,head,process.env.MMH_GATE_BASE||'');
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
