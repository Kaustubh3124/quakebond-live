// The Himalayan front as a fault, shared by scripts/front_test.mjs and scripts/stress_test.mjs.
// GPS shows that the locked fault under the Himalaya collects 15.1e19 N m of seismic moment a year (Stevens & Avouac 2015,
// GRL 42:5828), much more than the earthquakes of our map release. Here ruptures of M7.5 and more on a plane that dips 10 degrees
// from the front (data/himalayan_front.json, 100 km wide) release what is missing, in place of the M >= 7.5 earthquakes that the
// map puts above that plane.
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import { readJson, mean } from './lib.mjs';
const RAD = Math.PI / 180, KM = 111.195, D = 5, GPS = 15.1e19;
export const DIP = 10, WIDE = 100, M0 = 7.5, REACH = WIDE * Math.cos(DIP * RAD);
// `share` of the GPS moment is released in earthquakes: Stevens & Avouac (2016, GRL 43:1118) assume two thirds, and find that
// earthquakes above M9 are needed to release it. `wall`: with the hanging-wall term of Abrahamson et al. (2014)
export const CASES = [{ key: 'm9', mmax: 9, share: 2 / 3 }, { key: 'm9hw', mmax: 9, share: 2 / 3, wall: true }, { key: 'm86', mmax: 8.6, share: 2 / 3 }, { key: 'm9all', mmax: 9, share: 1 }];
export const moment = (m) => 10 ** (1.5 * m + 9.05);
export const meanMoment = (b, m0, m1) => H.grBins(b, m0, m1, 0.01).reduce((s, [m, p]) => s + p * moment(m), 0);

// Nodes every 5 km along the front with the horizontal direction towards the mountains; below each a row of 20 patches of 5 km.
const xy = (lon, lat) => [(lon - 85) * KM * Math.cos(29 * RAD), (lat - 29) * KM], P = readJson('data/himalayan_front.json').trace.map(([lo, la]) => xy(lo, la)), nodes = [];
for (let i = 0; i + 1 < P.length; i++) for (const f of [0, 0.5]) nodes.push([P[i][0] + f * (P[i + 1][0] - P[i][0]), P[i][1] + f * (P[i + 1][1] - P[i][1])]);
const dir = nodes.map((_, i) => { const a = nodes[Math.max(0, i - 12)], b = nodes[Math.min(nodes.length - 1, i + 12)], x = b[0] - a[0], y = b[1] - a[1], n = Math.hypot(x, y); return [-y / n, x / n]; }); // the trace runs from west to east, so the mountains lie to its left
const ROWS = WIDE / D, off = (j) => (j + 0.5) * D * Math.cos(DIP * RAD), deep = (j) => (j + 0.5) * D * Math.sin(DIP * RAD);
export const lengthKm = nodes.length * D;
// Where a place lies: nearest node, distance to it, and distance from the front towards the mountains (x).
export function place(lon, lat) { const [x, y] = xy(lon, lat); let best = [Infinity]; nodes.forEach(([a, b], i) => { const d = Math.hypot(x - a, y - b); if (d < best[0]) best = [d, i, (x - a) * dir[i][0] + (y - b) * dir[i][1]]; }); return { near: best[0], node: best[1], x: best[2] }; }
export const above = (lon, lat) => { const p = place(lon, lat); return p.x >= 0 && p.x <= REACH && p.near <= p.x + 25; };

// The moment budget: what the map of past earthquakes releases above the plane, and what is left for the fault.
export function budget(eng) {
  const g = eng.grid, b = eng.b.b, top = H.MMAX.active, inside = new Uint8Array(g.nx * g.ny), cells = []; let n = 0;
  for (let k = 0; k < inside.length; k++) { const lat = g.lat0 + (Math.floor(k / g.nx) + 0.5) * g.cell, lon = g.lon0 + ((k % g.nx) + 0.5) * g.cell; if (lat > 26 && lat < 37 && lon > 72 && lon < 98 && above(lon, lat)) { inside[k] = 1; n += g.up[k]; cells.push({ lat, lon, depth: Math.max(5, place(lon, lat).x * Math.tan(DIP * RAD)), area: Math.cos(lat * RAD) }); } }
  const bins = H.grBins(b, H.MMIN, top), small = n * bins.filter(([m]) => m < M0).reduce((s, [m, p]) => s + p * moment(m), 0), big = n * bins.filter(([m]) => m > M0).reduce((s, [, p]) => s + p, 0);
  return { inside, cells, b, n, small, big, all: n * meanMoment(b, H.MMIN, top), gps: GPS, rates: CASES.map((c) => (c.share * GPS - small) / meanMoment(b, M0, c.mmax)) };
}
// The map without its M >= 7.5 earthquakes above the plane, as seen from a site.
export function quietSources(g, inside, lat, lon, b, o) {
  const only = (inn) => ({ ...g, up: g.up.map((v, k) => (!!inside[k] === inn ? v : 0)), dn: inn ? g.dn.map(() => 0) : g.dn }), h = H.siteHistogram(only(true), lat, lon, o);
  if (h.classes.active) h.classes.active.length = Math.round((M0 - H.MMIN) / 0.1); return [...H.siteSources(only(false), lat, lon, b, o), ...H.sourcesFrom(h, b)];
}

// Size of a rupture: area for reverse faulting from Wells & Coppersmith (1994), 1.5 times as long as wide until it fills the plane.
const size = (m) => { const area = 10 ** (-3.99 + 0.98 * m), w = Math.min(WIDE, Math.sqrt(area / 1.5)); return { nw: Math.max(1, Math.round(w / D)), nl: Math.min(nodes.length, Math.max(1, Math.round(area / w / D))) }; };
export const wallTerm = (m, rx, w, ztor, ry0) => { if (rx <= 0) return 0; const q = rx / (w * Math.cos(DIP * RAD)), t3 = q < 1 ? 0.25 + 1.5 * q - 0.75 * q * q : Math.max(0, 1 - (q - 1) / 2), e = ry0 - rx * Math.tan(20 * RAD); return 0.6 * (60 / 45) * (1 + 0.2 * (m - 6.5)) * t3 * Math.max(0, 1 - ztor ** 2 / 100) * (e <= 0 ? 1 : Math.max(0, 1 - e / 5)); };
// Every rupture of the fault as seen from a site, in the source format of js/hazard.js.
export function frontSources(lat, lon, model, rate, b, mmax, { wall = false, im = 0, vs30 = 760 } = {}) {
  const [x, y] = xy(lon, lat), n = nodes.length, home = place(lon, lat), h2 = nodes.map(([a, c], i) => Array.from({ length: ROWS }, (_, j) => (x - a - dir[i][0] * off(j)) ** 2 + (y - c - dir[i][1] * off(j)) ** 2)), out = [];
  for (const [m, p] of H.grBins(b, M0, mmax, 0.1)) {
    const { nw, nl } = size(m), at = (n - nl + 1) * (ROWS - nw + 1), all = [];
    for (let j = 0; j + nw <= ROWS; j++) {
      const flat = h2.map((r) => Math.min(...r.slice(j, j + nw))), full = h2.map((r) => { let s = Infinity; for (let q = j; q < j + nw; q++) s = Math.min(s, r[q] + deep(q) ** 2); return s; }), top = j * D * Math.sin(DIP * RAD);
      for (let i = 0; i + nl <= n; i++) {
        let f = Infinity, h = Infinity; for (let q = i; q < i + nl; q++) { if (flat[q] < f) f = flat[q]; if (full[q] < h) h = full[q]; }
        const rrup = Math.sqrt(h), rjb = Math.sqrt(f) <= 0.75 * D ? 0 : Math.sqrt(f); if (rjb > 300) continue; // patches stand 5 km apart
        const med = (k) => (model === 'india' ? G.sharma(m, rjb) : model === 'alt' ? G.bssaRock(m, rjb, { mech: 'rs', im: k }) : G.askRock(m, rrup, top, { mech: 'rs', im: k }) + (wall && !k ? wallTerm(m, home.x - j * D * Math.cos(DIP * RAD), nw * D, top, Math.max(0, i - home.node, home.node - (i + nl - 1)) * D) : 0));
        all.push([med(im) + (vs30 === 760 ? 0 : H.siteAmp(vs30, Math.exp(med(0)), im)), (rate * p) / at]);
      }
    }
    all.sort((a, c) => a[0] - c[0]);
    out.push({ s: model === 'india' ? G.SHARMA09.sigma * Math.LN10 : model === 'alt' ? G.bssaSigma(m, 10, im).sigma : G.askSigma(m, im).sigma, mu: all.map((q) => q[0]), w: all.map((q) => q[1]) });
  }
  return out;
}
// The same for the modelled index of the bonds, whose contract knows only magnitude and location: each earthquake is a point above
// the plane, with the usual rupture of unknown direction.
export function frontIndex(lat, lon, B, c, rate, rmax = 300) {
  const area = B.cells.reduce((s, q) => s + q.area, 0), all = [];
  for (const q of B.cells) { const d = H.distKm(q.lat, q.lon, lat, lon); if (d <= rmax) for (const [m, p] of H.grBins(B.b, M0, c.mmax, 0.1)) all.push([H.gm(m, d, q.depth, q.lat, q.lon, 'tested'), (rate * p * q.area) / area]); }
  all.sort((a, k) => a[0] - k[0]); return [{ s: null, mu: all.map((q) => q[0]), w: all.map((q) => q[1]) }];
}
// A simulated history with the fault in it, for the trigger study: the map's own M >= 7.5 earthquakes above the plane leave, and
// earthquakes of the fault come in as points above the plane, with the usual rupture of unknown direction.
export function withFront(set, B, site, c, rate, r, rmax = 300) {
  const near = B.cells.filter((q) => H.distKm(q.lat, q.lon, site.lat, site.lon) <= rmax), area = B.cells.reduce((s, q) => s + q.area, 0), cum = []; let t = 0; for (const q of near) cum.push(t += q.area);
  const events = set.events.filter((e) => !(e.mag >= M0 && e.depth <= H.SHALLOW_KM && above(e.lon, e.lat))), n = Math.round((rate * t * set.years) / area), be = B.b * Math.LN10;
  for (let i = 0; i < n; i++) { const u = r() * t, q = near[cum.findIndex((v) => v >= u)]; events.push({ lat: q.lat + (r() - 0.5) * 0.2, lon: q.lon + (r() - 0.5) * 0.2, depth: q.depth, mag: M0 - Math.log(1 - r() * (1 - Math.exp(-be * (c.mmax - M0)))) / be, year: Math.floor(r() * set.years) }); }
  return { ...set, events };
}
export const geoMean = (v) => Math.exp(mean(v.map(Math.log)));
