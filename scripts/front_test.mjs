// Two things that the hazard model of this project leaves out, and what they would change for bonds on recorded shaking and for
// strengthening houses: (1) the Himalayan front as a fault (scripts/front.mjs), (2) earthquakes of M5 to 5.5.
// In the set `careful` the earthquakes of the front (M7.5 and more) follow the default model: they are above the range of Sharma et al.
// Output: data/front_test.json. Run: node scripts/front_test.mjs
import { isMainThread, parentPort } from 'node:worker_threads';
import * as H from '../js/hazard.js';
import * as R from '../js/risk.js';
import * as F from './front.mjs';
import * as Pr from '../js/pricing.js';
import { Engine } from '../js/engine.js';
import { catalogue, loadBuildings, writeJson, rnd, mean, pool } from './lib.mjs';
const RA = -Math.log(1 - 0.02), RE = -Math.log(1 - 0.005), MODELS = ['tested', 'alt', 'india', 'careful'], U = [-Math.SQRT1_2, 0, Math.SQRT1_2];
// observed: independent earthquakes of M5 to 5.5 since 1975 for each one of M5.5 or more
const lowShare = (eng) => { const q = eng.main.filter((e) => e.t >= Date.UTC(1975, 0, 1)); return q.filter((e) => e.mag >= 5 - 1e-9 && e.mag < 5.5 - 1e-9).length / q.filter((e) => e.mag >= 5.5 - 1e-9).length; };

if (!isMainThread) {
  const eng = new Engine(catalogue()).build(), g = eng.grid, b = eng.b.b, B = F.budget(eng), low = lowShare(eng), RC = loadBuildings().filter((c) => c.up.high), P = (r) => 1 - Math.exp(-r);
  parentPort.on('message', (i) => {
    const S = eng.book[i].bond, res = { city: S.city, front: rnd(F.place(S.lon, S.lat).x, 0), models: {} }, src = {};
    for (const model of MODELS) {
      const o = { model, full: true }, base = H.siteSources(g, S.lat, S.lon, b, o), quiet = F.quietSources(g, B.inside, S.lat, S.lon, b, o), add = new Map();
      for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) { const la = g.lat0 + (y + 0.5) * g.cell, lo = g.lon0 + (x + 0.5) * g.cell, k = y * g.nx + x, d = H.distKm(S.lat, S.lon, la, lo); if (d > 300) continue; for (const [r, z0, dp] of [[g.up[k], g.uz[k], false], [g.dn[k], g.dz[k], true]]) if (r > 0) for (const u of U) for (const [m, p] of H.grBins(b, 5, 5.5)) { const z = H.spreadDepth(z0, dp, u), s = rnd(H.gmSigma(m, d, z, la, lo, model).sigma, 2); (add.get(s) || add.set(s, []).get(s)).push([H.gm(m, d, z, la, lo, model), (r * low * p) / 3]); } }
      const five = [...base, ...[...add].map(([s, v]) => { v.sort((a, c) => a[0] - c[0]); return { s, mu: v.map((q) => q[0]), w: v.map((q) => q[1]) }; })];
      src[model] = { base, five, ...Object.fromEntries(F.CASES.map((c, q) => [c.key, [...quiet, ...F.frontSources(S.lat, S.lon, model, B.rates[q], b, c.mmax, { wall: c.wall })]])) };
    }
    for (const m of MODELS) res.models[m] = Object.fromEntries(Object.entries(src[m]).map(([k, s]) => [k, { A: rnd(H.levelForRate(s, RA), 4), E: rnd(H.levelForRate(s, RE), 4) }]));
    // yearly chance that a bond pays anything, and all, if its levels ignore the case but the case and the best-tested model are true
    res.chance = Object.fromEntries(Object.keys(src.tested).map((k) => [k, Object.fromEntries(MODELS.map((m) => { const [A, E] = [RA, RE].map((r) => H.levelForRate(src[m].base, r)); return [m, { any: rnd(P(H.exceedRate(src.tested[k], A)), 4), all: rnd(P(H.exceedRate(src.tested[k], E)), 4) }]; }))]));
    // the same if the designer knows the case as well: levels set with it, best-tested model true
    res.own = Object.fromEntries(Object.keys(src.tested).map((k) => [k, Object.fromEntries(MODELS.map((m) => [m, rnd(P(H.exceedRate(src.tested[k], H.levelForRate(src[m][k], RA))), 5)]))]));
    // break-even cost of strengthening concrete frames to high ductility (50 years, 8%), as in scripts/retrofit_study.mjs
    const af = (1 - 1.08 ** -50) / 0.08, value = (front) => { const lam = R.SOILS.map(([, vs30]) => [0, 1, 2, 3].map((im) => { const s = front ? [...F.quietSources(g, B.inside, S.lat, S.lon, b, { im, vs30, model: 'tested', full: true }), ...F.frontSources(S.lat, S.lon, 'tested', B.rates[0], b, F.CASES[0].mmax, { im, vs30 })] : H.siteSources(g, S.lat, S.lon, b, { im, vs30, model: 'tested', full: true }); return R.intensityGrid.map((x) => H.exceedRate(s, x)); })); let w = 0, dmg = 0, all = 0;
      for (const c of RC) R.SOILS.forEach(([share, ], s) => { const an = (v) => [R.annualLoss(v.lr, lam[s][v.im]) * (1 + c.contents), R.annualLoss(v.fatal, lam[s][v.im])], [l0, d0] = an(c), [l1, d1] = an(c.up.high), q = share * c.share, lives = ((d0 - d1) * c.occupantsPerM2 * 0.65 * 420000) / c.costPerM2; w += q; dmg += q * (l0 - l1); all += q * (l0 - l1 + lives); }); return [rnd((af * dmg) / w, 5), rnd((af * all) / w, 5)]; };
    // the bond as issued (modelled PGA, floor of 0.05 g): the levels stay, the earthquakes change
    { const { A, E } = eng.book[i].terms, o = { model: 'tested' }, was = Pr.structure(S, H.siteSources(g, S.lat, S.lon, b, o), { model: eng.opts.model, multiple: eng.opts.multiple, rf: eng.opts.rf, floor: eng.opts.triggerFloor }), now = [...F.quietSources(g, B.inside, S.lat, S.lon, b, o), ...F.frontIndex(S.lat, S.lon, B, F.CASES[0], B.rates[0])], r = H.backgroundRates(now, A, E), r0 = H.backgroundRates(H.siteSources(g, S.lat, S.lon, b, o), A, E);
      res.issued = { notional: S.notional, spread: rnd(eng.book[i].terms.longRunSpread * 1e4, 1), pfl: [rnd(P(r0.pa), 4), rnd(P(r.pa), 4)], el: [rnd(r0.f, 5), rnd(r.f, 5)], check: rnd(was.A / A, 3) }; }
    res.retrofit = { base: value(false), front: value(true) }; parentPort.postMessage(res);
  });
} else {
  const t0 = Date.now(), eng = new Engine(catalogue()).build(), B = F.budget(eng), rows = await pool(import.meta.url, eng.book.map((_, i) => i)), near = rows.filter((r) => r.front > -250 && r.city !== 'Imphal'), geo = (v) => rnd(F.geoMean(v), 2), E = 1e19, pois = (n, l) => { let t = Math.exp(-l), s = 0; for (let k = 0; k <= n; k++) { s += t; t *= l / (k + 1); } return s; };
  // great earthquakes above the plane in the catalogue, from 1900
  const seen = eng.events.filter((e) => e.mag >= F.M0 && e.depth <= H.SHALLOW_KM && F.above(e.lon, e.lat)).sort((a, b) => a.t - b.t), years = (eng.issue ?? Date.now()) / 86400000 / 365.25 + 70, expect = { map: B.big * years, ...Object.fromEntries(F.CASES.map((c, i) => [c.key, B.rates[i] * years])) };
  const history = { years: rnd(years, 0), seen: seen.map((e) => ({ year: new Date(e.t).getUTCFullYear(), mag: rnd(e.mag, 1), place: e.place })), expect: Object.fromEntries(Object.entries(expect).map(([k, v]) => [k, { mean: rnd(v, 1), atLeast: rnd(1 - pois(seen.length - 1, v), 4), atMost: rnd(pois(seen.length, v), 4) }])) };
  const cases = Object.keys(rows[0].chance).map((k) => ({ key: k, own: Object.fromEntries([['near', near], ['nine', rows]].map(([g, q]) => [g, Object.fromEntries(MODELS.map((m) => [m, rnd(mean(q.map((r) => r.own[k][m])), 5)]))])), level: Object.fromEntries(MODELS.map((m) => [m, { A: geo(near.map((r) => r.models[m][k].A / r.models[m].base.A)), E: geo(near.map((r) => r.models[m][k].E / r.models[m].base.E)) }])), indiaOverTested: geo(near.map((r) => r.models.india[k].A / r.models.tested[k].A)), chance: Object.fromEntries(MODELS.map((m) => [m, { any: rnd(mean(near.map((r) => r.chance[k][m].any)), 4), all: rnd(mean(near.map((r) => r.chance[k][m].all)), 4) }])) }));
  const budget = { gps: B.gps / E, map: rnd(B.all / E, 2), rate55: rnd(B.n, 2), rate75: rnd(B.big, 4), mapEvery: rnd(1 / B.big, 0), cases: F.CASES.map((c, i) => ({ ...c, share: rnd(c.share, 3), rate75: rnd(B.rates[i], 4), every: rnd(1 / B.rates[i], 0) })) };
  const tot = rows.reduce((a, r) => a + r.issued.notional, 0), avg = (f) => rows.reduce((a, r) => a + f(r) * r.issued.notional, 0) / tot, issued = { spread: rnd(avg((r) => r.issued.spread), 1), withFront: rnd(avg((r) => (r.issued.spread * r.issued.el[1]) / r.issued.el[0]), 1), el: [rnd(avg((r) => r.issued.el[0]), 5), rnd(avg((r) => r.issued.el[1]), 5)] };
  writeJson('data/front_test.json', { issued, lengthKm: F.lengthKm, dip: F.DIP, width: F.WIDE, b: rnd(B.b, 3), low: rnd(lowShare(eng), 2), cities: near.map((r) => r.city), budget, history, cases, rows });
  console.log(((Date.now() - t0) / 1000).toFixed(0), 's'); console.log(JSON.stringify(budget)); console.log(JSON.stringify(history));
  for (const r of rows) console.log(r.city.padEnd(11), String(r.front).padStart(5), 'km |', Object.entries(r.models.tested).map(([k, v]) => `${k} ${v.A.toFixed(3)}/${v.E.toFixed(3)}`).join(' | '), '| any payment %', Object.entries(r.chance).map(([k, v]) => `${k} ${(100 * v.tested.any).toFixed(2)} (${(100 * v.india.any).toFixed(2)})`).join(' '), '| retrofit %', r.retrofit.base.map((v) => (100 * v).toFixed(2)).join('/'), '->', r.retrofit.front.map((v) => (100 * v).toFixed(2)).join('/'));
  console.log('bonds as issued', JSON.stringify(issued)); for (const r of rows) console.log('  ', r.city.padEnd(11), JSON.stringify(r.issued));
  for (const c of cases) console.log(c.key.padEnd(6), '2% level', c.level.tested.A, '0.5% level', c.level.tested.E, '| Indian/tested', c.indiaOverTested, '| best-tested design', JSON.stringify(c.chance.tested), 'Indian design', JSON.stringify(c.chance.india), '| designer knows the case', JSON.stringify(c.own));
}
