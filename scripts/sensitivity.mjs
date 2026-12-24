// One-at-a-time sensitivity of trigger levels and long-run spreads to each modelling assumption, around the default model.
// Output: data/sensitivity.json. Run: node scripts/sensitivity.mjs
import { isMainThread, parentPort } from 'node:worker_threads';
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';
import { catalogue, readJson, writeJson, pool, rnd } from './lib.mjs';
const Y = (y) => Date.UTC(y, 0, 1);
// [name, low option, high option, low label, high label]; b varies by two standard errors
const MEASURED = (({ slope, intercept }) => [slope, intercept])(readJson('data/magnitudes.json').fits.measured); // mb converted with the few measured moment magnitudes
const FACTORS = [
  ['Ground-motion model', { gmpe: 'alt' }, { gmpe: 'india' }, 'second set', 'published Indian'],
  ['Depth of shallow earthquakes', { shallowKm: 10 }, { shallowKm: 25 }, '10 km everywhere', '25 km everywhere'],
  ['b-value ± 0.06', { bShift: -0.06 }, { bShift: 0.06 }, 'b − 0.06', 'b + 0.06'],
  ['Maximum magnitude ± 0.3', { mmaxShift: -0.3 }, { mmaxShift: 0.3 }, '−0.3', '+0.3'],
  ['Smoothing widths', { smooth: 0.7 }, { smooth: 1.4 }, '× 0.7', '× 1.4'],
  ['Weight of the M≥5.5 map', { bigShare: 0 }, { bigShare: 1 }, '0', '1'],
  ['Uniform background share', { bgFloor: 0.01 }, { bgFloor: 0.15 }, '1%', '15%'],
  ['Aftershock windows', { decluster: 'uhrhammer' }, { decluster: 'gruenthal' }, 'Uhrhammer (removes fewer)', 'Grünthal (removes more)'],
  ['Conversion of mb', { mw: [0.85, 1.03] }, { mw: MEASURED }, 'Scordilis 2006', 'measured Mw only'],
  ['Catalogue used', { histStart: Y(1975) }, { histStart: Y(1990) }, 'M≥5.5 since 1975 only', 'since 1990 only'],
  ['Index revision σ', { indexSigma: 0.15 }, { indexSigma: 0.35 }, '0.15', '0.35'],
  ['Trigger floor', { triggerFloor: 0.03 }, { triggerFloor: 0.07 }, '0.03 g', '0.07 g'],
];
if (!isMainThread) {
  const etas = readJson('data/etas_fit.json').pricing, own = { ...H.MB_MW };
  parentPort.on('message', ({ key, o: { mw, ...o } }) => {
    Object.assign(H.MB_MW, mw ? { slope: mw[0], intercept: mw[1] } : own); // also used for the rounding bins of the fit
    const ev = catalogue().map((e) => ({ ...e, mag: mw ? H.toMw(e.m0, e.mt) : e.mag }));
    const E = new Engine(ev, { gmpe: 'tested', clustering: 'etas', etas, ...o }).build(), tot = E.book.reduce((a, x) => a + x.bond.notional, 0);
    parentPort.postMessage({ key, r: { b: rnd(E.b.b), rate: rnd(E.b.rate, 2), book: rnd((E.book.reduce((a, x) => a + x.terms.longRunSpread * x.bond.notional, 0) / tot) * 1e4, 1), bonds: Object.fromEntries(E.book.map((x) => [x.bond.id, { A: rnd(x.terms.A, 4), E: rnd(x.terms.E, 4), pfl: rnd(x.terms.pfl, 5), spread: rnd(x.terms.longRunSpread * 1e4, 1) }])) } });
  });
} else {
  const jobs = [{ key: 'base', o: {} }, ...FACTORS.flatMap(([, lo, hi], i) => [{ key: i + 'lo', o: lo }, { key: i + 'hi', o: hi }])], res = Object.fromEntries((await pool(import.meta.url, jobs)).map((r) => [r.key, r.r])), base = res.base;
  const out = { baseline: base, factors: FACTORS.map(([name, , , a, b], i) => ({ name, low: { label: a, ...res[i + 'lo'] }, high: { label: b, ...res[i + 'hi'] } })) };
  writeJson('data/sensitivity.json', out);
  console.log('baseline book', base.book, Object.entries(base.bonds).map(([k, v]) => `${k} ${v.A} ${(v.pfl * 100).toFixed(2)}% ${v.spread}`).join(' | '));
  for (const f of out.factors) console.log(f.name.padEnd(26), `book ${f.low.book} / ${f.high.book}`.padEnd(22), ['GAU', 'IMF', 'DEL', 'BOM'].map((k) => `${k} ${f.low.bonds[k].spread}/${f.high.bonds[k].spread}`).join('  '));
}
