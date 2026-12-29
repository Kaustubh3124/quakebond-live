// Building losses, simulated shaking and the comparison of triggers.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import * as R from '../js/risk.js';
import { simulateTriggers } from '../js/sim.js';
import { near, json, build, bondOf } from './helpers.mjs';

const E = build(), GAU = bondOf(E, 'GAU').bond;

test('linear solver', () => {
  const A = [[4, 1, 0.5], [1, 3, 0.2], [0.5, 0.2, 2]], x = [1, -2, 3], b = A.map((r) => r.reduce((a, v, i) => a + v * x[i], 0));
  R.solveSym(A, b).forEach((v, i) => near(v, x[i], 1e-9));
});

test('building curves: read off the published steps, rise with shaking, and strengthening never adds loss', () => {
  const B = R.buildings(); near(B.reduce((a, c) => a + c.share, 0), 1, 1e-9);
  for (const c of B) {
    near(R.curveAt(c.lr, R.intensityGrid[20]), c.lr[20], 1e-9, c.label); assert.ok(R.curveAt(c.lr, 0.025) <= c.lr[0]);
    for (let i = 1; i < R.GRID.n; i++) assert.ok(c.lr[i] >= c.lr[i - 1] - 1e-9 && c.lr[i] <= 1 + 1e-9, c.label);
    for (const [k, u] of Object.entries(c.up)) if (u.im === c.im) for (let i = 0; i < R.GRID.n; i++) assert.ok(u.lr[i] <= c.lr[i] + 1e-4, `${c.label} ${k} step ${i}`); // the published tables are rounded
  }
});

test('expected annual loss of a step curve equals the rate of exceeding the step', () => {
  const lam = R.hazardCurve(E.grid, GAU, E.b.b), step = Float64Array.from({ length: R.GRID.n }, (_, i) => (i >= 20 ? 1 : 0)); near(R.annualLoss(step, lam), 0.5 * (lam[19] + lam[20]), 1e-12);
  for (let i = 1; i < lam.length; i++) assert.ok(lam[i] <= lam[i - 1] + 1e-15);
});

test('simulated station records have the variance and spatial correlation of the published models', () => {
  const n = 6000, e = { lat: 26.5, lon: 91.9, mag: 6.8, depth: 20 }, set = { events: Array.from({ length: n }, (_, i) => ({ ...e, year: i })), years: n }, ev = R.siteEvents(set, GAU, { n: 4, seed: 9 }), st = R.stationLayout(GAU, 4), s = H.gmSigma(6.8, H.distKm(e.lat, e.lon, GAU.lat, GAU.lon), 20, e.lat, e.lon);
  const mean = st.map((_, i) => ev.reduce((a, v) => a + v.rec[i], 0) / n), cov = (i, j) => ev.reduce((a, v) => a + (v.rec[i] - mean[i]) * (v.rec[j] - mean[j]), 0) / n;
  st.forEach((p, i) => { near(mean[i], H.gm(6.8, H.distKm(e.lat, e.lon, p.lat, p.lon), 20, e.lat, e.lon), 0.03, 'mean'); near(cov(i, i), s.tau ** 2 + s.phi ** 2, 0.03, 'variance'); });
  near(cov(0, 3), s.tau ** 2 + s.phi ** 2 * G.rhoSpace(H.distKm(st[0].lat, st[0].lon, st[3].lat, st[3].lon), 0, true), 0.03, 'covariance');
});

test('hedge effectiveness: 1 for a perfect hedge, 0 for none, negative for payouts in the wrong years', () => {
  const L = [0, 0, 1, 0.5, 0, 0, 0, 0]; near(R.hedge(L, L).he, 1, 1e-12); near(R.hedge(L, L.map(() => 0)).he, 0, 1e-12); assert.ok(R.hedge(L, [1, 0.5, 0, 0, 0, 0, 0, 0]).he < 0);
});

test('six triggers: designed at 2% a year, scored on unseen years, and stations beat a modelled index', () => {
  const s = simulateTriggers({ grid: E.grid, b: E.b.b, site: GAU, gmpe: 'tested', years: 12000, pa: 0.02, pe: 0.005, seed: 4 });
  assert.deepEqual(Object.keys(s.res), Object.keys(R.TRIGGERS)); for (const [k, r] of Object.entries(s.res)) if (k !== 'box') near(r.pfl, 0.02, 0.006, k);
  assert.ok(s.res.box.pfl < 0.026); // a small circle can pay less often: the model has no quakes below magnitude 5.5
  assert.ok(s.res.station.he > s.res.point.he + 0.1 && s.res.shakemap.he > s.res.model.he + 0.1); near(s.lossP, 0.02, 0.006);
  assert.equal(H.getGMPE(), 'tested');
});

test('designed with the published Indian models, a modelled PGA trigger pays out of step with the losses', () => {
  const job = { grid: E.grid, b: E.b.b, site: GAU, gmpe: 'tested', years: 12000, pa: 0.02, pe: 0.005, seed: 4 }, ok = simulateTriggers(job), bad = simulateTriggers({ ...job, contract: 'india' });
  assert.ok(bad.res.model.he < ok.res.model.he); near(bad.La, ok.La, 0.35 * ok.La, 'the loss layer stays right');
});

test('the published studies cover every case and city', () => {
  const b = json('data/basis_study.json'), r = json('data/retrofit_study.json'), l = json('data/logic_tree.json');
  assert.equal(Object.keys(b.cases).length, 16); for (const c of ['base', 'slight', 'wrongtrig', 'wrong', 'careful', 'carefultrig']) assert.equal(Object.keys(b.cases[c].avg).length, 11); for (const c of Object.values(b.cases)) assert.equal(Object.keys(c.cities).length, c.quiet ? 9 : 5); assert.equal(Object.values(b.cases).filter((c) => c.quiet).length, 6);
  assert.equal(r.models.tested.length, 9); assert.deepEqual(l.branches, [2187, 2187]); near(l.modelled.variance.reduce((a, v) => a + v.share, 0), 1, 0.1, 'first-order shares');
});

test('in the published study every trigger faces the same losses', () => {
  // Years with both a loss and a payout, counted from the payouts and from the losses, must agree. Until 29 December 2026 they did
  // not for the learned triggers in quiet cities. The file has four decimals, which sets the tolerance.
  for (const [name, c] of Object.entries(json('data/basis_study.json').cases)) for (const [id, q] of Object.entries(c.cities)) for (const [k, t] of Object.entries(q.t)) near(t.pfl - t.fals, q.lossP - t.miss, 2.1e-4, `${name} ${id} ${k}`);
});

test('every earthquake within 300 km counts, however weak, and the shaking map is computed for each', () => {
  const BOM = bondOf(E, 'BOM').bond, set = R.stochasticSet(E.grid, [BOM], E.b.b, 20000, 5), ev = R.siteEvents(set, BOM, { n: 5, seed: 6 });
  assert.equal(ev.length, set.events.filter((e) => H.distKm(e.lat, e.lon, BOM.lat, BOM.lon) <= 300).length); assert.ok(ev.filter((v) => v.station < 0.003).length > 50);
  assert.ok(ev.every((v) => v.shakemap > 0 && v.model > 0 && v.loss > 0 && v.low >= 0 && v.low <= 1));
});

test('a trigger on one station pays as often as the hazard curves say, with the right and with a wrong design model', () => {
  // Weak earthquakes were left out of the simulation until 29 December 2026. In Mumbai this lowered the level of the Indian design
  // from 0.0063 to 0.0035 g, so the simulated bond paid in 2.6% of years and not in 2.0%.
  for (const [id, rows] of [['BOM', 'india'], ['PAT', 'india'], ['BOM', 'tested']].map(([id, k]) => [id, k])) {
    const { bond } = bondOf(E, id), Y = 60000, sim = (o, k) => R.siteEvents(R.stochasticSet(E.grid, [bond], E.b.b, Y, k), bond, { ...o, n: 1, stations: 1, seed: k + 1 }), D = sim({ truth: rows, contract: rows }, 21), S = sim({ truth: 'tested', contract: rows }, 23);
    const s = R.basisStudy(D, S, Y, bond.pa, bond.pe, { keys: ['station'] }).res.station, want = json('data/gmpe_compare.json').rows.find((r) => r.id === id).recorded[rows]; near(s.A / want.A, 1, 0.1, `${id} ${rows}: level`); near(s.pfl / want.pReal, 1, 0.12, `${id} ${rows}: years with a payout`);
  }
});

test('the averages cover only cities whose insured layer lies in the range of the damage curves', () => {
  const b = json('data/basis_study.json'); near(b.first, R.buildings().reduce((a, c) => a + c.share * c.lr[0], 0), 1e-6);
  for (const [id, c] of Object.entries(b.cases.base.cities)) { assert.equal(c.Le > b.first, b.core.includes(id), id); assert.ok(b.core.includes(id) ? c.low < 0.1 : c.low > 0.4, id); }
  for (const [name, c] of Object.entries(b.cases)) for (const [k, v] of Object.entries(c.avg)) near(v.he, b.core.reduce((a, id) => a + c.cities[id].t[k].he, 0) / b.core.length, 6e-4, `${name} ${k}`);
});

test('without loss below the first step of the damage curves', () => { const { lr } = R.buildings()[4]; assert.ok(lr[0] > 0); assert.equal(R.curveAt(lr, 0.049, true), 0); near(R.curveAt(lr, 0.025), lr[0] / 2, 1e-12); near(R.curveAt(lr, 0.3, true), R.curveAt(lr, 0.3), 1e-12); });

test('the regression index learns from weak shaking too', () => {
  const ev = Array.from({ length: 400 }, (_, i) => { const a = -6 + 4 * ((i * 0.618) % 1), x = 0.3 * Math.sin(i * 7.1); return { rec: [a, a + x, a - x, a], M: 5.5 + ((i * 0.37) % 1) * 2, dr: 20 + ((i * 0.71) % 1) * 200, depth: 15, loss: 0.02 * Math.exp(a) }; }), f = R.fitMlIndex(ev), weak = ev.filter((v) => Math.max(...v.rec) < Math.log(0.01));
  assert.ok(weak.length > 50 && weak.every((v) => f(v) >= 0) && weak.filter((v) => f(v) > 0).length > weak.length / 2, 'earthquakes below 0.01 g are not ignored');
});
