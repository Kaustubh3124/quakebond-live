// One-at-a-time sensitivity of trigger levels and long-run spreads to modelling assumptions,
// around the app's default model (Indian GMPEs, fitted ETAS). Writes data/sensitivity.json.
// Usage: node scripts/sensitivity.mjs
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';

const ev = H.parseCatalogue(fs.readFileSync(new URL('../data/catalogue.csv', import.meta.url), 'utf8'));
const etas = JSON.parse(fs.readFileSync(new URL('../data/etas_fit.json', import.meta.url), 'utf8')).pricing;
const BASE = { gmpe: 'india', clustering: 'etas', etas };
// [label, low option, high option, low label, high label]
const FACTORS = [
  ['Ground-motion model', { gmpe: 'generic' }, null, 'generic placeholder', null],
  ['b-value ± 0.1', { bShift: -0.1 }, { bShift: 0.1 }, 'b − 0.1', 'b + 0.1'],
  ['Mmax ± 0.3', { mmaxShift: -0.3 }, { mmaxShift: 0.3 }, '7.5 / 8.3', '8.1 / 8.9'],
  ['Smoothing kernel', { corrKm: 30 }, { corrKm: 75 }, '30 km', '75 km'],
  ['Background floor', { bgFloor: 0.01 }, { bgFloor: 0.15 }, '1%', '15%'],
  ['Index revision σ', { indexSigma: 0.15 }, { indexSigma: 0.35 }, '0.15', '0.35'],
  ['Trigger floor', { triggerFloor: 0.01 }, { triggerFloor: 0.03 }, '0.01 g', '0.03 g'],
  ['Catalogue start', { histStart: Date.UTC(1990, 0, 1) }, { histStart: Date.UTC(2000, 0, 1) }, '1990', '2000'],
];
const run = (o) => {
  const E = new Engine(ev, { ...BASE, ...o }).build();
  const tot = E.book.reduce((a, x) => a + x.bond.notional, 0);
  return {
    b: +E.b.b.toFixed(3),
    book: +(E.book.reduce((a, x) => a + x.terms.longRunSpread * x.bond.notional, 0) / tot * 1e4).toFixed(1),
    bonds: Object.fromEntries(E.book.map((x) => [x.bond.id, { A: +x.terms.A.toFixed(4), spread: +(x.terms.longRunSpread * 1e4).toFixed(1) }])),
  };
};
const base = run({}), out = { generated: new Date().toISOString(), baseline: base, factors: [] };
for (const [name, lo, hi, loL, hiL] of FACTORS) {
  const f = { name, low: lo && { label: loL, ...run(lo) }, high: hi && { label: hiL, ...run(hi) } };
  out.factors.push(f);
  console.log(name.padEnd(22), 'book', base.book, '→', f.low?.book, '/', f.high?.book, '| GAU', base.bonds.GAU.spread, '→', f.low?.bonds.GAU.spread, '/', f.high?.bonds.GAU.spread, '| BOM', base.bonds.BOM.spread, '→', f.low?.bonds.BOM.spread, '/', f.high?.bonds.BOM.spread);
}
H.setAssumptions();
fs.writeFileSync(new URL('../data/sensitivity.json', import.meta.url), JSON.stringify(out, null, 1));
