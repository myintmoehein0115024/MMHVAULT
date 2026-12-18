/* N10-A7.83: Account Security Center (authenticated users only).
   Never persists recovery words, TOTP secrets or JWTs in localStorage. */
(()=>{'use strict';
const $=id=>document.getElementById(id);
const root=$('mmhA783SecurityCenter');if(!root)return;
const API='https://vrypucmyrztxgiqhjspd.supabase.co/functions/v1/mmh-n10a783-phrase-verify';

// N10 signed-token staging, production RLS and owner-account login gates have passed.
// Enrollment is optional and requires explicit loss-risk and backup acknowledgments.
const N10A790_TOTP_ENROLLMENT_RELEASED=true;
const N10A790_HOLD='Authenticator setup is temporarily paused until recovery and finance protection checks are complete.';
const A783_STATIC_ZH={"ACCOUNT SECURITY":"账户安全","Refresh":"刷新","Login methods & recovery":"登录方式与账户恢复","Manage your existing account without creating a second wallet or transferring finance records.":"管理现有账户，不会创建第二个财务账户或迁移财务记录。","Username":"用户名","Existing email users can add a username and continue using their original password and data.":"邮箱用户可绑定用户名，继续使用原密码及全部原有数据。","Link a username":"绑定用户名","Permanent recovery key":"永久恢复密钥","10 words":"十个单词","Your permanent recovery key is verified, not stored as readable words.":"系统仅保存密钥校验值，不会以可读取的形式保存原始恢复词。","For your protection, the original ten words cannot be retrieved from their secure verifier. Enter the words you saved to verify them and re-create your QR code locally.":"原始恢复词无法从校验值中找回。请输入您保存的十个单词，验证后可在本机重新生成恢复二维码。","Your saved 10 words, in the original order":"请输入原有十词，顺序必须一致","Verify saved words":"验证恢复词","Save my QR":"保存二维码","Hide key":"隐藏密钥","This backup view automatically closes after one minute. Anyone with these words can log in.":"恢复词将于 60 秒后自动隐藏。持有这组恢复词的人可能使用它登录您的账户，请妥善保管。","Google account":"Google 账户","Link Google to this same account. Linking does not transfer assets or create a new finance UID.":"将 Google 账号关联到同一个账户，不会迁移资产或创建新 UID。","Connect Google":"关联 Google","Authenticator · Two-step verification":"身份验证器 · 双重验证","Use a time-based six-digit code for additional protection during sign-in.":"登录时使用动态六位验证码，进一步保护账户。","Before enabling: save a backup of your authenticator codes or setup on a second trusted device. If you lose your authenticator, the permanent 10-word key alone does not bypass the second step. Do not enable until you have a recovery plan.":"开启前，请备份验证器或配置第二台可信设备。如果丢失验证器，仅凭永久十词无法跳过第二步验证。请确认有恢复方案后再开启。","I understand this second-step recovery limitation.":"我已理解双重验证的账户恢复限制。","Set up Authenticator":"设置身份验证器","Scan the QR with Google Authenticator or a compatible app. Do not share this QR or setup secret.":"使用 Google Authenticator 或其他兼容应用扫描二维码，不要分享二维码或设置密钥。","Manual setup key":"手动设置密钥","Six-digit code":"六位动态验证码","Verify & enable":"验证并开启","Cancel":"取消","Remove authenticator":"解绑身份验证器","Removing the last factor reduces account protection. Type REMOVE to confirm.":"移除最后一个验证器将降低账户安全性。请输入 REMOVE 确认。","Confirm removal":"确认解绑","Sign in to manage account security.":"登录后即可管理账户安全。"};
const A783_DYNAMIC_ZH={"Not linked":"未绑定","Permanent ten-word recovery is available to username-only accounts.":"永久十词恢复功能适用于纯用户名账户。","Your original 10-word key remains valid. The original words cannot be retrieved from their secure verifier.":"原始十词密钥仍然有效，但无法从安全校验值中还原原文。","Connected to this account":"已关联本账户","Not connected":"未关联","Google connected":"已关联 Google","Authenticator enabled":"已启用身份验证器","Not enabled":"未启用","Two-step verification is active for this session.":"本次会话已通过双重验证。","Verify your six-digit code at sign-in to manage this factor.":"请在登录时完成六位验证码验证后再管理此验证器。","Use Google Authenticator or another TOTP app. After binding, a six-digit code is required on new sign-ins.":"支持 Google Authenticator 等标准 TOTP 应用，绑定后登录需验证六位动态码。","Security details updated.":"安全信息已更新。","Sign in to view account security, or try again after refreshing.":"请登录后查看账户安全，或刷新页面重试。","Temporarily unavailable":"暂时不可用","Some security details are temporarily unavailable. Other verified controls remain usable.":"部分安全信息暂时不可用，其他已验证的功能仍可使用。","Save the authenticator secret or configure a second trusted device before enabling two-step verification.":"启用双重验证前，请安全备份验证器密钥或在第二台可信设备配置验证器。","Account session could not be verified. Please sign in again or refresh.":"账户会话验证失败，请重新登录或刷新页面。","Please sign in before linking a username.":"请先登录再绑定用户名。","Google is already connected.":"Google 已绑定。","Opening Google authorization. Your original finance account will stay the same.":"正在前往 Google 授权，原财务账户不会变更。","Unable to link Google. Account linking may require enabling identity linking in authentication settings. No finance data was changed.":"Google 关联未完成。可能需要在认证设置中开放身份关联，财务数据未被修改。","Enter your existing ten words in the original order.":"请输入原始十个单词，并保持原有顺序。","Saved words verified. Backup view will close automatically after 60 seconds.":"恢复词验证通过，60 秒后自动隐藏。","The recovery words could not be verified. Check the order.":"恢复词验证失败，请检查单词及顺序。","Please confirm that you understand the backup requirements before enabling two-step verification.":"开启双重验证前，请先确认已了解备份要求。","Already enrolled":"已经绑定","Could not start authenticator setup. Please check the account and try again.":"无法开始验证器设置，请检查账户后重试。","Scan this QR with Google Authenticator, then enter its six-digit code. Do not share this secret.":"请扫描二维码并输入六位动态码，切勿分享设置密钥。","Enter a six-digit authenticator code.":"请输入六位动态验证码。","Authenticator enabled. New sign-ins will require a six-digit code.":"验证器已启用，后续登录需要六位动态码。","Could not verify this code. Check your device time and try a new code.":"验证码无效，请检查设备时间并输入新的验证码。","Authenticator setup cancelled.":"已取消验证器设置。","To remove your authenticator, enter REMOVE below. Only the verified owner can continue.":"解绑验证器请输入 REMOVE，只有已验证的账户所有者可以继续。","Complete two-step verification before removing an authenticator.":"解绑前请先完成双重验证。","Unable to remove the authenticator.":"无法解绑验证器。","Authenticator removed.":"已解绑验证器。"};
Object.assign(A783_STATIC_ZH,{"Show setup key":"显示设置密钥","Hide setup key":"隐藏设置密钥","I have backed up this authenticator secret securely or configured it on a second trusted device. I understand that losing it may lock me out of my account.":"我已安全备份验证器密钥，或已在第二台可信设备设置验证器。我明白丢失验证器可能导致无法登录。"});
Object.assign(A783_STATIC_ZH,{"Show words":"显示恢复词","Hide words":"隐藏恢复词","Recovery words stay hidden while typing. Show only in private.":"输入时默认隐藏恢复词，仅在私人环境中显示。"});
Object.assign(A783_STATIC_ZH,{"Authenticator setup is temporarily paused until recovery and finance protection checks are complete.":"账户恢复及财务数据安全验收期间，暂缓开放新的身份验证器绑定。"});
function a783IsZh(){return (localStorage.getItem('mmhvault_language_v3363')||document.documentElement.lang||'').toLowerCase().startsWith('zh');}
function a783Text(en){return a783IsZh()?(A783_DYNAMIC_ZH[en]||A783_STATIC_ZH[en]||en):en;}
const totpSetup=$('mmhA783TotpSetup');
if(totpSetup&&!$('mmhA783TotpBackupConfirmed')){
 const backupLabel=document.createElement('label');backupLabel.className='mmh-a783-label mmh-n10-backup-confirm';
 const backupBox=document.createElement('input');backupBox.type='checkbox';backupBox.id='mmhA783TotpBackupConfirmed';
 const backupText=document.createElement('span');backupText.textContent='I have backed up this authenticator secret securely or configured it on a second trusted device. I understand that losing it may lock me out of my account.';backupLabel.append(backupBox,backupText);
 const confirmButton=$('mmhA783TotpConfirm');confirmButton?.parentElement?.before(backupLabel);
}
const a783FixedNodes=[];
root.querySelectorAll('h3,p,b,strong,span,button,label').forEach(el=>{
  const en=el.textContent.trim();
  if(!Object.prototype.hasOwnProperty.call(A783_STATIC_ZH,en))return;
  const textNode=[...el.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.nodeValue.trim());
  if(el.children.length&&(!textNode||el.children.length>1))return;
  a783FixedNodes.push({el,en,node:el.children.length?textNode:null});
});
const a783Placeholders=[];
root.querySelectorAll('[placeholder]').forEach(el=>{
  const en=el.getAttribute('placeholder');
  if(en==='word1 word2 word3 … word10'||en==='000000'||en==='REMOVE')a783Placeholders.push({el,en});
});
function a783RenderLanguage(){
  a783FixedNodes.forEach(({el,en,node})=>{
    const translated=a783Text(en);
    if(node){node.nodeValue=' '+translated;}else{el.textContent=translated;}
  });
  a783Placeholders.forEach(({el,en})=>el.placeholder=a783IsZh()?(en==='word1 word2 word3 … word10'?'按顺序输入十个单词':en):en);
  document.querySelectorAll('[data-mmh-a783-dynamic-en]').forEach(el=>{
    el.textContent=a783Text(el.dataset.mmhA783DynamicEn);
  });
}
function a783Action(id,en){const el=$(id);if(el){el.dataset.mmhA783DynamicEn=en;el.textContent=a783Text(en);}}
window.addEventListener('mmhvault-language-change',a783RenderLanguage);
document.addEventListener('click',event=>{
 if(event.target.closest('.language-choice-v3363'))setTimeout(a783RenderLanguage,0);
});

let owner='',busy=false,pendingFactor='',pendingSecret='',pendingOwner='',pendingTimer=null,pendingHiddenAt=0,pendingQrNodes=[],factorId='',verifiedPhrase='',clearTimer=null,usernameOnly=false;
function client(){return typeof db!=='undefined'?db:null;}
function label(id,v){const el=$(id);if(el){el.dataset.mmhA783DynamicEn=v;el.textContent=a783Text(v);}}
function hideKey(){verifiedPhrase='';$('mmhA783KeyDisplay').hidden=true;$('mmhA783KeyQr').replaceChildren();$('mmhA783KeyWords').replaceChildren();$('mmhA783Phrase').value='';$('mmhA783Phrase').type='password';$('mmhA783PhraseToggle').setAttribute('aria-pressed','false');a783Action('mmhA783PhraseToggle','Show words');if(clearTimer)clearTimeout(clearTimer);}
function clearMfa(){pendingSecret='';pendingFactor='';pendingOwner='';pendingHiddenAt=0;pendingQrNodes=[];clearTimeout(pendingTimer);pendingTimer=null;if($('mmhA783TotpBackupConfirmed'))$('mmhA783TotpBackupConfirmed').checked=false;$('mmhA783TotpSetup').hidden=true;$('mmhA783TotpSetup').classList.remove('mmh-r31-masked');$('mmhA783TotpQr').replaceChildren();$('mmhA783TotpSecret').textContent='';$('mmhA783TotpSecret').hidden=true;$('mmhA783TotpCode').value='';}
// R31: keep pending enrollment in memory only for a short background visit.
const R31_BACKGROUND_LIMIT=300000;
async function expirePendingMfa(){if(busy){clearTimeout(pendingTimer);pendingTimer=setTimeout(()=>{if(pendingFactor&&pendingHiddenAt&&Date.now()-pendingHiddenAt>=R31_BACKGROUND_LIMIT)void expirePendingMfa();},1000);return;}const id=pendingFactor,expected=pendingOwner;clearMfa();if(!id||!expected)return;status('Authenticator setup cancelled.');try{const {user}=await verifiedUser();if(user.id===expected)await client().auth.mfa.unenroll({factorId:id});}catch(_){}}
function maskPendingMfa(){if(!pendingFactor)return;$('mmhA783TotpSetup').classList.add('mmh-r31-masked');const qr=$('mmhA783TotpQr');if(qr.childNodes.length){pendingQrNodes=[...qr.childNodes];qr.replaceChildren();}$('mmhA783TotpSecret').textContent='';$('mmhA783TotpSecret').hidden=true;if(!pendingHiddenAt)pendingHiddenAt=Date.now();clearTimeout(pendingTimer);pendingTimer=setTimeout(()=>{if(document.hidden&&pendingFactor)void expirePendingMfa();},Math.max(0,R31_BACKGROUND_LIMIT-(Date.now()-pendingHiddenAt)));}
async function resumePendingMfa(){if(!pendingFactor)return;clearTimeout(pendingTimer);pendingTimer=null;const id=pendingFactor,expected=pendingOwner;if(pendingHiddenAt&&Date.now()-pendingHiddenAt>=R31_BACKGROUND_LIMIT){void expirePendingMfa();return;}try{const {user}=await verifiedUser();if(id!==pendingFactor)return;if(user.id!==expected){clearMfa();return;}if(pendingHiddenAt&&Date.now()-pendingHiddenAt>=R31_BACKGROUND_LIMIT){void expirePendingMfa();return;}if(document.hidden){maskPendingMfa();return;}pendingHiddenAt=0;if(pendingQrNodes.length){$('mmhA783TotpQr').replaceChildren(...pendingQrNodes);pendingQrNodes=[];}$('mmhA783TotpSecret').textContent=pendingSecret;$('mmhA783TotpSecret').hidden=false;$('mmhA783TotpSetup').classList.remove('mmh-r31-masked');}catch{if(id===pendingFactor){clearMfa();status('Account session could not be verified. Please sign in again or refresh.');}}}
async function cancelPendingMfa(){const id=pendingFactor;clearMfa();if(!id)return true;try{const r=await client().auth.mfa.unenroll({factorId:id});return !r.error}catch(_){return false}}
function displayTotpQr(totp){
 const holder=$('mmhA783TotpQr');holder.replaceChildren();
 if(typeof QRCode==='function' && String(totp.uri||'').startsWith('otpauth://')){
  new QRCode(holder,{text:totp.uri,width:188,height:188,colorDark:'#132335',colorLight:'#fff',correctLevel:QRCode.CorrectLevel.M});return;
 }
 const code=String(totp.qr_code||''),comma=code.indexOf(',');
 let src='';
 if(code.startsWith('data:image/svg+xml')&&comma>0){const body=code.slice(comma+1);src=body.trimStart().startsWith('<svg')?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(body):code;}
 else if(code.trimStart().startsWith('<svg'))src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(code);
 if(!src)throw Error('QR generation unavailable');
 const img=document.createElement('img');img.src=src;img.alt='Authenticator QR';img.width=188;img.height=188;holder.append(img);
}
function status(t){label('mmhA783Status',t);const open=document.querySelector('body > .mmh-n10-modal-overlay:not([hidden]) .mmh-n10-modal-status');if(open)open.textContent=a783Text(t);}
function resetSensitiveState(){
 usernameOnly=false;factorId='';
 $('mmhA783Recovery').hidden=true;$('mmhA783BindUsername').hidden=true;
 $('mmhA783TotpStart').hidden=true;$('mmhA783TotpRemove').hidden=true;
 $('mmhA783TotpRemoveConfirm').hidden=true;
 $('mmhA783TotpStart').disabled=true;
 $('mmhA783TotpConsent').disabled=true;
 $('mmhA783TotpReleaseNotice').hidden=false;
 $('mmhA783LinkGoogle').disabled=true;
 label('mmhA783UsernameStatus','—');label('mmhA783GoogleStatus','—');label('mmhA783TotpStatus','—');
}
async function verifiedUser(){
 const c=client();if(!c)throw Error('Authentication is unavailable');
 const {data,error}=await c.auth.getUser();if(error||!data?.user?.id||data.user.is_anonymous)throw Error('Please sign in');
 const {data:session,error:e}=await c.auth.getSession();
 if(e||session?.session?.user?.id!==data.user.id||!session.session.access_token)throw Error('Session needs refreshing');
 return {user:data.user,jwt:session.session.access_token};
}
async function api(action,extra={}){
 const a=await verifiedUser();
 const r=await fetch(API,{method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json',Authorization:'Bearer '+a.jwt},body:JSON.stringify({action,...extra})});
 const d=await r.json().catch(()=>({code:'unavailable'}));
 return {ok:r.ok,body:d};
}
async function refresh(){
 if(busy)return;
 try{
   const {user}=await verifiedUser();
   if(owner&&owner!==user.id){hideKey();clearMfa();}
   owner=user.id;
   // Do not let a temporary failure in one service disable independent,
   // Auth-verified Google and MFA controls, or claim the user signed out.
   const results=await Promise.allSettled([
     api('status'),client().auth.getUserIdentities(),
     client().auth.mfa.listFactors(),client().auth.mfa.getAuthenticatorAssuranceLevel()
   ]);
   if(owner!==user.id)return;
   const [sr,ir,fr,ar]=results.map(x=>x.status==='fulfilled'?x.value:null);
   let incomplete=false;
   if(sr?.ok&&sr.body?.code==='account_status'&&typeof sr.body.username_only==='boolean'){
     const profile=sr.body;
     usernameOnly=profile.username_only===true;
     const name=typeof profile.username==='string'?profile.username:'';
     label('mmhA783UsernameStatus',name?'@'+name:'Not linked');
     $('mmhA783BindUsername').hidden=!!name;
     $('mmhA783Recovery').hidden=!usernameOnly;
     label('mmhA783RecoveryStatus',usernameOnly
       ?'Your original 10-word key remains valid. The original words cannot be retrieved from their secure verifier.'
       :'Permanent ten-word recovery is available to username-only accounts.');
   }else{
     incomplete=true;usernameOnly=false;
     $('mmhA783BindUsername').hidden=true;$('mmhA783Recovery').hidden=true;
     label('mmhA783UsernameStatus','Temporarily unavailable');
   }
   if(ir&&!ir.error&&Array.isArray(ir.data?.identities)){
     const google=ir.data.identities.some(x=>x.provider==='google');
     label('mmhA783GoogleStatus',google?'Connected to this account':'Not connected');
     $('mmhA783LinkGoogle').disabled=google;
     a783Action('mmhA783LinkGoogle',google?'Google connected':'Connect Google');
   }else{
     incomplete=true;$('mmhA783LinkGoogle').disabled=true;
     label('mmhA783GoogleStatus','Temporarily unavailable');
   }
   // Failed factor inventory is never interpreted as no enrollment.
   if(fr&&!fr.error&&Array.isArray(fr.data?.totp)){
     const verified=fr.data.totp.find(f=>f.status==='verified');
     factorId=verified?.id||'';
     label('mmhA783TotpStatus',verified?'Authenticator enabled':'Not enabled');
     $('mmhA783TotpStart').hidden=!!verified;
     $('mmhA783TotpStart').disabled=!verified&&!N10A790_TOTP_ENROLLMENT_RELEASED;
     $('mmhA783TotpConsent').disabled=!verified&&!N10A790_TOTP_ENROLLMENT_RELEASED;
     $('mmhA783TotpReleaseNotice').hidden=!!verified||N10A790_TOTP_ENROLLMENT_RELEASED;
     $('mmhA783TotpRemove').hidden=!verified;
     const level=ar&&!ar.error?ar.data?.currentLevel:null;
     $('mmhA783TotpRemove').disabled=!!verified&&level!=='aal2';
     label('mmhA783TotpHelp',verified
       ?(level==='aal2'?'Two-step verification is active for this session.':'Verify your six-digit code at sign-in to manage this factor.')
       :(!N10A790_TOTP_ENROLLMENT_RELEASED?N10A790_HOLD:'Use Google Authenticator or another TOTP app. After binding, a six-digit code is required on new sign-ins.'));
     if(!ar||ar.error)incomplete=true;
   }else{
     incomplete=true;factorId='';
     $('mmhA783TotpStart').hidden=true;$('mmhA783TotpStart').disabled=true;
     $('mmhA783TotpRemove').hidden=true;$('mmhA783TotpRemove').disabled=true;
     $('mmhA783TotpConsent').disabled=true;
     label('mmhA783TotpStatus','Temporarily unavailable');
   }
   status(incomplete?'Some security details are temporarily unavailable. Other verified controls remain usable.':'Security details updated.');
 }catch(_){
   hideKey();clearMfa();resetSensitiveState();
   status('Account session could not be verified. Please sign in again or refresh.');
 }
}
$('mmhA783Refresh').addEventListener('click',()=>void refresh());
$('mmhA783BindUsername').addEventListener('click',async()=>{
 try{await verifiedUser();location.assign('username-setup.html?v=10.781.4');}catch{status('Please sign in before linking a username.');}
});
$('mmhA783LinkGoogle').addEventListener('click',async()=>{
 if(busy)return;busy=true;
 try{
   const {user}=await verifiedUser();
   const existing=await client().auth.getUserIdentities();
   if(existing.error)throw existing.error;
   if((existing.data?.identities||[]).some(x=>x.provider==='google')){status('Google is already connected.');return}
   const aal=await client().auth.mfa.getAuthenticatorAssuranceLevel();
   if(aal.error||(aal.data?.nextLevel==='aal2'&&aal.data?.currentLevel!=='aal2'))throw Error('Complete two-step verification first.');
   sessionStorage.setItem('mmh_a783_google_link_expected_uid',user.id);
   status('Opening Google authorization. Your original finance account will stay the same.');
   const {error}=await client().auth.linkIdentity({provider:'google',options:{redirectTo:'https://mmhvault.com/app.html?google_link=1'}});
   if(error)throw error;
 }catch(_){
   sessionStorage.removeItem('mmh_a783_google_link_expected_uid');
   status('Unable to link Google. Account linking may require enabling identity linking in authentication settings. No finance data was changed.');
 }finally{busy=false;}
});
$('mmhA783PhraseToggle').addEventListener('click',()=>{
 const input=$('mmhA783Phrase'),button=$('mmhA783PhraseToggle');
 const visible=input.type==='password';
 input.type=visible?'text':'password';
 button.setAttribute('aria-pressed',String(visible));
 a783Action('mmhA783PhraseToggle',visible?'Hide words':'Show words');
});
$('mmhA783KeyVerify').addEventListener('click',async()=>{
 if(busy)return;const raw=$('mmhA783Phrase').value.trim().toLowerCase().replace(/\s+/g,' ');
 if(raw.split(' ').length!==10){status('Enter your existing ten words in the original order.');return}
 busy=true;
 try{
  const r=await api('verify_saved_phrase',{phrase:raw});
  if(!r.ok||r.body?.verified!==true)throw Error('invalid');
  verifiedPhrase=raw;hideKey();verifiedPhrase=raw;
  const list=$('mmhA783KeyWords');list.replaceChildren();
  raw.split(' ').forEach((w,i)=>{const el=document.createElement('div');el.className='mmh-a783-word';el.textContent=String(i+1).padStart(2,'0')+'  '+w;list.append(el)});
  const qr=$('mmhA783KeyQr');qr.replaceChildren();
  if(typeof QRCode==='function'){
   const name=$('mmhA783UsernameStatus').textContent.replace(/^@/,'');
   new QRCode(qr,{text:'MMHVAULT-RECOVERY-V1\nUSERNAME:'+name+'\nPHRASE:'+raw,width:186,height:186,colorDark:'#000',colorLight:'#fff',correctLevel:QRCode.CorrectLevel.L});
  }
  $('mmhA783KeyDisplay').hidden=false;$('mmhA783Phrase').value='';
  clearTimer=setTimeout(hideKey,60000);
  status('Saved words verified. Backup view will close automatically after 60 seconds.');
 }catch(_){hideKey();status('The recovery words could not be verified. Check the order.');}
 finally{busy=false;}
});
$('mmhA783KeyHide').addEventListener('click',hideKey);
$('mmhA783KeySaveQr').addEventListener('click',()=>{
 if(!verifiedPhrase)return;
 const qr=$('mmhA783KeyQr'),canvas=qr.querySelector('canvas'),img=qr.querySelector('img');
 const src=canvas?.toDataURL('image/png')||img?.src;if(!src)return;
 const a=document.createElement('a');a.href=src;a.download='MMHVAULT-Private-Recovery-QR.png';document.body.append(a);a.click();a.remove();
});
$('mmhA783TotpStart').addEventListener('click',async()=>{
 if(!N10A790_TOTP_ENROLLMENT_RELEASED){status(N10A790_HOLD);return;}
 if(busy)return;
 if(!$('mmhA783TotpConsent')?.checked){status('Please confirm that you understand the backup requirements before enabling two-step verification.');return}
 busy=true;
 try{
  const {user:enrollmentUser}=await verifiedUser();
  if(pendingFactor)return;
  const existing=await client().auth.mfa.listFactors();
  if(existing.error||existing.data?.totp?.some(x=>x.status==='verified'))throw Error('Already enrolled');
  for(const factor of (existing.data?.totp||[]).filter(x=>x.status==='unverified')){const r=await client().auth.mfa.unenroll({factorId:factor.id});if(r.error)throw Error('Pending factor cleanup failed');}
  const {data,error}=await client().auth.mfa.enroll({factorType:'totp',friendlyName:'MMHVAULT Authenticator'});
  if(error||!data?.id||!data?.totp?.qr_code)throw error||Error('Enrollment unavailable');
  pendingFactor=data.id;pendingSecret=data.totp.secret||'';pendingOwner=enrollmentUser.id;
  displayTotpQr(data.totp);
  $('mmhA783TotpSecret').textContent=document.hidden?'':pendingSecret;
  $('mmhA783TotpSecret').hidden=document.hidden;
  $('mmhA783TotpSetup').hidden=false;
  if(document.hidden)maskPendingMfa();
  else {const scroll=$('mmhA783TotpSetup').closest('.mmh-n10-modal-scroll');if(scroll)scroll.scrollTop=0;}
  status('Scan this QR with Google Authenticator, then enter its six-digit code. Do not share this secret.');
 }catch(_){status('Could not start authenticator setup. Please check the account and try again.');}
 finally{busy=false;}
});
$('mmhA783TotpConfirm').addEventListener('click',async()=>{
 if(busy||!pendingFactor||document.hidden||$('mmhA783TotpSetup').classList.contains('mmh-r31-masked'))return;
 if(!$('mmhA783TotpBackupConfirmed')?.checked){status('Save the authenticator secret or configure a second trusted device before enabling two-step verification.');return}
 const code=$('mmhA783TotpCode').value.trim();if(!/^\d{6}$/.test(code)){status('Enter a six-digit authenticator code.');return}
 busy=true;
 try{
  const {data:challenge,error:challengeError}=await client().auth.mfa.challenge({factorId:pendingFactor});
  if(challengeError||!challenge?.id)throw challengeError||Error('challenge_failed');
  const {error}=await client().auth.mfa.verify({factorId:pendingFactor,challengeId:challenge.id,code});
  if(error)throw error;
  clearMfa();status('Authenticator enabled. New sign-ins will require a six-digit code.');
  setTimeout(()=>void refresh(),0);
 }catch(_){status('Could not verify this code. Check your device time and try a new code.');}
 finally{busy=false;$('mmhA783TotpCode').value='';}
});
$('mmhA783TotpCancel').addEventListener('click',async()=>{
 const ok=await cancelPendingMfa();status(ok?'Authenticator setup cancelled.':'Unable to cancel setup; refresh before retrying.');
});
$('mmhA783TotpRemove').addEventListener('click',()=>{
 $('mmhA783TotpRemoveConfirm').hidden=false;
 status('To remove your authenticator, enter REMOVE below. Only the verified owner can continue.');
});
$('mmhA783TotpRemoveNow').addEventListener('click',async()=>{
 if($('mmhA783TotpRemoveText').value!=='REMOVE'||!factorId)return;
 const aal=await client().auth.mfa.getAuthenticatorAssuranceLevel();
 if(aal.error||aal.data?.currentLevel!=='aal2'){status('Complete two-step verification before removing an authenticator.');return}
 const {error}=await client().auth.mfa.unenroll({factorId});if(error){status('Unable to remove the authenticator.');return}
 $('mmhA783TotpRemoveText').value='';$('mmhA783TotpRemoveConfirm').hidden=true;status('Authenticator removed.');void refresh();
});
document.addEventListener('visibilitychange',()=>{if(document.hidden){hideKey();maskPendingMfa();}else if(pendingFactor)void resumePendingMfa();});
window.addEventListener('pagehide',()=>{hideKey();if(pendingFactor)void cancelPendingMfa();else clearMfa();});
// Modal-only interaction: keep the existing original controls in the same
// owner-authenticated DOM subtree. Do not clone sensitive inputs or create a
// second stateful form, and never render recovery words in the summary cards.
const sections=[...root.querySelectorAll('.mmh-a783-section')];
const modalStyle=document.createElement('style');
modalStyle.id='mmh-n10-account-security-modal-css';
modalStyle.textContent=`
/* Body portal avoids transformed/clipped Settings ancestors, Mac Safari and PWA. */
body > .mmh-n10-modal-overlay[hidden]{display:none!important}
body > .mmh-n10-modal-overlay:not([hidden]){
 position:fixed!important;inset:0!important;width:100vw!important;height:100dvh!important;
 z-index:2147483000!important;display:flex!important;align-items:center!important;
 justify-content:center!important;box-sizing:border-box!important;
 padding:max(16px,env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left))!important;
 margin:0!important;background:rgba(2,10,21,.84)!important;
 backdrop-filter:blur(20px)!important;-webkit-backdrop-filter:blur(20px)!important;
 overflow:hidden!important;isolation:isolate!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-card{
 width:min(600px,100%)!important;max-height:calc(100dvh - 32px)!important;
 box-sizing:border-box!important;overflow:hidden!important;
 display:flex!important;flex-direction:column!important;flex:0 1 auto!important;
 border:1px solid rgba(224,186,119,.42)!important;border-radius:24px!important;
 background:linear-gradient(145deg,rgba(21,51,75,.99),rgba(4,20,37,.99) 85%)!important;
 box-shadow:0 26px 98px rgba(0,0,0,.72), inset 0 1px rgba(255,255,255,.10)!important;
 color:#e7f2fd!important;position:relative!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-header{
 display:flex!important;align-items:center!important;justify-content:space-between!important;
 gap:12px!important;padding:18px 20px!important;flex-shrink:0!important;
 border-bottom:1px solid rgba(187,206,218,.16)!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-heading{
 font-family:inherit!important;font-size:18px!important;font-weight:850!important;
 line-height:1.3!important;color:#f4d296!important;margin:0!important;
 overflow-wrap:anywhere!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-close{
 border-radius:12px!important;border:1px solid rgba(222,185,119,.38)!important;
 color:#f5d597!important;background:rgba(16,42,63,.82)!important;
 font-size:23px!important;line-height:1!important;
 width:40px!important;height:40px!important;flex:0 0 40px!important;cursor:pointer!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll{
 flex:1 1 auto!important;min-height:0!important;box-sizing:border-box!important;
 overflow-y:auto!important;overflow-x:hidden!important;
 overscroll-behavior:contain!important;scrollbar-width:thin!important;
 padding:18px 20px 22px!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll > *{max-width:100%!important;min-width:0!important}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll p{
 font-size:13px!important;line-height:1.7!important;
 color:#b8ccdc!important;margin:4px 0 14px!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll .mmh-a783-note{
 padding:13px 14px!important;background:rgba(204,161,91,.10)!important;
 border:1px solid rgba(226,184,118,.23)!important;border-radius:12px!important;
 color:#e8cda0!important;line-height:1.65!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll .mmh-a783-label{
 display:block!important;font-size:12px!important;font-weight:700!important;
 color:#d6e4f2!important;margin:12px 0 7px!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll input:not([type=checkbox]){
 width:100%!important;max-width:100%!important;min-width:0!important;
 box-sizing:border-box!important;padding:12px 14px!important;border-radius:12px!important;
 background:rgba(1,21,36,.82)!important;border:1px solid rgba(140,181,211,.30)!important;
 color:#f1f6ff!important;font-size:14px!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll input[type=checkbox]{
 appearance:auto!important;display:inline-block!important;width:17px!important;
 height:17px!important;min-width:17px!important;min-height:17px!important;
 vertical-align:middle!important;accent-color:#edc787!important;margin-right:7px!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll .mmh-a783-actions{
 display:flex!important;gap:9px!important;flex-wrap:wrap!important;margin:14px 0!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll button{
 max-width:100%!important;cursor:pointer!important;padding:11px 14px!important;
 background:rgba(34,73,99,.78)!important;color:#f6d596!important;
 border:1px solid rgba(198,174,130,.34)!important;border-radius:11px!important;
 font-size:12px!important;font-weight:750!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll button.primary{
 background:linear-gradient(110deg,#d9ad67,#f8d998)!important;
 color:#12253a!important;border-color:transparent!important;
}
body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll button:disabled{opacity:.48!important;cursor:not-allowed!important}
body > .mmh-n10-modal-overlay .mmh-a789-phrase-field,
body > .mmh-n10-modal-overlay .mmh-a783-secret{
 display:flex!important;align-items:center!important;gap:8px!important;min-width:0!important;
}
body > .mmh-n10-modal-overlay .mmh-a789-phrase-field input{flex:1 1 auto!important;width:auto!important}
body > .mmh-n10-modal-overlay .mmh-a789-phrase-field button{flex-shrink:0!important}
body > .mmh-n10-modal-overlay .mmh-a783-words{
 display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;
 gap:8px!important;margin:14px 0!important;
}
body > .mmh-n10-modal-overlay .mmh-a783-word{
 padding:9px 11px!important;border:1px solid rgba(182,199,218,.26)!important;
 border-radius:10px!important;background:rgba(15,53,73,.75)!important;
 overflow-wrap:anywhere!important;color:#e9d098!important;font-size:13px!important;
}
body > .mmh-n10-modal-overlay .mmh-a783-qr,
body > .mmh-n10-modal-overlay .mmh-a783-totp-qr{
 display:flex!important;justify-content:center!important;max-width:100%!important;
 margin:12px auto!important;
}
body > .mmh-n10-modal-overlay .mmh-a783-qr canvas,
body > .mmh-n10-modal-overlay .mmh-a783-totp-qr img{max-width:100%!important;height:auto!important}
body > .mmh-n10-modal-overlay .mmh-n10-modal-status{
 flex:0 0 auto!important;padding:12px 20px 16px!important;
 border-top:1px solid rgba(212,191,155,.17)!important;
 white-space:normal!important;color:#edd09e!important;
 font-size:12px!important;line-height:1.55!important;overflow-wrap:anywhere!important;
}
body.mmh-n10-account-modal-open{overflow:hidden!important}
@media(max-width:600px){
 body > .mmh-n10-modal-overlay:not([hidden]){padding:12px!important}
 body > .mmh-n10-modal-overlay .mmh-n10-modal-card{max-height:calc(100dvh - 24px)!important;border-radius:18px!important}
 body > .mmh-n10-modal-overlay .mmh-n10-modal-header{padding:14px 15px!important}
 body > .mmh-n10-modal-overlay .mmh-n10-modal-scroll{padding:12px 15px 18px!important}
 body > .mmh-n10-modal-overlay .mmh-n10-modal-status{padding:11px 15px 14px!important}
 body > .mmh-n10-modal-overlay .mmh-n10-modal-heading{font-size:16px!important}
 body > .mmh-n10-modal-overlay .mmh-a789-phrase-field{flex-wrap:wrap!important}
}
`;
document.head.append(modalStyle);
const modalOverlays=new Map();
for(const section of sections){
 const title=section.querySelector(':scope > .mmh-a783-title');if(!title)continue;
 const overlay=document.createElement('div');overlay.className='mmh-n10-modal-overlay';overlay.hidden=true;
 overlay.setAttribute('role','presentation');
 const card=document.createElement('div');card.className='mmh-n10-modal-card';
 card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');card.setAttribute('aria-labelledby','mmhN10ModalHeading'+modalOverlays.size);
 const header=document.createElement('div');header.className='mmh-n10-modal-header';
 const heading=document.createElement('h4');heading.className='mmh-n10-modal-heading';heading.id='mmhN10ModalHeading'+modalOverlays.size;
 const close=document.createElement('button');close.type='button';close.className='mmh-n10-modal-close';
 close.setAttribute('aria-label','Close');close.textContent='×';
 const scroll=document.createElement('div');scroll.className='mmh-n10-modal-scroll';
 const message=document.createElement('div');message.className='mmh-n10-modal-status';message.setAttribute('role','status');message.setAttribute('aria-live','polite');
 for(const child of [...section.children])if(child!==title)scroll.append(child);
 header.append(heading,close);card.append(header,scroll,message);overlay.append(card);document.body.append(overlay);
 modalOverlays.set(section,{overlay,heading,close,message});
 close.addEventListener('click',()=>collapse(section));
 overlay.addEventListener('click',e=>{if(e.target===overlay)collapse(section)});
}
function collapse(section){
 const info=modalOverlays.get(section);
 const wasOpen=section.classList.contains('mmh-a785-open');
 section.classList.remove('mmh-a785-open');
 section.querySelector(':scope > .mmh-a783-title')?.setAttribute('aria-expanded','false');
 if(info)info.overlay.hidden=true;
 if(!sections.some(s=>s.classList.contains('mmh-a785-open')))document.body.classList.remove('mmh-n10-account-modal-open');
 if(section.id==='mmhA783Recovery')hideKey();
 if(info?.overlay.querySelector('#mmhA783TotpSetup')&&pendingFactor)void cancelPendingMfa();
 if(wasOpen&&info?.overlay.contains(document.activeElement))section.querySelector(':scope > .mmh-a783-title')?.focus({preventScroll:true});
}
sections.forEach(section=>{
 const title=section.querySelector(':scope > .mmh-a783-title'),info=modalOverlays.get(section);
 if(!title||!info)return;
 title.tabIndex=0;title.setAttribute('role','button');title.setAttribute('aria-haspopup','dialog');title.setAttribute('aria-expanded','false');
 const toggle=()=>{
  const opening=!section.classList.contains('mmh-a785-open');
  sections.forEach(other=>collapse(other));
  if(!opening)return;
  section.classList.add('mmh-a785-open');title.setAttribute('aria-expanded','true');
  info.heading.textContent=title.querySelector('b')?.textContent||'Account security';
  info.close.setAttribute('aria-label',a783IsZh()?'关闭':'Close');
  info.message.textContent=$('mmhA783Status')?.textContent||'';
  info.overlay.hidden=false;document.body.classList.add('mmh-n10-account-modal-open');
  info.close.focus({preventScroll:true});
 };
 title.addEventListener('click',toggle);
 title.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle()}});
});
document.addEventListener('keydown',e=>{
 const active=sections.find(section=>section.classList.contains('mmh-a785-open'));
 if(!active)return;
 if(e.key==='Escape'){e.preventDefault();e.stopPropagation();collapse(active);return;}
 if(e.key!=='Tab')return;
 const overlay=modalOverlays.get(active)?.overlay;
 const focusable=[...(overlay?.querySelectorAll('button:not([disabled]):not([hidden]),a[href],input:not([disabled]):not([hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')||[])].filter(el=>el.getClientRects().length>0);
 if(!focusable.length){e.preventDefault();return}
 const first=focusable[0],last=focusable[focusable.length-1];
 if(e.shiftKey&&(document.activeElement===first||!overlay.contains(document.activeElement))){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&(document.activeElement===last||!overlay.contains(document.activeElement))){e.preventDefault();first.focus()}
});
const settingsPage=$('settings');let wasVisible=false;
function onPageChange(){
 const sec=$('stPage_security');
 const visible=!!(settingsPage?.classList.contains('active')&&(sec?!sec.hidden:true));
 if(wasVisible&&!visible){hideKey();if(pendingFactor)void cancelPendingMfa();else clearMfa();sections.forEach(collapse)}
 if(!wasVisible&&visible)void refresh();
 wasVisible=visible;
}
if(settingsPage){new MutationObserver(onPageChange).observe(settingsPage,{attributes:true,subtree:true,attributeFilter:['class','hidden']});if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',onPageChange,{once:true});else onPageChange();}
a783RenderLanguage();
if(client()){
 client().auth.onAuthStateChange((event)=>{if(['SIGNED_IN','SIGNED_OUT','TOKEN_REFRESHED'].includes(event))setTimeout(()=>{if(event==='SIGNED_OUT'){owner='';hideKey();clearMfa();resetSensitiveState();status('Sign in to manage account security.');}else void refresh()},0)});
 setTimeout(refresh,400);
}
})();

/* R78: history section and detail presentation; authoritative history source remains disabled. */
(()=>{'use strict';
function init(){
const settings=document.getElementById('settings'),page=document.getElementById('stPage_sessions'),root=document.getElementById('mmhR52SessionsBody');
if(!settings||!page||!root||root.dataset.ready)return;
root.dataset.ready='1';
const c=typeof db!=='undefined'?db:null;
const strings={
 en:{title:'Active sessions',password:'Password',passwordDesc:'Password, sign-in methods and recovery',desc:'View signed-in sessions',back:'‹ Back',thisDevice:'This device',others:'Other active sessions',current:'Current session',login:'Signed in',last:'Last session refresh',unknown:'Unknown',loading:'Loading login sessions…',empty:'No other active sessions.',error:'Session list is temporarily unavailable. Reopen this page to try again.',unverified:'Sign in and complete any required two-step verification first.',note:'Each row represents a login session, not necessarily a separate physical device.'},
 zh:{title:'登录会话',password:'密码',passwordDesc:'密码、登录方式与账户恢复',desc:'查看已登录会话',back:'‹ 返回',thisDevice:'当前设备',others:'其他活跃会话',current:'当前会话',login:'登录时间',last:'最近会话刷新',unknown:'未知',loading:'正在加载登录会话…',empty:'没有其他活跃会话。',error:'登录会话列表暂不可用，请重新进入此页面。',unverified:'请先登录并完成所需的双重验证。',note:'每项代表一次登录会话，不一定对应独立的实体设备。'},
 my:{title:'ဝင်ရောက်ထားသော စက်များ',password:'စကားဝှက်',passwordDesc:'စကားဝှက်၊ ဝင်ရောက်နည်းနှင့် အကောင့်ပြန်လည်ရယူခြင်း',desc:'ဝင်ရောက်ထားသော စက်များကို ကြည့်ရန်',back:'‹ နောက်သို့',thisDevice:'လက်ရှိစက်',others:'အခြားဝင်ရောက်မှုများ',current:'လက်ရှိဝင်ရောက်မှု',login:'ဝင်ရောက်ချိန်',last:'နောက်ဆုံး session အသစ်ပြုလုပ်ချိန်',unknown:'မသိရှိပါ',loading:'ဝင်ရောက်မှုစာရင်းကို ရယူနေသည်…',empty:'အခြားဝင်ရောက်မှု မရှိပါ။',error:'ဝင်ရောက်မှုစာရင်းကို ယာယီမရနိုင်ပါ။ ဤစာမျက်နှာကို ပြန်ဖွင့်ကြည့်ပါ။',unverified:'အကောင့်ဝင်ပြီး လိုအပ်သော နှစ်ဆင့်အတည်ပြုမှုကို ပြီးစီးပါ။',note:'စာရင်းတစ်ခုစီသည် ဝင်ရောက်မှုတစ်ခုဖြစ်ပြီး သီးခြားစက်တစ်လုံးစီဖြစ်ရန် မလိုပါ။'}
};
Object.assign(strings.en,{details:'Session details',openDetails:'View session details',os:'Operating system',browser:'Browser',ip:'Recorded session IP',region:'Country / region',unavailable:'Not available',networkNote:'The recorded session IP may change during refresh. It is not a live location. Country / region is not available yet.',sessionStatus:'Session status',otherSession:'Other active session',close:'Close',revokeNote:'Signing out an individual remote session is not available yet.'});
Object.assign(strings.zh,{details:'登录会话详情',openDetails:'查看会话详情',os:'操作系统',browser:'浏览器',ip:'会话记录 IP',region:'国家 / 地区',unavailable:'暂不可用',networkNote:'会话记录 IP 可能随刷新更新，并非实时位置。国家及地区暂不可用。',sessionStatus:'会话状态',otherSession:'其他活跃会话',close:'关闭',revokeNote:'暂不支持单独退出远程会话。'});
Object.assign(strings.my,{details:'ဝင်ရောက်မှု အသေးစိတ်',openDetails:'ဝင်ရောက်မှု အသေးစိတ်ကြည့်ရန်',os:'လည်ပတ်မှုစနစ်',browser:'ဘရောက်ဇာ',ip:'မှတ်တမ်းတင်ထားသော session IP',region:'နိုင်ငံ / ဒေသ',unavailable:'မရရှိနိုင်သေးပါ',networkNote:'မှတ်တမ်းတင်ထားသော session IP သည် refresh လုပ်စဉ် ပြောင်းလဲနိုင်ပြီး လက်ရှိတည်နေရာ မဟုတ်ပါ။ နိုင်ငံ / ဒေသကို မရရှိနိုင်သေးပါ။',sessionStatus:'ဝင်ရောက်မှု အခြေအနေ',otherSession:'အခြား လက်ရှိဝင်ရောက်မှု',close:'ပိတ်ရန်',revokeNote:'အခြားစက်တစ်ခုကို သီးခြားထွက်ရန် မရနိုင်သေးပါ။'});
function lang(){let l=document.documentElement.lang||'en';try{l=localStorage.getItem('mmhvault_language_v3363')||l}catch{}return l.startsWith('zh')?'zh':/^(my|mm)/.test(l)?'my':'en'}
const t=k=>strings[lang()][k]||strings.en[k];
Object.assign(strings.en,{history:'Signed-out sessions',historyUnavailable:'Session history is not available yet.',historyEmpty:'No recorded signed-out sessions.',signedOut:'Signed out',endedAt:'Signed-out time'});
Object.assign(strings.zh,{history:'已退出会话',historyUnavailable:'历史会话记录暂不可用。',historyEmpty:'暂无已退出会话记录。',signedOut:'已退出',endedAt:'退出时间'});
Object.assign(strings.my,{history:'ထွက်ထားသော session များ',historyUnavailable:'ယခင် session မှတ်တမ်းကို မရရှိနိုင်သေးပါ။',historyEmpty:'ထွက်ထားသော session မှတ်တမ်း မရှိပါ။',signedOut:'ထွက်ပြီး',endedAt:'ထွက်ခဲ့သည့်အချိန်'});
Object.assign(strings.en,{noIpNote:'Recorded IP and estimated country are not available for this session.',ipOnlyNote:'Recorded session IP may change during refresh. Country estimation is temporarily unavailable.'});
Object.assign(strings.zh,{noIpNote:'此会话的记录 IP 和估算国家暂不可用。',ipOnlyNote:'会话记录 IP 可能随刷新更新，国家估算暂不可用。'});
Object.assign(strings.my,{noIpNote:'ဤ session ၏ မှတ်တမ်း IP နှင့် ခန့်မှန်းနိုင်ငံကို မရရှိနိုင်သေးပါ။',ipOnlyNote:'မှတ်တမ်းတင်ထားသော IP သည် refresh လုပ်စဉ် ပြောင်းလဲနိုင်ပါသည်။ နိုင်ငံခန့်မှန်းချက်ကို ယာယီမရနိုင်ပါ။'});
function networkNoteKey(row){return row.country_code?'countryNote':row.session_ip?'ipOnlyNote':'noIpNote'}
Object.assign(strings.en,{countryChecking:'Estimating country…',countryNote:'Approximate location based on the recorded session IP, not a live location. VPNs and proxies may affect the result.',countrySource:'IP Geolocation by DB-IP'});
Object.assign(strings.zh,{countryChecking:'正在估算国家…',countryNote:'根据会话记录 IP 估算地区，并非实时位置。VPN 或代理可能影响结果。',countrySource:'IP 地区数据由 DB-IP 提供'});
Object.assign(strings.my,{countryChecking:'နိုင်ငံကို ခန့်မှန်းနေသည်…',countryNote:'မှတ်တမ်းတင်ထားသော IP အရ ခန့်မှန်းထားသည့် တည်နေရာဖြစ်ပြီး လက်ရှိတည်နေရာ မဟုတ်ပါ။ VPN သို့မဟုတ် proxy ကြောင့် ရလဒ် ပြောင်းလဲနိုင်ပါသည်။',countrySource:'IP တည်နေရာဒေတာ — DB-IP'});
Object.assign(strings.en,{province:'Estimated province / state',city:'Estimated city',cityChecking:'Estimating city…',cityScope:'City estimates cover 11 Southeast Asian countries. Names may be in English.',cityOutside:'City estimates currently cover 11 Southeast Asian countries only.',cityUnavailable:'City estimate unavailable. Country and recorded IP are still shown.'});
Object.assign(strings.zh,{province:'估算省 / 州',city:'估算城市',cityChecking:'正在估算城市…',cityScope:'城市估算覆盖东南亚 11 国，地名可能为英文。',cityOutside:'目前仅支持东南亚 11 国的城市估算。',cityUnavailable:'城市暂不可估算，国家及会话记录 IP 仍可查看。'});
Object.assign(strings.my,{province:'ခန့်မှန်း ပြည်နယ် / ဒေသ',city:'ခန့်မှန်း မြို့',cityChecking:'မြို့ကို ခန့်မှန်းနေသည်…',cityScope:'အရှေ့တောင်အာရှ ၁၁ နိုင်ငံအတွက် မြို့ကို ခန့်မှန်းနိုင်သည်။ နေရာအမည်များသည် အင်္ဂလိပ်လို ဖြစ်နိုင်သည်။',cityOutside:'လက်ရှိတွင် အရှေ့တောင်အာရှ ၁၁ နိုင်ငံအတွက်သာ မြို့ကို ခန့်မှန်းနိုင်သည်။',cityUnavailable:'မြို့ကို ယာယီ မခန့်မှန်းနိုင်ပါ။ နိုင်ငံနှင့် မှတ်တမ်းတင်ထားသော IP ကို ကြည့်နိုင်သေးသည်။'});
// R99: remains false until every protected route rejects stale credentials and HTTPS acceptance passes.
const remoteTerminationReleaseVerified=false;
const r99SessionIdValid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
// R100: JWT decoding here is only a correlation key for the local account/session, never authorization.
function r100SessionKey(session){
 try{
  if(!session?.user?.id||typeof session.access_token!=='string')return null;
  const parts=session.access_token.split('.');if(parts.length!==3)return null;
  const payload=parts[1].replace(/-/g,'+').replace(/_/g,'/');
  const claim=JSON.parse(atob(payload.padEnd(Math.ceil(payload.length/4)*4,'=')));
  if(claim.sub!==session.user.id||!r99SessionIdValid(claim.session_id))return null;
  return session.user.id+':'+claim.session_id.toLowerCase();
 }catch{return null}
}
function r100Revoked(result){return result?.error?.code==='PT401'&&result.error.message==='MMH_SESSION_REVOKED'}
function r100StartSessionMonitor(client){
 // The monitor and R99 controls stay off until the shared backend release is explicitly accepted.
 if(!remoteTerminationReleaseVerified||!client)return;
 let timer=null,busy=false,active=true,lastCheck=0;
 const canCheck=()=>active&&!document.hidden&&navigator.onLine!==false;
 const clearTimer=()=>{if(timer!==null)clearTimeout(timer);timer=null};
 const schedule=(delay=45000)=>{clearTimer();if(canCheck())timer=setTimeout(()=>{timer=null;void check()},delay)};
 async function check(){
  if(busy||!canCheck())return;
  busy=true;lastCheck=Date.now();
  try{
   const before=await client.auth.getSession();
   if(before.error||!canCheck())return;
   const original=r100SessionKey(before.data?.session);if(!original)return;
   // Only a definitive server revocation code triggers local sign-out.
   // A timeout, general 401/403, missing endpoint, or offline state must not log out a valid device.
   const result=await client.rpc('mmh_r100_session_alive');
   if(!r100Revoked(result))return;
   const after=await client.auth.getSession();
   if(after.error||r100SessionKey(after.data?.session)!==original||!canCheck())return;
   // Existing account guard hides private DOM; do not perform global/others sign-out.
   if(typeof mmhP947GuardV947==='function')mmhP947GuardV947('switch');
   await client.auth.signOut({scope:'local'});
   const local=await client.auth.getSession();
   if(!local.error&&!local.data?.session&&typeof window.mmhVaultSignOutCleanupV1239==='function')
     window.mmhVaultSignOutCleanupV1239('remote-session-revoked');
  }catch{/* Existing auth lifecycle handles transient failures; retry only while foreground and online. */}
  finally{busy=false;schedule()}
 }
 function wake(){if(!canCheck()){clearTimer();return}if(!busy)schedule(Math.max(0,3000-(Date.now()-lastCheck)))}
 document.addEventListener('visibilitychange',wake);
 window.addEventListener('focus',wake);window.addEventListener('online',wake);
 window.addEventListener('offline',clearTimer);
 window.addEventListener('pagehide',()=>{active=false;clearTimer()});
 window.addEventListener('pageshow',()=>{active=true;wake()});
 // Defer auth calls outside the Supabase auth-state callback.
 client.auth.onAuthStateChange((event)=>{if(event==='SIGNED_IN'||event==='TOKEN_REFRESHED')setTimeout(wake,0);else if(event==='SIGNED_OUT')clearTimer()});
 wake();
}
r100StartSessionMonitor(c);
Object.assign(strings.en,{terminate:'Terminate session',terminateConfirm:'Confirm sign out',terminatePrompt:'This device will need to sign in again. Your other sessions stay signed in.',terminateCancel:'Cancel',terminating:'Signing out…',terminated:'Device signed out.',terminateFailed:'Sign-out could not be confirmed. Reopen Active sessions to check the device.'});
Object.assign(strings.zh,{terminate:'退出此设备',terminateConfirm:'确认退出',terminatePrompt:'此设备需要重新登录，其他设备不受影响。',terminateCancel:'取消',terminating:'正在退出…',terminated:'设备已退出。',terminateFailed:'无法确认退出结果，请重新打开登录会话检查设备。'});
Object.assign(strings.my,{terminate:'ဤစက်မှ ထွက်ရန်',terminateConfirm:'ထွက်ရန် အတည်ပြုပါ',terminatePrompt:'ဤစက်တွင် ပြန်လည်ဝင်ရောက်ရပါမည်။ အခြားစက်များ မထိခိုက်ပါ။',terminateCancel:'မလုပ်တော့ပါ',terminating:'ထွက်နေသည်…',terminated:'စက်မှ ထွက်ပြီးပါပြီ။',terminateFailed:'ထွက်ခြင်းကို အတည်မပြုနိုင်ပါ။ ဝင်ရောက်ထားသော စက်များကို ပြန်ဖွင့်၍ စစ်ဆေးပါ။'});
const cityPilotCountries=new Set('BN KH ID LA MY MM PH SG TH TL VN'.split(' '));
const countryCodes=new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
const countryLookupReleaseVerified=false; // R77: do not enable before hosted MMDB and owner-scoped API acceptance.
const localCountryCandidate=true; // R90 isolated branch: local public data only; no country API enabled.
function countryCode(row,hasIp){return countryLookupReleaseVerified&&hasIp&&typeof row.session_ip==='string'&&row.session_ip.length>0&&row.country_source==='db-ip-country-lite'&&typeof row.country_code==='string'&&countryCodes.has(row.country_code)?row.country_code:null}
const countryNamesMy=Object.freeze({MM:'မြန်မာ',TH:'ထိုင်း',SG:'စင်ကာပူ',MY:'မလေးရှား',CN:'တရုတ်',JP:'ဂျပန်',KR:'တောင်ကိုရီးယား',KP:'မြောက်ကိုရီးယား',IN:'အိန္ဒိယ',ID:'အင်ဒိုနီးရှား',VN:'ဗီယက်နမ်',PH:'ဖိလစ်ပိုင်',LA:'လာအို',KH:'ကမ္ဘောဒီးယား',BD:'ဘင်္ဂလားဒေ့ရှ်',US:'အမေရိကန် ပြည်ထောင်စု',GB:'ယူနိုက်တက်ကင်းဒမ်း',AU:'ဩစတြေးလျ',CA:'ကနေဒါ',NZ:'နယူးဇီလန်',HK:'ဟောင်ကောင်',TW:'ထိုင်ဝမ်',AE:'အာရပ်စော်ဘွားများ ပြည်ထောင်စု',DE:'ဂျာမနီ',FR:'ပြင်သစ်',IT:'အီတလီ',RU:'ရုရှား'});
function countryLabel(code,locale,unavailable){
 if(!countryCodes.has(code))return unavailable;
 if(locale==='my'&&countryNamesMy[code])return countryNamesMy[code];
 try{const names=new Intl.DisplayNames([locale],{type:'region',fallback:'none'});const name=names.of(code);if(!name)return code;if(locale==='my'&&!/^my(?:-|$)/.test(names.resolvedOptions().locale))return code;return name}catch{return code}
}
function deviceIcon(os){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'24',height:'24',fill:'none',stroke:'currentColor','stroke-width':'1.6','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false',class:'mmh-r37-device-icon'}))svg.setAttribute(k,v);
 const rect=(x,y,w,h,r)=>{const n=document.createElementNS(ns,'rect');for(const [k,v] of Object.entries({x,y,width:w,height:h,rx:r}))n.setAttribute(k,v);svg.append(n)};
 const line=d=>{const n=document.createElementNS(ns,'path');n.setAttribute('d',d);svg.append(n)};
 if(['iPhone','Android'].includes(os)){rect(7,2,10,20,2);line('M10 18h4')}
 else if(os==='iPad'){rect(4,2,16,20,2);line('M11 19h2')}
 else if(['Windows','macOS','Linux'].includes(os)){rect(3,3,18,13,2);line('M12 16v4M8 21h8')}
 else {rect(5,5,14,14,3);line('M10 10a2 2 0 1 1 3 2l-1 1M12 16h.01')}
 return svg;
}


function el(tag,cls){const n=document.createElement(tag);if(cls)n.className=cls;return n}
const status=el('p','mmh-r52-note'),note=el('p','mmh-r52-note');
// R100: use the very same 48px brand mark and 62px rotating ring as the private workspace loader.
const sessionsLoader=el('div','mmh-r100-session-loader'),sessionsLoadRing=el('div','mmh-r100-session-ring'),sessionsLoadLogo=el('img','mmh-r100-session-logo');
sessionsLoadLogo.src='images/mmhvault-v2-auth-mark.webp';sessionsLoadLogo.width=48;sessionsLoadLogo.height=48;sessionsLoadLogo.alt='';
sessionsLoader.hidden=true;sessionsLoader.setAttribute('aria-hidden','true');sessionsLoadRing.append(sessionsLoadLogo);sessionsLoader.append(sessionsLoadRing);
status.setAttribute('role','status');status.setAttribute('aria-live','polite');
const currentGroup=el('section','mmh-r52-group'),currentHeading=el('h3'),currentList=el('div','mmh-r52-list mmh-r52-current');
const otherGroup=el('section','mmh-r52-group'),otherHeading=el('h3'),otherList=el('div','mmh-r52-list');
const historyGroup=el('section','mmh-r52-group'),historyHeading=el('h3'),historyList=el('div','mmh-r52-list');
// No authorized historical source exists yet. Never synthesize rows from active sessions or browser storage.
const historySourceVerified=false;
currentGroup.append(currentHeading,currentList);otherGroup.append(otherHeading,otherList);historyGroup.append(historyHeading,historyList);root.append(status,sessionsLoader,currentGroup,otherGroup,historyGroup,note);
const dialog=el('dialog','mmh-r54-dialog'),detailHead=el('div','mmh-r54-head'),detailTitle=el('h3'),detailClose=el('button','mmh-r54-close'),detailDevice=el('div','mmh-r54-device'),detailFields=el('dl','mmh-r54-fields'),detailNetwork=el('p','mmh-r52-note'),detailRevoke=el('p','mmh-r52-note'),detailSource=el('a','mmh-r52-note mmh-r64-source');
const terminationPanel=el('div','mmh-r99-termination'),terminationPrompt=el('p','mmh-r99-prompt'),terminationStatus=el('p','mmh-r99-status'),terminationButton=el('button','mmh-r99-danger'),terminationCancel=el('button','mmh-r99-cancel');
terminationPanel.hidden=true;terminationButton.type='button';terminationCancel.type='button';terminationStatus.setAttribute('role','status');terminationStatus.setAttribute('aria-live','polite');terminationPanel.append(terminationPrompt,terminationStatus,terminationButton,terminationCancel);
const detailCityNote=el('p','mmh-r52-note mmh-r94-city-note');
detailCityNote.hidden=true;detailCityNote.id='mmhR94CityNote';detailCityNote.setAttribute('role','status');detailCityNote.setAttribute('aria-live','polite');
detailSource.href='https://db-ip.com';detailSource.target='_blank';detailSource.rel='noopener noreferrer';detailSource.referrerPolicy='no-referrer';detailSource.hidden=true;
detailTitle.id='mmhR54DetailTitle';detailNetwork.id='mmhR58NetworkNote';dialog.setAttribute('aria-labelledby',detailTitle.id);dialog.setAttribute('aria-describedby',detailNetwork.id);detailClose.type='button';detailClose.textContent='×';detailHead.append(detailTitle,detailClose);dialog.append(detailHead,detailDevice,detailFields,detailNetwork,detailCityNote,detailSource,detailRevoke,terminationPanel);root.append(dialog);
const style=el('style');style.id='mmh-r52-sessions-style';style.textContent=`
html body #settings#settings.page.active #stPage_sessions:not([hidden]){padding-top:max(74px,env(safe-area-inset-top,0px))!important;scroll-margin-top:84px}
#mmhR52SessionsBody{display:grid;gap:20px;min-width:0;width:100%;box-sizing:border-box;color:var(--uv-text,inherit)}
#mmhR52SessionsBody [hidden]{display:none!important}
#mmhR52SessionsBody .mmh-r52-group{min-width:0;display:grid;gap:8px;margin:0;padding:0}
#mmhR52SessionsBody .mmh-r52-group h3{font-size:12px;font-weight:650;text-transform:uppercase;letter-spacing:.055em;color:var(--uv-muted,inherit);margin:0;padding:0 3px;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r52-list{min-width:0;overflow:hidden;border:1px solid var(--uv-line,#344052);border-radius:15px;background:var(--uv-card,transparent)}
#mmhR52SessionsBody .mmh-r52-current{border-color:var(--uv-accent,#9bb7fb)}
#mmhR52SessionsBody .mmh-r52-row{display:grid;grid-template-columns:42px minmax(0,1fr);align-items:start;gap:12px;padding:16px;min-width:0;box-sizing:border-box}
#mmhR52SessionsBody .mmh-r52-row+.mmh-r52-row{border-top:1px solid var(--uv-line,#344052)}
#mmhR52SessionsBody .mmh-r52-icon{width:42px;height:42px;display:grid;place-items:center;border-radius:12px;background:var(--uv-raised,transparent);color:var(--uv-accent,#9bb7fb)}
#mmhR52SessionsBody .mmh-r52-copy{min-width:0;display:grid;gap:5px;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r52-name-line{display:flex;justify-content:space-between;align-items:baseline;gap:5px 12px;flex-wrap:wrap;min-width:0}
#mmhR52SessionsBody .mmh-r52-name-line strong{font-size:16px;font-weight:650;min-width:0;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r52-badge{font-size:12px;color:var(--uv-accent,#9bb7fb);font-weight:650}
#mmhR52SessionsBody .mmh-r52-note{font-size:12px;line-height:1.6;color:var(--uv-muted,inherit);margin:0;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r52-list>.mmh-r52-note{padding:14px}
#mmhR52SessionsBody .mmh-r100-session-loader{display:grid;place-items:center;min-height:clamp(180px,54vh,560px);min-height:clamp(180px,54dvh,560px);padding:12px;box-sizing:border-box;width:100%;min-width:0}
#mmhR52SessionsBody .mmh-r100-session-ring{position:relative;display:grid;place-items:center;width:62px;height:62px;box-sizing:border-box;border-radius:50%}
#mmhR52SessionsBody .mmh-r100-session-logo{display:block;width:48px;height:48px;object-fit:contain;margin:0}
#mmhR52SessionsBody .mmh-r100-session-ring::after{content:"";position:absolute;inset:0;box-sizing:border-box;border:2px solid var(--uv-line,#344052);border-top-color:var(--uv-accent,#a9c0f1);border-right-color:var(--uv-accent,#a9c0f1);border-radius:50%;animation:mmhR5LogoSpin .95s linear infinite;pointer-events:none}
#mmhR52SessionsBody .mmh-r100-session-status-sr{position:absolute;width:1px;height:1px;margin:0;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(prefers-reduced-motion:reduce){#mmhR52SessionsBody .mmh-r100-session-ring::after{animation:none!important}}
@media(max-width:650px){html body #settings#settings.page.active #stPage_sessions:not([hidden]){padding-top:max(76px,env(safe-area-inset-top,0px))!important}#mmhR52SessionsBody{gap:16px}#mmhR52SessionsBody .mmh-r52-row{padding:12px;grid-template-columns:36px minmax(0,1fr);gap:10px}#mmhR52SessionsBody .mmh-r52-icon{width:36px;height:36px}}
#mmhR52SessionsBody button.mmh-r52-row{width:100%;border:0;border-radius:0;background:transparent;color:inherit;text-align:start;font:inherit;cursor:pointer;grid-template-columns:42px minmax(0,1fr) 20px;align-items:center}
#mmhR52SessionsBody button.mmh-r52-row:focus-visible{outline:2px solid var(--uv-accent,#9bb7fb);outline-offset:-3px}
#mmhR52SessionsBody .mmh-r54-arrow{font-size:22px;color:var(--uv-muted,inherit);text-align:center;line-height:1}
#mmhR52SessionsBody .mmh-r54-dialog{position:fixed;inset:0;margin:auto;padding:20px;box-sizing:border-box;width:min(480px,calc(100% - 28px));max-height:min(84vh,calc(100% - 32px));max-height:min(84dvh,calc(100% - 32px));overflow:auto;overscroll-behavior:contain;border-radius:20px;border:1px solid var(--uv-line,#344052);background:var(--uv-card,Canvas);color:var(--uv-text,CanvasText);box-shadow:0 18px 60px #0005}
#mmhR52SessionsBody .mmh-r54-dialog:not([open]){display:none!important}
#mmhR52SessionsBody .mmh-r54-dialog::backdrop{background:rgba(0,0,0,.52)}
#mmhR52SessionsBody .mmh-r54-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px}
#mmhR52SessionsBody .mmh-r54-head h3{font-size:18px;margin:0;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r54-close{display:grid;place-items:center;min-width:36px;min-height:36px;border:1px solid var(--uv-line,#344052);border-radius:10px;background:var(--uv-raised,transparent);color:inherit;font-size:24px;line-height:1;cursor:pointer}
#mmhR52SessionsBody .mmh-r54-device{display:flex;align-items:center;gap:12px;font-size:16px;font-weight:650;overflow-wrap:anywhere;margin-bottom:14px}
#mmhR52SessionsBody .mmh-r54-fields{display:grid;margin:0 0 14px}
#mmhR52SessionsBody .mmh-r54-field{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:10px;padding:11px 0;border-top:1px solid var(--uv-line,#344052);align-items:start;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r54-field dt{color:var(--uv-muted,inherit);font-size:13px}
#mmhR52SessionsBody .mmh-r54-field dd{margin:0;text-align:end;font-size:13px;font-weight:550}
#mmhR52SessionsBody .mmh-r54-dialog>.mmh-r52-note+.mmh-r52-note{margin-top:10px}
#mmhR52SessionsBody .mmh-r54-dialog{max-height:min(84dvh,calc(100dvh - max(16px,env(safe-area-inset-top,0px)) - max(16px,env(safe-area-inset-bottom,0px))));scrollbar-gutter:stable}
#mmhR52SessionsBody .mmh-r54-close{flex:none;min-width:44px;min-height:44px}
#mmhR52SessionsBody .mmh-r54-device{min-width:0}
#mmhR52SessionsBody .mmh-r54-device .mmh-r52-icon{flex:none}
#mmhR52SessionsBody .mmh-r54-close:focus-visible{outline:2px solid var(--uv-accent,#9bb7fb);outline-offset:2px}
#mmhR52SessionsBody .mmh-r54-device strong{min-width:0;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r54-field dt,#mmhR52SessionsBody .mmh-r54-field dd{min-width:0;overflow-wrap:anywhere;line-height:1.55}
#mmhR52SessionsBody .mmh-r64-source{display:block;margin:8px 0 10px;text-decoration:underline;text-underline-offset:2px;color:var(--uv-muted,inherit)}
#mmhR52SessionsBody .mmh-r94-city-note{margin-top:8px}
#mmhR52SessionsBody .mmh-r99-termination{display:grid;gap:10px;margin-top:18px;padding-top:14px;border-top:1px solid var(--uv-line,#344052)}
#mmhR52SessionsBody .mmh-r99-prompt,#mmhR52SessionsBody .mmh-r99-status{margin:0;font-size:14px;font-weight:600;line-height:1.6;overflow-wrap:anywhere}
#mmhR52SessionsBody .mmh-r99-danger,#mmhR52SessionsBody .mmh-r99-cancel{min-height:44px;width:100%;border-radius:11px;padding:10px 14px;box-sizing:border-box;font:inherit;font-weight:650;cursor:pointer}
#mmhR52SessionsBody .mmh-r99-danger{background:#b4232b;border:1px solid #b4232b;color:#fff}
#mmhR52SessionsBody .mmh-r99-cancel{border:1px solid var(--uv-line,#344052);color:inherit;background:var(--uv-raised,transparent)}
#mmhR52SessionsBody .mmh-r99-danger:focus-visible,#mmhR52SessionsBody .mmh-r99-cancel:focus-visible{outline:2px solid var(--uv-accent,#9bb7fb);outline-offset:2px}
#mmhR52SessionsBody .mmh-r99-danger:disabled,#mmhR52SessionsBody .mmh-r99-cancel:disabled{opacity:.6;cursor:wait}
#mmhR52SessionsBody .mmh-r58-ip dd{direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums;user-select:text;-webkit-user-select:text}
@media(max-width:400px){#mmhR52SessionsBody .mmh-r54-dialog{width:calc(100% - 20px);padding:14px}#mmhR52SessionsBody .mmh-r54-field{grid-template-columns:minmax(0,1fr);gap:4px;padding:9px 0}#mmhR52SessionsBody .mmh-r54-field dd{text-align:start}#mmhR52SessionsBody .mmh-r54-head{margin-bottom:12px}}
@media(max-width:650px){#mmhR52SessionsBody button.mmh-r52-row{grid-template-columns:36px minmax(0,1fr) 16px}#mmhR52SessionsBody .mmh-r54-dialog{padding:16px}}
@media(max-width:400px){#mmhR52SessionsBody .mmh-r54-dialog{padding:14px}}
`;document.head.append(style);
let version=0,rows=[],historyRows=[],historyLoaded=false,owner='',state='',loaded=false,wasVisible=false,loading=false,selected=null;
let detailCountryTicket=0,detailCountryPending=false,detailLocalCountry=null;
let detailCityState='idle',detailCityLocation=null;
let r99InventoryVerified=false,r99Confirming=false,r99Failure=false,r99Attempt=null;
function r99CanTerminate(row){return remoteTerminationReleaseVerified&&r99InventoryVerified&&!!owner&&loaded&&visible()&&row&&rows.includes(row)&&row.current_device===false&&r99SessionIdValid(row.session_id)}
function renderTermination(row){
 const allowed=!!r99CanTerminate(row),busy=!!r99Attempt;
 terminationPanel.hidden=!allowed;terminationPrompt.hidden=!r99Confirming;terminationCancel.hidden=!r99Confirming;
 terminationStatus.hidden=!r99Failure;terminationStatus.textContent=r99Failure?t('terminateFailed'):'';
 terminationPrompt.textContent=r99Confirming?sessionName(row)+' — '+t('terminatePrompt'):'';
 terminationButton.disabled=busy;terminationCancel.disabled=busy;detailClose.disabled=busy;
 terminationButton.textContent=t(busy?'terminating':r99Confirming?'terminateConfirm':'terminate');terminationCancel.textContent=t('terminateCancel');
 detailRevoke.hidden=isHistoryRow(row)||row.current_device||allowed;
}
async function requestTermination(){
 const row=selected;
 if(!r99CanTerminate(row)||!dialog.open||r99Attempt)return;
 if(!r99Confirming){r99Confirming=true;r99Failure=false;renderTermination(row);terminationCancel.focus();return}
 const attempt={version,owner,row};r99Attempt=attempt;r99Failure=false;renderTermination(row);
 const stillCurrent=()=>r99Attempt===attempt&&version===attempt.version&&owner===attempt.owner&&selected===row&&visible()&&dialog.open&&r99CanTerminate(row);
 try{
  const user=await c.auth.getUser();
  if(!stillCurrent())return;
  if(user.error||user.data?.user?.id!==attempt.owner||user.data.user.is_anonymous){clear('unverified');return}
  const result=await c.rpc('mmh_r99_terminate_other_session',{p_target:row.session_id});
  if(!stillCurrent())return;
  // Do not optimistically remove a row or treat an ambiguous result as success.
  if(result.error||result.data!==true){r99Failure=true;return}
  rows=rows.filter(entry=>entry.session_id!==row.session_id);
  r99Attempt=null;closeDetails();state='terminated';render();
 }catch{if(stillCurrent())r99Failure=true}
 finally{if(r99Attempt===attempt){r99Attempt=null;if(selected===row&&dialog.open)renderTermination(row)}}
}
terminationButton.addEventListener('click',()=>{void requestTermination()});
terminationCancel.addEventListener('click',()=>{if(r99Attempt)return;r99Confirming=false;r99Failure=false;if(selected){renderTermination(selected);terminationButton.focus()}});
function isHistoryRow(row){return historySourceVerified&&historyLoaded&&historyRows.includes(row)}
function isDisplayedRow(row){return rows.includes(row)||isHistoryRow(row)}
function visible(){return settings.classList.contains('active')&&!page.hidden&&!document.hidden}
function fmt(s){if(!s)return '—';const d=new Date(s);if(!Number.isFinite(d.getTime()))return '—';try{return new Intl.DateTimeFormat(lang()==='zh'?'zh-CN':lang()==='my'?'my-MM':'en',{dateStyle:'medium',timeStyle:'short'}).format(d)}catch{return d.toLocaleString()}}
function setText(node,value){if(node&&node.textContent!==value)node.textContent=value}
function navLabel(id,title,desc){
 const entry=settings.querySelector('[aria-controls="stPage_'+id+'"]'),sub=document.getElementById('stPage_'+id);
 setText(entry?.querySelector('.st-nav-name'),t(title));setText(entry?.querySelector('small'),t(desc));
 setText(sub?.querySelector('.st-page-head h2'),t(title));sub?.setAttribute('aria-label',t(title));
}
function safeName(value){return value&&value!=='Unknown'?value:t('unknown')}
function sessionName(row){return safeName(row.device_os)+' · '+safeName(row.browser)}
function resetCity(){detailCityState='idle';detailCityLocation=null;detailCityNote.hidden=true;detailCityNote.textContent=''}
function scrubDetails(){detailCountryTicket++;detailCountryPending=false;detailLocalCountry=null;resetCity();selected=null;detailDevice.replaceChildren();detailFields.replaceChildren();detailNetwork.textContent='';detailSource.textContent='';detailSource.hidden=true;detailRevoke.textContent='';detailRevoke.hidden=true;r99Confirming=false;r99Failure=false;r99Attempt=null;terminationPanel.hidden=true;detailClose.disabled=false}
function detailIsCurrent(row,ticket,expectedVersion,expectedOwner){
 return ticket===detailCountryTicket&&expectedVersion===version&&!!expectedOwner&&expectedOwner===owner&&selected===row&&loaded&&visible()&&dialog.open&&rows.includes(row);
}
function cityEligible(row){return !!owner&&rows.includes(row)&&!detailCountryPending&&cityPilotCountries.has(detailLocalCountry)&&typeof row.session_ip==='string'&&!!row.session_ip}
function closeDetails(){if(dialog.open)dialog.close();scrubDetails()}
function renderDetails(){
 if(!selected||!loaded||!visible()||!isDisplayedRow(selected)){closeDetails();return}
 const row=selected,historical=isHistoryRow(row),regionCode=row.country_code||detailLocalCountry;
 setText(detailTitle,t('details'));detailClose.setAttribute('aria-label',t('close'));detailClose.title=t('close');
 const glyph=el('span','mmh-r52-icon'),name=el('strong');glyph.append(deviceIcon(row.device_os));name.textContent=sessionName(row);detailDevice.replaceChildren(glyph,name);detailFields.replaceChildren();
 const eligible=!historical&&cityEligible(row);
 const location=eligible&&detailCityLocation?.country===detailLocalCountry?detailCityLocation:null;
 const cityValue=detailCountryPending?'—':eligible&&detailCityState==='pending'?t('cityChecking'):t('unavailable');
 const fields=[['sessionStatus',t(historical?'signedOut':row.current_device?'current':'otherSession')],['os',safeName(row.device_os)],['browser',safeName(row.browser)],['ip',row.session_ip||t('unavailable')],['region',detailCountryPending?t('countryChecking'):countryLabel(regionCode,lang(),t('unavailable'))]];
 if(!historical)fields.push(['province',location?.region||cityValue],['city',location?.city||cityValue]);
 fields.push(['login',fmt(row.signed_in_at)],['last',fmt(row.last_refresh_at)]);
 if(historical)fields.push(['endedAt',fmt(row.signed_out_at)]);
 for(const [key,value] of fields){const field=el('div','mmh-r54-field'+(key==='ip'?' mmh-r58-ip':'')),label=el('dt'),data=el('dd');label.textContent=t(key);data.textContent=value;field.append(label,data);detailFields.append(field)}
 detailCityNote.hidden=historical||!regionCode||detailCountryPending;
 setText(detailCityNote,detailCityNote.hidden?'':t(!eligible?'cityOutside':detailCityState==='unavailable'?'cityUnavailable':detailCityState==='pending'?'cityChecking':'cityScope'));
 setText(detailNetwork,t(detailCountryPending?'countryNote':networkNoteKey({...row,country_code:regionCode})));detailSource.hidden=!regionCode;setText(detailSource,regionCode?t('countrySource'):'');setText(detailRevoke,t('revokeNote'));detailRevoke.hidden=historical||row.current_device;renderTermination(row);
}
async function resolveLocalDetailCountry(row,ticket,expectedVersion,expectedOwner){
 let code=null;
 try{const mod=await import('./mmhvault-session-country-r90.mjs?v=10.790.7');if(detailIsCurrent(row,ticket,expectedVersion,expectedOwner))code=await mod.lookupCountry(row.session_ip)}catch{}
 // A late completion from another dialog/session must never render.
 if(!detailIsCurrent(row,ticket,expectedVersion,expectedOwner))return;
 detailCountryPending=false;detailLocalCountry=countryCodes.has(code)?code:null;
 // R97: only a verified, currently open eligible detail starts city estimation.
 // No city lookup on initial app/session-list load or for unsupported/missing addresses.
 if(cityEligible(row)){void resolveLocalDetailCity();return}
 renderDetails();
}
async function resolveLocalDetailCity(){
 const row=selected,ticket=detailCountryTicket,expectedVersion=version,expectedOwner=owner,expectedCountry=detailLocalCountry;
 if(!row||!detailIsCurrent(row,ticket,expectedVersion,expectedOwner)||!cityEligible(row)||detailCityState!=='idle'||detailCityLocation)return;
 detailCityState='pending';renderDetails();
 let result=null;
 try{
  const mod=await import('./mmhvault-session-city-r94.mjs?v=10.790.7');
  if(!detailIsCurrent(row,ticket,expectedVersion,expectedOwner)||!cityEligible(row)||detailLocalCountry!==expectedCountry)return;
  result=await mod.lookupCity(row.session_ip,expectedCountry);
 }catch{}
 if(!detailIsCurrent(row,ticket,expectedVersion,expectedOwner)||!cityEligible(row)||detailLocalCountry!==expectedCountry)return;
 detailCityLocation=result?.country===expectedCountry&&typeof result.region==='string'&&typeof result.city==='string'&&!!result.city?result:null;
 detailCityState=detailCityLocation?'ready':'unavailable';renderDetails();
}
function openDetails(row){if(!loaded||!visible()||!isDisplayedRow(row)||typeof dialog.showModal!=='function')return;
 const ticket=++detailCountryTicket;detailLocalCountry=null;resetCity();
 detailCountryPending=localCountryCandidate&&!!owner&&rows.includes(row)&&!row.country_code&&typeof row.session_ip==='string'&&!!row.session_ip;
 selected=row;renderDetails();try{dialog.showModal();detailClose.focus();if(detailCountryPending)void resolveLocalDetailCountry(row,ticket,version,owner)}catch{closeDetails()}}
detailClose.addEventListener('click',()=>{if(!r99Attempt)closeDetails()});
dialog.addEventListener('cancel',event=>{event.preventDefault();if(!r99Attempt)closeDetails()});
dialog.addEventListener('close',()=>{if(!dialog.open)scrubDetails()});
function render(){
 const isLoading=visible()&&state==='loading';
 sessionsLoader.hidden=!isLoading;
 status.classList.toggle('mmh-r100-session-status-sr',isLoading);
 // Keep translated status available to assistive technology; only the logo is visible while loading.
 note.hidden=!loaded;
 navLabel('sessions','title','desc');navLabel('security','password','passwordDesc');setText(page.querySelector('.st-back'),t('back'));
 setText(currentHeading,t('thisDevice'));setText(otherHeading,t('others'));setText(historyHeading,t('history'));setText(note,t('note'));setText(status,state?t(state):'');status.hidden=!state;
 currentList.replaceChildren();otherList.replaceChildren();historyList.replaceChildren();currentGroup.hidden=!loaded;otherGroup.hidden=!loaded;historyGroup.hidden=!historySourceVerified||!loaded||!visible();
 if(!visible()||!loaded){closeDetails();return}
 for(const row of [...rows,...(historySourceVerified&&historyLoaded?historyRows:[])]){
  const historical=isHistoryRow(row);
  const item=el('button','mmh-r52-row'),glyph=el('span','mmh-r52-icon'),copy=el('span','mmh-r52-copy'),nameLine=el('span','mmh-r52-name-line'),name=el('strong'),login=el('span','mmh-r52-note'),last=el('span','mmh-r52-note'),arrow=el('span','mmh-r54-arrow');
  item.type='button';item.setAttribute('aria-haspopup','dialog');item.setAttribute('aria-label',t('openDetails')+': '+sessionName(row)+' · '+fmt(row.signed_in_at));arrow.textContent='›';arrow.setAttribute('aria-hidden','true');item.addEventListener('click',()=>openDetails(row));
  glyph.append(deviceIcon(row.device_os));name.textContent=sessionName(row);nameLine.append(name);
  if(historical||row.current_device){const current=el('span','mmh-r52-badge');current.textContent=t(historical?'signedOut':'current');nameLine.append(current)}
  login.textContent=t('login')+': '+fmt(row.signed_in_at);last.textContent=t(historical?'endedAt':'last')+': '+fmt(historical?row.signed_out_at:row.last_refresh_at);
  copy.append(nameLine,login,last);
  if(row.country_code){const region=el('span','mmh-r52-note');region.textContent=t('region')+': '+countryLabel(row.country_code,lang(),t('unavailable'));copy.append(region)}item.append(glyph,copy,arrow);(historical?historyList:row.current_device?currentList:otherList).append(item);
 }
 if(!otherList.childElementCount){const empty=el('p','mmh-r52-note');empty.textContent=t('empty');otherList.append(empty)}
 if(!historyList.childElementCount){const empty=el('p','mmh-r52-note');empty.textContent=t(historySourceVerified&&historyLoaded?'historyEmpty':'historyUnavailable');historyList.append(empty)}
 if(dialog.open)renderDetails();
}
function clear(next=''){closeDetails();version++;r99InventoryVerified=false;owner='';rows=[];historyRows=[];historyLoaded=false;state=next;loaded=false;loading=false;render()}
async function load(){if(!visible()||loading)return;const seq=++version;r99InventoryVerified=false;rows=[];historyRows=[];historyLoaded=false;state='loading';loaded=false;loading=true;render();
 try{const user=await c.auth.getUser();if(seq!==version)return;if(user.error||!user.data?.user?.id||user.data.user.is_anonymous){state='unverified';return}
 const expected=user.data.user.id;owner=expected;
 let usingR99=remoteTerminationReleaseVerified;
 let result=await c.rpc(usingR99?'mmh_r99_list_login_devices':'mmh_r55_list_login_devices');if(seq!==version||!visible())return;
 let hasIp=true;
 if(usingR99&&result.error&&['PGRST202','42883'].includes(result.error.code)){
  // A read-only fallback is allowed, never a revoke fallback.
  usingR99=false;result=await c.rpc('mmh_r55_list_login_devices');if(seq!==version||!visible())return;
 }
 if(result.error&&['PGRST202','42883'].includes(result.error.code)){
  const beforeFallback=await c.auth.getUser();if(seq!==version||!visible())return;
  if(beforeFallback.error||beforeFallback.data?.user?.id!==expected){clear('unverified');return}
  hasIp=false;result=await c.rpc('mmh_r36_list_login_devices');if(seq!==version||!visible())return;
 }
 const after=await c.auth.getUser();if(seq!==version||!visible())return;if(after.error||after.data?.user?.id!==expected){clear('unverified');return}
 if(result.error){state=result.error.code==='42501'?'unverified':'error';return}
 if(!Array.isArray(result.data)||!result.data.every(r=>r&&typeof r.device_os==='string'&&typeof r.browser==='string'&&typeof r.current_device==='boolean'&&(!hasIp||r.session_ip===null||(typeof r.session_ip==='string'&&r.session_ip.length<=45&&/^[0-9a-fA-F:.]+$/.test(r.session_ip))))||result.data.filter(r=>r.current_device===true).length!==1){state='error';return}
 if(usingR99&&(!result.data.every(r=>r99SessionIdValid(r.session_id))||new Set(result.data.map(r=>r.session_id.toLowerCase())).size!==result.data.length)){state='error';return}
 r99InventoryVerified=usingR99;
 rows=result.data.map(r=>({device_os:r.device_os,browser:r.browser,current_device:r.current_device,signed_in_at:r.signed_in_at,last_refresh_at:r.last_refresh_at,session_ip:hasIp?r.session_ip:null,country_code:countryCode(r,hasIp),session_id:usingR99?r.session_id:null}));state='';loaded=true;
 }catch{if(seq===version)state='error'}finally{if(seq===version){loading=false;render()}}
}

function syncVisibility(){const next=visible();if(next===wasVisible)return;wasVisible=next;if(next){if(c)void load();else clear('error')}else clear()}
settings.querySelector('.mmh-session-actions-v1')?.addEventListener('click',event=>{if(event.target instanceof Element&&event.target.closest('button'))clear()},true);
window.addEventListener('mmhvault-language-change',render);window.addEventListener('languagechange',render);
const obs=new MutationObserver(syncVisibility);obs.observe(settings,{attributes:true,attributeFilter:['class']});obs.observe(page,{attributes:true,attributeFilter:['hidden']});
c?.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||(owner&&session?.user?.id!==owner)){clear('unverified');return}if(event==='SIGNED_IN'&&visible()&&!loaded&&!loading)setTimeout(()=>{if(visible()&&!loaded)void load()},0)});
window.addEventListener('pagehide',()=>{wasVisible=false;clear()});window.addEventListener('pageshow',syncVisibility);
document.addEventListener('visibilitychange',syncVisibility);
render();syncVisibility();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
