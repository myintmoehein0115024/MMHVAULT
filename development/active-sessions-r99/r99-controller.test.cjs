// R99 targeted controller assertions. No network, no member data.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(process.argv[2]||'js/mmhvault-n10-a7-83-security-center.js','utf8');
assert.match(source,/const remoteTerminationReleaseVerified=false;/);
assert.match(source,/if\(usingR99&&\(!result\.data\.every\(r=>r99SessionIdValid\(r\.session_id\)\)/);
const snippet=source.slice(source.indexOf('function r99CanTerminate('),source.indexOf("terminationButton.addEventListener('click',()=>{void requestTermination()}"));
const validId='99010000-0000-4000-8000-000000000002', otherId='99010000-0000-4000-8000-000000000003';
function setup({enabled=true,current=false,response={data:true},getOwner='user-a'}={}){
 const row={session_id:validId,current_device:current},other={session_id:otherId,current_device:false},calls=[];
 const ctx={remoteTerminationReleaseVerified:enabled,r99InventoryVerified:true,owner:'user-a',loaded:true,visible:()=>true,selected:row,rows:[row,other],r99SessionIdValid:v=>v===validId||v===otherId,dialog:{open:true},r99Confirming:false,r99Failure:false,r99Attempt:null,version:1,state:'',terminationPanel:{},terminationPrompt:{},terminationStatus:{},terminationButton:{},terminationCancel:{focus(){}},detailClose:{},detailRevoke:{},isHistoryRow:()=>false,t:k=>k,sessionName:()=> 'Test device',c:{auth:{getUser:async()=>({data:{user:{id:getOwner}}})},rpc:async(name,args)=>{calls.push({name,args});return response}},clear:()=>{ctx.loaded=false;ctx.rows=[];ctx.r99Attempt=null},closeDetails:()=>{ctx.dialog.open=false;ctx.selected=null;ctx.r99Attempt=null},render:()=>{}};
 vm.createContext(ctx);vm.runInContext(snippet,ctx);return {ctx,calls,row,other};
}
(async()=>{
 let h=setup();await h.ctx.requestTermination();assert.equal(h.calls.length,0);assert.equal(h.ctx.r99Confirming,true);
 await h.ctx.requestTermination();assert.equal(h.calls.length,1);assert.equal(h.calls[0].name,'mmh_r99_terminate_other_session');assert.equal(h.calls[0].args.p_target,validId);assert.equal(h.ctx.rows.length,1);assert.equal(h.ctx.rows[0].session_id,otherId);assert.equal(h.ctx.state,'terminated');
 for(const params of [{enabled:false},{current:true}]){h=setup(params);await h.ctx.requestTermination();await h.ctx.requestTermination();assert.equal(h.calls.length,0);assert.equal(h.ctx.rows.length,2)}
 for(const response of [{data:false},{data:null,error:{code:'500'}},{data:'true'}]){h=setup({response});await h.ctx.requestTermination();await h.ctx.requestTermination();assert.equal(h.ctx.rows.length,2);assert.equal(h.ctx.r99Failure,true)}
 h=setup({getOwner:'user-b'});await h.ctx.requestTermination();await h.ctx.requestTermination();assert.equal(h.calls.length,0);assert.equal(h.ctx.loaded,false);
 console.log('R99 controller: release gate, current-device exclusion, confirmation, UUID targeting, success-only removal, false/error handling and owner switch passed');
})().catch(err=>{console.error(err);process.exitCode=1});
