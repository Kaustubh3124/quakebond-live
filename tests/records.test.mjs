// The central result of the paper, recomputed from the published list of records with nothing but the formula of Sharma et al. (2009).
import test from 'node:test';
import assert from 'node:assert/strict';
import { near, read, json } from './helpers.mjs';

test('the central comparison follows from data/central_records.csv', () => {
  const [head, ...lines] = read('data/central_records.csv').trim().split('\n').map((l) => l.match(/("[^"]*"|[^,]*)(,|$)/g).slice(0, 16).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '')));
  const rows = lines.map((l) => Object.fromEntries(head.map((h, i) => [h, l[i]]))), gt = json('data/gmpe_test.json'), avg = (a, f) => a.reduce((s, x) => s + f(x), 0) / a.length;
  assert.equal(rows.length, gt.sets.range.n); assert.equal(new Set(rows.map((r) => r.event)).size, gt.sets.range.events);
  // log10 y (m/s2) = 1.017 + 0.1046 M - 1.007 log10 sqrt(R^2 + 15^2) for reverse faulting on rock
  for (const r of rows) near(+r.sharma2009, 10 ** (1.017 + 0.1046 * r.magnitude - 1.007 * Math.log10(Math.hypot(r.rjb_km, 15))) / 9.80665, 2e-4, r.station);
  for (const [col, key] of [['sharma2009', 'india'], ['sharma2009_faulting', 'indiaMech'], ['second_set', 'alt'], ['best_tested', 'tested']]) near(avg(rows, (r) => Math.log(r.pga_rock / r[col])), gt.sets.range.models[key].mean, 1e-3, col);
});
