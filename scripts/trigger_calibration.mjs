// Were the attachment probabilities right? A forecast test on real earthquakes.
// Three times (1990, 2000, 2010) the model is built only from earthquakes known by then. For 72 Indian cities it sets the
// index level that should be reached with a chance of 1, 2 or 5% a year. The real earthquakes that followed are then run
// through the same index, and the number of city-years that reached the level is compared with the number promised.
// Neighbouring cities are hit by the same quakes, so the range that chance allows comes from simulating the model itself.
// Output: data/trigger_calibration.json. Run: node scripts/trigger_calibration.mjs
import * as H from '../js/hazard.js';
import * as R from '../js/risk.js';
import { Engine } from '../js/engine.js';
import { isMainThread, parentPort } from 'node:worker_threads';
import { catalogue, writeJson, readJson, rnd, quant, pool } from './lib.mjs';
import { CITIES } from './cities.mjs';
const PRINTED = { Srinagar: 0.33, 'New Delhi': 0.24, Delhi: 0.24, Imphal: 0.68, Bengaluru: 0.11, Bangalore: 0.11, Guwahati: 0.66, Dehradun: 0.47, 'Port Blair': 0.71, Bhuj: 0.42, Shillong: 0.72, Chennai: 0.12, Mumbai: 0.16, Kolkata: 0.15, Hyderabad: 0.09, Patna: 0.13, Ahmedabad: 0.11, Thiruvananthapuram: 0.07, Jabalpur: 0.19 };
const ZONE = CITIES.map((c) => (H.tectonicRegion(c.lat, c.lon) === 'active' ? 'active' : 'stable')); // Himalaya, north-east India, the plains and Kutch against the peninsula
const ev = catalogue(), end = ev.at(-1).t, SPANS = [[1990, 2000], [2000, 2010], [2010, 2027]], PA = [0.05, 0.02, 0.01], REACH = [200, 400], SIMS = 1000, Y = (y) => Date.UTC(y, 0, 1);
function count(events, sites, levels, y0, years, noise) { // city-years in which the index reached each level, with the size and distance of the quake that did it
  const best = new Map();
  for (const e of events) sites.forEach((s, j) => { if (Math.abs(e.lat - s.lat) > 3.7) return; const d = H.distKm(e.lat, e.lon, s.lat, s.lon); if (d > 400) return; const k = e.year * sites.length + j, v = H.gm(e.mag, d, Math.max(5, e.depth), e.lat, e.lon); if (v > (best.get(k)?.v ?? -9)) best.set(k, { v, m: e.mag, d }); });
  const hit = PA.map(() => []); for (const [k, q] of best) { const j = k % sites.length; PA.forEach((_, i) => { if (q.v >= levels[j][i]) hit[i].push([Math.floor(k / sites.length), j, q.m, q.d]); }); }
  return hit;
}
// Where do the 5% exceedances come from? The same count split by magnitude and by distance.
const BINS = { magnitude: [['5.5–6', (h) => h[2] < 6], ['6–6.5', (h) => h[2] >= 6 && h[2] < 6.5], ['6.5–7', (h) => h[2] >= 6.5 && h[2] < 7], ['7 and above', (h) => h[2] >= 7]], distance: [['0–100 km', (h) => h[3] < 100], ['100–200 km', (h) => h[3] >= 100 && h[3] < 200], ['200–400 km', (h) => h[3] >= 200]] };
const split = (hits, w) => Object.fromEntries(Object.entries(BINS).map(([k, bs]) => [k, bs.map(([, f]) => hits.filter(f).length * w)]));
const RUNS = { tested: { gmpe: 'tested' }, india: { gmpe: 'india' }, lowBackground: { gmpe: 'tested', bgFloor: 0.01 } }; // the last one spreads 1% of the rate evenly instead of 5%
if (!isMainThread) parentPort.on('message', ({ run, span: [y0, y1] }) => {
  const E = new Engine(ev, { ...RUNS[run], indexSigma: 0.01 }).build(Y(y0)), stop = Math.min(Y(y1), end), years = (stop - Y(y0)) / H.YEAR;
  const levels = CITIES.map((c) => { const s = H.siteSources(E.grid, c.lat, c.lon, E.b.b, { rmax: 400 }); return PA.map((p) => Math.log(H.levelForRate(s, -Math.log(1 - p)))); });
  const real = ev.filter((e) => e.t >= Y(y0) && e.t < stop && e.mag >= H.MMIN).map((e) => ({ ...e, year: Math.floor((e.t - Y(y0)) / H.YEAR) })), hit = count(real, CITIES, levels, y0, years);
  // the same length of history, simulated many times from the model
  const n = Math.round(years), sim = R.stochasticSet(E.grid, CITIES, E.b.b, n * SIMS, y0, 400), sh = count(sim.events, CITIES, levels, 0, n * SIMS), row = { from: y0, to: Math.min(y1, new Date(end).getUTCFullYear() + 1), b: rnd(E.b.b), rate: rnd(E.b.rate, 2), byLevel: [] };
  const acc = PA.map((p, i) => { const s = new Float64Array(SIMS); for (const [y] of sh[i]) s[Math.floor(y / n)] += years / n; const promised = p * years * CITIES.length; row.byLevel.push({ p, promised: rnd(promised, 1), observed: hit[i].length, lo: rnd(quant([...s], 0.025), 0), hi: rnd(quant([...s], 0.975), 0) }); const zones = Object.fromEntries(['active', 'stable'].map((z) => { const q = new Float64Array(SIMS); for (const [y, j] of sh[i]) if (ZONE[j] === z) q[Math.floor(y / n)] += years / n; return [z, { observed: hit[i].filter(([, j]) => ZONE[j] === z).length, sims: q }]; })); return { promised, observed: hit[i].length, sims: s, zones, hits: hit[i].map(([y, j]) => [y0 + y, CITIES[j].city]) }; });
  const atModelDepth = (e) => { const g = E.grid, k = Math.floor((e.lat - g.lat0) / g.cell) * g.nx + Math.floor((e.lon - g.lon0) / g.cell); return e.depth > H.SHALLOW_KM ? e : { ...e, depth: g.uz[k] }; };
  const why = { seen: split(hit[0], 1), expected: split(sh[0], years / n / SIMS), modelDepth: count(real.map(atModelDepth), CITIES, levels, y0, years).map((h) => h.length) };
  // mainshocks near any of the cities, seen and expected, to see whether the number of earthquakes is to blame
  const cellAt = (k) => [E.grid.lat0 + (Math.floor(k / E.grid.nx) + 0.5) * E.grid.cell, E.grid.lon0 + ((k % E.grid.nx) + 0.5) * E.grid.cell], within = (la, lo, R0) => CITIES.some((c) => H.distKm(c.lat, c.lon, la, lo) <= R0), later = H.decluster(ev.filter((e) => H.usable(e))).filter((e) => e.mag >= H.MMIN && e.t >= Y(y0) && e.t < stop);
  why.mainshocks = [100, 200].map((R0) => { let x = 0; E.grid.rate.forEach((v, k) => { if (v && within(...cellAt(k), R0)) x += v * years; }); return [later.filter((e) => within(e.lat, e.lon, R0)).length, x]; }).flat();
  // by city, to see whether active or quiet cities fail: expected M >= 5.5 within 100 km, counts seen and simulated, 5% level
  const near = CITIES.map((c) => { const g = E.grid; let r = 0; for (let k = 0; k < g.rate.length; k++) if (g.rate[k] && H.distKm(c.lat, c.lon, g.lat0 + (Math.floor(k / g.nx) + 0.5) * g.cell, g.lon0 + ((k % g.nx) + 0.5) * g.cell) <= 100) r += g.rate[k]; return r * years; });
  // the same for single cities: years with an earthquake of M >= 5.5 within 200 and 400 km, and cities where even that is rarer than 1 in 20 years
  const reached = (events) => REACH.map((R0) => { const s = new Set(); for (const e of events) CITIES.forEach((c, j) => { if (Math.abs(e.lat - c.lat) <= 3.7 && H.distKm(e.lat, e.lon, c.lat, c.lon) <= R0) s.add(e.year * CITIES.length + j); }); return [...s]; });
  const reach = reached(real).map((s) => CITIES.map((_, j) => s.filter((k) => k % CITIES.length === j).length)), simReach = reached(sim.events).map((s) => { const m = new Float32Array(SIMS * CITIES.length); for (const k of s) m[Math.floor(Math.floor(k / CITIES.length) / n) * CITIES.length + (k % CITIES.length)] += years / n; return m; });
  const quiet = CITIES.filter((c, j) => 1 - Math.exp(-H.exceedRate(H.siteSources(E.grid, c.lat, c.lon, E.b.b, { rmax: 400 }), Math.exp(levels[j][0]))) < 0.99 * PA[0]).length;
  const byCity = { reach, simReach, quiet, near, level: levels.map((l) => Math.exp(l[0])), seen: PA.map((_, i) => CITIES.map((_, j) => hit[i].filter((h) => h[1] === j).length)), sims: PA.map((_, i) => { const m = new Float32Array(SIMS * CITIES.length); for (const [y, j] of sh[i]) m[Math.floor(y / n) * CITIES.length + j] += years / n; return m; }) };
  parentPort.postMessage({ run, y0, row, acc, why, byCity });
});
else {
const out = { cities: CITIES.length, spans: SPANS, probabilities: PA, sims: SIMS, models: {} }, res = await pool(import.meta.url, Object.keys(RUNS).flatMap((run) => SPANS.map((span) => ({ run, span }))));
for (const gmpe of Object.keys(RUNS)) {
  const mine = res.filter((r) => r.run === gmpe).sort((a, b) => a.y0 - b.y0), per = mine.map((r) => r.row), acc = PA.map((_, i) => ({ promised: mine.reduce((a, r) => a + r.acc[i].promised, 0), observed: mine.reduce((a, r) => a + r.acc[i].observed, 0), sims: mine.reduce((a, r) => a.map((v, k) => v + r.acc[i].sims[k]), new Float64Array(SIMS)), hits: mine.flatMap((r) => r.acc[i].hits), zones: Object.fromEntries(['active', 'stable'].map((z) => [z, { observed: mine.reduce((a, r) => a + r.acc[i].zones[z].observed, 0), sims: mine.reduce((a, r) => a.map((v, k) => v + r.acc[i].zones[z].sims[k]), new Float64Array(SIMS)) }])) }));
  const summary = (s0, o) => { const s = [...s0], below = s.filter((v) => v < o - 0.5).length / SIMS, eq = s.filter((v) => Math.abs(v - o) <= 0.5).length / SIMS; return { observed: o, simMean: rnd(s.reduce((x, y) => x + y, 0) / SIMS, 1), lo: rnd(quant(s, 0.025), 0), hi: rnd(quant(s, 0.975), 0), percentile: rnd(below + eq / 2, 3) }; };
  out.models[gmpe] = { spans: per, pooled: acc.map((a, i) => ({ p: PA[i], promised: rnd(a.promised, 1), ...summary(a.sims, a.observed), ratio: rnd(a.observed / a.promised, 2), realised: rnd(a.observed / (a.promised / PA[i]), 4), zones: Object.fromEntries(Object.entries(a.zones).map(([z, q]) => [z, { cities: ZONE.filter((x) => x === z).length, ...summary(q.sims, q.observed) }])), hits: a.hits.length < 60 ? a.hits : undefined })) };
  const add = (f) => mine.map(f).reduce((a, r) => a.map((v, i) => v + r[i]));
  out.models[gmpe].why = { p: PA[0], modelDepth: add((r) => r.why.modelDepth), mainshocks: ((v) => ({ within100km: { seen: v[0], expected: rnd(v[1], 1) }, within200km: { seen: v[2], expected: rnd(v[3], 1) } }))(add((r) => r.why.mainshocks)), ...Object.fromEntries(Object.entries(BINS).map(([k, bs]) => { const seen = add((r) => r.why.seen[k]), exp = add((r) => r.why.expected[k]); return [k, bs.map(([label], i) => ({ label, seen: seen[i], expected: rnd(exp[i], 1) }))]; })) };
  // the same test for the most active, the middle and the quietest third of the cities
  const N = CITIES.length, tot = (f) => CITIES.map((_, j) => mine.reduce((a, r) => a + f(r.byCity, j), 0)), near = tot((q, j) => q.near[j]), order = CITIES.map((_, j) => j).sort((a, b) => near[b] - near[a]), third = N / 3;
  out.models[gmpe].why.cities = ['Most active third', 'Middle third', 'Quietest third'].map((label, g) => { const J = order.slice(g * third, (g + 1) * third); return { label, cities: J.length, near100: rnd(J.reduce((a, j) => a + near[j], 0), 1), level: rnd(J.reduce((a, j) => a + tot((q, i) => q.level[i])[j], 0) / J.length / mine.length, 4), reach: REACH.map((km, i) => ({ km, ...summary(Array.from({ length: SIMS }, (_, k) => J.reduce((a, j) => a + mine.reduce((x, r) => x + r.byCity.simReach[i][k * N + j], 0), 0)), J.reduce((a, j) => a + mine.reduce((x, r) => x + r.byCity.reach[i][j], 0), 0)) })), byLevel: PA.map((p, i) => { const sims = Array.from({ length: SIMS }, (_, k) => J.reduce((a, j) => a + mine.reduce((x, r) => x + r.byCity.sims[i][k * N + j], 0), 0)); return { p, ...summary(sims, J.reduce((a, j) => a + mine.reduce((x, r) => x + r.byCity.seen[i][j], 0), 0)) }; }) }; });
  out.models[gmpe].why.unreachable = mine.map((r) => r.byCity.quiet); // cities where no level can be passed in 5% of years, because earthquakes are too rare
  console.log(gmpe, JSON.stringify(out.models[gmpe].why)); for (const r of per) console.log(' ', r.from, r.to, 'b', r.b, 'rate', r.rate, r.byLevel.map((q) => `${q.p}: ${q.observed} of ${q.promised} [${q.lo}, ${q.hi}]`).join(' | ')); console.table(out.models[gmpe].pooled.map(({ hits, zones, ...q }) => ({ ...q, ...Object.fromEntries(Object.entries(zones).map(([z, v]) => [z, `${v.observed} of ${v.simMean} [${v.lo}, ${v.hi}] ${v.percentile}`])) })));
}

// The same question for hazard maps: given the real earthquakes since 1975 (M >= 5.5), in how many city-years would recorded
// shaking be expected to exceed the 1-in-98 and 1-in-475 year levels of the published national map, and of this model?
{
  const pub = readJson('data/published_hazard.json').cities, E = new Engine(ev).build(), y0 = 1975, years = (end - Y(y0)) / H.YEAR, real = ev.filter((e) => e.t >= Y(y0) && e.mag >= H.MMIN);
  const src = CITIES.map((c) => H.siteSources(E.grid, c.lat, c.lon, E.b.b, { full: true, rmax: 400 })); out.maps = { since: y0, years: rnd(years, 1), cities: CITIES.length, levels: [] };
  const expected = (lev, model, use) => { let tot = 0; CITIES.forEach((c, j) => { if (!use(j)) return; const none = new Map(); for (const e of real) { const d = H.distKm(e.lat, e.lon, c.lat, c.lon); if (d > 400) continue; const z = Math.max(5, e.depth), q = H.Phi((Math.log(lev[j]) - H.gm(e.mag, d, z, e.lat, e.lon, model)) / H.gmSigma(e.mag, d, z, e.lat, e.lon, model).sigma), y = Math.floor((e.t - Y(y0)) / H.YEAR); none.set(y, (none.get(y) ?? 1) * q); } for (const v of none.values()) tot += 1 - v; }); return rnd(tot, 1); };
  for (const [prob, col] of [[0.4, 3], [0.1, 4]]) {
    const T = 50 / -Math.log(1 - prob), row = { returnPeriod: Math.round(T), promised: rnd((CITIES.length * years) / T, 1) };
    for (const [name, lev] of [['published', pub.map((c) => c[col])], ['own', src.map((s) => H.levelForRate(s, 1 / T))]]) for (const model of ['tested', 'india']) row[`${name}_${model}`] = expected(lev, model, () => true);
    out.maps.levels.push(row);
  }
  // Ackerley (2016) doubts the machine-readable copy of the national map and advises to compare with the printed values only.
  // The same count for the cities in Table 3 of Nath & Thingbaijam (2012), 10% in 50 years.
  { const at = CITIES.map((c) => PRINTED[c.city]), n = at.filter((v) => v).length; out.maps.printed = { cities: n, returnPeriod: 475, promised: rnd((n * years * -Math.log(0.9)) / 50, 1), published_tested: expected(at, 'tested', (j) => at[j]), published_india: expected(at, 'india', (j) => at[j]), own_tested: expected(src.map((s) => H.levelForRate(s, -Math.log(0.9) / 50)), 'tested', (j) => at[j]) }; console.log('printed values only', JSON.stringify(out.maps.printed)); }
  console.table(out.maps.levels);
}
writeJson('data/trigger_calibration.json', out);
}
