// Earthquake catalogue, recurrence, maps and the hazard integral.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../js/hazard.js';
import * as R from '../js/risk.js';
import { near, read, json, events, weekly, build, bondOf } from './helpers.mjs';

const E = build();

test('normal distribution and distances', () => {
  near(H.Phi(0), 0.5, 1e-7); near(H.Phi(1.96), 0.975, 1e-4); near(H.Phi(-1), 0.1587, 1e-4);
  near(H.distKm(28.61, 77.21, 19.08, 72.88), 1150, 20, 'Delhi-Mumbai');
  const [la, lo] = H.offset(28, 84, 100, 1); near(H.distKm(28, 84, la, lo), 100, 0.6);
});

test('magnitude conversion is the same in the browser and in the script that builds the catalogue', () => {
  const m = read('scripts/build_data.py').match(/MB_MW = \(([\d.]+), ([\d.]+)\)/); assert.ok(m); near(+m[1], H.MB_MW.slope, 1e-12); near(+m[2], H.MB_MW.intercept, 1e-12);
  near(H.toMw(5, 'mb'), 5.172, 1e-9); near(H.toMw(6, 'ms'), 6.09, 1e-9); near(H.toMw(7, 'ms'), 7.01, 1e-9); assert.equal(H.toMw(6.3, 'mww'), 6.3);
  for (const list of [events, weekly]) for (const e of list.filter((_, i) => i % 40 === 0)) near(e.mag, H.toMw(e.m0, e.mt), 0.0051, e.id);
});

test('the studies read a frozen catalogue, the one that the paper describes, and the app a newer one', () => {
  const cc = json('data/catalogue_checks.json'), last = (list) => Math.max(...list.map((e) => e.t));
  assert.equal(events.length, cc.events); assert.equal(new Date(last(events)).toISOString().slice(0, 10), cc.to); assert.ok(last(weekly) >= last(events) && weekly.length > 6000);
  assert.match(read('scripts/lib.mjs'), /catalogue_study\.csv/); assert.match(read('js/feed.js'), /data\/catalogue\.csv/);
});

test('Gardner-Knopoff windows remove aftershocks but keep the mainshock and distant events', () => {
  const main = { id: 'm', t: 0, lat: 28, lon: 84, mag: 7.8 }, after = Array.from({ length: 30 }, (_, i) => ({ id: 'a' + i, t: (i + 1) * H.DAY, lat: 28 + i * 0.01, lon: 84.2, mag: 5 + (i % 5) * 0.2 }));
  assert.deepEqual(H.decluster([main, ...after, { id: 'f', t: 5 * H.DAY, lat: 10, lon: 70, mag: 5.5 }]).map((e) => e.id).sort(), ['f', 'm']);
});

test('the other aftershock windows match their published values and bracket the default', () => {
  // reference: openquake.hmtk.seismicity.declusterer.distance_time_windows at M6
  const W = H.CLUSTER_WINDOWS, u = W.uhrhammer(6), g = W.gruenthal(6); near(u.km, 44.701, 0.001); near(u.days, 93.691, 0.001); near(g.km, 70.199, 0.001); near(g.days, 530.850, 0.001);
  const ev = events.filter((e) => H.usable(e)), n = (k) => H.decluster(ev, W[k]).length; assert.ok(n('uhrhammer') > n('gk') && n('gk') > n('gruenthal'), [n('uhrhammer'), n('gk'), n('gruenthal')].join());
});

test('Weichert fit recovers b and the rate from a catalogue with unequal completeness', () => {
  const r = R.rng(3), b = 0.95, rate = 12, end = Date.UTC(2026, 0, 1), beta = b * Math.LN10, ev = [];
  for (let t = Date.UTC(1900, 0, 1); t < end; t += (-Math.log(1 - r()) / rate) * H.YEAR) { const mag = H.MMIN - Math.log(1 - r() * (1 - Math.exp(-beta * (8.6 - H.MMIN)))) / beta; if (mag >= H.completeAt(t)) ev.push({ t, mag }); }
  const f = H.recurrence(ev, end); near(f.b, b, 3 * f.se, 'b'); near(f.rate, rate, 1.6, 'rate'); assert.ok(f.se > 0.01 && f.se < 0.06);
});

test('magnitude bins sum to one and reproduce the exceedance formula', () => {
  const bins = H.grBins(0.9, 5.5, 8.6); near(bins.reduce((a, [, p]) => a + p, 0), 1, 1e-9);
  const m7 = bins.filter(([m]) => m > 7).reduce((a, [, p]) => a + p, 0); near(m7, H.rateAbove({ b: 0.9, rate: 1 }, 7), 1e-9);
});

test('epicentre map is a probability map with bounded smoothing widths', () => {
  const m = E.main.filter((e) => e.t >= Date.UTC(1975, 0, 1)), w = H.adaptiveWidths(m); assert.ok(Math.min(...w) >= 20 && Math.max(...w) <= 120);
  const g = H.epicentreMap(E.main, { until: E.issue }); near(g.p.reduce((a, v) => a + v, 0), 1, 1e-6); assert.ok(Math.min(...g.p) > 0);
  near(E.grid.rate.reduce((a, v) => a + v, 0), E.b.rate, 1e-6 * E.b.rate, 'rates add up'); E.grid.rate.forEach((v, k) => near(E.grid.up[k] + E.grid.dn[k], v, 1e-12));
});

test('default focal depths are ignored and the shallow map stays within limits', () => {
  assert.equal(H.measuredDepth(33), false); assert.equal(H.measuredDepth(10), false); assert.equal(H.measuredDepth(23.4), true);
  assert.ok(Math.min(...E.grid.uz) >= 5 && Math.max(...E.grid.uz) <= H.SHALLOW_KM);
  assert.equal(H.spreadDepth(8, false, -1), 5); assert.equal(H.spreadDepth(45, false, 1), 50); assert.equal(H.spreadDepth(55, true, -1), 51);
});

test('hazard integral: rates are conserved and levels invert exceedance rates', () => {
  const { bond } = bondOf(E, 'GAU'), cells = R.localCells(E.grid, [bond]);
  for (const full of [false, true]) {
    const s = H.siteSources(E.grid, bond.lat, bond.lon, E.b.b, { full }); near(s.reduce((a, q) => a + q.w.reduce((x, y) => x + y, 0), 0), cells.total, 1e-6 * cells.total);
    for (const rate of [0.02, 0.005]) { const x = H.levelForRate(s, rate); near(H.exceedRate(s, x), rate, 1e-6); }
    assert.ok(H.exceedRate(s, 0.1) > H.exceedRate(s, 0.2));
  }
});

test('regions, rupture geometry and the model switch', () => {
  for (const [la, lo, r] of [[28.6, 77.2, 'active'], [23, 72.6, 'wc'], [13, 77.6, 'south'], [17.2, 73.8, 'koyna'], [25.6, 91.9, 'active']]) assert.equal(H.tectonicRegion(la, lo), r);
  assert.ok(H.rjbApprox(20, 7.8) < 20); near(H.rjbApprox(500, 6), 500, 6); near(H.rjbApprox(0, 7), 0, 1e-9);
  const ev = { mag: 7, lat: 28, lon: 84, depth: 15 }, site = { lat: 27.7, lon: 85.3 }, v = Object.keys(H.GMPES).map((k) => { H.setGMPE(k); return H.indexPGA(ev, site); }); H.setGMPE('tested');
  assert.equal(new Set(v.map((x) => x.toFixed(6))).size, 4, 'five sets, but beyond its range the careful one equals the best-tested one'); near(v[Object.keys(H.GMPES).indexOf('careful')], v[Object.keys(H.GMPES).indexOf('tested')], 1e-12); assert.ok(v.every((x) => x > 0.01 && x < 0.6), v.join());
  near(H.reachKm(7, v[0], 15, 28, 84), H.distKm(28, 84, 27.7, 85.3), 1);
});

test('assumptions change the model and reset cleanly', () => {
  const bom = (e) => bondOf(e, 'BOM').terms.A;
  assert.ok(bom(build({ triggerFloor: 0.03 })) < bom(E)); build({ mmaxShift: 0.3 }); near(H.mmaxAt(30, 80), 8.9, 1e-9);
  build(); near(H.mmaxAt(30, 80), 8.6, 1e-9); assert.equal(H.INDEX_SIGMA, 0.25);
});
