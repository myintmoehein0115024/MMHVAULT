const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2]||'js/mmhvault-n10-a7-83-security-center.js','utf8');
const first=source.indexOf('function render(){\n const isLoading=visible()'),last=source.indexOf(" navLabel('sessions','title','desc');",first);
assert.ok(first>=0&&last>first);
const stub={state:'loading',loaded:false,visible:()=>true,sessionsLoader:{hidden:true},status:{classList:{toggle(name,flag){stub.srOnly=flag;}}},note:{hidden:false}};
vm.createContext(stub);vm.runInContext(source.slice(first,last)+'\n}',stub);
for(const [state,loaded,visible,hidden,sr,noteHidden] of [['loading',false,true,false,true,true],['',true,true,true,false,false],['error',false,true,true,false,true],['loading',false,false,true,false,true]]){stub.state=state;stub.loaded=loaded;stub.visible=()=>visible;stub.render();assert.equal(stub.sessionsLoader.hidden,hidden);assert.equal(stub.srOnly,sr);assert.equal(stub.note.hidden,noteHidden);}
assert.match(source,/sessionsLoadLogo\.src='images\/mmhvault-v2-auth-mark\.webp'/);
assert.match(source,/animation:mmhR5LogoSpin \.95s linear infinite/);
assert.match(source,/@media\(prefers-reduced-motion:reduce\).*mmh-r100-session-ring::after/);
assert.match(source,/status\.setAttribute\('role','status'\)/);
console.log('R100 loading: visible pending, successful/error/hidden dismissal, loading-only text visually hidden, existing mark/ring and reduced motion verified');
