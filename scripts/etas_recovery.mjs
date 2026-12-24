// Can the fitting code find parameters it should find? Simulate catalogues with known ETAS parameters, refit each one,
// and report the bias, the spread and how often the 95% interval contains the truth.
// Output: data/etas_recovery.json. Run: node scripts/etas_recovery.mjs [replicates]
import { isMainThread, parentPort } from 'node:worker_threads';
import * as H from '../js/hazard.js';
import * as X from '../js/etas.js';
import { catalogue, readJson, writeJson, pool, mean, rnd } from './lib.mjs';
const YEARS = 41, KEYS = ['nu', 'K', 'alpha', 'c', 'p'], fitted = readJson('data/etas_fit.json').etas, b = readJson('data/etas_fit.json').data.b, pick = Object.fromEntries(KEYS.map((k) => [k, fitted[k]])), beta = b * Math.LN10;
// A: the values fitted to the real catalogue. B: magnitude scaling as strong as Reasenberg-Jones assumes, same productivity overall.
const SCEN = { fitted: pick, highAlpha: { ...pick, alpha: 1.8, K: (fitted.K * (beta - 1.8)) / (beta - fitted.alpha) } };
if (!isMainThread) {
  const grid = X.backgroundGrid(H.decluster(catalogue().filter((e) => e.mag >= H.MC && e.t >= Date.UTC(1975, 0, 1) && e.t < Date.UTC(2016, 0, 1)))), u = X.densityFn(grid);
  parentPort.on('message', ({ name, seed }) => { const sim = X.simulate(SCEN[name], grid, { b, years: YEARS, seed }), D = X.prepare(sim, u), T = YEARS * 365.25, f = X.fit(D, sim.length, T); parentPort.postMessage({ name, seed, n: sim.length, est: f.P, se: X.standardErrors(D, sim.length, T, f.z).se }); });
} else {
  const N = +(process.argv[2] || 200), jobs = Object.keys(SCEN).flatMap((name) => Array.from({ length: N }, (_, i) => ({ name, seed: 1001 + i }))), runs = await pool(import.meta.url, jobs), out = { replicates: N, years: YEARS, b, scenarios: {} };
  for (const [name, truth] of Object.entries(SCEN)) {
    const R = runs.filter((r) => r.name === name).sort((x, y) => x.seed - y.seed), summary = Object.fromEntries(KEYS.map((k) => { const e = R.map((r) => r.est[k]), m = mean(e); return [k, { true: +truth[k].toPrecision(4), mean: +m.toPrecision(4), biasPct: rnd((m / truth[k] - 1) * 100, 1), sdAcross: +Math.sqrt(e.reduce((a, v) => a + (v - m) ** 2, 0) / (N - 1)).toPrecision(3), meanSE: +mean(R.map((r) => r.se[k])).toPrecision(3), coverage95: rnd(R.filter((r) => Math.abs(r.est[k] - truth[k]) <= 1.96 * r.se[k]).length / N, 2) }]; }));
    out.scenarios[name] = { true: truth, summary, meanEvents: Math.round(mean(R.map((r) => r.n))) }; console.log(name, out.scenarios[name].meanEvents, 'events'); console.table(summary);
  }
  writeJson('data/etas_recovery.json', out);
}
