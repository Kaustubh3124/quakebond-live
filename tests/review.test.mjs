// The additions of the review of December 2026: the Himalayan front as a fault, the local equations, the measure for the worst
// years, and the comparison with the OpenQuake engine. Expected values are worked out by hand or by another route.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import * as R from '../js/risk.js';
import * as F from '../scripts/front.mjs';
import { INDIAN, lnMean } from '../js/indian.js';
import fs from 'node:fs';
import { build, json, near } from './helpers.mjs';
const E = build(), B = F.budget(E), FR = json('data/front_test.json'), site = (id) => E.book.find((x) => x.bond.id === id).bond;

test('the fault releases exactly what the map leaves over', () => {
  near(F.moment(8), 10 ** 21.05, 1e15); near(F.moment(9) / F.moment(8), 10 ** 1.5, 1e-9); // the scale of Hanks and Kanamori (1979)
  F.CASES.forEach((c, i) => {
    near((B.rates[i] * F.meanMoment(B.b, F.M0, c.mmax) + B.small) / (c.share * B.gps), 1, 1e-9, c.key);
    near(B.rates[i], FR.budget.cases[i].rate75, 6e-5, `${c.key}: data/front_test.json is out of date`);
  });
  assert.ok(B.all < 0.1 * B.gps, 'the map releases a small part of what GPS shows');
});

test('places lie where they should with respect to the front', () => {
  const at = (id) => F.place(site(id).lon, site(id).lat).x;
  assert.ok(at('DEL') < -120 && at('GAU') < 0 && at('PAT') < -80, 'Delhi, Guwahati and Patna lie south of it'); assert.ok(at('GTK') > 0 && at('GTK') < F.REACH, 'Gangtok lies above the plane');
  assert.ok(F.above(84.73, 28.23), 'the source of the Gorkha earthquake lies above the plane'); assert.ok(!F.above(77.2, 28.6) && !F.above(93.9, 24.8), 'Delhi and Imphal do not');
  near(F.lengthKm, 2500, 250); // the front from Kashmir to Assam
});

test('every earthquake of the fault is counted once, and none of the map twice', () => {
  const S = site('GTK'), src = F.frontSources(S.lat, S.lon, 'tested', 1, B.b, 9), all = src.reduce((s, q) => s + q.w.reduce((a, w) => a + w, 0), 0);
  assert.ok(all > 0.2 && all <= 1 + 1e-9, `share of ruptures within 300 km: ${all}`);
  const o = { model: 'tested', full: true }, A = 0.2, map = H.exceedRate(H.siteSources(E.grid, S.lat, S.lon, B.b, o), A), quiet = H.exceedRate(F.quietSources(E.grid, B.inside, S.lat, S.lon, B.b, o), A);
  assert.ok(quiet < map && quiet > 0.5 * map, `without its great earthquakes the map gives less: ${quiet} against ${map}`);
  const none = F.quietSources(E.grid, new Uint8Array(B.inside.length), S.lat, S.lon, B.b, o); near(H.exceedRate(none, A) / map, 1, 1e-9, 'nothing removed, nothing changed');
});

test('nothing in the front results contradicts the main model', () => {
  for (const r of FR.rows) {
    const S = E.book.find((x) => x.bond.city === r.city).bond, now = H.levelForRate(H.siteSources(E.grid, S.lat, S.lon, B.b, { model: 'tested', full: true }), -Math.log(0.98));
    near(r.models.tested.base.A / now, 1, 0.02, `${r.city}: data/front_test.json is out of date`); near(r.chance.base.tested.any, 0.02, 2e-4);
    for (const c of ['m9', 'm9hw', 'm86', 'm9all']) assert.ok(r.models.tested[c].A >= 0.97 * r.models.tested.base.A, `${r.city} ${c}`);
  }
});

test('the measure for the worst years follows from the losses by hand', () => {
  // ten years; the two worst cost 1.0 and 0.5 before the payouts, and 0.5 and 0.1 after them (losses less payouts)
  const L = [0, 0, 0, 0.1, 0.2, 0.4, 1, 0.5, 0, 0], P = [0, 0, 0, 0, 0.1, 0.3, 0.5, 0.6, 0.2, 0];
  near(R.tailHedge(L, P, 0.2), 1 - (0.5 + 0.1) / 1.5, 1e-12); near(R.tailHedge(L, L, 0.2), 1, 1e-12); near(R.tailHedge(L, L.map(() => 0), 0.2), 0, 1e-12);
});

test('the local equations give the values of their published formulas', () => {
  const q = (k) => INDIAN.find((x) => x.key === k), g = (k, m, r, e = r) => Math.exp(q(k).ln(m, r, e));
  assert.equal(INDIAN.length, 12); assert.equal(new Set(INDIAN.map((x) => x.key)).size, 12);
  // Sharma (1998): log10 A = -1.072 + 0.3903 M - 1.21 log10(X + e^(0.5873 M)), A in g
  near(g('sharma98', 6.5, 50), 10 ** (-1.072 + 0.3903 * 6.5 - 1.21 * Math.log10(50 + Math.exp(0.5873 * 6.5))), 1e-6);
  // Kumar et al. (2017): log10 A = -1.497 + 0.3882 M - 1.19 log10(X + e^(0.2876 M)); (2021): -1.091 + 0.3245 M - 1.0632 log10(X + e^(0.4561 M)). Worked out by hand.
  near(g('kumar17', 6.8, 20), 0.2742, 1e-4); near(g('kumar17', 5, 50), 0.02401, 1e-5); near(g('kumar21', 6, 30), 0.12413, 1e-5);
  // as the compendium prints them, without the magnitude in the exponent, both are higher near the rupture
  for (const k of ['kumar17', 'kumar21']) assert.ok(q(k).asPrinted(6.5, 20) > q(k).ln(6.5, 20) + 0.2, k);
  // all of them stay in the range of measured shaking for M6.5 at 30 km, and fall with distance
  for (const x of INDIAN) { const near30 = Math.exp(x.ln(6.5, 30, 28)), far = Math.exp(x.ln(6.5, 100, 99)); assert.ok(near30 > 0.02 && near30 < 1, `${x.name}: ${near30} g`); assert.ok(far < near30, x.name); near(lnMean(x, 6.5, 30, 28), x.ln(6.5, 30, 28) - (x.larger ? Math.log(1.1) : 0), 1e-12); }
});

test('the Himalayan model is compared on rock, not with its value for soil', () => {
  near(Math.log10(Math.exp(G.sharma(6.5, 20) - G.sharma(6.5, 20, 'rs', false))), -0.0735, 1e-9);
  const S = site('GTK'), ln = H.gm(6.5, 40, 15, S.lat, S.lon, 'india'); near(ln, G.sharma(6.5, H.rjbApprox(40, 6.5)), 1e-9, 'the hazard model uses the value for rock');
});

test('our trigger levels agree with the OpenQuake engine', () => {
  for (const r of json('data/openquake_check.json').rows) {
    const S = E.book.find((x) => x.bond.city === r.city).bond, src = H.siteSources(E.grid, S.lat, S.lon, B.b, { model: 'tested', full: true });
    near(r.tested.A / H.levelForRate(src, -Math.log(0.98)), 1, 0.02, `${r.city}: data/openquake_check.json is out of date`);
    for (const k of ['A', 'E']) near(r.tested_like[k] / r.tested[k], 1, 0.06, `${r.city} ${k}`);
  }
});

test('the OpenQuake engine gives the main result as well: bonds set with the published Indian models pay too rarely', () => {
  const D = json('data/openquake_bonds.json'), gc = json('data/gmpe_compare.json'), mean = (f) => D.rows.reduce((s, r) => s + f(r), 0) / D.rows.length;
  assert.equal(D.rows.length, 9);
  for (const r of D.rows) for (const m of ['india', 'careful']) {
    const o = gc.rows.find((x) => x.id === r.id).recorded[m]; // the numbers printed in the paper
    near(r.ours[m].A / o.A, 1, 0.005, `${r.id} ${m}: data/openquake_bonds.json is out of date`); near(r.ours[m].chance / o.pReal, 1, 0.005, `${r.id} ${m}`);
    near(r.engine[m].A / r.ours[m].A, 1, 0.06, `${r.id} ${m}: level`); near(r.engine[m].chance, r.ours[m].chance, 0.0007, `${r.id} ${m}: chance`);
  }
  for (const m of ['india', 'careful']) { near(mean((r) => r.ours[m].chance), gc.rows.reduce((s, r) => s + r.recorded[m].pReal, 0) / 9, 2e-5, m); near(mean((r) => r.engine[m].chance), mean((r) => r.ours[m].chance), 0.0004, m); assert.ok(mean((r) => r.engine[m].chance) < 0.016, m); }
});

test('the limit of M5.5 does not favour the main result, and the decision log quotes the right numbers', () => {
  const C = (k) => FR.cases.find((q) => q.key === k), pc = (x, d) => (100 * x).toFixed(d) + '%', log = fs.readFileSync(new URL('../docs/decision-log.md', import.meta.url), 'utf8').split('\n').find((l) => l.startsWith('| 57 |'));
  for (const c of FR.cases) { near(c.own.near.tested, 0.02, 2e-5, c.key); near(c.own.nine.tested, 0.02, 2e-5, c.key); } // a bond set with the truth keeps its promise in every case
  near(C('base').own.nine.india, json('data/gmpe_compare.json').summary.india.pReal, 1e-4, 'two programs, one number');
  assert.ok(C('five').own.nine.india < C('base').own.nine.india); assert.ok(FR.rows.every((r) => r.own.five.india <= r.own.base.india * 1.02), 'in every single city');
  for (const v of [pc(C('five').chance.tested.any, 1), pc(C('five').own.nine.india, 2), pc(C('base').own.nine.india, 2)]) assert.ok(log.includes(v), `decision log, row 57: ${v}`);
});

test('the relations between acceleration and felt intensity give the values worked out by hand', () => {
  // 0.1 g = 98.0665 cm/s2, log10 = 1.99152; 0.02 g = 19.6133 cm/s2, log10 = 1.29255
  const at = (g, k) => G.pgaToMmi(Math.log(g), k);
  for (const [k, strong, weak] of [['global', 6.2506, 4.3988], ['california', 5.7686, 3.7835], ['himalaya', 6.5806, 4.3208], ['china', 6.3414, 4.3101], ['iran', 6.3306, 3.9051]]) { near(at(0.1, k), strong, 1e-3, k); near(at(0.02, k), weak, 1e-3, k); }
  near(at(0.1), at(0.1, 'global'), 1e-12, 'the relation used everywhere is the global one'); assert.ok(at(1e-9) === 1 && at(50) === 10, 'the scale ends at 1 and 10');
});

test('the Himalayan model within its range: the model itself inside, the best-tested one outside', () => {
  const both = (m, d, z, la, lo, s) => [H.gm(m, d, z, la, lo, s), H.gmSigma(m, d, z, la, lo, s).sigma], same = (a, b, msg) => a.forEach((x, i) => near(x, b[i], 1e-12, msg));
  for (const m of [5.5, 6, 6.5, 7]) for (const d of [10, 60, 95]) { assert.ok(H.rjbApprox(d, m) <= 100); same(both(m, d, 15, 30, 80, 'careful'), both(m, d, 15, 30, 80, 'india'), `M${m} at ${d} km`); }
  for (const [m, d] of [[5.5, 130], [6.5, 140], [7, 160], [7.5, 20], [8, 250]]) same(both(m, d, 15, 30, 80, 'careful'), both(m, d, 15, 30, 80, 'tested'), `M${m} at ${d} km`);
  same(both(6.5, 200, 90, 24.8, 93.9, 'careful'), both(6.5, 200, 90, 24.8, 93.9, 'india'), 'deep earthquakes keep the model of Gupta (2010)'); same(both(6, 200, 15, 20, 77, 'careful'), both(6, 200, 15, 20, 77, 'india'), 'and the peninsula its own');
});

test('bonds set with it: one city worked out again, and the decision log quotes the right numbers', () => {
  const gc = json('data/gmpe_compare.json'), S = site('DDN'), src = (m) => H.siteSources(E.grid, S.lat, S.lon, B.b, { model: m, full: true }), rate = -Math.log(0.98), chance = (m) => 1 - Math.exp(-H.exceedRate(src('tested'), H.levelForRate(src(m), rate)));
  for (const m of ['india', 'careful']) near(chance(m), gc.rows.find((r) => r.id === 'DDN').recorded[m].pReal, 2e-4, m);
  assert.ok(gc.rows.every((r) => r.recorded.careful.pReal >= r.recorded.india.pReal - 3e-4), 'the range never makes the model look worse');
  const log = fs.readFileSync(new URL('../docs/decision-log.md', import.meta.url), 'utf8').split('\n'), line = (n) => log.find((l) => l.startsWith(`| ${n} |`)), pc = (x, d) => (100 * x).toFixed(d) + '%';
  for (const [n, v] of [[60, pc(gc.summary.india.pReal, 1)], [60, pc(gc.summary.careful.pReal, 1)], [61, pc(gc.mixedFaulting.pReal, 2)], [22, pc(gc.mixedFaulting.pReal, 1)], [22, pc(gc.carefulMixed.pReal, 1)], [33, pc(json('data/basis_study.json').cases.wrongtrig.avg.point.he, 0)], [33, pc(json('data/basis_study.json').cases.carefultrig.avg.point.he, 0)]]) assert.ok(line(n).includes(v), `decision log, row ${n}: ${v}`);
});

test('every learned trigger finished learning', () => {
  const ml = json('data/basis_study.json').ml; assert.ok(ml.longest, 'data/basis_study.json is out of date');
  for (const [k, n] of Object.entries(ml.longest)) assert.ok(n < ml.chosen[k].params.max_iter, `${k}: ${n} rounds`);
});

test('near and distant records are scored on the same earthquakes as the reference', () => {
  const F = json('data/gmpe_test.json').family; assert.equal(F.list.length, 13);
  assert.ok(F.nCentral <= F.n && F.nFar < F.n); // records of M5 and more: all within 300 km, those of M5-7 within 100 km, those beyond 100 km
  for (const q of F.list) { near(q.near.score - F.referenceNear, q.near.minusTested.mean, 2e-3, q.name); near(q.far.score - F.referenceFar, q.far.minusTested.mean, 2e-3, q.name); near(q.felt.score - F.referenceFelt, q.felt.minusTested.mean, 2e-3, q.name); }
});
