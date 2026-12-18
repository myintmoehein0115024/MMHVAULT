// Focused R100 local monitor contract. No real sessions or network.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(process.argv[2]||'js/mmhvault-n10-a7-83-security-center.js','utf8');
const begin=src.indexOf('function r100SessionKey('),end=src.indexOf('r100StartSessionMonitor(c);',begin);
assert.ok(begin>=0&&end>begin);assert.match(src,/const remoteTerminationReleaseVerified=false;/);
const code=src.slice(begin,end);
const a='10010000-0000-4000-8000-0000000000a1',b='10010000-0000-4000-8000-0000000000b1';
const makeSession=id=>({user:{id:'owner'},access_token:'fake.'+Buffer.from(JSON.stringify({sub:'owner',session_id:id})).toString('base64url')+'.fake'});
async function exercise({enabled=true,result={data:true},hidden=false,switchSession=false}={}){
  let scheduled=[],local=makeSession(a),calls=[],getCalls=0,guard=0,cleanups=[];
  const client={auth:{getSession:async()=>{getCalls++;return {data:{session:switchSession&&getCalls===2?makeSession(b):local}}},signOut:async o=>{calls.push(o.scope);local=null;return {error:null}},onAuthStateChange(){}},rpc:async name=>{calls.push(name);return result}};
  const ctx={remoteTerminationReleaseVerified:enabled,r99SessionIdValid:v=>v===a||v===b,atob,Date,document:{hidden,addEventListener(){}},navigator:{onLine:true},window:{addEventListener(){},mmhVaultSignOutCleanupV1239:s=>cleanups.push(s)},mmhP947GuardV947:()=>guard++,setTimeout:f=>{scheduled.push(f);return scheduled.length},clearTimeout(){}};
  vm.createContext(ctx);vm.runInContext(code,ctx);ctx.r100StartSessionMonitor(client);
  if(scheduled.length){scheduled.shift()();await new Promise(resolve=>setImmediate(resolve));}
  return {calls,guard,cleanups,scheduled};
}
(async()=>{
 let r=await exercise({enabled:false});assert.deepEqual(r.calls,[]);assert.equal(r.scheduled.length,0);
 r=await exercise({hidden:true});assert.deepEqual(r.calls,[]);
 for(const result of [{data:true},{data:false},{error:{code:'42501',message:'no access'}},{error:{code:'PT401',message:'other error'}},{error:{code:'PGRST202',message:'missing'}}]){
   r=await exercise({result});assert.deepEqual(r.calls,['mmh_r100_session_alive']);assert.equal(r.guard,0);assert.equal(r.cleanups.length,0);
 }
 const revoked={error:{code:'PT401',message:'MMH_SESSION_REVOKED'}};
 r=await exercise({result:revoked,switchSession:true});assert.deepEqual(r.calls,['mmh_r100_session_alive']);assert.equal(r.guard,0);
 r=await exercise({result:revoked});assert.deepEqual(r.calls,['mmh_r100_session_alive','local']);assert.equal(r.guard,1);assert.deepEqual(r.cleanups,['remote-session-revoked']);
 console.log('R100 monitor: release off, hidden, exact revocation only, same-session correlation, local logout and cleanup passed');
})().catch(e=>{console.error(e);process.exitCode=1});
