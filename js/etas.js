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

const DAYS = H.DAY;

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

// Unconstrained parameterisation: [ln nu, ln K, alpha, ln c, ln(p - 1)].
export const toP = (z) => ({ nu: Math.exp(z[0]), K: Math.exp(z[1]), alpha: z[2], c: Math.exp(z[3]), p: 1 + Math.exp(z[4]) });

// Fit ETAS on events [0, iTrain) over [0, T]. fixed: optionally hold K, alpha, c, p (fit nu only).
export function fit(D, iTrain, T, fixed = null) {
  if (fixed) {
    const r = nelderMead((z) => -logLik(D, { ...fixed, nu: Math.exp(z[0]) }, 0, iTrain, 0, T).ll, [Math.log((0.5 * iTrain) / T)], { step: 0.3 });
    const P = { ...fixed, nu: Math.exp(r.x[0]) };
    return { P, ll: -r.f };
  }
  const z0 = [Math.log((0.6 * iTrain) / T), Math.log(0.02), 1.5, Math.log(0.05), Math.log(0.1)];
  let best = nelderMead((z) => -logLik(D, toP(z), 0, iTrain, 0, T).ll, z0);
  best = nelderMead((z) => -logLik(D, toP(z), 0, iTrain, 0, T).ll, best.x, { step: 0.2 }); // restart
  return { P: toP(best.x), ll: -best.f };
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
