// Which published models could an engineer in India use to set the trigger of a bond on recorded shaking, and what would the
// bond then be worth? Designs:
//   - the default set, the second set and the published Indian set of js/hazard.js;
//   - the logic tree of the national hazard map of Nath & Thingbaijam (2012), as listed by Ackerley (2016);
//   - each published equation fitted to Himalayan records (js/indian.js), for shallow earthquakes, with the default set elsewhere.
// Each design sets the 2% level of nine bonds. The ground then follows the default set, the default set corrected for its own
// error, or any pair of tested models: one for shallow and one for deep earthquakes.
// Output: data/design_models.json. Run: node scripts/design_models.mjs
import { isMainThread, parentPort } from 'node:worker_threads';
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import { INDIAN, lnMean } from '../js/indian.js';
import { Engine } from '../js/engine.js';
import { catalogue, readJson, writeJson, rnd, mean, pool, gridModel } from './lib.mjs';
const RA = -Math.log(1 - 0.02), GRID = readJson('data/gmpe_grid.json'), LOCAL = readJson('data/gmpe_test.json').second.local.coef;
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
    const base = parts({}), alt = parts({ model: 'alt' }), india = parts({ model: 'india' });
    const swap = (cls, block, name) => (name === 'Raghukanth & Iyengar 2007' ? india.stable : one(cls, { swap: { [cls]: gridModel(block, name) } })), tree = (cls, block, names) => names.flatMap((m) => scale(swap(cls, block, m), 1 / names.length));
    const national = { active: tree('active', GRID, TREE.active), deep: tree('deep', GRID.deep, b.lon >= 89 ? TREE.deepEast : TREE.deepWest), stable: tree('stable', GRID.stable, TREE.stable) };
    const own = (q, sig) => one('active', { swap: { active: (m, d, z) => [lnMean(q, m, Math.hypot(d, z), d), sig && q.sigma ? q.sigma(m) : G.askSigma(m).sigma] } });
    const sharma = { key: 'sharma09', set: { ...base, active: india.active } }, designs = [{ key: 'tested', set: base }, { key: 'alt', set: alt }, { key: 'india', set: india }, { key: 'national', set: national }, sharma, { key: 'gupta10', set: { ...base, deep: india.deep } }, ...INDIAN.map((q) => ({ key: q.key, set: { ...base, active: own(q, true) }, common: { ...base, active: own(q, false) } }))];
    { const s = H.siteHistogram(eng.grid, b.lat, b.lon, { full: true, only: 'active', swap: { active: (m, d, z) => [G.sharma(m, H.rjbApprox(d, m)), G.askSigma(m).sigma] } }); sharma.common = { ...base, active: s.classes.active ? H.sourcesFrom(s, eng.b.b) : [] }; }
    const shallow = Object.fromEntries(SHALLOW.map((m) => [m, swap('active', GRID, m)])), deep = Object.fromEntries(DEEP.map((m) => [m, swap('deep', GRID.deep, m)]));
    // the default set corrected for its own error, a + b (M - 6), held constant beyond M6.9, the largest earthquake on record
    const local = (() => { const h = H.siteHistogram(eng.grid, b.lat, b.lon, { full: true, only: 'active', swap: { active: (m, d, z) => { const s = H.gmSigma(m, d, z, 30, 80, 'tested').sigma; return [H.gm(m, d, z, 30, 80, 'tested') + LOCAL[0] + LOCAL[1] * (Math.min(6.9, m) - 6), s]; } } }); return h.classes.active ? H.sourcesFrom(h, eng.b.b) : []; })();
    const A0 = H.levelForRate(all(base), RA), P = (r) => 1 - Math.exp(-r);
    parentPort.postMessage({ id: b.id, city: b.city, region: H.tectonicRegion(b.lat, b.lon), designs: designs.map(({ key, set, common }) => {
      const A = H.levelForRate(all(set), RA), at = (src) => H.exceedRate(src, A), rest = at(base.stable), s = SHALLOW.map((m) => at(shallow[m])), d = DEEP.map((m) => at(deep[m])), s0 = at(base.active), d0 = at(base.deep);
      const out = { key, A, ratio: A / A0, real: P(s0 + d0 + rest), corrected: P(at(local) + d0 + rest), byShallow: s.map((v) => P(v + d0 + rest)), byDeep: d.map((v) => P(s0 + v + rest)), pairs: s.flatMap((v) => d.map((u) => P(v + u + rest))) };
      if (common) { const B = H.levelForRate(all(common), RA); out.commonRatio = B / A0; out.commonReal = P(H.exceedRate(all(base), B)); } return out;
    }) });
  });
} else {
  const t0 = Date.now(), n = new Engine(catalogue()).build().book.length, rows = await pool(import.meta.url, Array.from({ length: n }, (_, i) => i)), active = rows.filter((r) => r.region === 'active');
  const geo = (v) => rnd(Math.exp(mean(v.map(Math.log))), 2), INFO = Object.fromEntries(INDIAN.map((q) => [q.key, { name: q.name, region: q.region }])), NAME = { tested: 'Best-tested set', alt: 'Second set', india: 'Published Indian set', national: 'Logic tree of the national map', sharma09: 'Sharma et al. 2009', gupta10: 'Gupta 2010 for deep earthquakes only' };
  const designs = rows[0].designs.map(({ key }, i) => {
    const on = (R, f) => mean(R.map((r) => f(r.designs[i]))), col = (R, k) => rows[0].designs[i][k].map((_, j) => rnd(mean(R.map((r) => r.designs[i][k][j])), 4)), S = (R) => { const p = col(R, 'pairs'), a = col(R, 'byShallow'), d = col(R, 'byDeep'); return { ratio: geo(R.map((r) => r.designs[i].ratio)), real: rnd(on(R, (q) => q.real), 4), corrected: rnd(on(R, (q) => q.corrected), 4), shallow: [Math.min(...a), Math.max(...a)], deep: [Math.min(...d), Math.max(...d)], pairs: [Math.min(...p), Math.max(...p)] }; };
    const c = rows[0].designs[i].commonRatio != null; return { key, name: NAME[key] || INFO[key].name, all: S(rows), active: S(active), ...(c ? { common: { ratio: geo(active.map((r) => r.designs[i].commonRatio)), real: rnd(mean(active.map((r) => r.designs[i].commonReal)), 4) } } : {}) };
  });
  // the deep model as the truth, for the default design and the Indian set
  const deepTruths = DEEP.map((name, j) => ({ name, ...Object.fromEntries(['tested', 'alt', 'india', 'national'].map((k) => { const i = rows[0].designs.findIndex((q) => q.key === k); return [k, rnd(mean(rows.map((r) => r.designs[i].byDeep[j])), 4)]; })) }));
  writeJson('data/design_models.json', { promised: 0.02, tree: TREE, nShallow: SHALLOW.length, nDeep: DEEP.length, activeCities: active.map((r) => r.city), rows: rows.map((r) => ({ id: r.id, city: r.city, region: r.region, designs: Object.fromEntries(r.designs.map((q) => [q.key, { A: rnd(q.A, 4), real: rnd(q.real, 4) }])) })), designs, deepTruths });
  const pc = (v) => (100 * v).toFixed(2); console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s, belt cities:`, active.map((r) => r.city).join(', '));
  for (const q of designs) console.log(q.name.padEnd(40), 'belt: level', String(q.active.ratio).padEnd(5), 'real %', pc(q.active.real), 'corrected', pc(q.active.corrected), 'pairs', q.active.pairs.map(pc).join('-'), '| all nine:', pc(q.all.real), pc(q.all.corrected), q.all.shallow.map(pc).join('-'), 'deep', q.all.deep.map(pc).join('-'), 'pairs', q.all.pairs.map(pc).join('-'), q.common ? `| ASK scatter: level ${q.common.ratio} real ${pc(q.common.real)}` : '');
  for (const r of rows) console.log(r.city.padEnd(11), r.designs.slice(0, 6).map((q) => `${q.key} ${q.A.toFixed(4)} ${pc(q.real)}`).join(' | ')); console.table(deepTruths);
}
