// Hazard model: catalogue statistics, ground motion, smoothed seismicity and
// short-term clustering. Pure functions, no DOM, so they run in Node tests too.

import * as G from './gmm.js';

export const DAY = 86400000;
export const YEAR = 365.25 * DAY;
// All magnitudes are moment magnitudes (Mw); body- and surface-wave values are converted by toMw().
export const MC = 5.0; // smallest event used for aftershock clustering and for mapping where quakes happen
export const MMIN = 5.5; // smallest event that can trigger a bond or cause modelled loss
export const BBOX = { lat0: 5, lat1: 40, lon0: 60, lon1: 100 };

// ---------- maths ----------
export function erf(x) {
  const s = Math.sign(x); x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x));
}
export const Phi = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function distKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}
// Point at distance d (km) and bearing (radians) from a location (flat-earth, fine below ~500 km).
export function offset(lat, lon, dKm, bearing) {
  const dLat = (dKm * Math.cos(bearing)) / 111.2;
  const dLon = (dKm * Math.sin(bearing)) / (111.2 * Math.cos((lat * Math.PI) / 180));
  return [lat + dLat, lon + dLon];
}

// ---------- magnitudes ----------
// mb -> Mw: orthogonal fit to regional earthquakes that have both (scripts/magnitudes.mjs, data/magnitudes.json).
// Ms -> Mw: Scordilis (2006, J. Seismology 10:225). Mw types, and the few local magnitudes, are kept as they are.
export const MB_MW = { slope: 1.024, intercept: 0.052 };
export const magKind = (type) => { const t = (type || '').toLowerCase(); return t.startsWith('mb') ? 'mb' : t.startsWith('ms') ? 'ms' : 'mw'; };
export function toMw(m, type) {
  const k = magKind(type);
  return k === 'mb' ? MB_MW.slope * m + MB_MW.intercept : k === 'ms' ? (m <= 6.1 ? 0.67 * m + 2.07 : 0.99 * m + 0.08) : m;
}

// ---------- ground motion ----------
// Model sets (setGMPE). Each picks a model from the tectonic setting of the SOURCE: active crust, deeper than 50 km, or
// the stable peninsula. All were compared on records and felt reports from the region (scripts/gmpe_test.mjs).
//  'tested'  - default, the best-scoring published models: Abrahamson, Silva & Kamai (2014); Parker et al. (2022) for deep
//              events; Atkinson & Adams (2013) for the peninsula.
//  'alt'     - a second good set, to show how much the choice matters: Boore et al. (2014) with its China/Turkey
//              attenuation; BC Hydro (2016); Somerville et al. (2009) for non-cratonic Australia.
//  'india'   - published models for Indian regions: Sharma et al. (2009) for shallow earthquakes of the active belt, Gupta (2010)
//              for in-slab events, Raghukanth & Iyengar (2007) for the peninsula.
//  'generic' - textbook-form placeholder, kept only as a reference point.
export const GMPE = { c0: -3.5, c1: 0.9, c2: 1.2, h: 10, sigma: 0.65 };
export const lnPGA = (M, rHypo) => GMPE.c0 + GMPE.c1 * M - GMPE.c2 * Math.log(rHypo + GMPE.h);
export const hypo = (epiKm, depthKm) => Math.hypot(epiKm, depthKm);

export const GMPES = {
  tested: { name: 'Best-tested set: Abrahamson et al. (2014), Parker et al. (2022), Atkinson & Adams (2013)', short: 'best-tested set' },
  alt: { name: 'Second set: Boore et al. (2014), BC Hydro (2016), Somerville et al. (2009)', short: 'second set' },
  india: { name: 'Sharma et al. (2009), Gupta (2010), Raghukanth & Iyengar (2007)', short: 'published Indian models' },
  careful: { name: 'Sharma et al. (2009) for M5–7 within 100 km, Abrahamson et al. (2014) elsewhere, Gupta (2010), Raghukanth & Iyengar (2007)', short: 'published Indian models, within their range' },
  generic: { name: 'Generic placeholder', short: 'Generic' },
};
// The range for which the data of Sharma et al. (2009) are adequate, according to Douglas (2024). The set `india` uses it for all shallow earthquakes, as
// software does that gives a value for any distance; the set `careful` keeps to the range and takes the tested model elsewhere.
export const SHARMA_RANGE = { mmax: 7, rjb: 100 };
const inRange = (M, repi) => M <= SHARMA_RANGE.mmax && rjbApprox(repi, M) <= SHARMA_RANGE.rjb;
let ACTIVE = 'tested';
export const setGMPE = (k) => { if (GMPES[k]) ACTIVE = k; return ACTIVE; };
export const getGMPE = () => ACTIVE;

export const SHALLOW_KM = 50; // events deeper than this are treated as in-slab
// Tectonic region of a source. The collision zone and the western plate boundary (Makran, Chaman) are active crust;
// the peninsula is divided as in Raghukanth & Iyengar's Fig. 2 (line 22N 72E - 17N 83E; Koyna-Warna = 2 deg round 17N 75E).
export function tectonicRegion(lat, lon) {
  if (lat >= 26 || lon >= 89 || lon < 67.5) return 'active';
  if (distKm(lat, lon, 17, 75) <= 222) return 'koyna';
  return lat >= 22 + ((lon - 72) * (17 - 22)) / (83 - 72) ? 'wc' : 'south';
}
export const settingOf = (lat, lon, depth) => (tectonicRegion(lat, lon) !== 'active' ? 'stable' : depth > SHALLOW_KM ? 'slab' : 'crustal');
// Joyner-Boore distance (to the rupture's surface projection) for a rupture of unknown strike: mean over four strikes
// of the distance to a rectangle centred on the epicentre. Length and down-dip width follow Wells & Coppersmith (1994,
// all slip types); the width is projected at a 45 degree dip.
const STRIKES = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4].map((t) => [Math.cos(t), Math.sin(t)]);
const halfWidth = (M) => 10 ** (-1.01 + 0.32 * M) * Math.SQRT1_2 / 2; // half the down-dip width, seen from above or from the side
export function rjbApprox(repi, M) {
  const hl = ruptureKm(M) / 2, hw = halfWidth(M); let s = 0;
  for (const [cs, sn] of STRIKES) { const a = Math.max(0, Math.abs(repi * cs) - hl), b = Math.max(0, Math.abs(repi * sn) - hw); s += Math.sqrt(a * a + b * b); }
  return s / 4;
}
// Depth to the top of the same rupture, with the hypocentre at its centre.
export const topOfRupture = (M, depth) => Math.max(0, depth - halfWidth(M));
// ln median motion (g) at a site at epicentral distance repi from a source at (lat, lon), on 760 m/s rock.
// im: 0 PGA, 1-3 SA at 0.3 / 0.6 / 1.0 s. Models that only give PGA borrow the spectral shape of the tested set.
export function gm(M, repi, depth, lat, lon, model = ACTIVE, im = 0) {
  const reg = tectonicRegion(lat, lon);
  if (model === 'careful') model = reg === 'active' && depth <= SHALLOW_KM && !inRange(M, repi) ? 'tested' : 'india';
  if (im && (model === 'generic' || (model === 'india' && reg === 'active'))) return gm(M, repi, depth, lat, lon, model) + gm(M, repi, depth, lat, lon, 'tested', im) - gm(M, repi, depth, lat, lon, 'tested');
  if (model === 'generic') return lnPGA(M, hypo(repi, depth));
  if (reg !== 'active') return model === 'india' ? G.peninsula(M, hypo(repi, depth), reg, im) : model === 'alt' ? G.somerville(M, rjbApprox(repi, M), { im }) : G.atkinsonAdams(M, repi, { im });
  const deep = depth > SHALLOW_KM;
  if (model === 'india') return deep ? G.gupta(M, hypo(rjbApprox(repi, M), topOfRupture(M, depth)), depth) : G.sharma(M, rjbApprox(repi, M));
  if (model === 'alt') return deep ? G.slab(M, hypo(repi, depth), depth, { im }) : G.bssaRock(M, rjbApprox(repi, M), { im });
  const top = topOfRupture(M, depth), rrup = hypo(rjbApprox(repi, M), top);
  return deep ? G.parkerSlab(M, rrup, depth, { im }) : G.askRock(M, rrup, top, { im });
}
// Soil amplification (ln) relative to rock; pgaRock is the median rock PGA (g) of the same event at the site.
export const siteAmp = (vs30, pgaRock, im = 0) => G.bssaSite(vs30, pgaRock, im);
// Between-event (tau), within-event (phi) and total sigma, ln units. Models that publish only a total are split as the
// NGA models do on average (54% between, 84% within).
const splitSigma = (sigma) => ({ tau: 0.54 * sigma, phi: 0.84 * sigma, sigma });
export function gmSigma(M, repi, depth, lat, lon, model = ACTIVE, im = 0) {
  if (model === 'generic') return splitSigma(GMPE.sigma);
  const reg = tectonicRegion(lat, lon), deep = depth > SHALLOW_KM;
  if (model === 'careful') model = reg === 'active' && !deep && !inRange(M, repi) ? 'tested' : 'india';
  if (reg !== 'active') return splitSigma(model === 'india' ? G.peninsulaSigma(reg) : model === 'alt' ? G.somervilleSigma(im) : G.atkinsonAdamsSigma(im));
  if (model === 'india') return splitSigma((deep ? G.GUPTA10 : G.SHARMA09).sigma * Math.LN10);
  if (model === 'alt') return deep ? G.SLAB_SIGMA : G.bssaSigma(M, rjbApprox(repi, M), im);
  return deep ? G.parkerSigma(hypo(repi, depth), im) : G.askSigma(M, im);
}
// Epicentral distance at which an event of magnitude M (depth d) produces median PGA x.
export function reachKm(M, x, depth = 15, lat = 30, lon = 80) {
  const lx = Math.log(x);
  if (gm(M, 0, depth, lat, lon) < lx) return 0;
  let lo = 0, hi = 3000;
  if (gm(M, hi, depth, lat, lon) > lx) return hi;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (gm(M, m, depth, lat, lon) > lx) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// The bond's parametric index is the modelled PGA at the city from the reported
// magnitude and location. Its spread (INDEX_SIGMA) reflects magnitude/location
// revisions, not ground-motion scatter: payouts follow the index, not true shaking.
export let INDEX_SIGMA = 0.25;
// Sensitivity knobs (module state like the GMPE switch; Engine.build sets them from its options).
let MMAX_SHIFT = 0;
export function setAssumptions({ indexSigma = 0.25, mmaxShift = 0 } = {}) { INDEX_SIGMA = indexSigma; MMAX_SHIFT = mmaxShift; }

// Expected payout fraction and attachment probability when ln(index) ~ N(mu, s).
// f = clamp((X - A)/(E - A)); E[f] = (1/(E-A)) * integral_A^E P(X > x) dx (Simpson).
export function payoutStats(mu, A, E, s = INDEX_SIGMA) {
  const lA = Math.log(A);
  if (mu + 4.5 * s < lA) return { f: 0, pa: 0 };
  const S = (x) => 1 - Phi((Math.log(x) - mu) / s);
  const n = 8, h = (E - A) / n;
  let acc = S(A) + S(E);
  for (let i = 1; i < n; i++) acc += (i % 2 ? 4 : 2) * S(A + i * h);
  return { f: (acc * h) / 3 / (E - A), pa: S(A) };
}

// ---------- catalogue ----------
export function parseCatalogue(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines.shift().split(',');
  const ix = Object.fromEntries(head.map((h, i) => [h, i]));
  return lines.map((line) => {
    const cells = []; let cur = '', q = false;
    for (const ch of line) {
      if (ch === '"') q = !q; else if (ch === ',' && !q) { cells.push(cur); cur = ''; } else cur += ch;
    }
    cells.push(cur);
    const e = { id: cells[ix.id], t: +cells[ix.time], lat: +cells[ix.lat], lon: +cells[ix.lon], depth: +cells[ix.depth], mag: +cells[ix.mag], place: cells[ix.place] || '' };
    if (ix.m0 != null) { e.m0 = +cells[ix.m0]; e.mt = cells[ix.mt] || ''; } // magnitude and type as published by USGS
    return e;
  }).filter((e) => isFinite(e.t) && isFinite(e.mag));
}

// Aki-Utsu maximum-likelihood b-value for binned magnitudes (bin 0.1).
export function bValue(events, mc = MC) {
  const m = events.filter((e) => e.mag >= mc - 1e-9).map((e) => e.mag);
  if (m.length < 20) return { b: 1, n: m.length, se: NaN };
  const mean = m.reduce((a, v) => a + v, 0) / m.length;
  const b = Math.LOG10E / (mean - (mc - 0.05));
  return { b, n: m.length, se: b / Math.sqrt(m.length) };
}

// Space-time windows that remove aftershocks. Gardner & Knopoff (1974) is used; the other two, as tabulated by
// van Stiphout et al. (2012), serve the sensitivity study.
export const CLUSTER_WINDOWS = {
  gk: (M) => ({ km: 10 ** (0.1238 * M + 0.983), days: M >= 6.5 ? 10 ** (0.032 * M + 2.7389) : 10 ** (0.5409 * M - 0.547) }),
  uhrhammer: (M) => ({ km: Math.exp(-1.024 + 0.804 * M), days: Math.exp(-2.87 + 1.235 * M) }),
  gruenthal: (M) => ({ km: Math.exp(1.77 + Math.sqrt(0.037 + 1.02 * M)), days: M >= 6.5 ? 10 ** (2.8 + 0.024 * M) : Math.exp(-3.95 + Math.sqrt(0.62 + 17.32 * M)) }),
};
export const gkWindow = CLUSTER_WINDOWS.gk;
// Returns the declustered (mainshock) list. Largest events claim their windows first.
export function decluster(events, window = gkWindow) {
  const byT = events.slice().sort((a, b) => a.t - b.t);
  const ts = byT.map((e) => e.t);
  const lower = (x) => { let lo = 0, hi = ts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] < x) lo = m + 1; else hi = m; } return lo; };
  const removed = new Set();
  for (const m of events.slice().sort((a, b) => b.mag - a.mag)) {
    if (removed.has(m)) continue;
    const w = window(m.mag), span = w.days * DAY;
    for (let i = lower(m.t - span); i < byT.length && byT[i].t <= m.t + span; i++) {
      const e = byT[i];
      if (e === m || removed.has(e) || e.mag > m.mag) continue;
      if (distKm(m.lat, m.lon, e.lat, e.lon) <= w.km) removed.add(e);
    }
  }
  return byT.filter((e) => !removed.has(e));
}

// Maximum magnitude: collision zone and plate boundaries, peninsula, and in-slab events. The largest observed
// since 1900 are 8.6 (Assam 1950), 7.7 (Bhuj 2001) and 7.8 (Hindu Kush 1921).
export const MMAX = { active: 8.6, stable: 7.8, deep: 8.0 };
const sourceClass = (lat, lon, deep) => (deep ? 'deep' : tectonicRegion(lat, lon) === 'active' ? 'active' : 'stable');
export const mmaxAt = (lat, lon, deep = false) => MMAX[sourceClass(lat, lon, deep)] + MMAX_SHIFT;

// Truncated Gutenberg-Richter: [[magnitude, probability], ...] in 0.1 bins.
export function grBins(b, mmin, mmax, dm = 0.1) {
  const beta = b * Math.LN10, den = 1 - Math.exp(-beta * (mmax - mmin));
  const F = (m) => (1 - Math.exp(-beta * (m - mmin))) / den;
  const out = [];
  for (let m = mmin; m < mmax - 1e-9; m += dm) { const hi = Math.min(m + dm, mmax); out.push([(m + hi) / 2, F(hi) - F(m)]); }
  return out;
}

// ---------- recurrence: how often, over a catalogue that reaches further back for larger events ----------
// [magnitude, first year from which the catalogue is complete at that size]; checked in scripts/catalogue_checks.mjs.
export const WINDOWS = [[5.5, 1975], [6.0, 1950], [6.5, 1925], [7.0, 1900]];
const since = (y) => Date.UTC(y, 0, 1);
// Smallest magnitude for which the catalogue is complete at time t.
export function completeAt(t, windows = WINDOWS) { let m = Infinity; for (const [mag, y] of windows) if (t >= since(y)) m = Math.min(m, mag); return m; }
// Events the hazard model may use: complete at their date, plus M >= MC in the most recent window (they map where, not how often).
export const usable = (e, windows = WINDOWS) => { const c = completeAt(e.t, windows); return e.mag >= (c === windows[0][0] ? MC : c); };
// Published magnitudes are rounded; return the Mw interval the rounded value stands for.
function magBin(e) {
  const v = e.m0 ?? e.mag, h = Math.abs(v * 10 - Math.round(v * 10)) > 1e-6 ? 0.005 : 0.05;
  return [toMw(v - h, e.mt), toMw(v + h, e.mt)];
}
// Maximum-likelihood b-value and annual rate of M >= windows[0][0] for unequal observation periods (Weichert 1980,
// BSSA 70:1337), with a truncated exponential magnitude distribution. Rounding bins that straddle a threshold count in part.
export function recurrence(main, until, { windows = WINDOWS, mmax = 8.6 } = {}) {
  const m0 = windows[0][0], T = windows.map(([, y]) => Math.max(0, (until - since(y)) / YEAR)); let n = 0, sum = 0;
  for (const e of main) {
    const c = completeAt(e.t, windows), [lo, hi] = magBin(e); if (hi <= c || e.t >= until) continue;
    const a = Math.max(lo, c), w = (hi - a) / (hi - lo); n += w; sum += w * ((a + hi) / 2 - m0);
  }
  const S = (be, m) => Math.exp(-be * (m - m0));
  // years of observation, averaged over the magnitude distribution
  const years = (be) => { let y = 0; windows.forEach(([m], i) => { y += T[i] * (S(be, m) - S(be, i + 1 < windows.length ? windows[i + 1][0] : mmax)); }); return y / (1 - S(be, mmax)); };
  const ll = (be) => n * Math.log(be / (1 - S(be, mmax))) - be * sum - n * Math.log(years(be));
  let lo = 0.5, hi = 5; for (let i = 0; i < 80; i++) { const p = lo + (hi - lo) / 3, q = hi - (hi - lo) / 3; if (ll(p) > ll(q)) hi = q; else lo = p; }
  const be = (lo + hi) / 2, h = 0.01, se = 1 / Math.sqrt(-(ll(be + h) - 2 * ll(be) + ll(be - h)) / (h * h));
  return { b: be / Math.LN10, se: se / Math.LN10, n, years: years(be), rate: n / years(be) };
}
// Annual rate of M >= m under a fitted recurrence model.
export function rateAbove(fit, m, { m0 = MMIN, mmax = 8.6 } = {}) { const be = fit.b * Math.LN10, S = (x) => Math.exp(-be * (x - m0)); return m >= mmax ? 0 : (fit.rate * (S(m) - S(mmax))) / (1 - S(mmax)); }

// ---------- where: smoothed seismicity (Frankel 1995) with adaptive widths (Helmstetter et al. 2007) ----------
// Smoothing width of each event: the distance to its k-th nearest neighbour, kept between lo and hi km. Dense belts stay
// sharp while quiet areas, where one quake says little about the next location, are smoothed widely.
export function adaptiveWidths(events, { k = 4, lo = 20, hi = 120, scale = 1 } = {}) {
  const X = events.map((e) => [e.lat * 111.2, e.lon * 111.2, Math.cos((e.lat * Math.PI) / 180)]), best = new Float64Array(k);
  return events.map((_, i) => {
    const [y, x, c] = X[i]; best.fill(Infinity);
    for (let j = 0; j < X.length; j++) {
      if (j === i) continue; const dy = X[j][0] - y, dx = (X[j][1] - x) * c; let d = dx * dx + dy * dy;
      for (let q = 0; q < k; q++) if (d < best[q]) { const t = best[q]; best[q] = d; d = t; }
    }
    return scale * Math.min(hi, Math.max(lo, Math.sqrt(best[k - 1])));
  });
}
// Probability density of epicentres per grid cell (sums to 1): Gaussian smoothing plus a uniform share `floor` by area.
// width: km, one number or one per event; weight: optional weight of each event.
export function smoothedDensity(events, { cell = 0.2, width = 50, weight = null, floor = 0.05 } = {}) {
  const { lat0, lat1, lon0, lon1 } = BBOX, nx = Math.round((lon1 - lon0) / cell), ny = Math.round((lat1 - lat0) / cell);
  const p = new Float64Array(nx * ny), zw = new Float64Array(nx * ny), KM = 111.2; let total = 0;
  events.forEach((e, i) => {
    const c = typeof width === 'number' ? width : width[i], reach = 3 * c, g = weight ? weight[i] : 1, cs = Math.cos((e.lat * Math.PI) / 180);
    const jx = Math.floor((e.lon - lon0) / cell), jy = Math.floor((e.lat - lat0) / cell), kx = Math.ceil(reach / (KM * cs * cell)), ky = Math.ceil(reach / (KM * cell));
    const cells = []; let sum = 0;
    for (let y = Math.max(0, jy - ky); y <= Math.min(ny - 1, jy + ky); y++) {
      const dy = (lat0 + (y + 0.5) * cell - e.lat) * KM;
      for (let x = Math.max(0, jx - kx); x <= Math.min(nx - 1, jx + kx); x++) {
        const dx = (lon0 + (x + 0.5) * cell - e.lon) * KM * cs, d2 = dx * dx + dy * dy; if (d2 > reach * reach) continue;
        const w = Math.exp(-d2 / (c * c)); cells.push(y * nx + x, w); sum += w;
      }
    }
    if (!sum) return; total += g;
    for (let q = 0; q < cells.length; q += 2) { const v = (g * cells[q + 1]) / sum; p[cells[q]] += v; zw[cells[q]] += v * (e.depth || 10); }
  });
  let area = 0; const cs = Float64Array.from({ length: ny }, (_, y) => Math.cos(((lat0 + (y + 0.5) * cell) * Math.PI) / 180)); for (const c of cs) area += c * nx;
  const depth = p.map((v, k) => (v > 0 ? zw[k] / v : 0));
  for (let k = 0; k < p.length; k++) p[k] = (total ? ((1 - floor) * p[k]) / total : 0) + (floor * cs[Math.floor(k / nx)]) / area;
  return { cell, nx, ny, lat0, lon0, p, depth };
}
// Where M >= MMIN earthquakes happen: the average of two maps.
//  (1) all mainshocks of M >= MC since the first window opened. There are many of them, so they show fine detail; the map
//      is rescaled so that its broad level (150 km smoothing) follows the larger earthquakes, because the share of large
//      ones differs between regions.
//  (2) the M >= MMIN mainshocks themselves, each weighted by 1 / (years for which the catalogue is complete at its size).
// The recipe was chosen by how well it forecasts later M >= 6 earthquakes (scripts/catalogue_checks.mjs).
export function epicentreMap(events, { windows = WINDOWS, until = Date.now(), floor = 0.05, cell = 0.2, scale = 1, bigShare = 0.5 } = {}) {
  const small = events.filter((e) => e.t >= since(windows[0][1])), big = events.filter((e) => e.mag >= MMIN);
  const years = (m) => { let y = windows[0][1]; for (const [mag, y0] of windows) if (m >= mag) y = Math.min(y, y0); return Math.max(1, (until - since(y)) / YEAR); }, weight = big.map((e) => 1 / years(e.mag));
  const A = smoothedDensity(small, { cell, floor, width: adaptiveWidths(small, { scale }) }); if (big.length < 10) return { ...A, rate: 0 };
  const B = smoothedDensity(big, { cell, floor, weight, width: adaptiveWidths(big, { scale }) }), a = smoothedDensity(small, { cell, floor, width: 150 }), b = smoothedDensity(big, { cell, floor, weight, width: 150 });
  let sum = 0; const C = A.p.map((v, k) => (a.p[k] > 0 ? (v * b.p[k]) / a.p[k] : v)); for (const v of C) sum += v;
  const depth = A.depth.map((z, k) => { const u = (1 - bigShare) * (z ? C[k] / sum : 0), v = bigShare * (B.depth[k] ? B.p[k] : 0); return u + v > 0 ? (u * z + v * B.depth[k]) / (u + v) : 0; });
  return { ...A, p: C.map((v, k) => ((1 - bigShare) * v) / sum + bigShare * B.p[k]), depth, rate: weight.reduce((x, y) => x + y, 0) };
}
// Typical depth of shallow M >= MMIN earthquakes, one value per degree cell: Gaussian-weighted (300 km) mean of the
// measured depths since 1975. Round depths such as 10 or 33 km are mostly defaults, given when the data could not
// resolve the depth, and are left out. Two pseudo-events at 15 km keep the mean stable where measurements are few.
const DEPTH_WIDTH = 300, DEPTH_PRIOR = { depth: 15, weight: 2 };
export const measuredDepth = (z) => z > 0 && z % 5 !== 0 && z !== 33;
export function shallowDepths(events) {
  const S = events.filter((e) => e.mag >= MMIN && e.depth <= SHALLOW_KM && e.t >= since(WINDOWS[0][1]) && measuredDepth(e.depth)), nx = BBOX.lon1 - BBOX.lon0, ny = BBOX.lat1 - BBOX.lat0;
  const z = Float64Array.from({ length: nx * ny }, (_, k) => {
    const lat = BBOX.lat0 + Math.floor(k / nx) + 0.5, lon = BBOX.lon0 + (k % nx) + 0.5, cs = Math.cos((lat * Math.PI) / 180); let a = DEPTH_PRIOR.weight * DEPTH_PRIOR.depth, w = DEPTH_PRIOR.weight;
    for (const e of S) { const g = Math.exp(-(((e.lat - lat) * 111.2) ** 2 + ((e.lon - lon) * 111.2 * cs) ** 2) / DEPTH_WIDTH ** 2); a += g * e.depth; w += g; }
    return a / w;
  });
  return (lat, lon) => z[Math.min(ny - 1, Math.max(0, Math.floor(lat - BBOX.lat0))) * nx + Math.min(nx - 1, Math.max(0, Math.floor(lon - BBOX.lon0)))];
}
// Annual rates of M >= MMIN per cell in two layers: shallow (`up`, with the uniform floor, at the typical measured depth
// `uz`) and deeper than 50 km (`dn`, at the local mean depth `dz`). Together they sum to the fitted regional rate.
// shallowKm fixes the depth of the whole shallow layer instead (sensitivity study).
export function hazardGrid(main, fit, { shallowKm = null, ...opts } = {}) {
  const deep = (e) => e.depth > SHALLOW_KM && tectonicRegion(e.lat, e.lon) === 'active';
  const U = epicentreMap(main.filter((e) => !deep(e)), opts), D = epicentreMap(main.filter(deep), { ...opts, floor: 0 }), share = D.rate / (U.rate + D.rate || 1);
  const up = U.p.map((v) => v * fit.rate * (1 - share)), dn = D.p.map((v) => (D.rate ? v * fit.rate * share : 0));
  const at = shallowDepths(main), uz = up.map((_, k) => shallowKm ?? at(U.lat0 + (Math.floor(k / U.nx) + 0.5) * U.cell, U.lon0 + ((k % U.nx) + 0.5) * U.cell));
  return { cell: U.cell, nx: U.nx, ny: U.ny, lat0: U.lat0, lon0: U.lon0, up, uz, dn, dz: D.depth, rate: up.map((v, k) => v + dn[k]), total: fit.rate, deepShare: share };
}

// How focal depths scatter around the typical value of a cell: even within 12 km (shallow) or 20 km (deep) of it. Pricing
// integrates over three depths; the simulation in risk.js draws them at random.
export const DEPTH_HALF = { shallow: 12, deep: 20 };
export const spreadDepth = (z, deep, u) => (deep ? Math.max(SHALLOW_KM + 1, z + u * DEPTH_HALF.deep) : Math.min(SHALLOW_KM, Math.max(5, z + u * DEPTH_HALF.shallow)));
const DEPTH_POINTS = [-Math.SQRT1_2, 0, Math.SQRT1_2]; // equal weights
// What every magnitude would do at a site: annual rates of the source cells within rmax km by the median motion they cause,
// kept apart by source class and magnitude, so that any b-value or maximum magnitude can be applied afterwards.
// full = true also keeps each event's ground-motion scatter, for recorded rather than modelled shaking. `swap` replaces the
// model of a source class (active, stable or deep) by a function (m, distance, depth) => [ln median, scatter]; `only` keeps one class.
const MU0 = -14, DMU = 0.02, NMU = 900, DM = 0.1;
export function siteHistogram(grid, lat, lon, { rmax = 300, im = 0, model = ACTIVE, full = false, vs30 = 760, extra = 0, swap = {}, only = null } = {}) {
  const out = {}, top = Math.max(extra, MMAX_SHIFT);
  for (let y = 0; y < grid.ny; y++) {
    const clat = grid.lat0 + (y + 0.5) * grid.cell;
    if (Math.abs(clat - lat) * 111 > rmax) continue;
    for (let x = 0; x < grid.nx; x++) {
      const clon = grid.lon0 + (x + 0.5) * grid.cell, d = distKm(lat, lon, clat, clon), k = y * grid.nx + x;
      if (d > rmax) continue;
      for (const [rate, z0, deep] of [[grid.up[k], grid.uz[k], false], [grid.dn[k], grid.dz[k], true]]) {
        const cls = sourceClass(clat, clon, deep); if (!(rate > 0) || (only && cls !== only)) continue;
        const nm = Math.round((MMAX[cls] + top - MMIN) / DM), H1 = (out[cls] ||= []), r = rate / DEPTH_POINTS.length;
        for (const u of DEPTH_POINTS) {
          const z = spreadDepth(z0, deep, u);
          for (let q = 0; q < nm; q++) {
            const m = MMIN + (q + 0.5) * DM; const own = swap[cls]?.(m, d, z); let mu = own ? own[0] : gm(m, d, z, clat, clon, model, im);
            if (vs30 !== 760) mu += siteAmp(vs30, Math.exp(im ? gm(m, d, z, clat, clon, model) : mu), im);
            const key = full ? Math.round((own ? own[1] : gmSigma(m, d, z, clat, clon, model, im).sigma) * 200) : 0, G = (H1[q] ||= new Map()); let g = G.get(key); if (!g) G.set(key, g = new Float64Array(NMU));
            const v = Math.min(NMU - 2, Math.max(0, (mu - MU0) / DMU)), i = Math.floor(v); g[i] += r * (1 - v + i); g[i + 1] += r * (v - i); // shared between two steps, so the mean is exact
          }
        }
      }
    }
  }
  return { full, classes: out };
}
// The earthquakes that matter at a site for a given b-value: a list of { s, mu, w }, where w[i] is the yearly rate of events
// with ln median mu[i], and s their scatter (null: that of the modelled index).
export function sourcesFrom({ full, classes }, b) {
  const groups = new Map();
  for (const [cls, byMag] of Object.entries(classes)) grBins(b, MMIN, MMAX[cls] + MMAX_SHIFT, DM).forEach(([, p], q) => { for (const [key, g] of byMag[q] || []) { let t = groups.get(key); if (!t) groups.set(key, t = new Float64Array(NMU)); for (let i = 0; i < NMU; i++) if (g[i]) t[i] += p * g[i]; } });
  return [...groups].map(([key, g]) => { const mu = [], w = []; g.forEach((v, i) => { if (v > 0) { mu.push(MU0 + i * DMU); w.push(v); } }); return { s: full ? key / 200 : null, mu, w }; });
}
export const siteSources = (grid, lat, lon, b, opts) => sourcesFrom(siteHistogram(grid, lat, lon, opts), b);

// Annual rate at which the motion exceeds x. Sources built with full = true use each event's own ground-motion
// scatter (recorded shaking); otherwise the small spread of the modelled index applies.
export function exceedRate(sources, x, s0 = INDEX_SIGMA) {
  const lx = Math.log(x); let acc = 0;
  for (const { s, mu, w } of sources) { const sd = s ?? s0; for (let i = mu.length - 1; i >= 0 && mu[i] + 4.5 * sd >= lx; i--) acc += w[i] * (1 - Phi((lx - mu[i]) / sd)); }
  return acc;
}
// Index level exceeded at a given annual rate (bisection in log space).
export function levelForRate(sources, targetRate) {
  let lo = Math.log(0.0005), hi = Math.log(5);
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (exceedRate(sources, Math.exp(mid)) > targetRate) lo = mid; else hi = mid; }
  return Math.exp((lo + hi) / 2);
}
// Annual payout intensity (expected fraction of principal) and attachment rate.
export function backgroundRates(sources, A, E) {
  let f = 0, pa = 0;
  for (const { mu, w } of sources) for (let i = 0; i < mu.length; i++) { const st = payoutStats(mu[i], A, E); f += w[i] * st.f; pa += w[i] * st.pa; }
  return { f, pa };
}

// ---------- short-term clustering: Reasenberg & Jones (1989) generic model ----------
// RJ holds the active clustering parameters. setClustering('etas', fitted) swaps in the ETAS fit
// (scripts/fit_etas.mjs), expressed in the same form with productivity covering secondary aftershocks.
// b scales productivity with magnitude; bgr is the size distribution of aftershocks (equal in RJ).
export const RJ_GENERIC = Object.freeze({ a: -1.67, b: 0.91, c: 0.05, p: 1.08, bgr: 0.91 });
export const RJ = { ...RJ_GENERIC };
let CLUSTER = 'rj';
export function setClustering(name, params) {
  if (name === 'etas' && params) { Object.assign(RJ, { a: params.a, b: params.b, c: params.c, p: params.p, bgr: params.bgr ?? 1 }); CLUSTER = 'etas'; }
  else { Object.assign(RJ, RJ_GENERIC); CLUSTER = 'rj'; }
  return CLUSTER;
}
export const getClustering = () => CLUSTER;
// Expected number of aftershocks with magnitude >= m between t1 and t2 days after a mainshock Mm.
export function rjCount(Mm, m, t1, t2) {
  if (t2 <= t1) return 0;
  const k = 10 ** (RJ.a + RJ.b * (Mm - m));
  const F = Math.abs(RJ.p - 1) < 1e-6 ? (t) => Math.log(t + RJ.c) : (t) => (t + RJ.c) ** (1 - RJ.p) / (1 - RJ.p);
  return k * (F(Math.max(0, t2)) - F(Math.max(0, t1)));
}
export const rjRate = (Mm, m, tDays) => 10 ** (RJ.a + RJ.b * (Mm - m)) * (Math.max(0, tDays) + RJ.c) ** -RJ.p; // per day
export const ruptureKm = (M) => 10 ** (-2.44 + 0.59 * M); // Wells & Coppersmith subsurface length

// Expected payout per triggered M >= MC aftershock of event ev, at a site. Aftershocks below MMIN never pay.
// Aftershocks spread as a 2-D Gaussian (sigma = max(10 km, L/2)) around the epicentre.
const RAYLEIGH_Q = [0.604, 1.177, 1.893];
export function clusterFactor(ev, site, A, E) {
  const sig = Math.max(10, ruptureKm(ev.mag) / 2);
  const d0 = distKm(ev.lat, ev.lon, site.lat, site.lon);
  if (d0 > 450 + 3 * sig) return { f: 0, pa: 0 };
  const depth = Math.min(Math.max(ev.depth || 15, 5), 300), top = mmaxAt(ev.lat, ev.lon, depth > SHALLOW_KM);
  const bins = grBins(RJ.bgr, MC, Math.max(MC + 0.2, Math.min(top, ev.mag + 0.5))).filter(([m]) => m >= MMIN);
  let f = 0, pa = 0, n = 0;
  for (const q of RAYLEIGH_Q) {
    for (let k = 0; k < 6; k++) {
      const [la, lo] = offset(ev.lat, ev.lon, sig * q, (k * Math.PI) / 3 + q);
      const d = distKm(la, lo, site.lat, site.lon);
      for (const [m, w] of bins) { const st = payoutStats(gm(m, d, depth, la, lo), A, E); f += w * st.f; pa += w * st.pa; }
      n++;
    }
  }
  return { f: f / n, pa: pa / n };
}

// Modelled index (median PGA, g) at a site for a reported event.
export const indexPGA = (ev, site) => Math.exp(gm(ev.mag, distKm(ev.lat, ev.lon, site.lat, site.lon), Math.max(ev.depth || 10, 5), ev.lat, ev.lon));
