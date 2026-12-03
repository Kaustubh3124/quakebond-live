// Stochastic risk analytics: synthetic event sets, book loss distribution,
// basis risk of alternative trigger designs, and live-cat event response.
// Pure functions (no DOM) so they are unit-tested in Node.
import * as H from './hazard.js';

export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
const clamp01 = H.clamp01;

// ---------- stochastic event set ----------
// Grid cells within rmax km of any site, with their annual M >= MC rates.
export function localCells(grid, sites, rmax = 300) {
  const cells = [], cum = []; let total = 0;
  for (let y = 0; y < grid.ny; y++) {
    const lat = grid.lat0 + (y + 0.5) * grid.cell;
    if (!sites.some((s) => Math.abs(s.lat - lat) * 111 <= rmax)) continue;
    for (let x = 0; x < grid.nx; x++) {
      const lon = grid.lon0 + (x + 0.5) * grid.cell;
      if (!sites.some((s) => H.distKm(s.lat, s.lon, lat, lon) <= rmax)) continue;
      const rate = grid.rate[y * grid.nx + x];
      total += rate; cells.push({ lat, lon, rate }); cum.push(total);
    }
  }
  return { cells, cum, total };
}
// Synthetic catalogue: `years` of M >= MC events sampled from the smoothed grid.
export function stochasticSet(grid, sites, b, years, seed = 1, rmax = 300) {
  const { cells, cum, total } = localCells(grid, sites, rmax), r = rng(seed), beta = b * Math.LN10;
  const n = Math.round(total * years), events = new Array(n);
  for (let i = 0; i < n; i++) {
    const u = r() * total; let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < u) lo = m + 1; else hi = m; }
    const c = cells[lo], lat = c.lat + (r() - 0.5) * grid.cell, lon = c.lon + (r() - 0.5) * grid.cell;
    const mmax = H.mmaxAt(lat, lon), mag = H.MC - Math.log(1 - r() * (1 - Math.exp(-beta * (mmax - H.MC)))) / beta;
    events[i] = { lat, lon, mag, depth: 8 + r() * 25, year: Math.floor(r() * years) };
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

// ---------- basis risk of trigger designs ----------
// Composite vulnerability of a city's building stock: mean damage ratio vs PGA (g).
export const VULN = { median: 0.5, beta: 0.8 };
export const mdr = (pga) => H.Phi(Math.log(pga / VULN.median) / VULN.beta);
// Exposure: city centre plus eight points on a 15 km ring (centre carries 30% of value).
export function exposure(site, ringKm = 15) {
  const pts = [{ lat: site.lat, lon: site.lon, w: 0.3 }];
  for (let k = 0; k < 8; k++) { const [lat, lon] = H.offset(site.lat, site.lon, ringKm, (k * Math.PI) / 4); pts.push({ lat, lon, w: 0.7 / 8 }); }
  return pts;
}
export const TRIGGERS = {
  point: { name: 'Point PGA', unit: 'g', note: 'Modelled PGA at the city centre' },
  station: { name: 'Station network', unit: 'g', note: 'Mean recorded PGA at four strong-motion stations in the city' },
  box: { name: 'Cat-in-a-box', unit: 'M', note: 'Magnitude of any quake inside the box radius' },
};
const levelAt = (vals, rate, years) => { const s = Float64Array.from(vals).sort().reverse(); const k = Math.min(s.length - 1, Math.max(0, Math.round(rate * years) - 1)); return s[k]; };

// Trigger indices and simulated "true" loss ratio for each synthetic event near a site.
export function siteEvents(set, site, { boxKm = 100, seed = 11, rmax = 300 } = {}) {
  const r = rng(seed), pts = exposure(site), out = [];
  for (const e of set.events) {
    const d0 = H.distKm(e.lat, e.lon, site.lat, site.lon); if (d0 > rmax) continue;
    const point = Math.exp(H.lnPGA(e.mag, H.hypo(d0, e.depth)));
    // Shaking at each exposure point shares the event term; stations sit at points 0, 2, 4, 6.
    const eta = 0.35 * gauss(r); let station = 0, loss = 0;
    pts.forEach((p, j) => {
      const mu = H.lnPGA(e.mag, H.hypo(H.distKm(e.lat, e.lon, p.lat, p.lon), e.depth));
      const sa = Math.exp(mu + eta + 0.55 * gauss(r));
      loss += p.w * mdr(sa); if (j % 2 === 0 && j <= 6) station += sa / 4;
    });
    out.push({ e, point, station, box: d0 <= boxKm ? e.mag : 0, loss });
  }
  return out;
}

// Compare trigger designs against the loss layer they are meant to hedge.
export function basisStudy(evs, years, pa, pe) {
  const ra = -Math.log(1 - pa), re = -Math.log(1 - pe);
  const La = Math.max(1e-6, levelAt(evs.map((v) => v.loss), ra, years)), Le = Math.max(La * 1.5, levelAt(evs.map((v) => v.loss), re, years));
  const fl = evs.map((v) => clamp01((v.loss - La) / (Le - La)));
  const res = {};
  for (const key of Object.keys(TRIGGERS)) {
    const idx = evs.map((v) => v[key]);
    let A = levelAt(idx, ra, years), E = levelAt(idx, re, years);
    if (key === 'box') { A = Math.max(A, 5.5); if (E <= A + 0.2) E = A + 0.5; } else { A = Math.max(A, 0.02); if (E <= A * 1.2) E = A * 2; }
    let el = 0, years1 = new Set(), sxy = 0, sxx = 0, syy = 0, sx = 0, sy = 0, n = 0, miss = 0, fals = 0, sse = 0, ssl = 0; const pts = [];
    idx.forEach((x, i) => {
      const f = clamp01((x - A) / (E - A)), l = fl[i];
      el += f / years; if (f > 0) years1.add(evs[i].e.year);
      if (l > 0 && f === 0) miss++; if (f > 0 && l === 0) fals++;
      sse += (l - f) ** 2; ssl += l * l;
      if (f > 0 || l > 0) { n++; sx += f; sy += l; sxx += f * f; syy += l * l; sxy += f * l; if (pts.length < 700) pts.push([l, f]); }
    });
    const cov = sxy / n - (sx / n) * (sy / n), vx = sxx / n - (sx / n) ** 2, vy = syy / n - (sy / n) ** 2;
    res[key] = { A, E, el, pfl: years1.size / years, corr: n && vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : 0, miss: miss / years, fals: fals / years, he: ssl > 0 ? 1 - sse / ssl : 0, pts };
  }
  const lossEL = fl.reduce((a, v) => a + v, 0) / years;
  return { La, Le, lossEL, events: evs.length, res };
}

// ---------- live-cat event response ----------
// Uncertainty in the final index from magnitude and location revisions after an event.
export function eventResponse(ev, site, A, E, { n = 3000, sM = 0.2, sKm = 10, seed = 5 } = {}) {
  const r = rng(seed), xs = [], fs = [];
  for (let i = 0; i < n; i++) {
    const M = ev.mag + sM * gauss(r), [la, lo] = H.offset(ev.lat, ev.lon, Math.abs(sKm * gauss(r)), 2 * Math.PI * r());
    const x = Math.exp(H.lnPGA(M, H.hypo(H.distKm(la, lo, site.lat, site.lon), Math.max(ev.depth || 10, 5))));
    xs.push(x); fs.push(clamp01((x - A) / (E - A)));
  }
  xs.sort((a, b) => a - b);
  return { pAny: fs.filter((f) => f > 0).length / n, ef: fs.reduce((a, f) => a + f, 0) / n, pFull: fs.filter((f) => f >= 1).length / n, p5: xs[Math.floor(n * 0.05)], p50: xs[Math.floor(n * 0.5)], p95: xs[Math.floor(n * 0.95)] };
}
