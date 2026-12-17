// Tests the ground-motion models used by the pricer against recorded PGA (data/strong_motion.json).
// - Predictions come from the same gm() the app uses (epicentral distance + depth in; Joyner-Boore
//   approximated inside the India model), so this checks the code path that sets bond prices.
// - The models predict motion on reference rock (Vs30 760 m/s). Records are corrected to rock with the
//   linear PGA site term of Boore et al. (2014): ln F = -0.6 ln(min(Vs30,1500)/760). Vs30 is ShakeMap's
//   topographic-slope proxy, so the site correction is itself uncertain.
// - Residuals are split into between-event (tau) and within-event (phi) parts with the random-effects
//   algorithm of Abrahamson & Youngs (1992).
// - Model ranking uses the log-likelihood score LLH of Scherbaum, Delavaud & Riggelsen (2009);
//   lower is better, and 2^-LLH gives data-driven logic-tree weights.
import { readFileSync, writeFileSync } from 'node:fs';
import { gm, gmSigma, tectonicRegion, sharmaLn, riLn, lnPGA } from '../js/hazard.js';

const data = JSON.parse(readFileSync(new URL('../data/strong_motion.json', import.meta.url)));
const recs = data.records;
// 'epi' = the distance the pricer uses (epicentre + depth, point source).
// 'rup' = the recorded rupture distances ShakeMap computed from its finite-fault model (Rrup, Rjb),
//         i.e. what the index could use if the rupture geometry were known.
const india = (r, dist) => {
  const reg = tectonicRegion(r.lat, r.lon);
  if (dist === 'epi') return gm(r.mag, r.repi, r.depth, r.lat, r.lon, 'india');
  if (reg === 'active') return r.depth > 50 ? sharmaLn(r.mag, r.rrup) : sharmaLn(r.mag, r.rjb);
  return riLn(r.mag, r.rrup, reg);
};
const MODELS = {
  generic: { label: 'Generic placeholder', ln: (r) => gm(r.mag, r.repi, r.depth, r.lat, r.lon, 'generic'), sigma: (r) => gmSigma(r.lat, r.lon, 'generic') },
  india: { label: 'Indian GMPEs', ln: (r) => india(r, 'epi'), sigma: (r) => gmSigma(r.lat, r.lon, 'india') },
  genericRup: { label: 'Generic, rupture distance', ln: (r) => lnPGA(r.mag, r.rrup), sigma: (r) => gmSigma(r.lat, r.lon, 'generic') },
  indiaRup: { label: 'Indian GMPEs, rupture distance', ln: (r) => india(r, 'rup'), sigma: (r) => gmSigma(r.lat, r.lon, 'india') },
};
const SUBSETS = { all: () => true, large: (r) => r.mag >= 6.5 };

// Abrahamson & Youngs (1992) random-effects regression for a constant bias.
export function mixedEffects(res, evIds) {
  const groups = new Map();
  res.forEach((v, i) => { const k = evIds[i]; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
  const N = res.length;
  let c = res.reduce((a, b) => a + b, 0) / N, tau2 = 0.1, phi2 = 0.3, eta = new Map();
  for (let it = 0; it < 500; it++) {
    eta = new Map();
    for (const [k, idx] of groups) { const n = idx.length; eta.set(k, (tau2 * idx.reduce((a, i) => a + res[i] - c, 0)) / (n * tau2 + phi2)); }
    const cN = res.reduce((a, v, i) => a + v - eta.get(evIds[i]), 0) / N;
    // Method-of-moments updates that include the shrinkage variance of each event term.
    let tS = 0, pS = 0;
    for (const [k, idx] of groups) {
      const n = idx.length, e = eta.get(k), v = (tau2 * phi2) / (n * tau2 + phi2);
      tS += e * e + v;
      for (const i of idx) pS += (res[i] - cN - e) ** 2 + v;
    }
    const tN = tS / groups.size, pN = pS / N;
    const done = Math.abs(cN - c) < 1e-8 && Math.abs(tN - tau2) < 1e-8 && Math.abs(pN - phi2) < 1e-8;
    c = cN; tau2 = tN; phi2 = pN;
    if (done) break;
  }
  const within = res.map((v, i) => v - c - eta.get(evIds[i]));
  return { bias: c, tau: Math.sqrt(tau2), phi: Math.sqrt(phi2), sigma: Math.sqrt(tau2 + phi2), eta, within, nEvents: groups.size };
}

// Least-squares slope of y on x.
function slope(x, y) {
  const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
  const b = sxy / sxx, e = y.map((v, i) => v - my - b * (x[i] - mx));
  const se = Math.sqrt(e.reduce((a, v) => a + v * v, 0) / (n - 2) / sxx);
  return { slope: b, se };
}

const LOG2PI = Math.log(2 * Math.PI);
const out = { generated: new Date().toISOString(), nRecords: recs.length, nEvents: data.nEvents, subsets: {}, records: [] };
const site = (vs30) => -0.6 * Math.log(Math.min(vs30 || 760, 1500) / 760);
const resAll = {};
function analyse(rs) {
  const evIds = rs.map((r) => r.ev), res0 = {};
  const models = {};
  for (const [k, m] of Object.entries(MODELS)) {
    const res = rs.map((r) => Math.log(r.pga) - site(r.vs30) - m.ln(r));
    const raw = rs.map((r) => Math.log(r.pga) - m.ln(r));
    const me = mixedEffects(res, evIds);
    // LLH in bits per record, with each model's own published sigma.
    const llh = -rs.reduce((a, r, i) => { const s = m.sigma(r); return a + (-0.5 * LOG2PI - Math.log(s) - (res[i] ** 2) / (2 * s * s)) / Math.LN2; }, 0) / rs.length;
    const within1 = res.filter((v, i) => Math.abs(v) <= m.sigma(rs[i])).length / rs.length;
    const dist = slope(rs.map((r) => Math.log(r.rrup)), me.within);
    const evs = [...me.eta.keys()];
    const mag = evs.length > 3 ? slope(evs.map((k) => rs.find((r) => r.ev === k).mag), [...me.eta.values()]) : null;
    const byRegion = {};
    for (const reg of ['active', 'stable']) {
      const idx = rs.map((r, i) => i).filter((i) => (tectonicRegion(rs[i].lat, rs[i].lon) === 'active') === (reg === 'active'));
      if (idx.length) byRegion[reg] = { n: idx.length, mean: idx.reduce((a, i) => a + res[i], 0) / idx.length };
    }
    models[k] = {
      label: m.label, meanRaw: raw.reduce((a, b) => a + b, 0) / raw.length,
      bias: me.bias, biasSE: Math.sqrt(me.tau ** 2 / me.nEvents + me.phi ** 2 / rs.length), tau: me.tau, phi: me.phi, sigma: me.sigma, modelSigma: rs.reduce((a, r) => a + m.sigma(r), 0) / rs.length,
      llh, within1, distSlope: dist, magSlope: mag, byRegion,
    };
    res0[k] = res;
  }
  const w = ['generic', 'india'].map((k) => 2 ** -models[k].llh);
  // (weights over the two published models the pricer can switch between)
  return { n: rs.length, nEvents: new Set(evIds).size, models, weights: { generic: w[0] / (w[0] + w[1]), india: w[1] / (w[0] + w[1]) }, res: res0 };
}
// ---- data-driven recalibration: delta(M, R) = c0 + c1 (M - 6) + c2 ln(R / 100) ----
// Two-stage fit: c2 from the within-event residuals (distance trend), then c0, c1 by weighted least squares
// of the distance-corrected event means on magnitude, with weights 1 / (tau^2 + phi^2 / n).
// Magnitude is clamped to the data range 5.5-7.8 and distance (hypocentral) to 10-300 km when applied.
const clampM = (m) => Math.min(7.8, Math.max(5.5, m)), clampR = (r) => Math.min(300, Math.max(10, r));
export function calibrate(rs, lnPred) {
  const res = rs.map((r) => Math.log(r.pga) - site(r.vs30) - lnPred(r));
  const me = mixedEffects(res, rs.map((r) => r.ev));
  const lr = rs.map((r) => Math.log(clampR(r.rhypo) / 100));
  const c2 = slope(lr, me.within).slope;
  const ev = new Map();
  rs.forEach((r, i) => { const e = ev.get(r.ev) || { m: clampM(r.mag), s: 0, n: 0 }; e.s += res[i] - c2 * lr[i]; e.n++; ev.set(r.ev, e); });
  let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const e of ev.values()) { const w = 1 / (me.tau ** 2 + me.phi ** 2 / e.n), x = e.m - 6, y = e.s / e.n; sw += w; sx += w * x; sy += w * y; sxx += w * x * x; sxy += w * x * y; }
  const c1 = (sw * sxy - sx * sy) / (sw * sxx - sx * sx), c0 = (sy - c1 * sx) / sw;
  return { c0, c1, c2 };
}
export const applyCal = (c, m, rh) => c.c0 + c.c1 * (clampM(m) - 6) + c.c2 * Math.log(clampR(rh) / 100);
const indiaLn = MODELS.india.ln, genericLn = MODELS.generic.ln;
const CAL = { india: calibrate(recs, indiaLn), generic: calibrate(recs, genericLn) };
// Leave-one-event-out: refit without each event, score that event's records.
function loeo(lnPred, sigmaFn) {
  const ids = [...new Set(recs.map((r) => r.ev))];
  let llh = 0, n = 0; const res = [];
  for (const id of ids) {
    const c = calibrate(recs.filter((r) => r.ev !== id), lnPred);
    for (const r of recs.filter((x) => x.ev === id)) {
      const v = Math.log(r.pga) - site(r.vs30) - lnPred(r) - applyCal(c, r.mag, r.rhypo), s = sigmaFn(r);
      llh -= (-0.5 * LOG2PI - Math.log(s) - (v * v) / (2 * s * s)) / Math.LN2; n++; res.push({ r, v });
    }
  }
  const big = res.filter((x) => x.r.mag >= 6.5);
  return { llh: llh / n, mean: res.reduce((a, x) => a + x.v, 0) / n, meanLarge: big.reduce((a, x) => a + x.v, 0) / big.length, rms: Math.sqrt(res.reduce((a, x) => a + x.v * x.v, 0) / n) };
}
MODELS.indiaCal = { label: 'Indian GMPEs, recalibrated (in-sample)', ln: (r) => indiaLn(r) + applyCal(CAL.india, r.mag, r.rhypo), sigma: MODELS.india.sigma };
MODELS.genericCal = { label: 'Generic, recalibrated (in-sample)', ln: (r) => genericLn(r) + applyCal(CAL.generic, r.mag, r.rhypo), sigma: MODELS.generic.sigma };
out.calibration = { form: 'delta = c0 + c1 (M - 6) + c2 ln(Rhypo / 100); M clamped to 5.5-7.8, R to 10-300 km', coef: CAL,
  loeo: { india: loeo(indiaLn, MODELS.india.sigma), generic: loeo(genericLn, MODELS.generic.sigma) } };
console.log('calibration', JSON.stringify(out.calibration));

for (const [name, f] of Object.entries(SUBSETS)) {
  const a = analyse(recs.filter(f));
  if (name === 'all') Object.assign(resAll, a.res);
  delete a.res; out.subsets[name] = a;
}
const resBy = resAll;
// Scherbaum et al. weights over the two models the app can switch between.
out.records = recs.map((r, i) => ({
  ev: r.ev, mag: r.mag, r: +r.rhypo.toFixed(1), rrup: +r.rrup.toFixed(1), pga: r.pga, vs30: r.vs30,
  reg: tectonicRegion(r.lat, r.lon), res: Object.fromEntries(Object.keys(MODELS).map((k) => [k, +resBy[k][i].toFixed(3)])),
}));
// A few named events for the text.
out.events = [...new Set(recs.map((r) => r.ev))].map((id) => {
  const rs = recs.filter((r) => r.ev === id); const r0 = rs[0];
  return { id, mag: r0.mag, time: r0.time, place: r0.place, n: rs.length, minR: Math.min(...rs.map((r) => r.rhypo)), maxPga: Math.max(...rs.map((r) => r.pga)) };
}).sort((a, b) => b.n - a.n);
writeFileSync(new URL('../data/gmpe_residuals.json', import.meta.url), JSON.stringify(out));
for (const [name, sub] of Object.entries(out.subsets)) {
  console.log(`== ${name}: ${sub.n} records, ${sub.nEvents} events; weights`, sub.weights);
  for (const [k, m] of Object.entries(sub.models)) {
    console.log(k.padEnd(11), `bias ${m.bias.toFixed(2)}±${m.biasSE.toFixed(2)} tau ${m.tau.toFixed(2)} phi ${m.phi.toFixed(2)} sigma ${m.sigma.toFixed(2)} (model ${m.modelSigma.toFixed(2)})`,
      `LLH ${m.llh.toFixed(2)} in1σ ${(m.within1 * 100).toFixed(0)}% dslope ${m.distSlope.slope.toFixed(2)}±${m.distSlope.se.toFixed(2)}`,
      m.magSlope ? `mslope ${m.magSlope.slope.toFixed(2)}±${m.magSlope.se.toFixed(2)}` : '', JSON.stringify(Object.fromEntries(Object.entries(m.byRegion).map(([a, b]) => [a, b.n + ':' + b.mean.toFixed(2)]))));
  }
}
