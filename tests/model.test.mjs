// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import * as Pr from '../js/pricing.js';
import { Engine } from '../js/engine.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

test('normal CDF', () => {
  near(H.Phi(0), 0.5, 1e-7); near(H.Phi(1.96), 0.975, 1e-4); near(H.Phi(-1), 0.1587, 1e-4);
});

test('haversine distance Delhi-Mumbai is about 1150 km', () => {
  near(H.distKm(28.61, 77.21, 19.08, 72.88), 1150, 20);
});

test('b-value recovers b = 1 from a synthetic Gutenberg-Richter sample', () => {
  let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const ev = Array.from({ length: 20000 }, () => ({ mag: Math.round((5 - 0.05 - Math.log10(1 - r())) * 10) / 10 }));
  near(H.bValue(ev, 5).b, 1, 0.05);
});

test('Gardner-Knopoff removes aftershocks but keeps the mainshock', () => {
  const day = H.DAY, main = { id: 'm', t: 0, lat: 28, lon: 84, mag: 7.8 };
  const after = Array.from({ length: 30 }, (_, i) => ({ id: 'a' + i, t: (i + 1) * day, lat: 28 + i * 0.01, lon: 84.2, mag: 5 + (i % 5) * 0.2 }));
  const far = { id: 'f', t: 5 * day, lat: 10, lon: 70, mag: 5.5 };
  const out = H.decluster([main, ...after, far]);
  assert.deepEqual(out.map((e) => e.id).sort(), ['f', 'm']);
});

test('Reasenberg-Jones count equals the integral of the rate', () => {
  let acc = 0; const dt = 0.001;
  for (let t = 1; t < 30; t += dt) acc += H.rjRate(7, 5, t + dt / 2) * dt;
  near(H.rjCount(7, 5, 1, 30), acc, 1e-3 * acc);
});

test('payout stats are bounded and monotone in shaking', () => {
  const lo = H.payoutStats(Math.log(0.01), 0.1, 0.2), mid = H.payoutStats(Math.log(0.15), 0.1, 0.2), hi = H.payoutStats(Math.log(1), 0.1, 0.2);
  near(lo.f, 0, 1e-6); near(hi.f, 1, 1e-3); assert.ok(mid.f > 0.2 && mid.f < 0.8); assert.ok(mid.pa > mid.f);
});

test('Lane (2000) spread for PFL 1%, CEL 50% is about 5.1%', () => {
  near(Pr.laneSpread(0.01, 0.5), 0.0511, 0.001);
});

const events = H.parseCatalogue(fs.readFileSync(new URL('../data/catalogue.csv', import.meta.url), 'utf8'));

test('structured triggers hit their target attachment probability', () => {
  const E = new Engine(events).build();
  const gau = E.book.find((x) => x.bond.id === 'GAU');
  near(gau.terms.pfl, gau.bond.pa, 0.002, 'PFL');
  assert.ok(gau.terms.E > gau.terms.A);
});

test('bond prices near par at issue', () => {
  const E = new Engine(events).build();
  for (const x of E.book) near(E.valueAt(x, x.bond.issue).clean, 100, 0.5, x.bond.city);
});

test('a nearby quake cuts the price, which recovers as aftershock risk decays', () => {
  const E = new Engine(events).build();
  const x = E.book.find((b) => b.bond.id === 'GAU'), t = x.bond.issue + 200 * H.DAY;
  const before = E.valueAt(x, t).clean;
  E.addScenario(26.7, 91.5, 6.4, 15, t); // ~65 km away: below the trigger, but raises clustering
  const d1 = E.valueAt(x, t + H.DAY), d90 = E.valueAt(x, t + 90 * H.DAY);
  assert.equal(d1.writedown, 0);
  assert.ok(d1.clean < before - 0.05, `drop ${before} -> ${d1.clean}`);
  assert.ok(d90.clean > d1.clean, 'recovers');
  assert.ok(d1.lam.cl > d90.lam.cl);
});

test('a direct hit triggers a write-down', () => {
  const E = new Engine(events).build();
  const x = E.book.find((b) => b.bond.id === 'GAU'), t = x.bond.issue + 100 * H.DAY;
  E.addScenario(26.2, 91.8, 7.0, 15, t);
  const v = E.valueAt(x, t + H.DAY);
  assert.ok(v.writedown > 0.5); assert.ok(v.clean < 50);
});

// ---------- risk analytics ----------
import * as R from '../js/risk.js';

test('stochastic set reproduces the grid rate', () => {
  const E = new Engine(events).build();
  const set = R.stochasticSet(E.grid, [E.book[1].bond], E.b.b, 5000, 2);
  near(set.events.length / 5000, set.rate, 0.01 * set.rate);
  assert.ok(set.events.every((e) => e.mag >= 5 && e.mag <= 8.6));
});

test('simulated attachment probabilities agree with the analytic hazard', () => {
  const E = new Engine(events).build();
  const set = R.stochasticSet(E.grid, E.book.map((x) => x.bond), E.b.b, 20000, 4);
  const br = R.bookRisk(set, E.book);
  E.book.forEach((x, j) => near(br.perBond[j].pAny, x.terms.pfl, 0.5 * x.terms.pfl + 0.002, x.bond.city));
  assert.ok(br.tvar99 >= br.var99 && br.divBenefit > 0 && br.divBenefit < 1);
});

test('station-network trigger hedges better than a modelled point index', () => {
  const E = new Engine(events).build(), site = E.book[1].bond;
  const set = R.stochasticSet(E.grid, [site], E.b.b, 20000, 3);
  const bs = R.basisStudy(R.siteEvents(set, site), 20000, 0.02, 0.005);
  for (const k of Object.keys(R.TRIGGERS)) near(bs.res[k].pfl, 0.02, 0.004, k);
  assert.ok(bs.res.station.he > bs.res.point.he);
});

test('event response: a direct hit almost surely pays, a distant event does not', () => {
  const site = { lat: 26.14, lon: 91.74 };
  const hit = R.eventResponse({ lat: 26.2, lon: 91.8, mag: 7.0, depth: 15 }, site, 0.06, 0.12);
  const far = R.eventResponse({ lat: 30, lon: 80, mag: 6.0, depth: 15 }, site, 0.06, 0.12);
  assert.ok(hit.pAny > 0.99 && hit.ef > 0.9); assert.equal(far.pAny, 0);
});

// ---------- extensions: Indian GMPEs, ETAS, portfolio basis risk ----------
import * as X from '../js/etas.js';

test('Sharma et al. (2009) and Raghukanth & Iyengar (2007) match hand-computed PGA', () => {
  // log10 y = 1.017 + 0.1046*6 - 1.007*log10(sqrt(30^2 + 15^2)) = 0.10887 -> 1.2850 m/s^2 = 0.1310 g
  near(Math.exp(H.sharmaLn(6, 30)), 1.2850 / 9.80665, 2e-4);
  // ln y = 1.7236 - ln 50 - 0.0064*50 + 0.49 (NEHRP B) = -2.01842 -> 0.1329 g
  near(Math.exp(H.riLn(6, 50, 'wc')), Math.exp(-2.01842), 1e-4);
});

test('tectonic regions follow the Mmax split and Raghukanth-Iyengar zones', () => {
  assert.equal(H.tectonicRegion(28.6, 77.2), 'active'); // Delhi
  assert.equal(H.tectonicRegion(23.0, 72.6), 'wc'); // Ahmedabad
  assert.equal(H.tectonicRegion(13.0, 77.6), 'south'); // Bengaluru
  assert.equal(H.tectonicRegion(17.2, 73.8), 'koyna'); // Koyna dam
  assert.equal(H.tectonicRegion(25.6, 91.9), 'active'); // Shillong (east of 89E)
});

test('Joyner-Boore approximation is below epicentral distance and converges far away', () => {
  assert.ok(H.rjbApprox(20, 7.8) < 20);
  near(H.rjbApprox(500, 6), 500, 6); // within half a rupture length (6.3 km at M6)
});

test('the GMPE switch is used by the index and can be restored', () => {
  const ev = { mag: 7, lat: 28, lon: 84, depth: 15 }, site = { lat: 27.7, lon: 85.3 };
  H.setGMPE('generic'); const g = H.indexPGA(ev, site);
  H.setGMPE('india'); const i = H.indexPGA(ev, site);
  H.setGMPE('generic');
  assert.ok(g !== i && i > 0.02 && i < 1, `${g} ${i}`);
  near(H.reachKm(7, g, 15, 28, 84), H.distKm(28, 84, 27.7, 85.3), 1);
});

test('payouts need an event of at least M5, as in the trigger calibration', () => {
  const bond = { issue: 0, maturity: 1e13, lat: 28.6, lon: 77.2 }, terms = { A: 0.01, E: 0.02 };
  const small = { t: 10, mag: 4.6, lat: 28.6, lon: 77.2, depth: 10 }, big = { ...small, t: 20, mag: 5.0 };
  assert.equal(Pr.realised(bond, terms, [small], 100, H.indexPGA).w, 0);
  assert.ok(Pr.realised(bond, terms, [small, big], 100, H.indexPGA).w > 0);
});

test('ETAS likelihood reduces to Poisson when K = 0', () => {
  const u = () => 1e-4, ev = Array.from({ length: 50 }, (_, i) => ({ t: i * 7 * H.DAY, lat: 30, lon: 80, mag: 5.2 }));
  const D = X.prepare(ev, u), T = 400, nu = 0.12;
  const ll = X.logLik(D, { nu, K: 0, alpha: 1, c: 0.01, p: 1.1 }, 0, 50, 0, T).ll;
  near(ll, 50 * Math.log(nu * 1e-4) - nu * T, 1e-9);
});

test('Nelder-Mead finds the minimum of a shifted quadratic', () => {
  const r = X.nelderMead(([a, b]) => (a - 1) ** 2 + 3 * (b + 2) ** 2, [0, 0]);
  near(r.x[0], 1, 1e-3); near(r.x[1], -2, 1e-3);
});

test('ETAS fit beats Reasenberg-Jones and Poisson on the held-out catalogue', () => {
  const fit = JSON.parse(fs.readFileSync(new URL('../data/etas_fit.json', import.meta.url), 'utf8'));
  assert.ok(fit.test.etas.ll > fit.test.rj.ll && fit.test.rj.ll > fit.test.poisson.ll);
  assert.ok(fit.etas.branching > 0 && fit.etas.branching < 1);
  H.setClustering('etas', fit.pricing); assert.equal(H.getClustering(), 'etas'); near(H.RJ.p, fit.pricing.p, 1e-9);
  H.setClustering('rj'); assert.deepEqual({ ...H.RJ }, { ...H.RJ_GENERIC });
});

test('building damage ratio rises from 0 to 1 and retrofit lowers it', () => {
  assert.ok(R.bldgMdr(0.01, 1) < 0.01 && R.bldgMdr(5, 1) > 0.95);
  assert.ok(R.bldgMdr(0.3, 1.6) < R.bldgMdr(0.3, 1));
  const pf = R.portfolio({ lat: 26.14, lon: 91.74 });
  assert.equal(pf.B.length, 150); assert.ok(pf.value > 0);
});

test('portfolio basis study reports four triggers with held-out effectiveness', () => {
  const E = new Engine(events).build(), bond = E.book[1].bond;
  const set = R.stochasticSet(E.grid, [bond], E.b.b, 4000, 3);
  const s = R.basisStudy(R.siteEvents(set, bond, { lossModel: 'portfolio' }), 4000, 0.02, 0.005);
  assert.deepEqual(Object.keys(s.res), ['point', 'station', 'ml', 'box']);
  assert.ok(s.res.station.he > s.res.point.he, 'station network beats point PGA');
  for (const k of Object.keys(s.res)) assert.ok(Number.isFinite(s.res[k].heTest));
});

test('ETAS fit recovers known parameters from a simulated catalogue', () => {
  const ev = events.filter((e) => e.mag >= H.MC), grid = H.smoothedGrid(H.decluster(ev), 50), u = X.densityFn(grid);
  const TRUE = { nu: 0.1, K: 0.023, alpha: 1.15, c: 0.007, p: 1.0 };
  const sim = X.simulate(TRUE, grid, { years: 30, seed: 42 }), T = 30 * 365.25, D = X.prepare(sim, u);
  const f = X.fit(D, sim.length, T), se = X.standardErrors(D, sim.length, T, f.z);
  for (const k of ['nu', 'K', 'alpha', 'p']) assert.ok(Math.abs(f.P[k] - TRUE[k]) < 3.5 * se.se[k], `${k}: ${f.P[k]} vs ${TRUE[k]} (se ${se.se[k]})`);
});

test('sensitivity knobs change the model and reset cleanly', () => {
  const base = new Engine(events).build(), mum = (E) => E.book.find((x) => x.bond.id === 'BOM').terms;
  const lowFloor = new Engine(events, { triggerFloor: 0.01 }).build();
  assert.ok(mum(lowFloor).A < mum(base).A);
  new Engine(events, { mmaxShift: 0.3 }).build(); near(H.mmaxAt(30, 80), 8.9, 1e-9);
  new Engine(events).build(); near(H.mmaxAt(30, 80), 8.6, 1e-9); assert.equal(H.INDEX_SIGMA, 0.25);
});

test('recalibrated Indian GMPE matches the fitted coefficients and corrects small-M bias', async () => {
  const fs = await import('node:fs');
  const d = JSON.parse(fs.readFileSync(new URL('../data/gmpe_residuals.json', import.meta.url)));
  const c = d.calibration.coef.india;
  for (const k of ['c0', 'c1', 'c2']) assert.ok(Math.abs(H.INDIA_CAL[k] - c[k]) < 1e-3, k);
  assert.ok(Math.abs(H.CAL_SIGMA - d.subsets.all.models.indiaCal.sigma) < 0.01);
  // Recalibration lowers moderate-magnitude motion and leaves great-earthquake motion roughly unchanged.
  const lo = H.gm(5.5, 100, 10, 30, 80, 'indiacal') - H.gm(5.5, 100, 10, 30, 80, 'india');
  const hi = H.gm(7.8, 100, 10, 30, 80, 'indiacal') - H.gm(7.8, 100, 10, 30, 80, 'india');
  assert.ok(lo < -2 && Math.abs(hi) < 0.6, `${lo} ${hi}`);
  // Out-of-sample (leave-one-event-out) score beats the published models.
  assert.ok(d.calibration.loeo.india.llh < d.subsets.all.models.india.llh - 2);
});

test('retrofit never increases a building loss and leaves post-2016 stock unchanged', async () => {
  const R = await import('../js/risk.js');
  const site = { lat: 26.14, lon: 91.74 };
  const set = { years: 50, events: [{ lat: 26.3, lon: 91.9, mag: 7.2, depth: 15, year: 3 }, { lat: 25.9, lon: 91.5, mag: 6.1, depth: 20, year: 10 }] };
  H.setGMPE('india');
  const r = R.retrofitLosses(set, site, { seed: 3 });
  r.pf.B.forEach((q, i) => {
    assert.ok(r.ealRetro[i] <= r.eal[i] + 1e-9);
    if (q.era === 2) assert.ok(Math.abs(r.ealRetro[i] - r.eal[i]) < 1e-9);
  });
  assert.ok(r.yAsIs[3] > 0 && r.yRetro[3] < r.yAsIs[3]);
  H.setGMPE('generic');
});
