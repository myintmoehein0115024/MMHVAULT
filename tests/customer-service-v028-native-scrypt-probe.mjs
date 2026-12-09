// V0.2.8 offline runtime probe; public fixture only. No external dependencies or I/O.
import { scryptSync, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
const expected = Buffer.from('bff2ee3168b32dd6c66c2d04b969bbda24f5a6ec3fd9bb03167d288663d23f50', 'hex');
const params = { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 };
const password = 'MMHVAULT-v028-public-fixture';
const salt = 'mmh-v028-test-001';
const measurements = [];
for (let i = 0; i < 3; i++) {
  const start = performance.now();
  const value = scryptSync(password, salt, 32, params);
  const matched = timingSafeEqual(value, expected);
  value.fill(0);
  measurements.push({ matched, elapsedMs: Math.round(performance.now() - start) });
}
const incorrect = scryptSync(password + '-wrong', salt, 32, params);
const wrongRejected = !timingSafeEqual(incorrect, expected);
incorrect.fill(0);
const saltChanged = scryptSync(password, salt + '-different', 32, params);
const saltDistinct = !timingSafeEqual(saltChanged, expected);
saltChanged.fill(0);
const passed = measurements.every(x => x.matched) && wrongRejected && saltDistinct;
console.log(JSON.stringify({ syntheticOnly: true, measurements, wrongRejected, saltDistinct, passed }));
if (!passed) throw new Error('fixed vector verification failed');
