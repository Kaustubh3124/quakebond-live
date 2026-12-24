// Space-time ETAS (Ogata 1998) fitted by maximum likelihood, and a forecast test
// against the generic Reasenberg-Jones model and a Poisson (no clustering) model.
// Pure functions: used by scripts/fit_etas.mjs and the tests.
//
//   lambda(t, x) = nu * u(x) + sum_j K exp(alpha (M_j - Mc)) (t - t_j + c)^-p * f(x - x_j; s_j)
//
// The Omori kernel is truncated at 10 years (pairs and integral alike), which keeps p near 1 finite.
//
// u(x): background density (1/km^2) from smoothed declustered seismicity, integrating to 1.
// f: isotropic Gaussian with s_j = max(10 km, L(M_j)/2), the same spatial kernel the pricing
// engine uses for Reasenberg-Jones. Time in days. Edge losses of f outside the region are ignored.
import * as H from './hazard.js';
import { rng } from './risk.js';

const DAYS = H.DAY;

// Smoothed map of M >= MC mainshocks: where background earthquakes start. It is finer than the map used for the bond's
// hazard, which is tied to M >= 5.5.
export function backgroundGrid(main) {
  const g = H.smoothedDensity(main, { width: H.adaptiveWidths(main) });
  return { ...g, rate: g.p, total: 1 };
}
// Background density lookup (1/km^2) from a smoothed grid.
export function densityFn(grid) {
  return (lat, lon) => {
    const x = Math.floor((lon - grid.lon0) / grid.cell), y = Math.floor((lat - grid.lat0) / grid.cell);
    if (x < 0 || y < 0 || x >= grid.nx || y >= grid.ny) return 0;
    const area = (grid.cell * 111.2) ** 2 * Math.cos(((grid.lat0 + (y + 0.5) * grid.cell) * Math.PI) / 180);
    return grid.rate[y * grid.nx + x] / grid.total / area;
  };
}

// Precompute everything that does not depend on the parameters.
// events: sorted by time, M >= mc. Pairs (j < i) are kept within `maxDays` and 3 kernel widths.
export function prepare(events, u, { mc = H.MC, maxDays = 3650 } = {}) {
  const n = events.length, t = new Float64Array(n), m = new Float64Array(n), bg = new Float64Array(n), sig = new Float64Array(n);
  events.forEach((e, i) => { t[i] = (e.t - events[0].t) / DAYS; m[i] = e.mag - mc; bg[i] = u(e.lat, e.lon); sig[i] = Math.max(10, H.ruptureKm(e.mag) / 2); });
  const pairs = []; // per i: [j, dt, fspace]
  for (let i = 0; i < n; i++) {
    const row = [];
    for (let j = i - 1; j >= 0 && t[i] - t[j] <= maxDays; j--) {
      const s = sig[j], d = H.distKm(events[i].lat, events[i].lon, events[j].lat, events[j].lon);
      if (d > 3 * s) continue;
      row.push(j, t[i] - t[j], Math.exp(-(d * d) / (2 * s * s)) / (2 * Math.PI * s * s));
    }
    pairs.push(Float64Array.from(row));
  }
  return { n, t, m, bg, pairs, t0: events[0].t, maxDays };
}

const omoriInt = (a, b, c, p) => (Math.abs(p - 1) < 1e-6 ? Math.log((b + c) / (a + c)) : ((b + c) ** (1 - p) - (a + c) ** (1 - p)) / (1 - p));

// Log-likelihood of events with index in [i0, i1) over the window [T0, T1] (days since t0),
// conditioning on every earlier event. P = { nu, K, alpha, c, p }.
export function logLik(D, P, i0, i1, T0, T1) {
  const { nu, K, alpha, c, p } = P;
  let ll = 0;
  for (let i = i0; i < i1; i++) {
    let lam = nu * D.bg[i];
    const row = D.pairs[i];
    for (let k = 0; k < row.length; k += 3) lam += K * Math.exp(alpha * D.m[row[k]]) * (row[k + 1] + c) ** -p * row[k + 2];
    ll += Math.log(Math.max(lam, 1e-300));
  }
  let integral = nu * (T1 - T0);
  for (let j = 0; j < i1; j++) {
    if (D.t[j] >= T1) break;
    const a = Math.max(0, T0 - D.t[j]), b = Math.min(T1 - D.t[j], D.maxDays);
    if (b <= a) continue;
    integral += K * Math.exp(alpha * D.m[j]) * omoriInt(a, b, c, p);
  }
  return { ll: ll - integral, n: i1 - i0, integral };
}

// ln of the conditional rate at each event in [i0, i1), for comparing models event by event.
export function lnRates(D, { nu, K, alpha, c, p }, i0, i1) {
  const out = new Float64Array(i1 - i0);
  for (let i = i0; i < i1; i++) {
    let lam = nu * D.bg[i]; const row = D.pairs[i];
    for (let k = 0; k < row.length; k += 3) lam += K * Math.exp(alpha * D.m[row[k]]) * (row[k + 1] + c) ** -p * row[k + 2];
    out[i - i0] = Math.log(Math.max(lam, 1e-300));
  }
  return out;
}

// Nelder-Mead minimiser.
export function nelderMead(f, x0, { step = 0.5, iters = 1500, tol = 1e-7 } = {}) {
  const n = x0.length;
  let S = [x0.slice()];
  for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += step; S.push(x); }
  let F = S.map(f);
  for (let it = 0; it < iters; it++) {
    const ord = F.map((v, i) => i).sort((a, b) => F[a] - F[b]); S = ord.map((i) => S[i]); F = ord.map((i) => F[i]);
    if (Math.abs(F[n] - F[0]) < tol * (1 + Math.abs(F[0]))) break;
    const cen = Array.from({ length: n }, (_, k) => S.slice(0, n).reduce((a, x) => a + x[k], 0) / n);
    const pt = (t) => cen.map((v, k) => v + t * (S[n][k] - v));
    const xr = pt(-1), fr = f(xr);
    if (fr < F[0]) { const xe = pt(-2), fe = f(xe); if (fe < fr) { S[n] = xe; F[n] = fe; } else { S[n] = xr; F[n] = fr; } }
    else if (fr < F[n - 1]) { S[n] = xr; F[n] = fr; }
    else {
      const xc = fr < F[n] ? pt(-0.5) : pt(0.5), fc = f(xc);
      if (fc < Math.min(fr, F[n])) { S[n] = xc; F[n] = fc; }
      else { for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, k) => S[0][k] + 0.5 * (v - S[0][k])); F[i] = f(S[i]); } }
    }
  }
  return { x: S[0], f: F[0] };
}

// Parameterisation: [ln nu, ln K, alpha, ln c, p]. The 10-year truncation keeps the kernel
// integrable for p <= 1, so p is left free (an earlier p > 1 constraint sat on its bound).
export const toP = (z) => ({ nu: Math.exp(z[0]), K: Math.exp(z[1]), alpha: z[2], c: Math.exp(z[3]), p: z[4] });
export const toZ = (P) => [Math.log(P.nu), Math.log(P.K), P.alpha, Math.log(P.c), P.p];
const negLL = (D, iTrain, T) => (z) => (z[4] < 0.2 || z[4] > 3 || z[2] < 0 || z[2] > 4 ? 1e12 : -logLik(D, toP(z), 0, iTrain, 0, T).ll);

// Fit ETAS on events [0, iTrain) over [0, T]. fixed: optionally hold K, alpha, c, p (fit nu only, or nu and K).
export function fit(D, iTrain, T, fixed = null, { freeK = false } = {}) {
  if (fixed && freeK) {
    const r = nelderMead((z) => -logLik(D, { ...fixed, nu: Math.exp(z[0]), K: Math.exp(z[1]) }, 0, iTrain, 0, T).ll, [Math.log((0.5 * iTrain) / T), Math.log(fixed.K)], { step: 0.3 });
    return { P: { ...fixed, nu: Math.exp(r.x[0]), K: Math.exp(r.x[1]) }, ll: -r.f };
  }
  if (fixed) {
    const r = nelderMead((z) => -logLik(D, { ...fixed, nu: Math.exp(z[0]) }, 0, iTrain, 0, T).ll, [Math.log((0.5 * iTrain) / T)], { step: 0.3 });
    const P = { ...fixed, nu: Math.exp(r.x[0]) };
    return { P, ll: -r.f };
  }
  const f = negLL(D, iTrain, T), z0 = [Math.log((0.6 * iTrain) / T), Math.log(0.02), 1.5, Math.log(0.05), 1.1];
  let best = nelderMead(f, z0);
  for (let k = 0; k < 2; k++) best = nelderMead(f, best.x, { step: 0.2 }); // restarts
  return { P: toP(best.x), z: best.x, ll: -best.f };
}

// Standard errors from the observed information (central-difference Hessian of -logL in z).
// Returns SEs in z units and delta-method SEs for nu, K, alpha, c, p.
export function standardErrors(D, iTrain, T, z, h = [1e-3, 1e-3, 1e-3, 1e-3, 1e-3].map((v, i) => v * Math.max(1, Math.abs(z[i])))) {
  const f = negLL(D, iTrain, T), n = z.length, Hm = Array.from({ length: n }, () => new Float64Array(n)), f0 = f(z);
  const at = (d) => f(z.map((v, i) => v + (d[i] || 0)));
  for (let i = 0; i < n; i++) {
    const e = []; e[i] = h[i];
    Hm[i][i] = (at(e) - 2 * f0 + at(e.map((v) => -v))) / (h[i] * h[i]);
    for (let j = i + 1; j < n; j++) {
      const pp = [], pm = [], mp = [], mm = [];
      pp[i] = h[i]; pp[j] = h[j]; pm[i] = h[i]; pm[j] = -h[j]; mp[i] = -h[i]; mp[j] = h[j]; mm[i] = -h[i]; mm[j] = -h[j];
      Hm[i][j] = Hm[j][i] = (at(pp) - at(pm) - at(mp) + at(mm)) / (4 * h[i] * h[j]);
    }
  }
  const cov = invert(Hm), se = cov.map((r, i) => Math.sqrt(Math.max(0, r[i]))), P = toP(z);
  const corr = cov.map((r, i) => r.map((v, j) => v / (se[i] * se[j] || 1)));
  return { seZ: se, se: { nu: P.nu * se[0], K: P.K * se[1], alpha: se[2], c: P.c * se[3], p: se[4] }, corr };
}
function invert(M) {
  const n = M.length, A = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => +(i === j))]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    const d = A[c][c]; for (let k = 0; k < 2 * n; k++) A[c][k] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c]; for (let k = 0; k < 2 * n; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((r) => r.slice(n));
}

// Simulate an ETAS catalogue (branching process) for `years`, with background cells drawn from a
// smoothed grid, Gutenberg-Richter magnitudes (b, truncated at mmax) and the same truncated Omori
// and Gaussian spatial kernels as the likelihood. Events leaving the region are dropped.
export function simulate(P, grid, { b = 1, years = 40, seed = 1, mmax = 8.5, mc = H.MC, maxDays = 3650 } = {}) {
  const r = rng(seed), T = years * 365.25, beta = b * Math.LN10, ev = [];
  const cum = []; let tot = 0; for (let k = 0; k < grid.rate.length; k++) { tot += grid.rate[k]; cum.push(tot); }
  const mag = () => mc - Math.log(1 - r() * (1 - Math.exp(-beta * (mmax - mc)))) / beta;
  const pois = (lam) => { if (lam > 50) return Math.max(0, Math.round(lam + Math.sqrt(lam) * Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r()))); let k = 0, q = Math.exp(-lam), s = q; const u = r(); while (u > s) { k++; q *= lam / k; s += q; } return k; };
  const I = omoriInt(0, maxDays, P.c, P.p);
  const omoriT = (u) => (Math.abs(P.p - 1) < 1e-6 ? P.c * ((maxDays + P.c) / P.c) ** u - P.c : (P.c ** (1 - P.p) + u * (1 - P.p) * I) ** (1 / (1 - P.p)) - P.c);
  const inBox = (la, lo) => la >= H.BBOX.lat0 && la <= H.BBOX.lat1 && lo >= H.BBOX.lon0 && lo <= H.BBOX.lon1;
  let gen = [];
  for (let i = 0, n = pois(P.nu * T); i < n; i++) {
    const u = r() * tot; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < u) lo = m + 1; else hi = m; }
    const y = Math.floor(lo / grid.nx), x = lo % grid.nx;
    gen.push({ t: r() * T, lat: grid.lat0 + (y + r()) * grid.cell, lon: grid.lon0 + (x + r()) * grid.cell, mag: mag(), bg: true });
  }
  while (gen.length) {
    ev.push(...gen); const next = [];
    for (const e of gen) {
      const k = pois(P.K * Math.exp(P.alpha * (e.mag - mc)) * I), s = Math.max(10, H.ruptureKm(e.mag) / 2);
      for (let j = 0; j < k; j++) {
        const t = e.t + omoriT(r()); if (t >= T) continue;
        const [la, lo] = H.offset(e.lat, e.lon, s * Math.sqrt(-2 * Math.log(r() || 1e-12)), 2 * Math.PI * r());
        if (inBox(la, lo)) next.push({ t, lat: la, lon: lo, mag: mag(), bg: false });
      }
    }
    gen = next;
  }
  ev.sort((a, b2) => a.t - b2.t);
  return ev.map((e, i) => ({ id: 's' + i, t: e.t * H.DAY, lat: e.lat, lon: e.lon, depth: 15, mag: Math.round(e.mag * 10) / 10, bg: e.bg }));
}

// Expected number of direct M >= Mc offspring per M >= Mc event, for GR exponent beta = b ln10,
// with the Omori kernel truncated at `days` (the same truncation as the likelihood).
export function branchingRatio(P, b, days = 3650) {
  const beta = b * Math.LN10;
  if (P.alpha >= beta) return Infinity;
  return (P.K * beta) / (beta - P.alpha) * omoriInt(0, days, P.c, P.p);
}

// Generic Reasenberg-Jones in ETAS notation (rates of M >= Mc aftershocks per day).
export const RJ_AS_ETAS = { K: 10 ** H.RJ_GENERIC.a, alpha: H.RJ_GENERIC.b * Math.LN10, c: H.RJ_GENERIC.c, p: H.RJ_GENERIC.p };

// Clustering parameters (Reasenberg-Jones form) for pricing from a fitted ETAS model:
// productivity scaled by 1 / (1 - n) to include secondary aftershocks.
export function etasToRJ(P, b) {
  const n = branchingRatio(P, b), k = n < 0.95 ? 1 / (1 - n) : 20;
  return { a: Math.log10(P.K * k), b: P.alpha / Math.LN10, c: P.c, p: P.p, n };
}
