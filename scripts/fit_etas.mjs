// Fit space-time ETAS to the USGS catalogue (train 1975-2015) and compare one-step
// forecasts for 2016 onwards with Reasenberg-Jones and Poisson. Writes data/etas_fit.json.
// Usage: node scripts/fit_etas.mjs
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import * as X from '../js/etas.js';

const all = H.parseCatalogue(fs.readFileSync(new URL('../data/catalogue.csv', import.meta.url), 'utf8'))
  .filter((e) => e.mag >= H.MC).sort((a, b) => a.t - b.t);
const split = Date.UTC(2016, 0, 1), end = all[all.length - 1].t;
const train = all.filter((e) => e.t < split);
const years = (split - all[0].t) / H.YEAR;
const main = H.decluster(train), b = H.bValue(main).b;
const u = X.densityFn(H.smoothedGrid(main, years));
const t0 = performance.now();
const D = X.prepare(all, u);
const iTrain = train.length, T = (split - all[0].t) / H.DAY, T2 = (end - all[0].t) / H.DAY + 1e-6;

const etas = X.fit(D, iTrain, T);
const se = X.standardErrors(D, iTrain, T, etas.z);
const rj = X.fit(D, iTrain, T, X.RJ_AS_ETAS);
const pois = X.fit(D, iTrain, T, { K: 0, alpha: 0, c: 1, p: 1.1 });
const score = (P) => X.logLik(D, P, iTrain, D.n, T, T2);
const test = { etas: score(etas.P), rj: score(rj.P), poisson: score(pois.P) };
const nTest = D.n - iTrain;
const ig = (k) => (test[k].ll - test.poisson.ll) / nTest;
const out = {
  generated: new Date().toISOString(),
  data: { source: 'USGS ComCat via data/catalogue.csv', mc: H.MC, train: [new Date(all[0].t).toISOString().slice(0, 10), '2015-12-31'], test: ['2016-01-01', new Date(end).toISOString().slice(0, 10)], nTrain: iTrain, nTest, bDeclustered: +b.toFixed(3) },
  etas: { ...Object.fromEntries(Object.entries(etas.P).map(([k, v]) => [k, +v.toPrecision(4)])), nuPerYear: +(etas.P.nu * 365.25).toFixed(2), branching: +X.branchingRatio(etas.P, b).toFixed(3), llTrain: +etas.ll.toFixed(1),
    se: Object.fromEntries(Object.entries(se.se).map(([k, v]) => [k, +v.toPrecision(3)])),
    corr: se.corr.map((r) => r.map((v) => +v.toFixed(2))) },
  rj: { ...X.RJ_AS_ETAS, nuPerYear: +(rj.P.nu * 365.25).toFixed(2), llTrain: +rj.ll.toFixed(1) },
  poisson: { nuPerYear: +(pois.P.nu * 365.25).toFixed(2), llTrain: +pois.ll.toFixed(1) },
  test: Object.fromEntries(Object.entries(test).map(([k, v]) => [k, { ll: +v.ll.toFixed(1), expected: +v.integral.toFixed(1), observed: nTest, gainPerEvent: +ig(k).toFixed(3) }])),
  pricing: Object.fromEntries(Object.entries({ ...X.etasToRJ(etas.P, b), bgr: b }).map(([k, v]) => [k, +v.toPrecision(4)])),
  aic: { etas: +(2 * 5 - 2 * etas.ll).toFixed(1), rj: +(2 * 1 - 2 * rj.ll).toFixed(1), poisson: +(2 * 1 - 2 * pois.ll).toFixed(1) },
  seconds: +((performance.now() - t0) / 1000).toFixed(1),
};
fs.writeFileSync(new URL('../data/etas_fit.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
