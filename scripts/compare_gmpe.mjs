// What does a wrong ground-motion model do to a bond? Two cases.
//   Modelled index:  the same formula sets the trigger and settles it, so an error cancels in the attachment probability. It
//                    only moves the trigger level (and breaks the link with real losses, see basis_study.mjs).
//   Recorded index:  the level is set with a model but reached by real shaking. If the model over-predicts, the level is too
//                    high, the bond pays less often than promised, and the sponsor overpays for it.
// Here the tested set plays the role of the real world, then the same set after a correction for its own error in this region,
// and then each of the candidate models for shallow crust in turn (data/gmpe_grid.json, written by scripts/gmpe_grid.py).
// Output: data/gmpe_compare.json. Run: node scripts/compare_gmpe.mjs
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';
import { catalogue, readJson, writeJson, rnd, mean, quant, gridModel, mixedSwap, shifted, CORE } from './lib.mjs';
const ev = catalogue(), eng = new Engine(ev).build(), KEYS = ['tested', 'alt', 'india', 'careful', 'generic'], RA = -Math.log(1 - 0.02), RE = -Math.log(1 - 0.005);
// expected annual payout fraction of a layer A..E on recorded shaking
const payout = (src, A, E, n = 12) => { let s = 0; for (let i = 0; i <= n; i++) s += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * H.exceedRate(src, A + ((E - A) * i) / n); return s / (3 * n); };
// Which earthquakes reach the trigger: share of the yearly rate at the 2% level that comes from each band of magnitude.
const BANDS = [[5.5, 6], [6, 6.5], [6.5, 7], [7, 9]], band = (h, lo, hi) => ({ full: h.full, classes: Object.fromEntries(Object.entries(h.classes).map(([c, byMag]) => [c, byMag.map((g, q) => { const m = H.MMIN + (q + 0.5) * 0.1; return m >= lo && m < hi ? g : null; })])) });
const mixed = (b, set) => H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: 'india', full: true, swap: { active: mixedSwap(set) } });
const FAR = [50, 100, 150, 200, 300]; // epicentral distance (km)
// The default model over-predicts too, most of all for small earthquakes: gmpe_test.mjs fits ln(recorded/predicted) = a + b (M - 6)
// to the central records. `local` moves the crustal sources by that line (held constant beyond the largest earthquake on record, M6.9).
const LOCAL = readJson('data/gmpe_test.json').second.local, local = (h, c) => shifted(h, eng.b.b, c);
const GRID = readJson('data/gmpe_grid.json');
const rows = eng.book.map(({ bond: b }) => {
  const rec = Object.fromEntries(KEYS.map((k) => [k, H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: k, full: true })])), idx = Object.fromEntries(KEYS.map((k) => [k, H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: k })]));
  const row = { id: b.id, city: b.city, region: H.tectonicRegion(b.lat, b.lon), modelled: {}, recorded: {} };
  for (const k of KEYS) {
    const A = H.levelForRate(rec[k], RA), E = Math.max(A * 1.2, H.levelForRate(rec[k], RE)), elModel = payout(rec[k], A, E), elReal = payout(rec.tested, A, E);
    row.modelled[k] = { A: rnd(H.levelForRate(idx[k], RA), 4), E: rnd(H.levelForRate(idx[k], RE), 4) };
    row.recorded[k] = { A: rnd(A, 4), E: rnd(E, 4), pReal: rnd(1 - Math.exp(-H.exceedRate(rec.tested, A)), 5), elModel: rnd(elModel, 5), elReal: rnd(elReal, 5), multiple: rnd((3 * elModel) / elReal, 1) };
  }
  row.bands = Object.fromEntries(['tested', 'alt', 'india'].map((k) => { const h = H.siteHistogram(eng.grid, b.lat, b.lon, { model: k, full: true }), A = H.levelForRate(rec[k], RA); return [k, BANDS.map(([lo, hi]) => rnd(H.exceedRate(H.sourcesFrom(band(h, lo, hi), eng.b.b), A) / RA, 3))]; }));
  for (const [name, set] of [['mixed', 'india'], ['carefulMixed', 'careful']]) { const A = H.levelForRate(mixed(b, set), RA); row[name] = { A: rnd(A, 4), pReal: rnd(1 - Math.exp(-H.exceedRate(rec.tested, A)), 5) }; }
  // from how far away does the shaking come that reaches the 2% and the 0.5% level?
  row.within = Object.fromEntries(['tested', 'india'].map((k) => { const near = FAR.map((rmax) => H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: k, full: true, rmax })), share = (r) => { const x = H.levelForRate(rec[k], r); return near.map((s) => rnd(H.exceedRate(s, x) / r, 3)); }; return [k, { A: share(RA), E: share(RE) }]; }));
  // The model counts earthquakes within 300 km. What if those up to 500 km away can trigger the bond as well? `kept`: the levels stay as they are;
  // india, careful: the design counts them too.
  { const far = Object.fromEntries(['tested', 'india', 'careful'].map((k) => [k, H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: k, full: true, rmax: 500 })])), at = (A) => rnd(1 - Math.exp(-H.exceedRate(far.tested, A)), 5); row.reach500 = { kept: at(H.levelForRate(rec.tested, RA)), india: at(H.levelForRate(far.india, RA)), careful: at(H.levelForRate(far.careful, RA)) }; }
  { const h = H.siteHistogram(eng.grid, b.lat, b.lon, { model: 'tested', full: true }), level = { ...Object.fromEntries(KEYS.map((k) => [k, H.levelForRate(rec[k], RA)])), mixed: row.mixed.A, carefulMixed: row.carefulMixed.A }, chance = (c) => { const s = local(h, c); return Object.fromEntries(Object.entries(level).map(([k, A]) => [k, 1 - Math.exp(-H.exceedRate(s, A))])); }; row.local = { ...Object.fromEntries(Object.entries(chance(LOCAL.coef)).map(([k, v]) => [k, rnd(v, 5)])), draws: LOCAL.draws.map(chance) }; }
  { const level = { ...Object.fromEntries(KEYS.map((k) => [k, H.levelForRate(rec[k], RA)])), mixed: row.mixed.A, carefulMixed: row.carefulMixed.A }; row.truths = Object.keys(GRID.models).map((n) => { const s = H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: 'tested', full: true, swap: { active: gridModel(GRID, n) } }); return { name: n, ratio: H.levelForRate(s, RA) / level.tested, ...Object.fromEntries(Object.entries(level).map(([k, A]) => [k, 1 - Math.exp(-H.exceedRate(s, A))])) }; }); }
  return row;
});
const geo = (f) => rnd(Math.exp(mean(rows.map((r) => Math.log(f(r))))), 2), active = rows.filter((r) => r.region === 'active'), core = rows.filter((r) => CORE.includes(r.id)); // core: the five cities where such a bond makes sense
const summary = Object.fromEntries(KEYS.slice(1).map((k) => [k, { levelRatioModelled: geo((r) => r.modelled[k].A / r.modelled.tested.A), levelRatioRecorded: geo((r) => r.recorded[k].A / r.recorded.tested.A), pReal: rnd(mean(rows.map((r) => r.recorded[k].pReal)), 4), pRealActive: rnd(mean(active.map((r) => r.recorded[k].pReal)), 4), pRealCore: rnd(mean(core.map((r) => r.recorded[k].pReal)), 4), multipleActive: rnd(Math.exp(mean(active.map((r) => Math.log(r.recorded[k].multiple)))), 1) }]));
const bands = { from: BANDS.map((q) => q[0]), ...Object.fromEntries(['tested', 'alt', 'india'].map((k) => [k, BANDS.map((_, i) => rnd(mean(rows.map((r) => r.bands[k][i])), 3))])) }, faulting = (k) => ({ pReal: rnd(mean(rows.map((r) => r[k].pReal)), 4), pRealActive: rnd(mean(active.map((r) => r[k].pReal)), 4), pRealCore: rnd(mean(core.map((r) => r[k].pReal)), 4), levelRatioRecorded: geo((r) => r[k].A / r.recorded.tested.A) }), mixedFaulting = faulting('mixed'), carefulMixed = faulting('carefulMixed');
const within = { km: FAR, ...Object.fromEntries(['tested', 'india'].map((k) => [k, Object.fromEntries(['A', 'E'].map((x) => [x, FAR.map((_, i) => rnd(mean(rows.map((r) => r.within[k][x][i])), 3))]))])), core: FAR.map((_, i) => rnd(mean(core.map((r) => r.within.tested.A[i])), 3)) };
const reach500 = Object.fromEntries([['nine', rows], ['core', core]].map(([n, l]) => [n, Object.fromEntries(['kept', 'india', 'careful'].map((k) => [k, rnd(mean(l.map((r) => r.reach500[k])), 4)]))]));
// real chance of payout, averaged over the nine cities, when the ground follows the corrected default model
const corrected = Object.fromEntries([...KEYS, 'mixed', 'carefulMixed'].map((k) => { const d = LOCAL.draws.map((_, i) => mean(rows.map((r) => r.local.draws[i][k]))); return [k, { pReal: rnd(mean(rows.map((r) => r.local[k])), 4), lo: rnd(quant(d, 0.025), 4), hi: rnd(quant(d, 0.975), 4), core: rnd(mean(core.map((r) => r.local[k])), 4) }]; })); for (const r of rows) delete r.local.draws;
// the same average when the ground follows each candidate model for shallow crust; `ratio`: its own 2% level over that of the tested set
const truths = rows[0].truths.map(({ name }, i) => ({ name, ratio: geo((r) => r.truths[i].ratio), ...Object.fromEntries([...KEYS, 'mixed', 'carefulMixed'].map((k) => [k, rnd(mean(rows.map((r) => r.truths[i][k])), 4)])), core: Object.fromEntries(KEYS.map((k) => [k, rnd(mean(core.map((r) => r.truths[i][k])), 4)])) })).sort((a, b) => a.india - b.india); for (const r of rows) delete r.truths;
writeJson('data/gmpe_compare.json', { promised: 0.02, exhaust: 0.005, multiple: 3, core: CORE, rows, summary, bands, within, reach500, mixedFaulting, carefulMixed, corrected, truths, grid: { mags: GRID.mags.length, depths: GRID.depths.length, dists: GRID.dist.length } });
console.table(truths);
console.log('real chance of a 2% trigger if the ground follows the corrected default model', JSON.stringify(corrected));
console.table(rows.map((r) => ({ city: r.city, ...Object.fromEntries(KEYS.flatMap((k) => [[`mod ${k}`, r.modelled[k].A], [`rec ${k}`, r.recorded[k].A], [`P ${k} %`, rnd(r.recorded[k].pReal * 100, 2)]])), mult: r.recorded.india.multiple }))); console.table(summary);
console.log('share of the 2% rate by magnitude', JSON.stringify(bands), 'mixed faulting', JSON.stringify(mixedFaulting)); console.table(rows.map((r) => ({ city: r.city, mixedA: r.mixed.A, mixedP: rnd(r.mixed.pReal * 100, 2), indiaP: rnd(r.recorded.india.pReal * 100, 2) })));
