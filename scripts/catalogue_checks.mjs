// Is the earthquake catalogue good enough, and are the recurrence and map choices supported by it?
//   1. where the magnitude distribution stops following one line (choice of the smallest event, M5.5)
//   2. does the fitted line also predict the large earthquakes seen since 1900?
//   3. are detection rates stable inside each completeness window?
//   4. is one b-value enough for the whole region?
//   5. do the moment magnitudes of other agencies, in place of converted ones, change the rates?
//   6. which way of mapping past epicentres forecasts later earthquakes best, and gets their number near cities right?
// Output: data/catalogue_checks.json. Run: node scripts/catalogue_checks.mjs
import * as H from '../js/hazard.js';
import { Engine, BOOK } from '../js/engine.js';
import { catalogue, readJson, writeJson, rnd } from './lib.mjs';
import { CITIES } from './cities.mjs';
const ev = catalogue(), end = ev.at(-1).t, Y = (y) => Date.UTC(y, 0, 1), span = (y) => (end - Y(y)) / H.YEAR;
const main = H.decluster(ev.filter((e) => H.usable(e))), fit = H.recurrence(main, end);
const kinds = ev.reduce((a, e) => { const k = H.magKind(e.mt); a[k] = (a[k] || 0) + 1; return a; }, {});

const scan = [5.0, 5.2, 5.5, 5.8].map((mc) => { const w = [[mc, 1975], ...H.WINDOWS.filter(([m]) => m > mc)], f = H.recurrence(main, end, { windows: w }), m7 = H.rateAbove(f, 7, { m0: mc }); return { mc, b: rnd(f.b), se: rnd(f.se), n: rnd(f.n, 0), rate: rnd(f.rate, 2), rateM7: rnd(m7), windows: w }; });
const seen = [[5.5, 1975], [6, 1950], [6.5, 1925], [7, 1900], [7.5, 1900], [8, 1900]].map(([m, y]) => { const n = main.filter((e) => e.mag >= m && e.t >= Y(y)).length, T = span(y), model = H.rateAbove(fit, m); return { m, since: y, n, observed: rnd(n / T), model: rnd(model), z: rnd((n - model * T) / Math.sqrt(model * T), 2) }; });
const stable = [[5, [1975, 1985, 1995, 2005, 2015, 2027]], [6, [1950, 1965, 1980, 1995, 2010, 2027]], [6.5, [1925, 1950, 1975, 2000, 2027]], [7, [1900, 1925, 1950, 1975, 2000, 2027]]].map(([m, ys]) => ({ m, rates: ys.slice(0, -1).map((a, i) => { const t1 = Math.min(Y(ys[i + 1]), end), T = (t1 - Y(a)) / H.YEAR, n = main.filter((e) => e.mag >= m && e.t >= Y(a) && e.t < t1).length; return { from: a, to: Math.min(ys[i + 1], new Date(end).getUTCFullYear() + 1), n, rate: rnd(n / T, 2), se: rnd(Math.sqrt(n) / T, 2) }; }) }));

// one b-value for the whole region, or one per tectonic region? Likelihood-ratio test on the magnitude distributions
const REGIONS = [['NE India, Burma, SE Tibet', (e) => e.lon >= 88.5 && e.lat >= 18 && e.lat < 31], ['Himalaya, S Tibet', (e) => e.lon >= 74 && e.lon < 88.5 && e.lat >= 26 && e.lat < 36], ['Hindu Kush, Pamir, Pakistan', (e) => e.lon < 74 && e.lat >= 26], ['N Tibet', (e) => (e.lat >= 36 && e.lon >= 74) || (e.lat >= 31 && e.lon >= 88.5)], ['Peninsula, seas, Makran', () => true]];
const profile = (evs, b) => { const be = b * Math.LN10, S = (m) => Math.exp(-be * (m - H.MMIN)), W = H.WINDOWS, x = evs.filter((e) => e.mag >= H.completeAt(e.t)); let y = 0; W.forEach(([m, y0], i) => { y += span(y0) * (S(m) - S(i + 1 < W.length ? W[i + 1][0] : 8.6)); }); y /= 1 - S(8.6); return x.length * Math.log(be / (1 - S(8.6))) - be * x.reduce((q, e) => q + e.mag - H.MMIN, 0) - x.length * Math.log(y); };
const parts = REGIONS.map(([name], i) => { const x = main.filter((e) => REGIONS.findIndex(([, f]) => f(e)) === i), f = H.recurrence(x, end); return { name, b: rnd(f.b), se: rnd(f.se), n: rnd(f.n, 0), rate: rnd(f.rate, 2), gain: profile(x, f.b) - profile(x, fit.b), m65: [x.filter((e) => e.mag >= 6.5 && e.t >= Y(1925)).length, rnd(H.rateAbove(f, 6.5) * span(1925), 1)] }; });
const regional = { parts, statistic: rnd(2 * parts.reduce((q, x) => q + x.gain, 0), 2), df: 4, critical5: 9.49 };

// repeated 15-year forecasts: maps from data before a start year, scored on the mainshocks that followed
const near = (R) => { const m = new Uint8Array(175 * 200); for (let y = 0; y < 175; y++) for (let x = 0; x < 200; x++) m[y * 200 + x] = CITIES.some((c) => H.distKm(c.lat, c.lon, 5 + (y + 0.5) * 0.2, 60 + (x + 0.5) * 0.2) <= R) ? 1 : 0; return m; }, M100 = near(100), M200 = near(200);
const cellOf = (e) => Math.min(174, Math.max(0, Math.floor((e.lat - 5) / 0.2))) * 200 + Math.min(199, Math.max(0, Math.floor((e.lon - 60) / 0.2)));
const RECIPES = {
  'M≥5, fixed 30 km': (m) => H.smoothedDensity(m.filter((e) => e.t >= Y(1975)), { width: 30 }), 'M≥5, fixed 50 km': (m) => H.smoothedDensity(m.filter((e) => e.t >= Y(1975)), { width: 50 }), 'M≥5, fixed 75 km': (m) => H.smoothedDensity(m.filter((e) => e.t >= Y(1975)), { width: 75 }),
  'M≥5, adaptive': (m) => { const x = m.filter((e) => e.t >= Y(1975)); return H.smoothedDensity(x, { width: H.adaptiveWidths(x) }); },
  'M≥5 adaptive, levels from M≥5.5': (m, until) => H.epicentreMap(m, { until, bigShare: 0 }), 'M≥5.5 weighted, adaptive': (m, until) => H.epicentreMap(m, { until, bigShare: 1 }),
  'Average of the last two (chosen)': (m, until) => H.epicentreMap(m, { until }), 'Chosen, widths × 0.7': (m, until) => H.epicentreMap(m, { until, scale: 0.7 }), 'Chosen, widths × 1.4': (m, until) => H.epicentreMap(m, { until, scale: 1.4 }), 'Chosen, 1% floor': (m, until) => H.epicentreMap(m, { until, floor: 0.01 }), 'Chosen, 15% floor': (m, until) => H.epicentreMap(m, { until, floor: 0.15 }),
};
const maps = Object.entries(RECIPES).map(([name, f]) => {
  const r = { name, s6: 0, n6: 0, s55: 0, n55: 0, o1: 0, x1: 0, o2: 0, x2: 0 };
  for (const y of [1985, 1990, 1995, 2000, 2005, 2010]) {
    const g = f(main.filter((e) => e.t < Y(y)), Y(y)), stop = Math.min(end, Y(y + 15)), N = (H.recurrence(main, Y(y)).rate * (stop - Y(y))) / H.YEAR;
    g.p.forEach((v, k) => { if (M100[k]) r.x1 += v * N; if (M200[k]) r.x2 += v * N; });
    for (const e of main.filter((q) => q.mag >= H.MMIN && q.t >= Y(y) && q.t < stop)) { const k = cellOf(e), l = Math.log(g.p[k] / Math.cos(((5 + (Math.floor(k / 200) + 0.5) * 0.2) * Math.PI) / 180)); r.s55 += l; r.n55++; if (e.mag >= 6) { r.s6 += l; r.n6++; } r.o1 += M100[k]; r.o2 += M200[k]; }
  }
  return { name, m6: rnd(r.s6 / r.n6), m55: rnd(r.s55 / r.n55), n6: r.n6, n55: r.n55, near100: [r.o1, rnd(r.x1, 0)], near200: [r.o2, rnd(r.x2, 0)] };
});

const E = new Engine(ev).build(), share7 = H.rateAbove(E.b, 7) / E.b.rate;
const local = BOOK.map((b) => { let r = 0; for (let y = 0; y < E.grid.ny; y++) for (let x = 0; x < E.grid.nx; x++) if (H.distKm(b.lat, b.lon, E.grid.lat0 + (y + 0.5) * E.grid.cell, E.grid.lon0 + (x + 0.5) * E.grid.cell) <= 300) r += E.grid.rate[y * E.grid.nx + x]; const near = main.filter((e) => H.distKm(b.lat, b.lon, e.lat, e.lon) <= 300); const k = Math.floor((b.lat - E.grid.lat0) / E.grid.cell) * E.grid.nx + Math.floor((b.lon - E.grid.lon0) / E.grid.cell); return { id: b.id, city: b.city, depth: rnd(E.grid.uz[k], 1), expectedM7: rnd(r * share7 * span(1900), 1), seenM7: near.filter((e) => e.mag >= 7).length, deepShare: rnd(near.filter((e) => e.mag >= 5 && e.depth > H.SHALLOW_KM).length / Math.max(1, near.filter((e) => e.mag >= 5).length), 2) }; });
// Are aftershocks as large as other earthquakes? Their b-value and the share that reaches M5.5, against the share that a
// single law for all M >= 5 earthquakes implies.
const all5 = ev.filter((e) => e.t >= Y(1975) && e.mag >= H.MC), ids = new Set(main.map((e) => e.id)), after = all5.filter((e) => !ids.has(e.id)), bOf = (x, m) => { const f = H.recurrence(x, end, { windows: [[m, 1975]] }); return { b: rnd(f.b), se: rnd(f.se) }; };
const aftershocks = { n: after.length, from5: bOf(after, 5), from55: bOf(after, 5.5), share55: rnd(after.filter((e) => e.mag >= H.MMIN).length / after.length), impliedShare55: rnd(10 ** (-bOf(all5, 5).b * 0.5)) };

// How much do the converted magnitudes matter? First with the Mw of another agency wherever ComCat holds one, then with mb
// converted by the line of the few earthquakes whose moment magnitude was measured. The fit reads the published value and its
// type (m0, mt), so both have to change with `mag`.
const MAGS = readJson('data/magnitudes.json'), refit = (events) => { const f = H.recurrence(H.decluster(events.filter((e) => H.usable(e))), end); return { b: rnd(f.b), se: rnd(f.se), rate: rnd(f.rate, 2), rateM7: rnd(H.rateAbove(f, 7), 3) }; };
const swap = ev.map((e) => (MAGS.moment[e.id] && H.magKind(e.mt) !== 'mw' ? { ...e, mag: MAGS.moment[e.id], m0: MAGS.moment[e.id], mt: 'mw' } : e)), changed = swap.filter((e, i) => e !== ev[i]).length;
const otherMagnitudes = { replaced: changed, meanChange: rnd(swap.reduce((a, e, i) => a + e.mag - ev[i].mag, 0) / changed), converted: ev.filter((e) => H.magKind(e.mt) !== 'mw').length, ...refit(swap) };
const line = MAGS.fits.measured, own = { ...H.MB_MW }; Object.assign(H.MB_MW, { slope: line.slope, intercept: line.intercept }); const remade = refit(ev.map((e) => ({ ...e, mag: H.toMw(e.m0, e.mt) }))); Object.assign(H.MB_MW, own);
const big = main.filter((e) => e.t >= Y(1975) && e.mag >= H.MMIN), measuredLine = { at55: rnd(line.slope * 5.5 + line.intercept, 2), n: line.n, ...remade, convertedShare: rnd(big.filter((e) => H.magKind(e.mt) === 'mb').length / big.length, 2) };
const out = { otherMagnitudes, measuredLine, events: ev.length, mainshocks: main.length, kinds, from: new Date(ev[0].t).toISOString().slice(0, 10), to: new Date(end).toISOString().slice(0, 10), windows: H.WINDOWS, fit: { b: rnd(fit.b), se: rnd(fit.se), n: rnd(fit.n, 0), rate: rnd(fit.rate, 2) }, scan, seen, stable, deepShare: rnd(E.grid.deepShare, 3), aftershocks, regional, maps, local, localTotal: { expected: rnd(local.reduce((a, x) => a + x.expectedM7, 0), 1), seen: local.reduce((a, x) => a + x.seenM7, 0) } };
writeJson('data/catalogue_checks.json', out);
console.log(out.fit, kinds, otherMagnitudes, measuredLine); console.table(scan.map(({ windows, ...s }) => s)); console.table(seen); for (const s of stable) console.log('M>=' + s.m, s.rates.map((r) => `${r.from}-${r.to}: ${r.rate}±${r.se}`).join('  ')); console.table(maps.map((m) => ({ ...m, near100: m.near100.join('/'), near200: m.near200.join('/') }))); console.table(parts); console.log(regional.statistic, regional.critical5); console.table(local); console.log(out.localTotal);
