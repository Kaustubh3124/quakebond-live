// Which published models could an engineer in India use to set the trigger of a bond on recorded shaking, and what would the
// bond then be worth? Designs:
//   - the default set, the second set and the published Indian set of js/hazard.js, the last one also with its shallow model kept to
//     the range that its data support, M5-7 within 100 km (set `careful`), and both of these for a region with mixed faulting;
//   - the logic tree of the national hazard map of Nath & Thingbaijam (2012), as listed by Ackerley (2016);
//   - each published equation fitted to Himalayan records (js/indian.js), for shallow earthquakes, with the default set elsewhere;
//     and the same equation only within 100 km, with the default set beyond.
// Each design sets the 2% level of nine bonds. The ground then follows the default set, the default set corrected for its own
// error, or any pair of tested models: one for shallow and one for deep earthquakes.
// Output: data/design_models.json. Run: node scripts/design_models.mjs
import { isMainThread, parentPort } from 'node:worker_threads';
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import { INDIAN, lnMean } from '../js/indian.js';
import { Engine } from '../js/engine.js';
import { catalogue, readJson, writeJson, rnd, mean, quant, pool, gridModel, mixedSwap, shifted } from './lib.mjs';
const RA = -Math.log(1 - 0.02), GRID = readJson('data/gmpe_grid.json'), LOCAL = readJson('data/gmpe_test.json').second.local;
const SETS = ['tested', 'alt', 'india', 'mixed', 'careful', 'carefulMixed', 'national']; // designs that use a whole set of models
const TREE = { // equal weights within each source type; deep earthquakes east of 89 E are those under the Indo-Burman ranges
  active: ['Akkar & Bommer 2010 (Europe, Middle East)', 'Boore & Atkinson 2008', 'Campbell & Bozorgnia 2008', 'Kanno et al. 2006 (Japan)', 'Sharma et al. 2009 (Himalaya, Zagros)'],
  deepWest: ['Atkinson & Boore 2003, Japan', 'Youngs et al. 1997', 'Zhao et al. 2006 (Japan)', 'Lin & Lee 2008 (Taiwan)'], deepEast: ['Atkinson & Boore 2003, Cascadia', 'Youngs et al. 1997', 'Zhao et al. 2006 (Japan)', 'Gupta 2010 (Indo-Burma)'],
  stable: ['Atkinson & Boore 2006 (eastern North America)', 'Toro et al. 1997 (eastern North America)', 'Campbell 2003 (eastern North America)', 'Raghukanth & Iyengar 2007'],
};
const NOT_OURS = (n) => !/^Sharma/.test(n), SHALLOW = Object.keys(GRID.models).filter(NOT_OURS), DEEP = Object.keys(readJson('data/gmpe_candidates.json').slab).filter(NOT_OURS);

if (!isMainThread) {
  const eng = new Engine(catalogue()).build(), CLS = ['active', 'deep', 'stable'];
  parentPort.on('message', (n) => {
    const b = eng.book[n].bond, one = (cls, o) => { const h = H.siteHistogram(eng.grid, b.lat, b.lon, { full: true, only: cls, model: 'tested', ...o }); return h.classes[cls] ? H.sourcesFrom(h, eng.b.b) : []; };
    const parts = (o) => Object.fromEntries(CLS.map((c) => [c, one(c, o)])), all = (p) => CLS.flatMap((c) => p[c]), scale = (src, w) => src.map((s) => ({ ...s, w: s.w.map((v) => v * w) }));
    const base = parts({}), alt = parts({ model: 'alt' }), india = parts({ model: 'india' }), careful = parts({ model: 'careful' }), T = (m, d, z) => [H.gm(m, d, z, 30, 80, 'tested'), H.gmSigma(m, d, z, 30, 80, 'tested').sigma], KM = H.SHARMA_RANGE.rjb;
    const swap = (cls, block, name) => (name === 'Raghukanth & Iyengar 2007' ? india.stable : one(cls, { swap: { [cls]: gridModel(block, name) } })), tree = (cls, block, names) => names.flatMap((m) => scale(swap(cls, block, m), 1 / names.length));
    const national = { active: tree('active', GRID, TREE.active), deep: tree('deep', GRID.deep, b.lon >= 89 ? TREE.deepEast : TREE.deepWest), stable: tree('stable', GRID.stable, TREE.stable) };
    const own = (q, sig) => one('active', { swap: { active: (m, d, z) => [lnMean(q, m, Math.hypot(d, z), d), sig && q.sigma ? q.sigma(m) : G.askSigma(m).sigma] } });
    const ownNear = (q) => one('active', { swap: { active: (m, d, z) => (H.rjbApprox(d, m) > KM ? T(m, d, z) : [lnMean(q, m, Math.hypot(d, z), d), q.sigma ? q.sigma(m) : G.askSigma(m).sigma]) } });
    const sharma = { key: 'sharma09', set: { ...base, active: india.active }, near: { ...base, active: careful.active } }, designs = [{ key: 'tested', set: base }, { key: 'alt', set: alt }, { key: 'india', set: india }, { key: 'mixed', set: { ...india, active: one('active', { swap: { active: mixedSwap('india') } }) } }, { key: 'careful', set: careful }, { key: 'carefulMixed', set: { ...careful, active: one('active', { swap: { active: mixedSwap('careful') } }) } }, { key: 'national', set: national }, sharma, { key: 'gupta10', set: { ...base, deep: india.deep } }, ...INDIAN.map((q) => ({ key: q.key, set: { ...base, active: own(q, true) }, common: { ...base, active: own(q, false) }, near: { ...base, active: ownNear(q) } }))];
    { const s = H.siteHistogram(eng.grid, b.lat, b.lon, { full: true, only: 'active', swap: { active: (m, d, z) => [G.sharma(m, H.rjbApprox(d, m)), G.askSigma(m).sigma] } }); sharma.common = { ...base, active: s.classes.active ? H.sourcesFrom(s, eng.b.b) : [] }; }
    const shallow = Object.fromEntries(SHALLOW.map((m) => [m, swap('active', GRID, m)])), deep = Object.fromEntries(DEEP.map((m) => [m, swap('deep', GRID.deep, m)]));
    // the default set corrected for its own error, a + b (M - 6), and the same with each draw of the line
    const local = ((h) => (h.classes.active ? [LOCAL.coef, ...LOCAL.draws].map((c) => shifted(h, eng.b.b, c)) : [[]]))(H.siteHistogram(eng.grid, b.lat, b.lon, { full: true, only: 'active', model: 'tested' }));
    // the ground follows a local equation: with the scatter of the default model, and with the published scatter
    const truths = [...INDIAN.map((q) => [own(q, false), own(q, true)]), [sharma.common.active, india.active]];
    const A0 = H.levelForRate(all(base), RA), P = (r) => 1 - Math.exp(-r);
    parentPort.postMessage({ id: b.id, city: b.city, region: H.tectonicRegion(b.lat, b.lon), designs: designs.map(({ key, set, common, near }) => {
      const A = H.levelForRate(all(set), RA), at = (src) => H.exceedRate(src, A), rest = at(base.stable), s = SHALLOW.map((m) => at(shallow[m])), d = DEEP.map((m) => at(deep[m])), s0 = at(base.active), d0 = at(base.deep);
      const out = { key, A, ratio: A / A0, real: P(s0 + d0 + rest), corrected: P(at(local[0]) + d0 + rest), draws: SETS.includes(key) ? LOCAL.draws.map((_, i) => P(at(local[i + 1] ?? []) + d0 + rest)) : null, byShallow: s.map((v) => P(v + d0 + rest)), byDeep: d.map((v) => P(s0 + v + rest)), pairs: s.flatMap((v) => d.map((u) => P(v + u + rest))), byLocal: truths.map(([a]) => P(at(a) + d0 + rest)), byLocalOwn: truths.map(([, a]) => P(at(a) + d0 + rest)) };
      if (common) { const B = H.levelForRate(all(common), RA); out.commonRatio = B / A0; out.commonReal = P(H.exceedRate(all(base), B)); }
      if (near) { const B = H.levelForRate(all(near), RA); out.nearRatio = B / A0; out.nearReal = P(H.exceedRate(all(base), B)); out.nearByShallow = SHALLOW.map((m) => P(H.exceedRate(shallow[m], B) + H.exceedRate(base.deep, B) + H.exceedRate(base.stable, B))); } return out;
    }) });
  });
} else {
  const t0 = Date.now(), n = new Engine(catalogue()).build().book.length, rows = await pool(import.meta.url, Array.from({ length: n }, (_, i) => i)), active = rows.filter((r) => r.region === 'active');
  const geo = (v) => rnd(Math.exp(mean(v.map(Math.log))), 2), INFO = Object.fromEntries(INDIAN.map((q) => [q.key, { name: q.name, region: q.region }])), NAME = { tested: 'Best-tested set', alt: 'Second set', india: 'Published Indian set', mixed: 'the same, mixed faulting', careful: 'the same, within its range', carefulMixed: 'the same, both', national: 'Logic tree of the national map', sharma09: 'Sharma et al. 2009', gupta10: 'Gupta 2010 for deep earthquakes only' };
  const designs = rows[0].designs.map(({ key }, i) => {
    const on = (R, f) => mean(R.map((r) => f(r.designs[i]))), col = (R, k) => rows[0].designs[i][k].map((_, j) => rnd(mean(R.map((r) => r.designs[i][k][j])), 4)), S = (R) => { const p = col(R, 'pairs'), a = col(R, 'byShallow'), d = col(R, 'byDeep'); return { ratio: geo(R.map((r) => r.designs[i].ratio)), real: rnd(on(R, (q) => q.real), 4), corrected: rnd(on(R, (q) => q.corrected), 4), ...(rows[0].designs[i].draws ? ((v) => ({ correctedLo: rnd(quant(v, 0.025), 4), correctedHi: rnd(quant(v, 0.975), 4) }))(LOCAL.draws.map((_, j) => on(R, (q) => q.draws[j]))) : {}), shallow: [Math.min(...a), Math.max(...a)], deep: [Math.min(...d), Math.max(...d)], pairs: [Math.min(...p), Math.max(...p)] }; };
    const c = rows[0].designs[i].commonRatio != null; return { key, name: NAME[key] || INFO[key].name, all: S(rows), active: S(active), ...(c ? { common: { ratio: geo(active.map((r) => r.designs[i].commonRatio)), real: rnd(mean(active.map((r) => r.designs[i].commonReal)), 4) }, near: { ratio: geo(active.map((r) => r.designs[i].nearRatio)), real: rnd(mean(active.map((r) => r.designs[i].nearReal)), 4), shallow: ((v) => [Math.min(...v), Math.max(...v)])(rows[0].designs[i].nearByShallow.map((_, j) => rnd(mean(active.map((r) => r.designs[i].nearByShallow[j])), 4))) } } : {}) };
  });
  // the deep model as the truth, for the default design and the Indian set
  const deepTruths = DEEP.map((name, j) => ({ name, ...Object.fromEntries(SETS.map((k) => { const i = rows[0].designs.findIndex((q) => q.key === k); return [k, rnd(mean(rows.map((r) => r.designs[i].byDeep[j])), 4)]; })) }));
  // another shallow model or a local equation as the truth, for the same designs (nine cities, and the six of the active belt)
  const each = (R, k, j) => Object.fromEntries(SETS.map((d) => { const i = rows[0].designs.findIndex((q) => q.key === d); return [d, rnd(mean(R.map((r) => r.designs[i][k][j])), 4)]; }));
  const shallowTruths = SHALLOW.map((name, j) => ({ name, ...each(rows, 'byShallow', j) }));
  const localTruths = [...INDIAN, { key: 'sharma09', name: NAME.sharma09, sigma: true }].map((q, j) => ({ key: q.key, name: q.name, all: each(rows, 'byLocal', j), active: each(active, 'byLocal', j), ownScatter: q.sigma ? each(rows, 'byLocalOwn', j) : null }));
  writeJson('data/design_models.json', { promised: 0.02, tree: TREE, nShallow: SHALLOW.length, nDeep: DEEP.length, activeCities: active.map((r) => r.city), rows: rows.map((r) => ({ id: r.id, city: r.city, region: r.region, designs: Object.fromEntries(r.designs.map((q) => [q.key, { A: rnd(q.A, 4), real: rnd(q.real, 4) }])) })), designs, deepTruths, shallowTruths, localTruths });
  const pc = (v) => (100 * v).toFixed(2); console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s, belt cities:`, active.map((r) => r.city).join(', '));
  for (const q of designs) console.log(q.name.padEnd(40), 'belt: level', String(q.active.ratio).padEnd(5), 'real %', pc(q.active.real), 'corrected', pc(q.active.corrected), 'pairs', q.active.pairs.map(pc).join('-'), '| all nine:', pc(q.all.real), pc(q.all.corrected), q.all.shallow.map(pc).join('-'), 'deep', q.all.deep.map(pc).join('-'), 'pairs', q.all.pairs.map(pc).join('-'), q.common ? `| ASK scatter: level ${q.common.ratio} real ${pc(q.common.real)} | only within 100 km: level ${q.near.ratio} real ${pc(q.near.real)} (${q.near.shallow.map(pc).join('-')})` : '');
  for (const r of rows) console.log(r.city.padEnd(11), r.designs.slice(0, 8).map((q) => `${q.key} ${q.A.toFixed(4)} ${pc(q.real)}`).join(' | ')); console.table(deepTruths); console.table(localTruths.map((q) => ({ name: q.name, ...q.all, ...Object.fromEntries(Object.entries(q.active).map(([k, v]) => ['belt ' + k, v])), ...Object.fromEntries(Object.entries(q.ownScatter || {}).map(([k, v]) => ['own ' + k, v])) })));
}
