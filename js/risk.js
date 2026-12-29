// Stochastic risk analytics: synthetic event sets, book loss distribution,
// basis risk of alternative trigger designs, and live-cat event response.
// Pure functions (no DOM) so they are unit-tested in Node.
import * as H from './hazard.js';
import * as G from './gmm.js';

export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
const clamp01 = H.clamp01;

// ---------- stochastic event set ----------
// Grid cells within rmax km of any site, with their annual M >= MMIN rates; shallow and in-slab layers are separate.
export function localCells(grid, sites, rmax = 300) {
  const cells = [], cum = []; let total = 0;
  for (let y = 0; y < grid.ny; y++) {
    const lat = grid.lat0 + (y + 0.5) * grid.cell;
    if (!sites.some((s) => Math.abs(s.lat - lat) * 111 <= rmax)) continue;
    for (let x = 0; x < grid.nx; x++) {
      const lon = grid.lon0 + (x + 0.5) * grid.cell, k = y * grid.nx + x;
      if (!sites.some((s) => H.distKm(s.lat, s.lon, lat, lon) <= rmax)) continue;
      for (const [rate, z, deep] of [[grid.up[k], grid.uz[k], false], [grid.dn[k], grid.dz[k], true]]) { if (!(rate > 0)) continue; total += rate; cells.push({ lat, lon, rate, z, deep }); cum.push(total); }
    }
  }
  return { cells, cum, total };
}
// Synthetic catalogue: `years` of M >= MMIN events sampled from the smoothed grid, with depths spread around the typical
// depth of the cell as in pricing.
export function stochasticSet(grid, sites, b, years, seed = 1, rmax = 300) {
  const { cells, cum, total } = localCells(grid, sites, rmax), r = rng(seed), beta = b * Math.LN10;
  const n = Math.round(total * years), events = new Array(n);
  for (let i = 0; i < n; i++) {
    const u = r() * total; let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < u) lo = m + 1; else hi = m; }
    const c = cells[lo], lat = c.lat + (r() - 0.5) * grid.cell, lon = c.lon + (r() - 0.5) * grid.cell;
    const mmax = H.mmaxAt(c.lat, c.lon, c.deep), mag = H.MMIN - Math.log(1 - r() * (1 - Math.exp(-beta * (mmax - H.MMIN)))) / beta;
    events[i] = { lat, lon, mag, depth: H.spreadDepth(c.z, c.deep, 2 * r() - 1), year: Math.floor(r() * years) };
  }
  return { events, years, rate: total };
}

// ---------- book loss distribution ----------
// book: [{ bond, terms }]; payouts follow each bond's modelled-PGA index.
// Each reported index carries lognormal revision noise (INDEX_SIGMA), as in pricing.
export function bookRisk(set, book, seed = 21) {
  const nb = book.length, Y = set.years, F = new Float64Array(Y * nb), r = rng(seed);
  for (const e of set.events) {
    for (let j = 0; j < nb; j++) {
      const { bond, terms } = book[j];
      if (Math.abs(e.lat - bond.lat) > 3.2) continue;
      const x = H.indexPGA(e, bond) * Math.exp(H.INDEX_SIGMA * gauss(r));
      if (x <= terms.A) continue;
      const k = e.year * nb + j; F[k] = Math.min(1, F[k] + clamp01((x - terms.A) / (terms.E - terms.A)));
    }
  }
  const book$ = new Float64Array(Y), perBond = book.map(() => ({ el: 0, pAny: 0, tvar: 0 }));
  for (let y = 0; y < Y; y++) for (let j = 0; j < nb; j++) { const f = F[y * nb + j]; if (!f) continue; book$[y] += f * book[j].bond.notional; perBond[j].el += f / Y; perBond[j].pAny += 1 / Y; }
  const tail = (arr, q) => { const s = Array.from(arr).sort((a, b) => b - a), k = Math.max(1, Math.floor(q * s.length)); return { varQ: s[k - 1], tvar: s.slice(0, k).reduce((a, v) => a + v, 0) / k, sorted: s }; };
  const t = tail(book$, 0.01);
  book.forEach((x, j) => { const col = new Float64Array(Y); for (let y = 0; y < Y; y++) col[y] = F[y * nb + j] * x.bond.notional; perBond[j].tvar = tail(col, 0.01).tvar; });
  // correlation of annual payouts between bonds
  const mean = perBond.map((p) => p.el), sd = book.map((_, j) => { let s = 0; for (let y = 0; y < Y; y++) s += (F[y * nb + j] - mean[j]) ** 2; return Math.sqrt(s / Y); });
  const corr = book.map((_, i) => book.map((_, j) => {
    if (i === j) return 1; if (!sd[i] || !sd[j]) return 0;
    let s = 0; for (let y = 0; y < Y; y++) s += (F[y * nb + i] - mean[i]) * (F[y * nb + j] - mean[j]);
    return s / Y / sd[i] / sd[j];
  }));
  const el = book$.reduce((a, v) => a + v, 0) / Y, pAny = book$.filter((v) => v > 0).length / Y;
  const sumTvar = perBond.reduce((a, p) => a + p.tvar, 0);
  const curve = []; for (let k = 0; k < t.sorted.length && t.sorted[k] > 0; k++) curve.push([Y / (k + 1), t.sorted[k]]);
  return { years: Y, events: set.events.length, el, pAny, var99: t.varQ, tvar99: t.tvar, sumTvar, divBenefit: sumTvar > 0 ? 1 - t.tvar / sumTvar : 0, perBond, corr, curve };
}

// ---------- buildings: GEM Foundation curves and India's 2025 residential mix (data/gem) ----------
export const GRID = { first: 0.05, step: Math.log(200) / 49, n: 50 }; // intensity steps shared by every GEM curve, 0.05-10 g
export const intensityGrid = Float64Array.from({ length: GRID.n }, (_, i) => GRID.first * Math.exp(GRID.step * i));
let CLASSES = null;
// Loss per unit of insured value (building plus contents). GEM gives separate curves for the structure, the
// non-structural parts and the contents, but not how a building's cost splits between the first two: `split` is assumed.
export function combinedCurve(c, contents, split = 0.5) {
  return Float64Array.from(c.structural, (s, i) => (split * s + (1 - split) * c.nonstructural[i] + contents * c.contents[i]) / (1 + contents));
}
export function setBuildings(json, { split = 0.5 } = {}) {
  let cum = 0; const tot = json.classes.reduce((a, c) => a + c.costShare, 0);
  CLASSES = json.classes.map((c) => {
    cum += c.costShare / tot;
    const up = Object.fromEntries(Object.entries(c.upgraded || {}).map(([k, u]) => [k, { im: u.im, lr: combinedCurve(u, c.contents, split), fatal: Float64Array.from(u.fatalities) }]));
    return { ...c, share: c.costShare / tot, cum, im: c.curve.im, lr: combinedCurve(c.curve, c.contents, split), fatal: Float64Array.from(c.curve.fatalities), up };
  });
  return CLASSES;
}
export const buildings = () => { if (!CLASSES) throw new Error('call setBuildings(data/gem/buildings.json) first'); return CLASSES; };
// Read a curve at intensity x (g). GEM gives no values below the first step. There the curve falls linearly to zero (our
// assumption), or, with `cut`, there is no loss at all.
export function curveAt(lr, x, cut = false) {
  if (x <= GRID.first) return cut ? 0 : (lr[0] * x) / GRID.first;
  const u = Math.log(x / GRID.first) / GRID.step, i = Math.floor(u);
  return i >= GRID.n - 1 ? lr[GRID.n - 1] : lr[i] + (lr[i + 1] - lr[i]) * (u - i);
}
// City portfolio: n exposure points of equal value within radiusKm, classes drawn in proportion to their share of
// national residential value. Ground: 30% rock (760 m/s), 45% stiff soil (450), 25% soft soil (270), an assumption.
export const SOILS = [[0.3, 760], [0.45, 450], [0.25, 270]];
export function portfolio(site, { n = 150, seed = 7, radiusKm = 10 } = {}) {
  const r = rng(seed), C = buildings(), B = [];
  for (let i = 0; i < n; i++) {
    const [lat, lon] = H.offset(site.lat, site.lon, radiusKm * Math.sqrt(r()), 2 * Math.PI * r()), u = r(), v = r();
    B.push({ lat, lon, c: C.find((c) => u <= c.cum) || C[C.length - 1], vs30: v < 0.3 ? 760 : v < 0.75 ? 450 : 270 });
  }
  return B;
}
// Strong-motion stations spread evenly over the same disc (sunflower layout; one station sits at the centre).
export function stationLayout(site, n, radiusKm = 10) {
  if (n <= 1) return [{ lat: site.lat, lon: site.lon }];
  return Array.from({ length: n }, (_, k) => { const [lat, lon] = H.offset(site.lat, site.lon, radiusKm * Math.sqrt((k + 0.5) / n), k * Math.PI * (3 - Math.sqrt(5))); return { lat, lon }; });
}

// ---------- shaking: one random field per earthquake ----------
export function cholesky(A) {
  const n = A.length, L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-10)) : s / L[j][j];
  }
  return L;
}
export function solveSym(A, b) { // solves A x = b through the Cholesky factor
  const L = cholesky(A), n = b.length, y = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}
const PERIODS = [0.01, 0.3, 0.6, 1.0], PAIR = PERIODS.map((a) => PERIODS.map((b) => G.rhoPeriod(a, b))), PL = cholesky(PAIR);

export const TRIGGERS = {
  box: { name: 'Cat-in-a-circle', unit: 'M', note: 'Magnitude of any quake within a circle; the radius (25 to 200 km) is the one that hedges best in the design years' },
  point: { name: 'Modelled PGA', unit: 'g', note: 'PGA at the city centre, computed from the reported magnitude and location' },
  model: { name: 'Modelled loss', unit: '', note: 'Loss of the portfolio computed from the reported magnitude and location, with no recordings' },
  station: { name: 'Station average', unit: 'g', note: 'Mean PGA recorded by the strong-motion stations in the city' },
  ml: { name: 'Regression index', unit: '', note: 'Loss predicted by a regression on the station records, magnitude, distance and depth, fitted on the design years' },
  shakemap: { name: 'Station + model map', unit: '', note: 'Portfolio loss computed from a shaking map that blends the station records with the ground-motion model' },
};
const RADII = [25, 50, 75, 100, 150, 200];

// Simulated earthquakes near a site with the loss they cause and every trigger's reading.
//   truth    model set that generates the shaking felt by buildings and stations
//   contract model set written into the bond (modelled PGA, modelled loss and the shaking map)
//   stations number of stations; outage = chance that each one fails to report
//   clustered spatial correlation range of the real shaking: 40.7 km (true) or 8.5 km (Jayaram & Baker 2009, two
//            published cases); mapClustered is the range the shaking map assumes, by default the right one
//   sM, sKm, sZ  error of the reported magnitude, of each epicentre coordinate and of the reported depth (km)
//   siteTerm  what the ground under each station really does to its recordings (ln), unknown to every trigger; stationKm the
//            radius over which the stations are spread
export function siteEvents(set, site, { seed = 11, rmax = 300, truth, contract, stations = 4, outage = 0, clustered = true, mapClustered = clustered, sM = 0.1, sKm = 5, sZ = 5, n = 150, pf = portfolio(site, { n }), ims = 0, siteTerm = [], stationKm = 10, cut = false } = {}) {
  const T = truth || H.getGMPE(), K = contract || H.getGMPE(), r = rng(seed), out = [];
  const st = stationLayout(site, stations, stationKm), nS = st.length, P = st.concat(pf), N = P.length, nB = pf.length;
  const rho = (c) => P.map((a) => P.map((b) => G.rhoSpace(H.distKm(a.lat, a.lon, b.lat, b.lon), 0, c))), RHO = rho(clustered), L = cholesky(RHO), MAP = mapClustered === clustered ? RHO : rho(mapClustered);
  const used = [...new Set([0, ...pf.map((q) => q.c.im)])].sort(), top = Math.max(ims, used[used.length - 1] + 1); // ims: draw at least this many intensity measures, so that two portfolios can share the same shaking
  const maps = new Map(); // interpolation weights by (tau, phi) and set of working stations
  const weights = (s, live) => {
    const key = s.tau.toFixed(3) + s.phi.toFixed(3) + live.join(); let W = maps.get(key);
    if (!W) {
      const cov = (i, j) => s.tau ** 2 + s.phi ** 2 * MAP[i][j], A = live.map((i) => live.map((j) => cov(i, j) + (i === j ? 1e-6 : 0)));
      W = pf.map((_, b) => solveSym(A, live.map((i) => cov(nS + b, i)))); maps.set(key, W);
    }
    return W;
  };
  const F = Array.from({ length: top }, () => new Float64Array(N)), z = new Float64Array(N);
  for (const e of set.events) {
    // Every earthquake within reach counts, also the weakest. In a quiet city the 2% level is only half a per cent of g:
    // leaving out earthquakes that do no damage lowered it there, by almost half for one model in Mumbai (until 29 December 2026).
    const d0 = H.distKm(e.lat, e.lon, site.lat, site.lon); if (d0 > rmax) continue;
    const eta = PL.slice(0, top).map(() => gauss(r));
    for (let k = 0; k < top; k++) {
      for (let i = 0; i < N; i++) z[i] = gauss(r);
      const f = F[k]; for (let i = 0; i < N; i++) { const Li = L[i]; let s = 0; for (let j = 0; j <= i; j++) s += Li[j] * z[j]; f[i] = s; }
    }
    // residual of intensity measure im at point i: between-event plus within-event part, correlated between periods
    const sg = []; for (const im of used) sg[im] = H.gmSigma(e.mag, d0, e.depth, e.lat, e.lon, T, im);
    const res = (im, i) => { let b = 0, w = 0; for (let k = 0; k <= im; k++) { b += PL[im][k] * eta[k]; w += PL[im][k] * F[k][i]; } return sg[im].tau * b + sg[im].phi * w; };
    const rec = st.map((p, i) => H.gm(e.mag, H.distKm(e.lat, e.lon, p.lat, p.lon), e.depth, e.lat, e.lon, T) + res(0, i) + (siteTerm[i] || 0));
    let loss = 0, low = 0; // low: the part of the loss from shaking below the first step of the damage curves
    for (let j = 0; j < nB; j++) {
      const q = pf[j], d = H.distKm(e.lat, e.lon, q.lat, q.lon), rock = H.gm(e.mag, d, e.depth, e.lat, e.lon, T), im = q.c.im;
      const mu = im ? H.gm(e.mag, d, e.depth, e.lat, e.lon, T, im) : rock;
      const x = Math.exp(mu + H.siteAmp(q.vs30, Math.exp(rock), im) + res(im, nS + j)), l = curveAt(q.c.lr, x, cut); loss += l; if (x <= GRID.first) low += l;
    }
    low = loss > 0 ? low / loss : 0; loss /= nB;
    // what the calculation agent sees: reported parameters and the stations that worked
    const la = e.lat + (sKm * gauss(r)) / 111.2, lo = e.lon + (sKm * gauss(r)) / (111.2 * Math.cos((e.lat * Math.PI) / 180)), M = Math.min(8.9, e.mag + sM * gauss(r)), zr = Math.max(2, e.depth + sZ * gauss(r));
    const dr = H.distKm(la, lo, site.lat, site.lon), live = []; for (let i = 0; i < nS; i++) if (r() >= outage) live.push(i);
    const muR = (p) => H.gm(M, H.distKm(la, lo, p.lat, p.lon), zr, la, lo, K);
    const point = Math.exp(muR(site)), station = live.length ? live.reduce((a, i) => a + Math.exp(rec[i]), 0) / live.length : 0;
    let shakemap = 0, model = 0;
    const sK = H.gmSigma(M, dr, zr, la, lo, K), W = live.length ? weights(sK, live) : null, dl = live.map((i) => rec[i] - muR(st[i]));
    for (let j = 0; j < nB; j++) {
      const q = pf[j], dq = H.distKm(la, lo, q.lat, q.lon), rock = H.gm(M, dq, zr, la, lo, K), im = q.c.im, mu = (im ? H.gm(M, dq, zr, la, lo, K, im) : rock) + H.siteAmp(q.vs30, Math.exp(rock), im);
      let del = 0; if (W) { const w = W[j]; for (let k = 0; k < w.length; k++) del += w[k] * dl[k]; }
      model += curveAt(q.c.lr, Math.exp(mu), cut); shakemap += curveAt(q.c.lr, Math.exp(mu + (im ? PAIR[0][im] : 1) * del), cut);
    }
    shakemap /= nB; model /= nB;
    out.push({ e, year: e.year, d0, dr, M, depth: zr, point, rec: rec.map((v, i) => (live.includes(i) ? v : NaN)), live: live.length, station, model, shakemap, loss, low });
  }
  return out;
}

// ---------- comparing triggers ----------
// Every trigger is DESIGNED on one simulated history (thresholds, circle radius, regression weights) and SCORED on another.
// The two histories may use different ground-motion models: designing with a wrong model and living in the right world
// is what a bond with a bad hazard model goes through.

// Smallest index value exceeded `rate` times a year, on average, in the simulated years.
const levelAt = (vals, rate, years) => { const s = Float64Array.from(vals).sort().reverse(), k = Math.min(s.length - 1, Math.max(0, Math.round(rate * years) - 1)); return s.length ? s[k] : 0; };

// Ordinary least squares via normal equations (small k), with a ridge for stability.
export function ols(X, y, ridge = 1e-6) {
  const k = X[0].length, A = Array.from({ length: k }, () => new Float64Array(k)), b = new Float64Array(k);
  X.forEach((x, i) => { for (let a = 0; a < k; a++) { for (let c = 0; c < k; c++) A[a][c] += x[a] * x[c]; b[a] += x[a] * y[i]; } });
  for (let a = 0; a < k; a++) A[a][a] += ridge;
  return solveSym(A, b);
}
// Features available to an index within hours of a quake: station records, magnitude, distance, depth.
export function features(v) {
  const s = v.rec.filter((x) => x === x), n = s.length, m = n ? s.reduce((a, x) => a + x, 0) / n : Math.log(Math.max(v.point, 1e-4)), hi = n ? Math.max(...s) : m;
  return [1, m, m * m, hi - m, v.M, Math.log(v.dr + 10), v.depth > H.SHALLOW_KM ? 1 : 0];
}
// Regression index: least squares of log loss on those features. scripts/ml_triggers.py fits tree ensembles and a
// neural network to the same data. All events count, also the weak ones: in a quiet city they make up half of the 2% layer.
export function fitMlIndex(evs) {
  if (evs.length < 50) return () => 0;
  const w = ols(evs.map(features), evs.map((v) => Math.log(1e-4 + v.loss)), 1e-3);
  return (v) => Math.max(0, Math.exp(features(v).reduce((a, x, i) => a + x * w[i], 0)) - 1e-4);
}
// Annual loss-layer and payout fractions, each capped at 1.
const annual = (evs, fr, years) => { const a = new Float64Array(years); evs.forEach((v, i) => { if (fr[i] > 0) a[v.year] = Math.min(1, a[v.year] + fr[i]); }); return a; };
// Hedge effectiveness: share of the variance of the sponsor's annual layer loss that the payouts remove.
export function hedge(L, P) {
  const n = L.length; let ml = 0, mp = 0; for (let i = 0; i < n; i++) { ml += L[i] / n; mp += P[i] / n; }
  let vl = 0, vd = 0, cv = 0, vp = 0; for (let i = 0; i < n; i++) { const a = L[i] - ml, b = P[i] - mp; vl += a * a; vp += b * b; cv += a * b; vd += (a - b) ** 2; }
  return { he: vl > 0 ? 1 - vd / vl : 0, corr: vl > 0 && vp > 0 ? cv / Math.sqrt(vl * vp) : 0 };
}
// The same for the bad years: how much the payouts lower the average loss of the worst years (the share q of all years).
export function tailHedge(L, P, q = 0.01) {
  const k = Math.max(1, Math.round(q * L.length)), worst = (x) => { const s = Float64Array.from(x).sort(); let a = 0; for (let i = 0; i < k; i++) a += s[s.length - 1 - i] / k; return a; }, l = worst(L);
  return l > 0 ? 1 - worst(L.map((v, i) => v - P[i])) / l : 0;
}
// Attachment and exhaustion levels reached with annual probabilities pa and pe.
export function calibrate(idx, years, pa, pe, key = '') {
  let A = levelAt(idx, -Math.log(1 - pa), years), E = levelAt(idx, -Math.log(1 - pe), years);
  if (key === 'box') { A = Math.max(A, H.MMIN); if (E < A + 0.1) E = A + 0.1; } else { A = Math.max(A, 1e-6); if (E <= A * 1.05) E = A * 1.5; }
  return { A, E };
}
const frac = (idx, { A, E }) => idx.map((x) => clamp01((x - A) / (E - A)));
const reading = (key, d) => (key === 'box' ? (v) => (v.dr <= d.radius ? v.M : 0) : d.fn || ((v) => v[key]));
export function designTriggers(evs, years, pa, pe, { keys = Object.keys(TRIGGERS), extra = {} } = {}) {
  const layer = calibrate(evs.map((v) => v.loss), years, pa, pe), Ly = annual(evs, frac(evs.map((v) => v.loss), layer), years), trig = {};
  for (const key of keys.concat(Object.keys(extra))) {
    if (key === 'box') {
      let best = -Infinity;
      for (const radius of RADII) { const idx = evs.map(reading('box', { radius })), c = calibrate(idx, years, pa, pe, 'box'), h = hedge(Ly, annual(evs, frac(idx, c), years)).he; if (h > best) { best = h; trig.box = { ...c, radius }; } }
    } else { const fn = extra[key] || (key === 'ml' ? fitMlIndex(evs) : null); trig[key] = { ...calibrate(evs.map(reading(key, { fn })), years, pa, pe, key), fn }; }
  }
  return { layer, trig };
}
export function scoreTriggers(evs, years, { layer, trig }) {
  const fl = frac(evs.map((v) => v.loss), layer), L = annual(evs, fl, years), res = {}; let hitL = 0, el = 0; for (const x of L) { if (x > 0) hitL++; el += x / years; }
  for (const [key, d] of Object.entries(trig)) {
    const P = annual(evs, frac(evs.map(reading(key, d)), d), years), pts = []; let miss = 0, fals = 0, hitP = 0, ep = 0;
    for (let y = 0; y < years; y++) { if (P[y] > 0) { hitP++; ep += P[y] / years; if (!L[y]) fals++; } else if (L[y] > 0) miss++; if ((P[y] > 0 || L[y] > 0) && pts.length < 700) pts.push([L[y], P[y]]); }
    res[key] = { A: d.A, E: d.E, radius: d.radius, el: ep, pfl: hitP / years, ...hedge(L, P), es: tailHedge(L, P), miss: miss / years, fals: fals / years, missShare: hitL ? miss / hitL : 0, falseShare: hitP ? fals / hitP : 0, pts };
  }
  const sum = fl.reduce((a, x) => a + x, 0), low = sum ? evs.reduce((a, v, i) => a + fl[i] * (v.low || 0), 0) / sum : 0; // share of the insured loss from shaking below the damage curves
  return { La: layer.A, Le: layer.E, lossEL: el, lossP: hitL / years, events: evs.length, low, res };
}
// One call for the app: design on `design` events, score on `test` events. With trueLayer the sponsor knows its own loss
// levels, so only the triggers inherit the errors of the design model; otherwise the layer inherits them too.
export function basisStudy(design, test, years, pa, pe, { trueLayer = false, ...opts } = {}) {
  const d = designTriggers(design, years, pa, pe, opts);
  return scoreTriggers(test, years, trueLayer ? { ...d, layer: calibrate(test.map((v) => v.loss), years, pa, pe) } : d);
}

// ---------- expected annual loss by integrating the hazard curve (retrofit study) ----------
// Annual rate of exceeding each step of the GEM intensity grid at a site, for recorded shaking with its full scatter.
export function hazardCurve(grid, site, b, { im = 0, vs30 = 760, model, rmax = 300 } = {}) {
  const src = H.siteSources(grid, site.lat, site.lon, b, { im, model, full: true, rmax, vs30 });
  return intensityGrid.map((x) => H.exceedRate(src, x));
}
// Expected annual value of a curve: sum over the steps of (rate of landing in the step) x (curve in the middle of it).
export function annualLoss(lr, lam) {
  let a = lam[GRID.n - 1] * lr[GRID.n - 1];
  for (let i = 0; i < GRID.n - 1; i++) a += (lam[i] - lam[i + 1]) * 0.5 * (lr[i] + lr[i + 1]);
  return a;
}

// ---------- live-cat event response ----------
// Uncertainty in the final index from magnitude, location and depth revisions after an event.
export function eventResponse(ev, site, A, E, { n = 3000, sM = 0.2, sKm = 10, sZ = 5, seed = 5 } = {}) {
  const r = rng(seed), xs = [], fs = [];
  for (let i = 0; i < n; i++) {
    const M = ev.mag + sM * gauss(r), [la, lo] = H.offset(ev.lat, ev.lon, Math.abs(sKm * gauss(r)), 2 * Math.PI * r());
    const x = Math.exp(H.gm(M, H.distKm(la, lo, site.lat, site.lon), Math.max((ev.depth || 10) + sZ * gauss(r), 5), la, lo));
    xs.push(x); fs.push(clamp01((x - A) / (E - A)));
  }
  xs.sort((a, b) => a - b);
  return { pAny: fs.filter((f) => f > 0).length / n, ef: fs.reduce((a, f) => a + f, 0) / n, pFull: fs.filter((f) => f >= 1).length / n, p5: xs[Math.floor(n * 0.05)], p50: xs[Math.floor(n * 0.5)], p95: xs[Math.floor(n * 0.95)] };
}
