// Epistemic uncertainty in the payout probability of the issued bonds (logic tree), and
// how often the contract index disagrees with the shaking a city actually feels.
//
// 1. Logic tree. The contract fixes the trigger levels (A, E) and the index formula (the Indian GMPEs
//    in the default model). What is uncertain is how often that index will cross A. Each branch rebuilds
//    the hazard (seismicity rates, b-value, Mmax, smoothing, background floor, catalogue window, index
//    revision noise) and re-prices the *same* contract terms. GMPE choice is not a branch here: under a
//    modelled-index trigger it is part of the contract, and its error is basis risk (part 2).
// 2. Index vs shaking. Recorded ground motion scatters around the GMPE median with the residual sigma
//    measured in scripts/gmpe_residuals.mjs. Treating index and true shaking as independent draws around
//    the same median (index: revision noise only), we compute, per bond, the share of index triggers where
//    true shaking stayed below A ("false triggers") and the share of true exceedances the index missed.
//
// Usage: node scripts/logic_tree.mjs   (needs data/gmpe_residuals.json)
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';
import { rateToProb } from '../js/pricing.js';

const rd = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const ev = H.parseCatalogue(fs.readFileSync(new URL('../data/catalogue.csv', import.meta.url), 'utf8'));
const etas = rd('../data/etas_fit.json').pricing;
const resid = rd('../data/gmpe_residuals.json');
const BASE = { gmpe: 'india', clustering: 'etas', etas };

// [name, [[option, weight, label], ...]]. Three-point weights 0.25/0.5/0.25 or 0.2/0.6/0.2.
const BRANCHES = [
  ['Background floor', [[{ bgFloor: 0.01 }, 0.25, '1%'], [{ bgFloor: 0.05 }, 0.5, '5%'], [{ bgFloor: 0.15 }, 0.25, '15%']]],
  ['Smoothing kernel', [[{ corrKm: 30 }, 0.25, '30 km'], [{ corrKm: 50 }, 0.5, '50 km'], [{ corrKm: 75 }, 0.25, '75 km']]],
  ['b-value', [[{ bShift: -0.1 }, 0.2, 'b − 0.1'], [{ bShift: 0 }, 0.6, 'fitted'], [{ bShift: 0.1 }, 0.2, 'b + 0.1']]],
  ['Mmax', [[{ mmaxShift: -0.3 }, 0.2, '−0.3'], [{ mmaxShift: 0 }, 0.6, 'base'], [{ mmaxShift: 0.3 }, 0.2, '+0.3']]],
  ['Catalogue window', [[{ histStart: null }, 0.5, 'full'], [{ histStart: Date.UTC(1990, 0, 1) }, 0.25, 'from 1990'], [{ histStart: Date.UTC(2000, 0, 1) }, 0.25, 'from 2000']]],
  ['Index revision σ', [[{ indexSigma: 0.15 }, 0.25, '0.15'], [{ indexSigma: 0.25 }, 0.5, '0.25'], [{ indexSigma: 0.35 }, 0.25, '0.35']]],
];

// ---- contract terms from the base model ----
const base = new Engine(ev, BASE).build();
const multiple = base.opts.multiple;
const contract = base.book.map((x) => ({ id: x.bond.id, city: x.bond.city, lat: x.bond.lat, lon: x.bond.lon, notional: x.bond.notional, A: x.terms.A, E: x.terms.E, el: x.terms.el, pfl: x.terms.pfl, spread: x.terms.longRunSpread }));

// ---- enumerate the tree ----
const combos = BRANCHES.reduce((acc, [, opts]) => acc.flatMap((c) => opts.map((o) => [...c, o])), [[]]);
console.log(`${combos.length} branches`);
const results = []; // { w, els: [per bond], pfls, spreads }
const t0 = Date.now();
for (const c of combos) {
  const o = Object.assign({}, BASE, ...c.map((x) => x[0]));
  const w = c.reduce((a, x) => a * x[1], 1);
  const E = new Engine(ev, o).build(); // leaves the branch's GMPE / Mmax / sigma in module state
  const per = contract.map((k) => {
    const src = H.siteSources(E.grid, k.lat, k.lon, E.b.b);
    const bg = H.backgroundRates(src, k.A, k.E);
    return { el: rateToProb(bg.f), pfl: rateToProb(bg.pa), spread: multiple * bg.f };
  });
  results.push({ w, labels: c.map((x) => x[2]), per });
}
H.setAssumptions();
console.log(`enumerated in ${((Date.now() - t0) / 1000).toFixed(0)} s`);

function wq(vals, ws, q) { // weighted quantile
  const idx = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]);
  let acc = 0; const tot = ws.reduce((a, b) => a + b, 0);
  for (const i of idx) { acc += ws[i]; if (acc >= q * tot) return vals[i]; }
  return vals[idx[idx.length - 1]];
}
const W = results.map((r) => r.w);
const bonds = contract.map((k, j) => {
  const el = results.map((r) => r.per[j].el), sp = results.map((r) => r.per[j].spread), pfl = results.map((r) => r.per[j].pfl);
  const mean = (v) => v.reduce((a, x, i) => a + x * W[i], 0);
  const m = mean(sp);
  return {
    id: k.id, city: k.city, notional: k.notional, A: +k.A.toFixed(4), E: +k.E.toFixed(4),
    base: { el: k.el, pfl: k.pfl, spread: k.spread },
    el: { mean: mean(el), p5: wq(el, W, 0.05), p50: wq(el, W, 0.5), p95: wq(el, W, 0.95) },
    pfl: { mean: mean(pfl), p5: wq(pfl, W, 0.05), p95: wq(pfl, W, 0.95) },
    spread: { mean: m, p5: wq(sp, W, 0.05), p50: wq(sp, W, 0.5), p95: wq(sp, W, 0.95), sd: Math.sqrt(mean(sp.map((v) => (v - m) ** 2))) },
    // Weight of branches under which the coupon (set from the base model) is too low.
    pUnderpriced: results.reduce((a, r, i) => a + (r.per[j].spread > k.spread ? W[i] : 0), 0),
  };
});
// Book totals (notional-weighted).
const tot = contract.reduce((a, k) => a + k.notional, 0);
const bookSp = results.map((r) => r.per.reduce((a, p, j) => a + p.spread * contract[j].notional, 0) / tot);
const book = { base: contract.reduce((a, k) => a + k.spread * k.notional, 0) / tot, mean: bookSp.reduce((a, v, i) => a + v * W[i], 0), p5: wq(bookSp, W, 0.05), p50: wq(bookSp, W, 0.5), p95: wq(bookSp, W, 0.95) };

// Variance share of each branch set (first-order: variance of the conditional mean).
const varShare = BRANCHES.map(([name, opts], b) => {
  const cond = opts.map(([, w, lab]) => {
    const sel = results.map((r, i) => i).filter((i) => results[i].labels[b] === lab);
    const ws = sel.reduce((a, i) => a + W[i], 0);
    return { w, m: sel.reduce((a, i) => a + bookSp[i] * W[i], 0) / ws, lab };
  });
  const mu = cond.reduce((a, c) => a + c.w * c.m, 0);
  return { name, v: cond.reduce((a, c) => a + c.w * (c.m - mu) ** 2, 0), cond: cond.map((c) => ({ label: c.lab, book: c.m })) };
});
const totVar = bookSp.reduce((a, v, i) => a + W[i] * (v - book.mean) ** 2, 0);
varShare.forEach((v) => { v.share = v.v / totVar; });

// ---- index vs shaking ----
H.setGMPE('india'); H.setAssumptions();
const scen = {
  epicentral: { sigma: resid.subsets.large.models.india.sigma, label: 'Index on epicentral distance (as priced)' },
  rupture: { sigma: resid.subsets.large.models.indiaRup.sigma, label: 'Index on rupture distance (finite fault)' },
};
const basis = contract.map((k) => {
  const src = H.siteSources(base.grid, k.lat, k.lon, base.b.b);
  const lA = Math.log(k.A), sI = H.INDEX_SIGMA;
  const row = { id: k.id, city: k.city };
  for (const [name, s] of Object.entries(scen)) {
    let RI = 0, RY = 0, RB = 0;
    for (const so of src) so.bins.forEach(([, wb], i) => {
      const mu = so.mus[i]; if (mu + 5 * Math.max(sI, s.sigma) < lA) return;
      const pI = 1 - H.Phi((lA - mu) / sI), pY = 1 - H.Phi((lA - mu) / s.sigma), r = so.rate * wb;
      RI += r * pI; RY += r * pY; RB += r * pI * pY;
    });
    row[name] = { indexRate: RI, shakeRate: RY, both: RB, falseShare: 1 - RB / RI, missShare: 1 - RB / RY };
  }
  return row;
});
const avg = (k, f) => basis.reduce((a, b) => a + b[k][f], 0) / basis.length;

const out = {
  generated: new Date().toISOString(), nBranches: combos.length,
  branches: BRANCHES.map(([n, o]) => ({ name: n, options: o.map(([, w, l]) => ({ label: l, w })) })),
  book, bonds, varShare, basis, basisScenarios: scen,
  basisMean: Object.fromEntries(Object.keys(scen).map((k) => [k, { falseShare: avg(k, 'falseShare'), missShare: avg(k, 'missShare') }])),
};
fs.writeFileSync(new URL('../data/logic_tree.json', import.meta.url), JSON.stringify(out, null, 1));
const bp = (v) => (v * 1e4).toFixed(0);
console.log('book spread bp: base', bp(book.base), 'mean', bp(book.mean), '5–95%', bp(book.p5), '–', bp(book.p95));
for (const b of bonds) console.log(b.id, 'base', bp(b.base.spread), 'mean', bp(b.spread.mean), `[${bp(b.spread.p5)}, ${bp(b.spread.p95)}]`, 'P(under)', b.pUnderpriced.toFixed(2));
for (const v of varShare) console.log(v.name.padEnd(18), (v.share * 100).toFixed(0) + '%', v.cond.map((c) => `${c.label}:${bp(c.book)}`).join(' '));
for (const b of basis) console.log(b.id, 'epi false/miss', b.epicentral.falseShare.toFixed(2), b.epicentral.missShare.toFixed(2), '| rup', b.rupture.falseShare.toFixed(2), b.rupture.missShare.toFixed(2));
console.log(out.basisMean);
