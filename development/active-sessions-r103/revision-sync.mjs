// R103 isolated foreground sync. No websocket data payloads. No network in hidden/offline state.
// Host getContext returns {key,owner,epoch}; key contains verified local session identity.
export function createRevisionSync({getContext,readRevision,refresh,canRun,isBusy=()=>false,onState=()=>{},onRevoked=()=>{},interval=60000,setTimer=setTimeout,clearTimer=clearTimeout,now=Date.now}){
 let timer=null,stopped=true,serial=0,running=false,baseline=null,lastStart=-Infinity;
 const contextKey=c=>c?.key&&c?.owner?String(c.key)+'|'+String(c.owner)+'|'+String(c.epoch):null;
 const clear=()=>{if(timer!==null)clearTimer(timer);timer=null;};
 const schedule=(ms=interval)=>{clear();if(!stopped&&canRun())timer=setTimer(()=>{timer=null;void tick()},ms)};
 async function tick(){
   if(stopped||!canRun()||running)return;
   if(isBusy()){schedule();return;}
   const context=getContext(),key=contextKey(context);if(!key){schedule();return;}
   const ticket=serial;running=true;lastStart=now();
   const current=()=>!stopped&&ticket===serial&&canRun()&&contextKey(getContext())===key;
   try{
     const r=await readRevision(context);
     if(!current())return;
     if(r?.error?.code==='PT401'&&r.error.message==='MMH_SESSION_REVOKED'){baseline=null;onState('revoked');onRevoked(context);stopped=true;return;}
     if(r?.error||typeof r?.data!=='string'||!/^\d+$/.test(r.data)){onState('unavailable');return;}
     if(baseline?.key!==key||baseline.revision!==r.data){
       if(isBusy()){onState('deferred');return;}
       const result=await refresh(context);
       if(!current())return;
       if(result?.ok!==true){onState('unavailable');return;}
       // Commit baseline only after successful refresh. A concurrent update changes the next revision.
       baseline={key,revision:r.data};
     }
     onState('checked');
   }catch{if(current())onState('unavailable');}
   finally{running=false;if(!stopped&&canRun())schedule();}
 }
 return {
  start(){if(stopped){stopped=false;serial++;baseline=null;}this.wake();},
  wake(){if(stopped||!canRun()){clear();return;}if(!running)schedule(Math.max(0,3000-(now()-lastStart)));},
  suspend(){serial++;clear();},
  stop(){stopped=true;serial++;clear();baseline=null;},
  get active(){return !stopped;}
 };
}
