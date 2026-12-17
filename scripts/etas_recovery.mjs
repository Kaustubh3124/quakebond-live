// Parameter-recovery study: simulate ETAS catalogues with known parameters (set to the fit on
// the real catalogue), refit each one, and report bias and 95% interval coverage.
// Usage: node scripts/etas_recovery.mjs [replicates]   (writes data/etas_recovery.json)
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import * as X from '../js/etas.js';

const N = +(process.argv[2] || 20), years = 41;
const ev = H.parseCatalogue(fs.readFileSync(new URL('../data/catalogue.csv', import.meta.url), 'utf8')).filter((e) => e.mag >= H.MC && e.t < Date.UTC(2016, 0, 1));
const grid = H.smoothedGrid(H.decluster(ev), years), u = X.densityFn(grid);
const fitted = JSON.parse(fs.readFileSync(new URL('../data/etas_fit.json', import.meta.url), 'utf8')).etas;
const keys = ['nu', 'K', 'alpha', 'c', 'p'];
// Scenario A: the real-data fit. Scenario B: a Reasenberg-Jones-like high alpha (1.8) with K set
// for the same branching ratio, to check the estimator is not pulled towards low alpha.
const SCEN = {
  fitted: { nu: fitted.nu, K: fitted.K, alpha: fitted.alpha, c: fitted.c, p: fitted.p },
  highAlpha: { nu: fitted.nu, K: fitted.K * (2.3 - 1.8) / (2.3 - fitted.alpha), alpha: 1.8, c: fitted.c, p: fitted.p },
};
const out = { generated: new Date().toISOString(), replicates: N, years, scenarios: {} };
for (const [name, TRUE] of Object.entries(SCEN)) {
const runs = [];
for (let s = 1; s <= N; s++) {
  const sim = X.simulate(TRUE, grid, { years, seed: 1000 + s }), D = X.prepare(sim, u), T = years * 365.25;
  const f = X.fit(D, sim.length, T), se = X.standardErrors(D, sim.length, T, f.z);
  runs.push({ seed: 1000 + s, n: sim.length, est: f.P, se: se.se });
  console.log(name, s, sim.length, keys.map((k) => `${k} ${f.P[k].toPrecision(3)}±${se.se[k].toPrecision(2)}`).join('  '));
}
const summary = Object.fromEntries(keys.map((k) => {
  const est = runs.map((r) => r.est[k]), mean = est.reduce((a, v) => a + v, 0) / N;
  const sd = Math.sqrt(est.reduce((a, v) => a + (v - mean) ** 2, 0) / (N - 1));
  const meanSE = runs.reduce((a, r) => a + r.se[k], 0) / N;
  const cover = runs.filter((r) => Math.abs(r.est[k] - TRUE[k]) <= 1.96 * r.se[k]).length / N;
  return [k, { true: +TRUE[k].toPrecision(4), mean: +mean.toPrecision(4), biasPct: +((mean / TRUE[k] - 1) * 100).toFixed(1), sdAcross: +sd.toPrecision(3), meanSE: +meanSE.toPrecision(3), coverage95: +cover.toFixed(2) }];
}));
out.scenarios[name] = { true: TRUE, summary, meanEvents: Math.round(runs.reduce((a, r) => a + r.n, 0) / N) };
console.table(summary);
}
fs.writeFileSync(new URL('../data/etas_recovery.json', import.meta.url), JSON.stringify(out, null, 1));
