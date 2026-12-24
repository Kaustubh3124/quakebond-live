// Fit the space-time ETAS model to M >= 5 earthquakes of 1975-2015, then test its forecasts for 2016 onwards against
//   Poisson              no aftershocks at all
//   RJ generic           Reasenberg & Jones (1989) with its Californian parameters, background rate fitted
//   RJ regional          the same, with productivity also fitted to this region
// Every forecast is one step ahead: the rate at each earthquake uses only what had happened before it. Tests follow the
// CSEP practice: number test, and paired T and W tests of the information gain per earthquake (Rhoades et al. 2011).
// Output: data/etas_fit.json. Run: node scripts/fit_etas.mjs
import * as H from '../js/hazard.js';
import * as X from '../js/etas.js';
import { catalogue, writeJson, rnd, clusterMean } from './lib.mjs';
const all = catalogue().filter((e) => e.mag >= H.MC && e.t >= Date.UTC(1975, 0, 1)), split = Date.UTC(2016, 0, 1), end = all.at(-1).t, t0 = performance.now();
const train = all.filter((e) => e.t < split), main = H.decluster(train), D = X.prepare(all, X.densityFn(X.backgroundGrid(main)));
const n0 = train.length, T = (split - all[0].t) / H.DAY, T2 = (end - all[0].t) / H.DAY + 1e-6, b = H.recurrence(all, end, { windows: [[H.MC, 1975]] }).b;
const etas = X.fit(D, n0, T), se = X.standardErrors(D, n0, T, etas.z);
const M = { etas: etas, rj: X.fit(D, n0, T, X.RJ_AS_ETAS), rjFit: X.fit(D, n0, T, X.RJ_AS_ETAS, { freeK: true }), poisson: X.fit(D, n0, T, { K: 0, alpha: 0, c: 1, p: 1.1 }) }, K = { etas: 5, rj: 1, rjFit: 2, poisson: 1 };
const nTest = D.n - n0, test = {}, rates = {};
// Poisson tail probabilities for the number test
const cdf = (k, lam) => { let q = Math.exp(-lam / 2), s = 0, lq = -lam; for (let i = 0; i <= k; i++) { s += Math.exp(lq); lq += Math.log(lam / (i + 1)); } return Math.min(1, s); };
for (const k of Object.keys(M)) { const s = X.logLik(D, M[k].P, n0, D.n, T, T2); rates[k] = X.lnRates(D, M[k].P, n0, D.n); test[k] = { ll: rnd(s.ll, 1), expected: rnd(s.integral, 1), observed: nTest, pLow: rnd(cdf(nTest, s.integral), 4), pHigh: rnd(1 - cdf(nTest - 1, s.integral), 4) }; }
// normal approximations are fine here: hundreds of earthquakes
const pNorm = (z) => 2 * (1 - H.Phi(Math.abs(z)));
function compare(a, c) {
  const shift = (test[a].expected - test[c].expected) / nTest, x = Array.from(rates[a], (v, i) => v - rates[c][i] - shift), m = x.reduce((q, v) => q + v, 0) / nTest, sd = Math.sqrt(x.reduce((q, v) => q + (v - m) ** 2, 0) / (nTest - 1)), se1 = sd / Math.sqrt(nTest);
  const r = x.map((v) => [Math.abs(v), v]).sort((p, q) => p[0] - q[0]); let W = 0; r.forEach(([, v], i) => { if (v > 0) W += i + 1; }); const n = nTest, zW = (W - (n * (n + 1)) / 4) / Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24);
  // earthquakes of one sequence are not independent, so the interval resamples 60-day blocks
  const bl = clusterMean(x.map((v, i) => ({ v, g: Math.floor(D.t[n0 + i] / 60) })), (q) => q.g, (q) => q.v);
  return { gain: rnd(m), t: rnd(m / se1, 1), pT: pNorm(m / se1), lo: bl.lo, hi: bl.hi, blocks: bl.events, median: rnd(x.slice().sort((p, q) => p - q)[Math.floor(n / 2)]), zW: rnd(zW, 1), pW: pNorm(zW) };
}
const compared = { etas_poisson: compare('etas', 'poisson'), etas_rj: compare('etas', 'rj'), etas_rjFit: compare('etas', 'rjFit'), rj_poisson: compare('rj', 'poisson'), rjFit_rj: compare('rjFit', 'rj') };
const sig = (o, n = 4) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toPrecision(n)]));
const out = {
  data: { mc: H.MC, train: ['1975-01-01', '2015-12-31'], test: ['2016-01-01', new Date(end).toISOString().slice(0, 10)], nTrain: n0, nTest, b: rnd(b) },
  etas: { ...sig(etas.P), nuPerYear: rnd(etas.P.nu * 365.25, 2), branching: rnd(X.branchingRatio(etas.P, b)), llTrain: rnd(etas.ll, 1), se: sig(se.se, 3), corr: se.corr.map((r) => r.map((v) => rnd(v, 2))) },
  rj: { ...X.RJ_AS_ETAS, nuPerYear: rnd(M.rj.P.nu * 365.25, 2), llTrain: rnd(M.rj.ll, 1) }, rjFit: { ...sig(M.rjFit.P), nuPerYear: rnd(M.rjFit.P.nu * 365.25, 2), llTrain: rnd(M.rjFit.ll, 1) }, poisson: { nuPerYear: rnd(M.poisson.P.nu * 365.25, 2), llTrain: rnd(M.poisson.ll, 1) },
  test, compared, aic: Object.fromEntries(Object.keys(M).map((k) => [k, rnd(2 * K[k] - 2 * M[k].ll, 1)])), pricing: sig({ ...X.etasToRJ(etas.P, b), bgr: b }), seconds: rnd((performance.now() - t0) / 1000, 1),
};
writeJson('data/etas_fit.json', out); console.log(out.data, out.etas, out.rjFit); console.table(test); console.table(compared); console.log(out.aic, out.pricing, out.seconds + ' s');
