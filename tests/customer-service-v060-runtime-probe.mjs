// Offline public-vector runtime probe only. Never deploy as an authentication endpoint.
// Run with Deno and a reviewed frozen lockfile for the complete test.
const checks = [];
const assert = (name, condition) => {
  if (!condition) throw new Error(name);
  checks.push(name);
};
const bytes = s => Uint8Array.from(s.match(/../g) ?? [], x => parseInt(x, 16));
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const enc = new TextEncoder();
const publicKey = bytes('00'.repeat(32));
const publicIv = bytes('00'.repeat(12));
const publicPlain = bytes('00'.repeat(16));
const expected = 'cea7403d4d606b6e074ec5d3baf39d18d0d1c8a799996bf0265b98b5d48ab919';
const key = await crypto.subtle.importKey('raw', publicKey, 'AES-GCM', false, ['encrypt', 'decrypt']);
assert('key nonextractable', key.extractable === false);
const ct = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:publicIv,tagLength:128},key,publicPlain));
assert('AES-256-GCM public vector', hex(ct) === expected);
assert('AES-GCM decrypt', hex(new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:publicIv,tagLength:128},key,ct))) === hex(publicPlain));
// Second independent key and nonce, bound to synthetic staff/factor/key versions.
const fixtureKey = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const seed = enc.encode('public-fixture-factor-a');
const aad = enc.encode('cs-v056|a|1|2');
const wrapped = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},fixtureKey,seed));
assert('identity-bound decrypt', hex(new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},fixtureKey,wrapped))) === hex(seed));
async function rejected(data, context) {
  try { await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:context,tagLength:128},fixtureKey,data); return false; }
  catch { return true; }
}
assert('cross-staff rejection', await rejected(wrapped,enc.encode('cs-v056|b|1|2')));
assert('factor revision rejection', await rejected(wrapped,enc.encode('cs-v056|a|2|2')));
assert('key revision rejection', await rejected(wrapped,enc.encode('cs-v056|a|1|1')));
const damaged = wrapped.slice(); damaged[damaged.length-1] ^= 1;
assert('tamper rejection', await rejected(damaged,aad));
const args = typeof Deno !== 'undefined' ? Deno.args : process.argv.slice(2);
if (args.length === 1 && args[0] === '--envelope-only') {
  console.log(JSON.stringify({syntheticOnly:true,envelopePassed:checks.length,mfaExecuted:false,checks}));
} else {
  if (typeof Deno === 'undefined' || args.length !== 0) throw new Error('Full test requires Deno with frozen dependency lock; no other modes');
  // Candidate exact version, not production dependency approval.
  const { verify } = await import('npm:otplib@13.5.0');
  const secret = enc.encode('12345678901234567890'); // RFC 6238 public test seed
  const vectors = [[59,'94287082'],[1111111109,'07081804'],[1111111111,'14050471'],[1234567890,'89005924'],[2000000000,'69279037'],[20000000000,'65353130']];
  for (const [epoch,token] of vectors) {
    const r = await verify({secret,token,epoch,algorithm:'sha1',digits:8,period:30,epochTolerance:0});
    assert('RFC vector '+epoch,r.valid === true && r.timeStep === Math.floor(epoch/30));
  }
  const opts = {secret,epoch:59,algorithm:'sha1',digits:6,period:30,epochTolerance:0};
  const first = await verify({...opts,token:'287082'});
  assert('six digit match',first.valid === true && first.timeStep === 1);
  assert('wrong token denied',(await verify({...opts,token:'000000'})).valid === false);
  assert('same step rejected',(await verify({...opts,token:'287082',afterTimeStep:1})).valid === false);
  assert('expired token rejected',(await verify({...opts,token:'287082',epoch:90})).valid === false);
  console.log(JSON.stringify({syntheticOnly:true,envelopePassed:8,mfaExecuted:true,mfaPassed:checks.length-8,checks}));
}
