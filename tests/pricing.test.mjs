// Trigger terms, valuation and the simulated book.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../js/hazard.js';
import * as Pr from '../js/pricing.js';
import * as R from '../js/risk.js';
import { near, build, bondOf } from './helpers.mjs';

const E = build(), day = H.DAY;

test('payout statistics are bounded, monotone and equal a numerical average', () => {
  const lo = H.payoutStats(Math.log(0.01), 0.1, 0.2), mid = H.payoutStats(Math.log(0.15), 0.1, 0.2), hi = H.payoutStats(Math.log(1), 0.1, 0.2);
  near(lo.f, 0, 1e-6); near(hi.f, 1, 1e-3); assert.ok(mid.pa > mid.f);
  let f = 0, w = 0; for (let z = -6; z <= 6; z += 0.001) { const p = Math.exp(-z * z / 2), x = 0.15 * Math.exp(0.25 * z); f += p * H.clamp01((x - 0.1) / 0.1); w += p; } near(mid.f, f / w, 1e-3);
});

test('the long-run spread is the chosen multiple of the expected loss, and aftershocks live at issue only add to it', () => {
  for (const { bond, terms: T } of E.book) { near(T.longRunSpread, 3 * T.bg.f, 1e-12, bond.city); assert.ok(T.spread >= T.longRunSpread - 1e-9, bond.city); }
});

test('triggers attach at 2% a year unless the 0.05 g floor decides', () => {
  for (const { bond, terms: T } of E.book) { assert.ok(T.A >= 0.05 && T.E > T.A && T.E >= T.A * 1.5, bond.city); if (T.A > 0.0501) near(T.pfl, 0.02, 1e-4, bond.city); else assert.ok(T.pfl <= 0.02 + 1e-6, bond.city); }
  assert.ok(bondOf(E, 'IMF').terms.A > 0.0501 && bondOf(E, 'BOM').terms.A === 0.05);
});

test('attachment probability and expected loss agree with 60,000 simulated years', () => {
  const Y = 60000, r = R.bookRisk(R.stochasticSet(E.grid, E.book.map((x) => x.bond), E.b.b, Y, 5), E.book);
  E.book.forEach((x, j) => { near(r.perBond[j].pAny, x.terms.pfl, 4 * Math.sqrt(x.terms.pfl / Y) + 0.05 * x.terms.pfl, `P(attach) ${x.bond.city}`); near(r.perBond[j].el, x.terms.el, 5 * Math.sqrt(x.terms.el / Y) + 0.07 * x.terms.el, `EL ${x.bond.city}`); });
  assert.ok(r.tvar99 >= r.var99 && r.divBenefit > 0 && r.divBenefit < 1);
});

test('without aftershocks the price equals the discounted cash flows, worked out separately', () => {
  const { bond, terms: T } = bondOf(E, 'GAU'), y = (t) => (t - bond.issue) / H.YEAR, k = (t) => Math.exp(-(T.rf + T.theta * T.bg.f) * y(t));
  const dates = Pr.couponDates(bond, bond.issue), want = dates.reduce((a, t) => a + (T.coupon / 4) * 100 * k(t), 0) + 100 * k(bond.maturity);
  assert.equal(dates.length, 12); near(Pr.value(bond, T, [], bond.issue).dirty, want, 1e-9);
});

test('bonds are issued near par', () => { for (const x of E.book) near(E.valueAt(x, x.bond.issue).clean, 100, 0.5, x.bond.city); });

test('a nearby quake cuts the price, which recovers as aftershock risk decays; a direct hit writes it down', () => {
  const a = build(), x = bondOf(a, 'GAU'), t = x.bond.issue + 200 * day, before = a.valueAt(x, t).clean;
  a.addScenario(26.9, 91.4, 6.2, 15, t); const d1 = a.valueAt(x, t + day), d90 = a.valueAt(x, t + 90 * day);
  assert.equal(d1.writedown, 0); assert.ok(d1.clean < before - 0.02, `drop ${before} -> ${d1.clean}`); assert.ok(d90.clean > d1.clean && d1.lam.cl > d90.lam.cl);
  a.clearScenarios(); a.addScenario(26.2, 91.8, 7.0, 15, t); const hit = a.valueAt(x, t + day); assert.ok(hit.writedown > 0.5 && hit.clean < 50);
});

test('payouts need an event of at least M5.5, as in the calibration', () => {
  const bond = { issue: 0, maturity: 1e13, lat: 28.6, lon: 77.2 }, terms = { A: 0.01, E: 0.02 }, small = { t: 10, mag: 5.4, lat: 28.6, lon: 77.2, depth: 10 };
  assert.equal(Pr.realised(bond, terms, [small], 100, H.indexPGA).w, 0); assert.ok(Pr.realised(bond, terms, [small, { ...small, t: 20, mag: 5.5 }], 100, H.indexPGA).w > 0);
});

test('event response: a direct hit almost surely pays, a distant event does not', () => {
  const site = { lat: 26.14, lon: 91.74 }, hit = R.eventResponse({ lat: 26.2, lon: 91.8, mag: 7.0, depth: 15 }, site, 0.06, 0.12);
  assert.ok(hit.pAny > 0.99 && hit.ef > 0.9); assert.equal(R.eventResponse({ lat: 30, lon: 80, mag: 6.0, depth: 15 }, site, 0.06, 0.12).pAny, 0);
});
