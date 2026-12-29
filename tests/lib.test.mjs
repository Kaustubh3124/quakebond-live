// Tests of the helpers that the study scripts share.
import test from 'node:test'; import assert from 'node:assert/strict'; import { isMainThread, parentPort } from 'node:worker_threads';
import { pool, clusterMean, student, lme, lnTail, lnCut, fitCut } from '../scripts/lib.mjs';

if (!isMainThread) parentPort.on('message', ({ n, wait }) => setTimeout(() => parentPort.postMessage(n), wait));
else test('parallel jobs return their results in the order of the jobs', async () => {
  const jobs = [60, 5, 40, 1, 20, 0, 30, 10, 2].map((wait, n) => ({ n, wait })), seen = []; // later jobs finish first
  assert.deepEqual(await pool(import.meta.url, jobs, (n) => seen.push(n)), jobs.map((j) => j.n)); assert.equal(seen.length, jobs.length); assert.notDeepEqual(seen, jobs.map((j) => j.n));
});
if (isMainThread) {
  test('the interval of a group does not depend on the order of its records', () => {
    const rows = Array.from({ length: 40 }, (_, i) => ({ ev: 'e' + (i % 9), v: Math.sin(i * 7) })), f = (r) => clusterMean(r, (q) => q.ev, (q) => q.v), a = f(rows), b = f(rows.slice().reverse());
    assert.deepEqual(a, b); assert.ok(a.lo < a.mean && a.mean < a.hi && a.events === 9);
  });
  test('Student quantiles match the printed tables', () => { for (const [n, t] of [[5, 2.571], [6, 2.447], [12, 2.179], [19, 2.093], [32, 2.037], [1000, 1.962]]) assert.ok(Math.abs(student(n) - t) < 0.001, `${n}: ${student(n)}`); });
  test('the mixed-effects mean of balanced data is the mean of the group means', () => {
    const rows = [[1, 2, 3], [2, 4, 6], [0, 1, 5]].flatMap((v, i) => v.map((y) => ({ ev: i, y }))), q = lme(rows, rows.map((r) => r.y), rows.map(() => [1])); assert.ok(Math.abs(q.beta[0] - 24 / 9) < 1e-6, q.beta[0]);
  });
  test('the tail of the normal distribution matches the printed tables', () => { for (const [x, p] of [[-1, 0.841345], [0, 0.5], [1.959964, 0.025], [3, 1.349898e-3], [6, 9.865876e-10], [8, 6.220961e-16]]) assert.ok(Math.abs(Math.exp(lnTail(x)) / p - 1) < 1e-5, `${x}: ${Math.exp(lnTail(x))}`); });
  test('a likelihood that knows the trigger finds the true bias where the plain mean does not', () => {
    // 6000 stations: the model expects ln(PGA) between -8 and -3, the ground is weaker by 0.5 with scatter 0.8, and only peaks above ln(0.005) are saved
    let k = 7; const u = () => (k = (k * 48271) % 2147483647) / 2147483647, gauss = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()), e = [], cut = [], trigger = Math.log(0.005);
    for (let i = 0; i < 6000; i++) { const m = -8 + 5 * u(), r = -0.5 + 0.8 * gauss(); if (m + r >= trigger) { e.push(r); cut.push(trigger - m); } }
    const plain = e.reduce((a, b) => a + b, 0) / e.length, [b, s] = fitCut(e, cut); assert.ok(plain > -0.2, `the plain mean should be far too high: ${plain}`); assert.ok(Math.abs(b + 0.5) < 0.06 && Math.abs(s - 0.8) < 0.04, `${b} ${s}`);
    // without a trigger it is the ordinary fit; and the density over all possible values adds up to one
    const [b0, s0] = fitCut([1, 2, 4], [-Infinity, -Infinity, -Infinity]); assert.ok(Math.abs(b0 - 7 / 3) < 2e-3 && Math.abs(s0 - Math.sqrt(14 / 9)) < 2e-3); let sum = 0; for (let r = 0.3; r < 9; r += 0.001) sum += Math.exp(lnCut(r + 0.0005, 0.3, -0.5, 0.8)) * 0.001; assert.ok(Math.abs(sum - 1) < 1e-4, sum);
  });
}
