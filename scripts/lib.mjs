// Shared helpers for the study scripts: file access, the engine with fitted ETAS, and small statistics.
import fs from 'node:fs';
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import * as R from '../js/risk.js';
const at = (p) => new URL('../' + p, import.meta.url);
export const readJson = (p) => JSON.parse(fs.readFileSync(at(p)));
export const writeJson = (p, o) => { fs.writeFileSync(at(p), JSON.stringify(o)); console.log('wrote', p); };
export const has = (p) => fs.existsSync(at(p));
// The studies read a frozen copy of the catalogue, so that every run gives the numbers of the paper. The app reads data/catalogue.csv,
// which a weekly job refreshes.
export const catalogue = () => H.parseCatalogue(fs.readFileSync(at('data/catalogue_study.csv'), 'utf8'));
export const loadBuildings = (opts) => R.setBuildings(readJson('data/gem/buildings.json'), opts);
export const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
export const quant = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; };
export const rnd = (v, d = 3) => (v == null || !Number.isFinite(v) ? null : +v.toFixed(d));
export const groupBy = (a, f) => { const m = new Map(); for (const x of a) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
// Mean with a 95% interval from resampling whole groups (earthquakes), which keeps records of one quake together.
// The groups are sorted, so the interval of a group of records does not depend on the order in which they come.
export function clusterMean(rows, key, val, { B = 2000, seed = 1, balanced = false } = {}) {
  const g = [...groupBy(rows, key)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => ({ s: v.reduce((a, r) => a + val(r), 0), n: v.length })), r = R.rng(seed), out = [];
  const stat = (s) => (balanced ? mean(s.map((q) => q.s / q.n)) : s.reduce((a, q) => a + q.s, 0) / s.reduce((a, q) => a + q.n, 0));
  for (let b = 0; b < B; b++) out.push(stat(g.map(() => g[Math.floor(r() * g.length)])));
  return { mean: rnd(stat(g)), lo: rnd(quant(out, 0.025)), hi: rnd(quant(out, 0.975)), n: rows.length, events: g.length };
}
// 97.5% point of Student's t with n degrees of freedom (Cornish-Fisher expansion; error below 0.001 from n = 5 up).
export const student = (n) => { const z = 1.959964, z2 = z * z; return z + (z * (z2 + 1)) / (4 * n) + (z * (5 * z2 ** 2 + 16 * z2 + 3)) / (96 * n ** 2) + (z * (3 * z2 ** 3 + 19 * z2 ** 2 + 17 * z2 - 15)) / (384 * n ** 3) + (z * (79 * z2 ** 4 + 776 * z2 ** 3 + 1482 * z2 ** 2 - 1920 * z2 - 945)) / (92160 * n ** 4); };
// ln of the chance that a standard normal variable exceeds x (Numerical Recipes erfcc; asymptotic series far out)
export const lnTail = (x) => { if (x > 6) return -x * x / 2 - Math.log(x * Math.sqrt(2 * Math.PI)) + Math.log1p(-1 / x ** 2 + 3 / x ** 4 - 15 / x ** 6); const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.5 * z), e = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return Math.log(0.5 * (x >= 0 ? e : 2 - e)); };
// Instruments with a trigger only save shaking above a threshold. ln density of a residual e, given that it lies above `cut` (the
// residual that a record at the threshold would have; -Infinity without a trigger), for a model with bias b and scatter s.
export const lnCut = (e, cut, b, s) => -((e - b) ** 2) / (2 * s * s) - Math.log(s) - 0.5 * Math.log(2 * Math.PI) - (cut === -Infinity ? 0 : lnTail((cut - b) / s));
// Maximum likelihood of b and s (b = 0 if `bias` is false), by a search that halves its steps
export function fitCut(e, cut, { bias = true } = {}) {
  const f = (b, ls) => { const s = Math.exp(ls); let v = 0; for (let i = 0; i < e.length; i++) v -= lnCut(e[i], cut[i], b, s); return v; };
  let b = bias ? mean(e) : 0, ls = Math.log(Math.sqrt(mean(e.map((v) => (v - b) ** 2))) || 1), v = f(b, ls);
  for (let h = 0.4; h > 5e-4; h /= 2) for (let moved = true; moved;) { moved = false; for (const [db, dl] of bias ? [[h, 0], [-h, 0], [0, h], [0, -h], [h, h], [-h, -h], [h, -h], [-h, h]] : [[0, h], [0, -h]]) { const w = f(b + db, ls + dl); if (w < v - 1e-9) { v = w; b += db; ls += dl; moved = true; break; } } }
  return [b, Math.exp(ls)];
}
// Linear mixed-effects model y = X beta + event term (tau) + record term (phi), fitted by maximum likelihood.
export function lme(rows, y, X, key = (r) => r.ev) {
  const ev = [...groupBy(rows.map((r, i) => [key(r), i]), (q) => q[0]).values()].map((v) => v.map((q) => q[1])), p = X[0].length;
  const solve = (t2, f2) => {
    const A = Array.from({ length: p }, () => new Float64Array(p + 1)); let ld = 0;
    for (const ix of ev) {
      const n = ix.length, k = t2 / (f2 + n * t2), sx = new Float64Array(p); let sy = 0;
      for (const i of ix) { for (let a = 0; a < p; a++) sx[a] += X[i][a]; sy += y[i]; }
      for (let a = 0; a < p; a++) {
        for (let b = 0; b < p; b++) { let s = 0; for (const i of ix) s += X[i][a] * X[i][b]; A[a][b] += (s - k * sx[a] * sx[b]) / f2; }
        let s = 0; for (const i of ix) s += X[i][a] * y[i]; A[a][p] += (s - k * sx[a] * sy) / f2;
      }
      ld += (n - 1) * Math.log(f2) + Math.log(f2 + n * t2);
    }
    const M = A.map((r, i) => [...r, ...Array.from({ length: p }, (_, j) => +(i === j))]);
    for (let c = 0; c < p; c++) {
      let pv = c; for (let r = c + 1; r < p; r++) if (Math.abs(M[r][c]) > Math.abs(M[pv][c])) pv = r;
      [M[c], M[pv]] = [M[pv], M[c]]; const d = M[c][c]; for (let j = 0; j < M[c].length; j++) M[c][j] /= d;
      for (let r = 0; r < p; r++) if (r !== c) { const f = M[r][c]; for (let j = 0; j < M[r].length; j++) M[r][j] -= f * M[c][j]; }
    }
    const beta = M.map((r) => r[p]), cov = M.map((r) => r.slice(p + 1)); let ss = 0;
    for (const ix of ev) { const n = ix.length, k = t2 / (f2 + n * t2); let e2 = 0, e1 = 0; for (const i of ix) { const e = y[i] - X[i].reduce((a, v, j) => a + v * beta[j], 0); e2 += e * e; e1 += e; } ss += (e2 - k * e1 * e1) / f2; }
    return { beta, cov, ll: -0.5 * (rows.length * Math.log(2 * Math.PI) + ld + ss) };
  };
  let lt = Math.log(0.4), lf = Math.log(0.6), st = 0.5; const f = (a, b) => solve(Math.exp(2 * a), Math.exp(2 * b)); let best = f(lt, lf);
  for (let it = 0; it < 200 && st > 1e-4; it++) {
    let imp = false;
    for (const [da, db] of [[st, 0], [-st, 0], [0, st], [0, -st]]) { const c = f(Math.max(-6, lt + da), lf + db); if (c.ll > best.ll + 1e-9) { best = c; lt = Math.max(-6, lt + da); lf += db; imp = true; break; } }
    if (!imp) st /= 2;
  }
  return { ...best, tau: Math.exp(lt), phi: Math.exp(lf), sigma: Math.hypot(Math.exp(lt), Math.exp(lf)), se: best.cov.map((r, i) => Math.sqrt(r[i])), n: rows.length, events: ev.length };
}
// A model from data/gmpe_grid.json as a function (m, distance, depth) => [ln median, scatter] for the `swap` of H.siteHistogram:
// linear in depth and in ln(distance + 8 km), at the magnitudes of the hazard sum. `block` is one of the three parts of the file.
export function gridModel({ mags, depths, dist, models }, name) {
  const { ln, sigma } = models[name], nd = dist.length, nz = depths.length, LD = dist.map((d) => Math.log(d + 8)), at = (v, x) => { let i = 0; while (i < v.length - 2 && v[i + 1] <= x) i++; return [i, Math.min(1, Math.max(0, (x - v[i]) / (v[i + 1] - v[i])))]; };
  return (m, d, z) => { const a = Math.round((m - mags[0]) * 10), [j, u] = at(depths, z), [k, w] = at(LD, Math.log(d + 8)), g = (t, q) => { const o = (a * nz + q) * nd + k; return t[o] + (t[o + 1] - t[o]) * w; }; return [ln, sigma].map((t) => g(t, j) * (1 - u) + g(t, j + 1) * u); };
}
// Sharma et al. (2009) for a region with mixed faulting: half of their term for faulting other than reverse, as in gmm.js for
// unknown faulting. A `swap` for shallow earthquakes in active crust; deep ones follow Gupta (2010), which has no such term.
// `set`: 'india', or 'careful', which uses the model only in the range that its data support.
const MIXED = 0.5 * G.SHARMA09.b6 * Math.LN10, inside = (m, d) => m <= H.SHARMA_RANGE.mmax && H.rjbApprox(d, m) <= H.SHARMA_RANGE.rjb;
export const mixedSwap = (set) => (m, d, z) => [H.gm(m, d, z, 30, 80, set) + (set === 'india' || inside(m, d) ? MIXED : 0), H.gmSigma(m, d, z, 30, 80, set).sigma];
// Sources of a site histogram with the shallow earthquakes of active crust moved by a + s (M - 6). The line is held constant
// beyond M6.9, the largest of the records it was fitted to.
export const shifted = (h, b, [a, s]) => Object.entries(h.classes).flatMap(([c, byMag]) => byMag.flatMap((g, q) => (!g ? [] : H.sourcesFrom({ full: h.full, classes: { [c]: byMag.map((v, i) => (i === q ? v : null)) } }, b).map((src) => (c === 'active' ? { ...src, mu: src.mu.map((v) => v + a + s * (Math.min(6.9, H.MMIN + (q + 0.5) * 0.1) - 6)) } : src)))));
// Run jobs on all cores: `file` is a script that answers each message it receives as a worker with one result.
export const pool = (file, jobs, onResult = () => {}) => { const out = new Array(jobs.length); let given = 0, back = 0; return Promise.all(Array.from({ length: Math.min(os.cpus().length, 8, jobs.length) }, () => new Promise((done, fail) => {
  const w = new Worker(new URL(file)); let i; const next = () => { i = given++; if (i < jobs.length) w.postMessage(jobs[i]); else { w.terminate(); done(); } };
  w.on('message', (m) => { out[i] = m; onResult(m, ++back); next(); }); // results keep the order of the jobs, so a rerun writes identical files
  w.on('error', fail); next();
}))).then(() => out); };
// The five cities where such a bond makes sense: their insured layer (the 1-in-50 to the 1-in-200-year loss) lies in the range of
// the damage curves. In Delhi, Patna, Ahmedabad and Mumbai a chance of 2% a year means shaking of about 1% of g or less, which does
// no damage. scripts/basis_study.mjs stops with an error if this list does not fit its simulated losses.
export const CORE = ['GAU', 'IMF', 'GTK', 'DDN', 'SXR'];
