// Tests of the helpers that the study scripts share.
import test from 'node:test'; import assert from 'node:assert/strict'; import { isMainThread, parentPort } from 'node:worker_threads';
import { pool, clusterMean, student, lme } from '../scripts/lib.mjs';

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
}
