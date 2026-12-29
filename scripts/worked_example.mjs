// One bond and one real earthquake, step by step: the numbers behind the guide (docs/src/guide.html).
// The bond is the one on Imphal; the earthquake is Manipur, 3 January 2016, M6.7. Everything is computed with the functions
// the app and the studies use, and rounded so that each step can be redone with a calculator.
// Output: data/worked_example.json. Run: node scripts/worked_example.mjs
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import * as Pr from '../js/pricing.js';
import { Engine } from '../js/engine.js';
import { REPLAYS } from '../js/replays.js';
import { catalogue, readJson, writeJson, rnd } from './lib.mjs';

const events = catalogue(), etas = readJson('data/etas_fit.json').pricing, sig = (v, d = 4) => +v.toPrecision(d);
const engine = new Engine(events, { clustering: 'etas', etas }).build(), x = engine.book.find((q) => q.bond.id === 'IMF'), { bond, terms } = x, { grid, b } = engine;
const far = (e) => H.distKm(e.lat, e.lon, bond.lat, bond.lon);

// ---------- how often: the region, then the surroundings of the city ----------
const region = { events: engine.events.filter((e) => e.t < bond.issue && e.mag >= H.MC && e.t >= Date.UTC(1975, 0, 1)).length, mainshocks: Math.round(b.n), b: rnd(b.b), se: rnd(b.se), rate: rnd(b.rate, 2), above: [5.5, 6, 6.5, 7, 7.5, 8].map((m) => ({ m, perYear: sig(H.rateAbove(b, m), 3) })) };

// Every source within 300 km, split by magnitude, distance and layer: how many earthquakes a year, and how many of them push
// the index past the attachment level A.
const cuts = { mag: [[5.5, 6], [6, 6.5], [6.5, 7], [7, 7.5], [7.5, 9]], dist: [[0, 50], [50, 100], [100, 200], [200, 300]], layer: [['shallow'], ['deep']] };
const acc = Object.fromEntries(Object.entries(cuts).map(([k, v]) => [k, v.map(() => ({ rate: 0, pass: 0 }))])); let total = 0, cells = 0;
for (let y = 0; y < grid.ny; y++) for (let xi = 0; xi < grid.nx; xi++) {
  const lat = grid.lat0 + (y + 0.5) * grid.cell, lon = grid.lon0 + (xi + 0.5) * grid.cell, d = H.distKm(lat, lon, bond.lat, bond.lon), k = y * grid.nx + xi; if (d > 300) continue; cells++;
  for (const [rate, z0, deep] of [[grid.up[k], grid.uz[k], false], [grid.dn[k], grid.dz[k], true]]) {
    if (!(rate > 0)) continue;
    const bins = H.grBins(b.b, H.MMIN, H.mmaxAt(lat, lon, deep));
    for (const u of [-Math.SQRT1_2, 0, Math.SQRT1_2]) {
      const z = H.spreadDepth(z0, deep, u);
      for (const [m, p] of bins) {
        const r = (rate * p) / 3, pass = r * (1 - H.Phi((Math.log(terms.A) - H.gm(m, d, z, lat, lon)) / H.INDEX_SIGMA)); total += pass;
        const put = (key, i) => { acc[key][i].rate += r; acc[key][i].pass += pass; };
        put('mag', cuts.mag.findIndex(([lo, hi]) => m >= lo && m < hi)); put('dist', cuts.dist.findIndex(([lo, hi]) => d >= lo && d <= hi)); put('layer', deep ? 1 : 0);
      }
    }
  }
}
const src = H.siteSources(grid, bond.lat, bond.lon, b.b), want = H.exceedRate(src, terms.A); // the fast version used everywhere else
if (Math.abs(total / want - 1) > 0.01) throw new Error(`the split does not add up: ${total} against ${want}`);
const split = Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, v.map((q, i) => ({ from: cuts[k][i][0], to: cuts[k][i][1], perYear: sig(q.rate, 3), pass: sig(q.pass / q.rate, 3), perYearPass: sig(q.pass, 3), share: rnd(q.pass / total) }))]));

// ---------- trigger levels, expected payout, price ----------
const full = H.siteSources(grid, bond.lat, bond.lon, b.b, { full: true });
const curve = [0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4].map((v) => ({ x: v, modelled: sig(H.exceedRate(src, v), 3), recorded: sig(H.exceedRate(full, v), 3) }));
const steps = Array.from({ length: 5 }, (_, i) => terms.A + (i * (terms.E - terms.A)) / 4).map((v) => ({ x: rnd(v, 4), rate: sig(H.exceedRate(src, v), 4) }));
const byHand = steps.reduce((s, q, i) => s + (i ? (q.rate + steps[i - 1].rate) / 2 : 0), 0) / 4; // trapezium rule, four steps

// ---------- the earthquake ----------
const quake = events.find((e) => e.id === 'us10004b2n'), repi = far(quake), rjb = H.rjbApprox(repi, quake.mag), top = H.topOfRupture(quake.mag, quake.depth), rrup = H.hypo(rjb, top), rhypo = H.hypo(repi, quake.depth), M = quake.mag;
// the terms of Parker et al. (2022), as in js/gmm.js
const h = 35 * 10 ** (((M - 7.6) * Math.log10(35 / 3.12)) / 3.6), R = Math.hypot(rrup, h);
const parker = { h: rnd(h, 2), R: rnd(R, 2), terms: { constant: 9.907 + 0.3004, distance: rnd(-2.543 * Math.log(R), 4), saturation: rnd(0.1 * M * Math.log(R / Math.hypot(1, h)), 4), absorption: rnd(-0.00255 * R, 4), magnitude: rnd(1.84 * (M - 7.6) - 0.05 * (M - 7.6) ** 2, 4), depth: rnd(0.0314 * (Math.min(67, quake.depth) - 67), 4) } };
const lnParker = Object.values(parker.terms).reduce((s, v) => s + v, 0), median = Object.fromEntries(['tested', 'alt', 'india'].map((g) => [g, Math.exp(H.gm(M, repi, quake.depth, quake.lat, quake.lon, g))]));
const sharma = Math.exp(G.sharma(M, rhypo)); // on rock, reverse faulting; made for shallow earthquakes, used in the guide because it is short
if (Math.abs(lnParker - Math.log(median.tested)) > 1e-3) throw new Error('the worked formula and the code disagree');
// what people in Imphal reported, next to what each set predicts on the same ground
const cell = readJson('data/macroseismic.json').records.filter((r) => r.ev === quake.id && H.distKm(r.slat, r.slon, bond.lat, bond.lon) < 10)[0];
const felt = { reported: cell.mmi, responses: cell.n, vs30: cell.vs30, predicted: Object.fromEntries(Object.keys(median).map((g) => { const ln = H.gm(M, cell.repi, quake.depth, quake.lat, quake.lon, g); return [g, rnd(G.pgaToMmi(ln + H.siteAmp(cell.vs30, Math.exp(ln)), M, cell.rrup), 1)]; })) };

// ---------- the bond through the earthquake: issued a week before from what was known then ----------
const start = Date.parse(REPLAYS.find((r) => r.id === 'manipur').start);
const replay = Object.fromEntries(['tested', 'alt', 'india'].map((g) => {
  const en = new Engine(events, { clustering: 'etas', etas, gmpe: g }).build(start), y = en.book.find((q) => q.bond.id === 'IMF'), at = (t) => en.valueAt(y, t), I = H.indexPGA(quake, y.bond), after = at(quake.t + H.DAY);
  return [g, { A: sig(y.terms.A), E: sig(y.terms.E), coupon: rnd(y.terms.coupon, 4), index: sig(I), payout: rnd(H.clamp01((I - y.terms.A) / (y.terms.E - y.terms.A)), 3), before: rnd(at(quake.t - 1000).clean, 1), after: rnd(after.clean, 1), monthLater: rnd(at(quake.t + 30 * H.DAY).clean, 1) }];
}));
// aftershocks of M >= 5 expected after it, first with the fitted model, then with the generic one
const count = (name) => { H.setClustering(name, etas); return [1, 7, 30, 365].map((d) => ({ days: d, n: sig(H.rjCount(M, H.MC, 0, d), 3) })); };
const aftershocks = { etas: count('etas'), generic: count('rj') }; aftershocks.seen = [1, 7, 30, 365].map((d) => ({ days: d, n: events.filter((e) => e.t > quake.t && e.t <= quake.t + d * H.DAY && e.mag >= H.MC && H.distKm(e.lat, e.lon, quake.lat, quake.lon) <= 100).length }));
H.setGMPE('tested');

writeJson('data/worked_example.json', {
  bond: { id: bond.id, city: bond.city, lat: bond.lat, lon: bond.lon, notional: bond.notional, issue: new Date(bond.issue).toISOString().slice(0, 10), years: 3, A: sig(terms.A), E: sig(terms.E), pa: rnd(Pr.rateToProb(terms.bg.pa), 4), f: sig(terms.bg.f), spread: sig(terms.longRunSpread), rf: terms.rf, coupon: sig(terms.rf + terms.longRunSpread) },
  region, windows: [6, 6.7, 7].map((m) => { const w = H.gkWindow(m); return { m, km: Math.round(w.km), days: Math.round(w.days) }; }), split, total: sig(total), cells, curve, steps, byHand: sig(byHand),
  quake: { id: quake.id, date: new Date(quake.t).toISOString().slice(0, 10), mag: M, depth: quake.depth, repi: rnd(repi, 1), length: rnd(H.ruptureKm(M), 1), width: rnd(10 ** (-1.01 + 0.32 * M), 1), rjb: rnd(rjb, 1), top: rnd(top, 1), rrup: rnd(rrup, 1), rhypo: rnd(rhypo, 1), sharma: rnd(sharma, 4), median: Object.fromEntries(Object.entries(median).map(([k, v]) => [k, sig(v)])), parker, lnParker: rnd(lnParker, 4), felt },
  replay, aftershocks,
});
