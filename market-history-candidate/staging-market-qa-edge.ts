// MOCK-ONLY staging endpoint. No database, user lookup, production credentials or live data.
// Deployment injects a one-time capability digest and absolute expiry; default is closed.
const expiry=0;
const capabilityDigest='';
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
Deno.serve(async req=>{
 if(Date.now()>=expiry||!capabilityDigest||req.method!=='POST')return reply(404,{status:'closed'});
 const cap=req.headers.get('X-Market-QA-Capability')||'';
 if(!/^[a-f0-9]{64}$/.test(cap))return reply(403,{status:'forbidden'});
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cap))),b=>b.toString(16).padStart(2,'0')).join('');
 let mismatch=0;for(let i=0;i<64;i++)mismatch|=digest.charCodeAt(i)^capabilityDigest.charCodeAt(i);
 if(mismatch)return reply(403,{status:'forbidden'});
 const audience=req.headers.get('X-Market-QA-Fixture');
 if(audience!=='personal')return reply(403,{status:'forbidden'});
 const stamp=new Date(Date.now()-60000).toISOString();
 const row=(kind:string,code:string,unit:string,quote_currency:string,quote_type:string,region:unknown=null)=>({series:{kind,code,unit,quote_currency,quote_type,region},quote:{recorded_at:stamp,buy:'100',sell:'110',rate:'100',buy_change:'0',sell_change:'-1'},stale:false});
 return reply(200,{fixture:true,audience:'personal',payload:{result:1,data:{as_of:stamp,currencies:[row('currency','usd','unit','MMK','two_way')],gold:[row('myanmar_gold','16peye','kyattha','MMK','two_way')],world_gold:row('world_gold','xau','troy_ounce','USD','single'),petrol:{region:{code:'yangon'},items:[row('petrol','ron92','litre','MMK','single',{code:'yangon'})]}}}});
});