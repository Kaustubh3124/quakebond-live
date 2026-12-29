// How does the model's hazard compare with published studies and with the Indian code?
// PGA with 10% chance of being exceeded in 50 years (1-in-475 years), rock with Vs30 = 760 m/s, full ground-motion scatter.
// Published values were read from the machine-readable copy of Nath & Thingbaijam (2012, Seismol. Res. Lett. 83:135-149)
// kept in github.com/nackerley/indian-subcontinent-psha (commit 59c0075): their map at the grid node nearest each city,
// the GSHAP and regional-study columns of their Table 3, and Ackerley's (2016) OpenQuake re-implementation (version 2).
// IS 1893 (Part 1):2016 gives zone factors, not probabilities; the usual comparison is Z/2, the design-basis level.
// Ackerley warns that the machine-readable copy of the map is partly wrong. For eight of the nine cities it equals the value printed
// in Table 3 of the paper; Gangtok is not in that table.
// Output: data/hazard_benchmark.json. Run: node scripts/hazard_benchmark.mjs
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';
import * as F from './front.mjs';
import { catalogue, writeJson, rnd, mean } from './lib.mjs';
const PUB = { // city: [N&T 2012 map, GSHAP, Ackerley re-implementation, regional study]
  DEL: [0.241, 0.15, 0.204, null], GAU: [0.656, 0.3, 0.539, [0.5, 'Sharma & Malik 2006']], IMF: [0.678, 0.45, 0.695, [0.5, 'Sharma & Malik 2006']], GTK: [0.342, null, null, null], DDN: [0.467, 0.3, 0.268, [0.45, 'Mahajan et al. 2010']],
  SXR: [0.329, 0.25, 0.41, null], PAT: [0.13, 0.05, 0.087, null], AMD: [0.105, 0.05, 0.064, [0.1, 'Jaiswal & Sinha 2007']], BOM: [0.159, 0.1, 0.107, [0.15, 'Jaiswal & Sinha 2007']],
};
const Z = { II: 0.1, III: 0.16, IV: 0.24, V: 0.36 };
const ev = catalogue(), base = new Engine(ev).build(), RATE = -Math.log(0.9) / 50, OPT = { full: true, rmax: 400 };
const level = (E, b, model = 'tested') => H.levelForRate(H.siteSources(E.grid, b.lat, b.lon, E.b.b, { ...OPT, model }), RATE);
const tight = new Engine(ev, { smooth: 0.7 }).build();
// Great earthquakes before 1900 are missing from instrumental catalogues. Variant: add them to the map of large events.
const OLD = [[1819, 7.7, 23.9, 69.2, 'Kutch', 'Bilham 1999'], [1833, 7.7, 27.9, 85.5, 'Nepal', 'Bilham 1995'], [1897, 8.1, 26.0, 91.0, 'Shillong', 'Bilham & England 2001']];
const old = OLD.map(([y, mag, lat, lon]) => ({ id: 'old' + y, t: Date.UTC(y, 5, 15), mag, lat, lon, depth: 15 }));
const withOld = { b: base.b, grid: H.hazardGrid(base.main.concat(old), base.b, { until: base.issue }) };
// Variant: the Himalayan front as a fault that releases two thirds of the strain measured by GPS, up to M9 (scripts/front.mjs)
const B = F.budget(base), front = (b) => H.levelForRate([...F.quietSources(base.grid, B.inside, b.lat, b.lon, base.b.b, { ...OPT, model: 'tested' }), ...F.frontSources(b.lat, b.lon, 'tested', B.rates[0], base.b.b, F.CASES[0].mmax)], RATE);
const rows = base.book.map(({ bond: b }) => { const p = PUB[b.id]; return { id: b.id, city: b.city, zone: b.zone, tested: rnd(level(base, b)), front: rnd(front(b)), alt: rnd(level(base, b, 'alt')), india: rnd(level(base, b, 'india')), tight: rnd(level(tight, b)), historical: rnd(level(withOld, b)), nt2012: p[0], gshap: p[1], ackerley: p[2], regional: p[3], code: Z[b.zone] / 2 }; });
const ratio = (a, c) => { const v = rows.filter((r) => r[a] && r[c]).map((r) => Math.log(r[a] / r[c])); return { ratio: rnd(Math.exp(mean(v)), 2), min: rnd(Math.exp(Math.min(...v)), 2), max: rnd(Math.exp(Math.max(...v)), 2), n: v.length }; };
const out = { probability: '10% in 50 years', rows, historicalEvents: OLD, ratios: { testedToNT: ratio('tested', 'nt2012'), frontToNT: ratio('front', 'nt2012'), frontToTested: ratio('front', 'tested'), indiaToNT: ratio('india', 'nt2012'), ackerleyToNT: ratio('ackerley', 'nt2012'), testedToGshap: ratio('tested', 'gshap'), ntToGshap: ratio('nt2012', 'gshap'), testedToCode: ratio('tested', 'code'), indiaToTested: ratio('india', 'tested'), tightToTested: ratio('tight', 'tested'), historicalToTested: ratio('historical', 'tested') } };
writeJson('data/hazard_benchmark.json', out); console.table(rows.map(({ regional, ...r }) => r)); console.table(out.ratios);
