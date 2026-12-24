// Tests of the helpers that the study scripts share.
import test from 'node:test'; import assert from 'node:assert/strict'; import { isMainThread, parentPort } from 'node:worker_threads';
import { pool } from '../scripts/lib.mjs';

if (!isMainThread) parentPort.on('message', ({ n, wait }) => setTimeout(() => parentPort.postMessage(n), wait));
else test('parallel jobs return their results in the order of the jobs', async () => {
  const jobs = [60, 5, 40, 1, 20, 0, 30, 10, 2].map((wait, n) => ({ n, wait })), seen = []; // later jobs finish first
  assert.deepEqual(await pool(import.meta.url, jobs, (n) => seen.push(n)), jobs.map((j) => j.n)); assert.equal(seen.length, jobs.length); assert.notDeepEqual(seen, jobs.map((j) => j.n));
});
