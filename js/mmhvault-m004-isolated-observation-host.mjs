/* M004 isolated observation host controller candidate. No network, DOM, storage, credential form or live adapter. Not imported by APP. Port must be independently reviewed and authorized; isolated flag is not security evidence. Port handles local user-mediated input, never chat. Failure stops, does not imply remote logout; separate bounded cleanup required. */
export function createM004ObservationHost({enabled=false,expiresAt,port,now=Date.now}={}){
  let stage='closed',busy=false,owner=null,session=null,token=null,factor=null,challenge=null,epoch=0,opened=false;
  const counts={login:0,factor:0,challenge:0,verify:0,observation:0};
  const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)&&!/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(x);
  const valid=()=>enabled===true&&Number.isFinite(expiresAt)&&Number.isFinite(now())&&now()<expiresAt&&expiresAt-now()<=30*60*1000;
  const snapshot=()=>Object.freeze({stage,busy,counts:Object.freeze({...counts}),cleanupUnconfirmed:opened&&stage!=='complete'});
  const wipe=()=>{owner=session=token=factor=challenge=null};
  const stop=()=>{if(stage==='complete')return snapshot();epoch++;wipe();stage='stopped';busy=false;try{port?.stop?.()}catch{}return snapshot()};
  const assert=(x)=>{if(!x)throw Error('closed')};
  const live=e=>assert(e===epoch&&valid());
  const usable=()=>port?.isolated===true&&['loginBeta','verifiedFactor','challenge','verify','observe','stop'].every(k=>typeof port[k]==='function');
  const bind=x=>{assert(x?.slot==='qa_v2_beta'&&uuid(x.owner)&&uuid(x.session)&&typeof x.accessToken==='string'&&x.accessToken.length>0&&x.accessToken.length<16000);};
  async function login(confirmed=false){
    if(stage!=='closed'||busy||confirmed!==true||!valid()||!usable())return snapshot();
    busy=true;stage='login';const e=epoch;
    try{
      counts.login++;opened=true;
      const x=await port.loginBeta();live(e);bind(x);assert(x.aal==='aal1');owner=x.owner;session=x.session;token=x.accessToken;
      counts.factor++;const f=await port.verifiedFactor(token);live(e);assert(f?.owner===owner&&f?.session===session&&f?.slot==='qa_v2_beta'&&uuid(f.factor)&&f.type==='totp'&&f.status==='verified');factor=f.factor;
      stage='mfa';busy=false;return snapshot();
    }catch{return stop()}finally{busy=false}
  }
  async function mfa(confirmed=false){
    if(stage!=='mfa'||busy||confirmed!==true)return snapshot();
    if(!valid())return stop();busy=true;const e=epoch;
    try{
      counts.challenge++;const c=await port.challenge(token,factor);live(e);assert(uuid(c?.id));challenge=c.id;
      counts.verify++;const x=await port.verify(token,factor,challenge);live(e);bind(x);assert(x.owner===owner&&x.session===session&&x.aal==='aal2'&&x.accessToken!==token);token=x.accessToken;factor=challenge=null;stage='ready';busy=false;return snapshot();
    }catch{return stop()}finally{busy=false}
  }
  async function observe(confirmed=false){
    if(stage!=='ready'||busy||confirmed!==true)return snapshot();
    if(!valid())return stop();busy=true;const e=epoch;
    try{
      counts.observation++;const x=await port.observe({owner,session,accessToken:token,expiresAt});live(e);
      assert(x?.status==='observed-session-not-found'&&x.reads===2&&x.signouts===1);
      wipe();opened=false;stage='complete';busy=false;return snapshot();
    }catch{return stop()}finally{busy=false}
  }
  return Object.freeze({login,mfa,observe,stop,snapshot});
}
