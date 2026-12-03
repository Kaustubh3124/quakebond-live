// Hazard model: catalogue statistics, ground motion, smoothed seismicity and
// short-term clustering. Pure functions, no DOM, so they run in Node tests too.

export const DAY = 86400000;
export const YEAR = 365.25 * DAY;
export const MC = 5.0; // magnitude of completeness used by the hazard model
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

// ---------- ground motion ----------
// Simplified attenuation: ln PGA(g) = c0 + c1 M - c2 ln(R + h), R hypocentral km.
// Placeholder form calibrated to give ~0.15 g at Kathmandu for Gorkha 2015;
// swap in a published Indian/Himalayan GMPE for research use.
export const GMPE = { c0: -3.5, c1: 0.9, c2: 1.2, h: 10, sigma: 0.65 };
export const lnPGA = (M, rHypo) => GMPE.c0 + GMPE.c1 * M - GMPE.c2 * Math.log(rHypo + GMPE.h);
export const hypo = (epiKm, depthKm) => Math.hypot(epiKm, depthKm);
// Epicentral distance at which an event of magnitude M (depth d) produces PGA x.
export function reachKm(M, x, depth = 15) {
  const r = Math.exp((GMPE.c0 + GMPE.c1 * M - Math.log(x)) / GMPE.c2) - GMPE.h;
  return r > depth ? Math.sqrt(r * r - depth * depth) : 0;
}

// The bond's parametric index is the modelled PGA at the city from the reported
// magnitude and location. Its spread (INDEX_SIGMA) reflects magnitude/location
// revisions, not ground-motion scatter: payouts follow the index, not true shaking.
export const INDEX_SIGMA = 0.25;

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
    return { id: cells[ix.id], t: +cells[ix.time], lat: +cells[ix.lat], lon: +cells[ix.lon], depth: +cells[ix.depth], mag: +cells[ix.mag], place: cells[ix.place] || '' };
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

// Gardner-Knopoff (1974) space-time windows.
export function gkWindow(M) {
  return { km: 10 ** (0.1238 * M + 0.983), days: M >= 6.5 ? 10 ** (0.032 * M + 2.7389) : 10 ** (0.5409 * M - 0.547) };
}
// Returns the declustered (mainshock) list. Largest events claim their windows first.
export function decluster(events) {
  const byT = events.slice().sort((a, b) => a.t - b.t);
  const ts = byT.map((e) => e.t);
  const lower = (x) => { let lo = 0, hi = ts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] < x) lo = m + 1; else hi = m; } return lo; };
  const removed = new Set();
  for (const m of events.slice().sort((a, b) => b.mag - a.mag)) {
    if (removed.has(m)) continue;
    const w = gkWindow(m.mag), span = w.days * DAY;
    for (let i = lower(m.t - span); i < byT.length && byT[i].t <= m.t + span; i++) {
      const e = byT[i];
      if (e === m || removed.has(e) || e.mag > m.mag) continue;
      if (distKm(m.lat, m.lon, e.lat, e.lon) <= w.km) removed.add(e);
    }
  }
  return byT.filter((e) => !removed.has(e));
}

// Maximum magnitude: Himalayan arc, Indo-Burman and Tibetan sources vs the
// stable continental interior. Illustrative two-zone split.
export const mmaxAt = (lat, lon) => (lat >= 26 || lon >= 89 ? 8.6 : 7.8);

// Truncated Gutenberg-Richter: [[magnitude, probability], ...] in 0.1 bins.
export function grBins(b, mmin, mmax, dm = 0.1) {
  const beta = b * Math.LN10, den = 1 - Math.exp(-beta * (mmax - mmin));
  const F = (m) => (1 - Math.exp(-beta * (m - mmin))) / den;
  const out = [];
  for (let m = mmin; m < mmax - 1e-9; m += dm) { const hi = Math.min(m + dm, mmax); out.push([(m + hi) / 2, F(hi) - F(m)]); }
  return out;
}

// Frankel (1995)-style smoothed seismicity: annual rate of M >= MC per grid cell.
export function smoothedGrid(mainshocks, years, { cell = 0.2, corrKm = 50, floor = 0.05 } = {}) {
  const { lat0, lat1, lon0, lon1 } = BBOX;
  const nx = Math.round((lon1 - lon0) / cell), ny = Math.round((lat1 - lat0) / cell);
  const rate = new Float64Array(nx * ny);
  const reach = 3 * corrKm;
  for (const e of mainshocks) {
    if (e.mag < MC) continue;
    const jx = Math.floor((e.lon - lon0) / cell), jy = Math.floor((e.lat - lat0) / cell);
    const kx = Math.ceil(reach / (111 * Math.cos((e.lat * Math.PI) / 180) * cell)), ky = Math.ceil(reach / (111 * cell));
    const cells = []; let sum = 0;
    for (let y = Math.max(0, jy - ky); y <= Math.min(ny - 1, jy + ky); y++) {
      for (let x = Math.max(0, jx - kx); x <= Math.min(nx - 1, jx + kx); x++) {
        const d = distKm(e.lat, e.lon, lat0 + (y + 0.5) * cell, lon0 + (x + 0.5) * cell);
        if (d > reach) continue;
        const w = Math.exp(-(d * d) / (corrKm * corrKm)); cells.push([y * nx + x, w]); sum += w;
      }
    }
    for (const [k, w] of cells) rate[k] += w / sum / years;
  }
  let total = 0; for (const r of rate) total += r;
  const fl = (floor * total) / rate.length;
  for (let k = 0; k < rate.length; k++) rate[k] += fl;
  return { cell, nx, ny, rate, total: total * (1 + floor), lat0, lon0 };
}

// Source cells around a site, each with hypocentral distance, rate and magnitude bins.
export function siteSources(grid, lat, lon, b, { rmax = 300, depth = 15 } = {}) {
  const bins = { 7.8: grBins(b, MC, 7.8), 8.6: grBins(b, MC, 8.6) };
  const out = [];
  for (let y = 0; y < grid.ny; y++) {
    const clat = grid.lat0 + (y + 0.5) * grid.cell;
    if (Math.abs(clat - lat) * 111 > rmax) continue;
    for (let x = 0; x < grid.nx; x++) {
      const clon = grid.lon0 + (x + 0.5) * grid.cell;
      const d = distKm(lat, lon, clat, clon);
      if (d > rmax) continue;
      out.push({ r: hypo(d, depth), rate: grid.rate[y * grid.nx + x], bins: bins[mmaxAt(clat, clon)] });
    }
  }
  return out;
}

// Annual rate at which the index exceeds x.
export function exceedRate(sources, x, s = INDEX_SIGMA) {
  const lx = Math.log(x); let acc = 0;
  for (const src of sources) {
    let p = 0;
    for (const [m, w] of src.bins) { const mu = lnPGA(m, src.r); if (mu + 4.5 * s < lx) continue; p += w * (1 - Phi((lx - mu) / s)); }
    acc += src.rate * p;
  }
  return acc;
}
// Index level exceeded at a given annual rate (bisection in log space).
export function levelForRate(sources, targetRate) {
  let lo = Math.log(0.002), hi = Math.log(3);
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (exceedRate(sources, Math.exp(mid)) > targetRate) lo = mid; else hi = mid; }
  return Math.exp((lo + hi) / 2);
}
// Annual payout intensity (expected fraction of principal) and attachment rate.
export function backgroundRates(sources, A, E) {
  let f = 0, pa = 0;
  for (const src of sources) {
    let sf = 0, sp = 0;
    for (const [m, w] of src.bins) { const st = payoutStats(lnPGA(m, src.r), A, E); sf += w * st.f; sp += w * st.pa; }
    f += src.rate * sf; pa += src.rate * sp;
  }
  return { f, pa };
}

// ---------- short-term clustering: Reasenberg & Jones (1989) generic model ----------
export const RJ = { a: -1.67, b: 0.91, c: 0.05, p: 1.08 };
// Expected number of aftershocks with magnitude >= m between t1 and t2 days after a mainshock Mm.
export function rjCount(Mm, m, t1, t2) {
  if (t2 <= t1) return 0;
  const k = 10 ** (RJ.a + RJ.b * (Mm - m));
  const F = (t) => (t + RJ.c) ** (1 - RJ.p) / (1 - RJ.p);
  return k * (F(Math.max(0, t2)) - F(Math.max(0, t1)));
}
export const rjRate = (Mm, m, tDays) => 10 ** (RJ.a + RJ.b * (Mm - m)) * (Math.max(0, tDays) + RJ.c) ** -RJ.p; // per day
export const ruptureKm = (M) => 10 ** (-2.44 + 0.59 * M); // Wells & Coppersmith subsurface length

// Expected payout per triggered M >= MC aftershock of event ev, at a site.
// Aftershocks spread as a 2-D Gaussian (sigma = max(10 km, L/2)) around the epicentre.
const RAYLEIGH_Q = [0.604, 1.177, 1.893];
export function clusterFactor(ev, site, A, E) {
  const sig = Math.max(10, ruptureKm(ev.mag) / 2);
  const d0 = distKm(ev.lat, ev.lon, site.lat, site.lon);
  if (d0 > 450 + 3 * sig) return { f: 0, pa: 0 };
  const bins = grBins(RJ.b, MC, Math.max(MC + 0.2, Math.min(mmaxAt(ev.lat, ev.lon), ev.mag + 0.5)));
  const depth = Math.min(Math.max(ev.depth || 15, 5), 70);
  let f = 0, pa = 0, n = 0;
  for (const q of RAYLEIGH_Q) {
    for (let k = 0; k < 6; k++) {
      const [la, lo] = offset(ev.lat, ev.lon, sig * q, (k * Math.PI) / 3 + q);
      const r = hypo(distKm(la, lo, site.lat, site.lon), depth);
      for (const [m, w] of bins) { const st = payoutStats(lnPGA(m, r), A, E); f += w * st.f; pa += w * st.pa; }
      n++;
    }
  }
  return { f: f / n, pa: pa / n };
}

// Modelled index (median PGA, g) at a site for a reported event.
export const indexPGA = (ev, site) => Math.exp(lnPGA(ev.mag, hypo(distKm(ev.lat, ev.lon, site.lat, site.lon), Math.max(ev.depth || 10, 5))));
