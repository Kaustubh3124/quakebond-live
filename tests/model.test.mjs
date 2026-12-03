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
