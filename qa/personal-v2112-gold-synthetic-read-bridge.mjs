// QA only. No real network, credentials, database writes or authorization changes.
// This bridge is intentionally not a live Auth implementation.
const ORIGIN='http://127.0.0.1:8769';
const STAGING='https://ldivswlhtgmznzwhzsoi.supabase.co';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const tables=new Set(['transactions','investments','custom_investments','crypto_wallet_movements','personal_configuration','exchange_rates']);
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-MMH-QA':'synthetic-only'}});
export function createSyntheticReadBridge({owner,verifySession,clock=Date.now}={}){
 if(!UUID.test(owner||'')||typeof verifySession!=='function')throw Error('explicit test identity and verifier required');
 let active=true,checks=0;
 const deny=()=>json({message:'QA request denied'},403);
 async function handle({url,method='GET',authorization=''}={}){
  if(!active||method!=='GET')return deny();
  let u;try{u=new URL(url)}catch{return deny()}
  if(u.username||u.password||u.hash)return deny();
  if(u.origin===ORIGIN&&u.pathname==='/v1/public-market-reference'&&!u.search){
   const now=clock();if(!Number.isSafeInteger(now)||now<=1000)return deny();
   return json({version:1,fetchedAt:now,fx:null,gold:{source:'Gold API',symbol:'XAU',unit:'USD/troy oz',at:now-1000,price:2000}});
  }
  if(u.origin!==STAGING||!u.pathname.startsWith('/rest/v1/'))return deny();
  const table=u.pathname.slice('/rest/v1/'.length);
  if(!tables.has(table)||u.searchParams.getAll('user_id').length!==1||u.searchParams.get('user_id')!=='eq.'+owner||!/^Bearer [A-Za-z0-9_.-]+$/.test(authorization))return deny();
  let session;try{checks++;session=await verifySession(authorization)}catch{return deny()}
  if(!active||session?.subject!==owner||session?.issuer!==STAGING+'/auth/v1'||session?.aal!=='aal2'||session?.active!==true||!Number.isSafeInteger(session.expiresAt)||session.expiresAt<=clock())return deny();
  // Mock fixtures only. No upstream fetch function exists in this bridge.
  const common={user_id:owner};
  const data={transactions:[],custom_investments:[],crypto_wallet_movements:[],personal_configuration:[],exchange_rates:[{...common,usd_mmk:3500,usd_thb:35,usd_cny:7}],investments:[{...common,id:'00000000-0000-4000-8000-000000000001',asset:'Gold',symbol:'Gold',side:'BUY',quantity:2,weight_kyattha:2,amount:2000000,buy_price:1000000,market_price:1000000,fee:0,other_cost:0,inv_date:'2026-12-01'},{...common,id:'00000000-0000-4000-8000-000000000002',asset:'Gold',symbol:'Gold',side:'SELL',quantity:.5,weight_kyattha:.5,amount:500000,buy_price:1000000,market_price:1000000,fee:0,other_cost:0,inv_date:'2026-12-02'}]};
  return json(data[table]);
 }
 return Object.freeze({handle,revoke(){active=false},stats(){return {active,verificationCalls:checks}}});
}
