'use strict';
// Synthetic policy reference; no actual authentication, network, passwords or IP logs.
// Ingress adapter must attest the address; never derive it from browser-supplied headers.
function parseIP(value){
 if(typeof value!=='string'||value.length>80||value!==value.trim()||value.includes('%'))return null;
 function v4(s){const a=s.split('.');if(a.length!==4||a.some(x=>!/^(0|[1-9][0-9]{0,2})$/.test(x)||Number(x)>255))return null;return a.reduce((n,x)=>(n<<8n)|BigInt(x),0n)}
 const four=v4(value);if(four!==null)return {bits:32,n:four,mapped:false};
 if(!value.includes(':'))return null;
 let s=value.toLowerCase();
 if(s.includes('.')){const i=s.lastIndexOf(':'),v=v4(s.slice(i+1));if(v===null)return null;s=s.slice(0,i+1)+(v>>16n).toString(16)+':'+(v&65535n).toString(16)}
 const halves=s.split('::');if(halves.length>2)return null;
 const left=halves[0]?halves[0].split(':'):[],right=halves.length===2&&halves[1]?halves[1].split(':'):[];
 if([...left,...right].some(x=>!/^[0-9a-f]{1,4}$/.test(x)))return null;
 const missing=8-left.length-right.length;
 if(halves.length===1?missing!==0:missing<1)return null;
 const words=[...left,...Array(missing).fill('0'),...right];
 const n=words.reduce((a,x)=>(a<<16n)|BigInt('0x'+x),0n);
 if((n>>32n)===65535n)return {bits:32,n:n&4294967295n,mapped:true};
 return {bits:128,n,mapped:false};
}
function parseRule(s){
 if(typeof s!=='string'||s.length>85)return null;
 const p=s.split('/');if(p.length>2)return null;const ip=parseIP(p[0]);if(!ip||ip.mapped)return null;
 if(p.length===2&&!/^(0|[1-9][0-9]{0,2})$/.test(p[1]))return null;
 const prefix=p.length===2?Number(p[1]):ip.bits;if(prefix>ip.bits)return null;
 const shift=BigInt(ip.bits-prefix),network=(ip.n>>shift)<<shift;
 // Reject noncanonical network ranges rather than silently broaden a rule.
 if(network!==ip.n)return null;
 return {bits:ip.bits,prefix,network};
}
function matches(ip,r){return ip.bits===r.bits&&((ip.n>>BigInt(ip.bits-r.prefix))<<BigInt(ip.bits-r.prefix))===r.network}
function createPolicy({now=()=>Date.now(),retentionMs=7*86400000,maxLogs=200}={}){
 const grants=new Map([['staff-a',{enabled:true,mode:'normal',allow:[],deny:[],rev:1,epoch:1}],['staff-b',{enabled:true,mode:'normal',allow:[],deny:[],rev:1,epoch:1}]]);
 const sessions=new Map(),logs=[],audit=[];let sequence=0;
 const no=reason=>({ok:false,reason}),ok=x=>({ok:true,...x});
 const admin=ctx=>ctx?.verified===true&&ctx.role==='admin'&&ctx.aal===2&&ctx.active===true;
 const staff=ctx=>ctx?.verified===true&&ctx.role==='staff'&&ctx.aal===2&&ctx.active===true&&grants.has(ctx.id);
 const observed=ingress=>ingress?.verifiedIngress===true?parseIP(ingress.address):null;
 const prune=()=>{while(logs.length&&(logs[0].time<now()-retentionMs||logs.length>maxLogs))logs.shift()};
 function event(id,ingress,outcome){const ip=observed(ingress);logs.push({id,time:now(),ip:ip?ingress.address:null,outcome});prune()}
 function access(g,ip){if(!g?.enabled||g.resetPending||!ip)return false;if(g.deny.some(r=>matches(ip,r)))return false;return g.mode==='normal'||g.allow.some(r=>matches(ip,r))}
 function setRules(ctx,id,rev,{mode,allow=[],deny=[]}={}){
  if(!admin(ctx))return no('denied');const g=grants.get(id);if(!g||g.rev!==rev)return no('conflict');
  if(!['normal','allowlist'].includes(mode)||!Array.isArray(allow)||!Array.isArray(deny)||allow.length>32||deny.length>32)return no('invalid');
  const a=allow.map(parseRule),d=deny.map(parseRule);if([...a,...d].some(x=>!x)||mode==='allowlist'&&!a.length)return no('invalid');
  g.mode=mode;g.allow=a;g.deny=d;g.rev++;g.epoch++;audit.push({action:'ip_rules',id,time:now()});return ok({revision:g.rev});
 }
 // Begin locks admission before a provider action. Confirmation is a synthetic trusted signal only; no credential input.
 function credentialAction(ctx,id,rev,action,providerResult){
  if(!admin(ctx))return no('denied');const g=grants.get(id);if(!g||g.rev!==rev)return no('conflict');
  if(!['begin_password_reset','confirm_password_reset','disable','enable','revoke_sessions'].includes(action))return no('invalid');
  if(action==='begin_password_reset'){if(g.resetPending)return no('reset_pending');g.resetPending=true}
  if(action==='confirm_password_reset'){if(!g.resetPending||providerResult!=='verified_complete')return no('provider_unconfirmed');g.resetPending=false}
  if(action==='enable'&&g.resetPending)return no('reset_pending');
  if(action==='disable')g.enabled=false;if(action==='enable')g.enabled=true;
  g.rev++;g.epoch++;audit.push({action,id,time:now()});return ok({revision:g.rev});
 }
 function login(ctx,ingress){const id=staff(ctx)?ctx.id:null,g=grants.get(id);if(!id||!access(g,observed(ingress))){event(id,ingress,'denied');return no('denied')}const token='fixture-'+(++sequence);sessions.set(token,{id,epoch:g.epoch,expires:now()+3600000});event(id,ingress,'allowed');return ok({token})}
 function authorize(ctx,token,ingress){if(!staff(ctx))return false;const s=sessions.get(token),g=grants.get(ctx.id);return !!(s&&s.id===ctx.id&&s.expires>now()&&s.epoch===g.epoch&&access(g,observed(ingress)))}
 function logout(ctx,token){if(staff(ctx)&&sessions.get(token)?.id===ctx.id)sessions.delete(token)}
 function readAudit(ctx){if(!admin(ctx))return null;prune();return {login:logs.map(x=>({...x})),changes:audit.map(x=>({...x}))}}
 function portalAction(action){return ['sign_in','sign_out','list','detail','reply'].includes(action)}
 return {setRules,credentialAction,login,authorize,logout,readAudit,portalAction};
}
function runV021(){
 const r=[],check=(name,pass)=>r.push({name,pass:!!pass});let time=1000;
 const m=createPolicy({now:()=>time,retentionMs:100,maxLogs:5}),a={verified:true,role:'admin',aal:2,active:true},s={verified:true,role:'staff',id:'staff-a',aal:2,active:true},b={...s,id:'staff-b'};
 const ingress=address=>({verifiedIngress:true,address});
 const ip=ingress('192.0.2.10'),other=ingress('198.51.100.1'),six=ingress('2001:db8::1');
 check('valid IPv4',parseIP('192.0.2.10')?.bits===32);check('invalid IPv4',!parseIP('192.0.2.256'));check('ambiguous leading zero rejected',!parseIP('192.00.2.1'));check('valid IPv6',parseIP('2001:db8::1')?.bits===128);check('equivalent IPv6',parseIP('2001:0db8:0:0:0:0:0:1').n===parseIP('2001:db8::1').n);check('multiple compression rejected',!parseIP('2001::db8::1'));check('zone rejected',!parseIP('fe80::1%eth0'));check('mapped IPv4 normalized',parseIP('::ffff:192.0.2.10').n===parseIP('192.0.2.10').n&&parseIP('::ffff:c000:20a').bits===32);check('mapped rule rejected',!parseRule('::ffff:192.0.2.10'));check('invalid prefix rejected',!parseRule('192.0.2.0/33'));check('noncanonical CIDR rejected',!parseRule('192.0.2.1/24'));check('valid IPv6 CIDR',matches(parseIP('2001:db8::1'),parseRule('2001:db8::/32')));
 check('no portal registration',!m.portalAction('register'));check('no portal password reset',!m.portalAction('reset_password'));check('no portal password change',!m.portalAction('change_password'));check('no portal account creation',!m.portalAction('create_account'));check('staff cannot change IP rules',!m.setRules(s,'staff-a',1,{mode:'normal'}).ok);check('low assurance admin denied',!m.setRules({...a,aal:1},'staff-a',1,{mode:'normal'}).ok);
 check('untrusted ingress denied',!m.login(s,{address:ip.address,verifiedIngress:false,forwardedFor:ip.address}).ok);check('unknown IP denied',!m.login(s,ingress('bad')).ok);
 const first=m.login(s,ip).token;check('normal login',!!first&&m.authorize(s,first,ip));check('session owner isolation',!m.authorize(b,first,ip));
 check('invalid range no update',!m.setRules(a,'staff-a',1,{mode:'normal',deny:['bad']}).ok);
 check('deny IP',m.setRules(a,'staff-a',1,{mode:'normal',deny:['192.0.2.0/24']}).ok);check('old session invalid after rule change',!m.authorize(s,first,other));check('deny direct login',!m.login(s,ip).ok);check('deny mapped address',!m.login(s,ingress('::ffff:192.0.2.10')).ok);check('unrelated IP permitted',m.login(s,other).ok);check('other staff unaffected',m.login(b,ip).ok);
 check('stale policy update denied',m.setRules(a,'staff-a',1,{mode:'normal'}).reason==='conflict');check('empty whitelist denied',!m.setRules(a,'staff-a',2,{mode:'allowlist'}).ok);
 check('whitelist with deny precedence',m.setRules(a,'staff-a',2,{mode:'allowlist',allow:['192.0.2.0/24','2001:db8::/32'],deny:['192.0.2.10']}).ok);
 check('deny wins',!m.login(s,ip).ok);check('IPv6 admitted',m.login(s,six).ok);check('nonlisted rejected',!m.login(s,other).ok);
 const fresh=m.login(s,ingress('192.0.2.11')).token;check('IP rechecked every request',m.authorize(s,fresh,ingress('192.0.2.11'))&&!m.authorize(s,fresh,other));
 check('staff reset denied',!m.credentialAction(s,'staff-a',3,'begin_password_reset').ok);
 check('confirmation without begin denied',!m.credentialAction(a,'staff-a',3,'confirm_password_reset','verified_complete').ok);
 check('begin reset locks existing admission',m.credentialAction(a,'staff-a',3,'begin_password_reset').ok&&!m.authorize(s,fresh,six));
 check('reset pending blocks login',!m.login(s,six).ok);check('unconfirmed provider reset stays locked',!m.credentialAction(a,'staff-a',4,'confirm_password_reset','unknown').ok&&!m.login(s,six).ok);
 check('ordinary enable cannot clear reset lock',!m.credentialAction(a,'staff-a',4,'enable').ok);check('duplicate begin denied',!m.credentialAction(a,'staff-a',4,'begin_password_reset').ok);
 check('confirmed reset invalidates admission',m.credentialAction(a,'staff-a',4,'confirm_password_reset','verified_complete').ok&&!m.authorize(s,fresh,six));
 const next=m.login(s,six).token;check('disable blocks existing session',m.credentialAction(a,'staff-a',5,'disable').ok&&!m.authorize(s,next,six));check('disabled login denied',!m.login(s,six).ok);check('reenable does not restore old session',m.credentialAction(a,'staff-a',6,'enable').ok&&!m.authorize(s,next,six));const last=m.login(s,six).token;m.logout(s,last);check('logout blocks session',!m.authorize(s,last,six));
 check('staff cannot view IP logs',m.readAudit(s)===null);check('admin logs bounded',m.readAudit(a).login.length<=5);check('audit no passwords',!JSON.stringify(m.readAudit(a)).includes('verified_complete'));time+=101;check('login history retention',m.readAudit(a).login.length===0);return r;
}
if(typeof module!=='undefined'&&module.exports)module.exports={createPolicy,parseIP,parseRule,runV021};
