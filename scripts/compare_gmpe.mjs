// What does a wrong ground-motion model do to a bond? Two cases.
//   Modelled index:  the same formula sets the trigger and settles it, so an error cancels in the attachment probability. It
//                    only moves the trigger level (and breaks the link with real losses, see basis_study.mjs).
//   Recorded index:  the level is set with a model but reached by real shaking. If the model over-predicts, the level is too
//                    high, the bond pays less often than promised, and the sponsor overpays for it.
// Here the tested set plays the role of the real world, then the same set after a correction for its own error in this region,
// and then each of the candidate models for shallow crust in turn (data/gmpe_grid.json, written by scripts/gmpe_grid.py).
// Output: data/gmpe_compare.json. Run: node scripts/compare_gmpe.mjs
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import { Engine } from '../js/engine.js';
import { catalogue, readJson, writeJson, rnd, mean, quant } from './lib.mjs';
const ev = catalogue(), eng = new Engine(ev).build(), KEYS = ['tested', 'alt', 'india', 'generic'], RA = -Math.log(1 - 0.02), RE = -Math.log(1 - 0.005);
// expected annual payout fraction of a layer A..E on recorded shaking
const payout = (src, A, E, n = 12) => { let s = 0; for (let i = 0; i <= n; i++) s += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * H.exceedRate(src, A + ((E - A) * i) / n); return s / (3 * n); };
// Which earthquakes reach the trigger: share of the yearly rate at the 2% level that comes from each band of magnitude.
const BANDS = [[5.5, 6], [6, 6.5], [6.5, 7], [7, 9]], band = (h, lo, hi) => ({ full: h.full, classes: Object.fromEntries(Object.entries(h.classes).map(([c, byMag]) => [c, byMag.map((g, q) => { const m = H.MMIN + (q + 0.5) * 0.1; return m >= lo && m < hi ? g : null; })])) });
// Sharma et al. (2009) for a region with mixed faulting: half of their term for faulting other than reverse, as in gmm.js for unknown faulting.
const MIXED = 0.5 * G.SHARMA09.b6 * Math.LN10, mixed = (h) => Object.entries(h.classes).flatMap(([c, byMag]) => H.sourcesFrom({ full: h.full, classes: { [c]: byMag } }, eng.b.b).map((q) => (c === 'stable' ? q : { ...q, mu: q.mu.map((v) => v + MIXED) })));
// The default model over-predicts too, most of all for small earthquakes: gmpe_test.mjs fits ln(recorded/predicted) = a + b (M - 6)
// to the central records. `local` moves the crustal sources by that line (held constant beyond the largest earthquake on record, M6.9).
const LOCAL = readJson('data/gmpe_test.json').second.local, local = (h, [a, b]) => Object.entries(h.classes).flatMap(([c, byMag]) => byMag.flatMap((g, q) => (!g ? [] : H.sourcesFrom({ full: h.full, classes: { [c]: byMag.map((v, i) => (i === q ? v : null)) } }, eng.b.b).map((s) => (c === 'active' ? { ...s, mu: s.mu.map((v) => v + a + b * (Math.min(6.9, H.MMIN + (q + 0.5) * 0.1) - 6)) } : s)))));
// a candidate model from its table: linear in depth and in ln(distance + 8 km), at the magnitudes of the hazard sum
const GRID = readJson('data/gmpe_grid.json'), LD = GRID.dist.map((d) => Math.log(d + 8)), at = (v, x) => { let i = 0; while (i < v.length - 2 && v[i + 1] <= x) i++; return [i, Math.min(1, Math.max(0, (x - v[i]) / (v[i + 1] - v[i])))]; };
const candidate = (name) => { const { ln, sigma } = GRID.models[name], nd = GRID.dist.length, nz = GRID.depths.length; return (m, d, z) => { const a = Math.round((m - GRID.mags[0]) * 10), [j, u] = at(GRID.depths, z), [k, w] = at(LD, Math.log(d + 8)), g = (t, q) => { const o = (a * nz + q) * nd + k; return t[o] + (t[o + 1] - t[o]) * w; }; return [ln, sigma].map((t) => g(t, j) * (1 - u) + g(t, j + 1) * u); }; };
const rows = eng.book.map(({ bond: b }) => {
  const rec = Object.fromEntries(KEYS.map((k) => [k, H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: k, full: true })])), idx = Object.fromEntries(KEYS.map((k) => [k, H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: k })]));
  const row = { id: b.id, city: b.city, region: H.tectonicRegion(b.lat, b.lon), modelled: {}, recorded: {} };
  for (const k of KEYS) {
    const A = H.levelForRate(rec[k], RA), E = Math.max(A * 1.2, H.levelForRate(rec[k], RE)), elModel = payout(rec[k], A, E), elReal = payout(rec.tested, A, E);
    row.modelled[k] = { A: rnd(H.levelForRate(idx[k], RA), 4), E: rnd(H.levelForRate(idx[k], RE), 4) };
    row.recorded[k] = { A: rnd(A, 4), E: rnd(E, 4), pReal: rnd(1 - Math.exp(-H.exceedRate(rec.tested, A)), 5), elModel: rnd(elModel, 5), elReal: rnd(elReal, 5), multiple: rnd((3 * elModel) / elReal, 1) };
  }
  row.bands = Object.fromEntries(['tested', 'alt', 'india'].map((k) => { const h = H.siteHistogram(eng.grid, b.lat, b.lon, { model: k, full: true }), A = H.levelForRate(rec[k], RA); return [k, BANDS.map(([lo, hi]) => rnd(H.exceedRate(H.sourcesFrom(band(h, lo, hi), eng.b.b), A) / RA, 3))]; }));
  { const A = H.levelForRate(mixed(H.siteHistogram(eng.grid, b.lat, b.lon, { model: 'india', full: true })), RA); row.mixed = { A: rnd(A, 4), pReal: rnd(1 - Math.exp(-H.exceedRate(rec.tested, A)), 5) }; }
  { const h = H.siteHistogram(eng.grid, b.lat, b.lon, { model: 'tested', full: true }), level = { ...Object.fromEntries(KEYS.map((k) => [k, H.levelForRate(rec[k], RA)])), mixed: row.mixed.A }, chance = (c) => { const s = local(h, c); return Object.fromEntries(Object.entries(level).map(([k, A]) => [k, 1 - Math.exp(-H.exceedRate(s, A))])); }; row.local = { ...Object.fromEntries(Object.entries(chance(LOCAL.coef)).map(([k, v]) => [k, rnd(v, 5)])), draws: LOCAL.draws.map(chance) }; }
  { const level = { ...Object.fromEntries(KEYS.map((k) => [k, H.levelForRate(rec[k], RA)])), mixed: row.mixed.A }; row.truths = Object.keys(GRID.models).map((n) => { const s = H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: 'tested', full: true, crustal: candidate(n) }); return { name: n, ratio: H.levelForRate(s, RA) / level.tested, ...Object.fromEntries(Object.entries(level).map(([k, A]) => [k, 1 - Math.exp(-H.exceedRate(s, A))])) }; }); }
  return row;
});
const geo = (f) => rnd(Math.exp(mean(rows.map((r) => Math.log(f(r))))), 2), active = rows.filter((r) => r.region === 'active');
const summary = Object.fromEntries(KEYS.slice(1).map((k) => [k, { levelRatioModelled: geo((r) => r.modelled[k].A / r.modelled.tested.A), levelRatioRecorded: geo((r) => r.recorded[k].A / r.recorded.tested.A), pReal: rnd(mean(rows.map((r) => r.recorded[k].pReal)), 4), pRealActive: rnd(mean(active.map((r) => r.recorded[k].pReal)), 4), multipleActive: rnd(Math.exp(mean(active.map((r) => Math.log(r.recorded[k].multiple)))), 1) }]));
const bands = { from: BANDS.map((q) => q[0]), ...Object.fromEntries(['tested', 'alt', 'india'].map((k) => [k, BANDS.map((_, i) => rnd(mean(rows.map((r) => r.bands[k][i])), 3))])) }, mixedFaulting = { pReal: rnd(mean(rows.map((r) => r.mixed.pReal)), 4), pRealActive: rnd(mean(active.map((r) => r.mixed.pReal)), 4), levelRatioRecorded: geo((r) => r.mixed.A / r.recorded.tested.A) };
// real chance of payout, averaged over the nine cities, when the ground follows the corrected default model
const corrected = Object.fromEntries([...KEYS, 'mixed'].map((k) => { const d = LOCAL.draws.map((_, i) => mean(rows.map((r) => r.local.draws[i][k]))); return [k, { pReal: rnd(mean(rows.map((r) => r.local[k])), 4), lo: rnd(quant(d, 0.025), 4), hi: rnd(quant(d, 0.975), 4) }]; })); for (const r of rows) delete r.local.draws;
// the same average when the ground follows each candidate model for shallow crust; `ratio`: its own 2% level over that of the tested set
const truths = rows[0].truths.map(({ name }, i) => ({ name, ratio: geo((r) => r.truths[i].ratio), ...Object.fromEntries([...KEYS, 'mixed'].map((k) => [k, rnd(mean(rows.map((r) => r.truths[i][k])), 4)])) })).sort((a, b) => a.india - b.india); for (const r of rows) delete r.truths;
writeJson('data/gmpe_compare.json', { promised: 0.02, exhaust: 0.005, multiple: 3, rows, summary, bands, mixedFaulting, corrected, truths, grid: { mags: GRID.mags.length, depths: GRID.depths.length, dists: GRID.dist.length } });
console.table(truths);
console.log('real chance of a 2% trigger if the ground follows the corrected default model', JSON.stringify(corrected));
console.table(rows.map((r) => ({ city: r.city, ...Object.fromEntries(KEYS.flatMap((k) => [[`mod ${k}`, r.modelled[k].A], [`rec ${k}`, r.recorded[k].A], [`P ${k} %`, rnd(r.recorded[k].pReal * 100, 2)]])), mult: r.recorded.india.multiple }))); console.table(summary);
console.log('share of the 2% rate by magnitude', JSON.stringify(bands), 'mixed faulting', JSON.stringify(mixedFaulting)); console.table(rows.map((r) => ({ city: r.city, mixedA: r.mixed.A, mixedP: rnd(r.mixed.pReal * 100, 2), indiaP: rnd(r.recorded.india.pReal * 100, 2) })));
