// Aftershock models: likelihood, fitting and the forecast test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../js/hazard.js';
import * as X from '../js/etas.js';
import { near, json, events } from './helpers.mjs';

test('Reasenberg-Jones count equals the integral of its rate', () => {
  let acc = 0; const dt = 0.001; for (let t = 1; t < 30; t += dt) acc += H.rjRate(7, 5, t + dt / 2) * dt; near(H.rjCount(7, 5, 1, 30), acc, 1e-3 * acc);
});

test('ETAS likelihood reduces to Poisson when nothing triggers', () => {
  const ev = Array.from({ length: 50 }, (_, i) => ({ t: i * 7 * H.DAY, lat: 30, lon: 80, mag: 5.2 })), nu = 0.12, T = 400;
  near(X.logLik(X.prepare(ev, () => 1e-4), { nu, K: 0, alpha: 1, c: 0.01, p: 1.1 }, 0, 50, 0, T).ll, 50 * Math.log(nu * 1e-4) - nu * T, 1e-9);
});

test('Nelder-Mead finds the minimum of a shifted quadratic', () => {
  const r = X.nelderMead(([a, b]) => (a - 1) ** 2 + 3 * (b + 2) ** 2, [0, 0]); near(r.x[0], 1, 1e-3); near(r.x[1], -2, 1e-3);
});

test('the fit recovers known parameters from a simulated catalogue', () => {
  const main = H.decluster(events.filter((e) => e.mag >= H.MC && e.t >= Date.UTC(1975, 0, 1))), grid = X.backgroundGrid(main), u = X.densityFn(grid), TRUE = { nu: 0.1, K: 0.021, alpha: 1.28, c: 0.0075, p: 1.0 };
  const sim = X.simulate(TRUE, grid, { b: 1.27, years: 30, seed: 42 }), T = 30 * 365.25, D = X.prepare(sim, u), f = X.fit(D, sim.length, T), { se } = X.standardErrors(D, sim.length, T, f.z);
  for (const k of ['nu', 'K', 'alpha', 'p']) near(f.P[k], TRUE[k], 3.5 * se[k], k);
});

test('stored fit: better than the simpler models on the unseen decade, count within chance, parameters load', () => {
  const { test: t, etas, data, pricing, compared } = json('data/etas_fit.json');
  assert.ok(t.etas.ll > t.rjFit.ll && t.rjFit.ll > t.poisson.ll); assert.ok(compared.etas_rj.lo > 0); near(t.etas.expected, data.nTest, 2 * Math.sqrt(data.nTest)); assert.ok(etas.branching > 0 && etas.branching < 1);
  H.setClustering('etas', pricing); assert.equal(H.getClustering(), 'etas'); near(H.RJ.p, pricing.p, 1e-9); H.setClustering('rj'); assert.deepEqual({ ...H.RJ }, { ...H.RJ_GENERIC });
});
