// Which published ground-motion model fits earthquakes recorded and felt in India and its neighbours?
// Two independent bodies of evidence, neither used to build the models:
//   data/strong_motion.json  instrumental PGA from USGS ShakeMap station lists (scripts/fetch_strong_motion.mjs)
//   data/macroseismic.json   felt intensities from the same source
// Residual = ln(recorded) - ln(predicted), so a negative mean says the model predicts too much shaking.
// Output: data/gmpe_test.json. Run: node scripts/gmpe_test.mjs
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import { readJson, writeJson, mean, rnd, groupBy, clusterMean, lme, quant } from './lib.mjs';
import { rng } from '../js/risk.js';

export const MODELS = {
  india: { name: 'Sharma et al. 2009, as commonly applied (reverse faulting)', short: 'Sharma 2009' },
  indiaMech: { name: 'Sharma et al. 2009 with its faulting-type term', short: 'Sharma 2009, faulting type' },
  generic: { name: 'Generic placeholder used in version 0 of this project', short: 'Generic' },
  global: { name: 'Boore et al. 2014, global', short: 'BSSA14 global' },
  tested: { name: 'Boore et al. 2014, China/Turkey attenuation', short: 'BSSA14 China/Turkey' },
  slab: { name: 'BC Hydro in-slab (Abrahamson et al. 2016)', short: 'BC Hydro slab' },
};
const KEYS = Object.keys(MODELS);
// Predictions on rock for one record, from the distances ShakeMap gives (finite rupture where it has one).
function predict(r) {
  r.region = H.tectonicRegion(r.lat, r.lon); r.setting = H.settingOf(r.lat, r.lon, r.depth); r.mech = G.mechOf(r.rake);
  const deep = r.setting === 'slab', dS = deep ? r.rrup : r.rjb, stable = r.setting === 'stable' ? G.peninsula(r.mag, r.rrup, r.region) : null;
  r.p = {
    india: stable ?? G.sharma(r.mag, dS), indiaMech: stable ?? G.sharma(r.mag, dS, r.mech), generic: H.lnPGA(r.mag, r.rhypo),
    global: G.bssaRock(r.mag, r.rjb, { mech: r.mech, region: 'global' }), tested: G.bssaRock(r.mag, r.rjb, { mech: r.mech }), slab: G.slab(r.mag, r.rhypo, r.depth),
  };
  r.sig = { india: r.setting === 'stable' ? G.peninsulaSigma(r.region) : G.SHARMA09.sigma * Math.LN10, generic: H.GMPE.sigma, global: G.bssaSigma(r.mag, r.rjb).sigma, slab: G.SLAB_SIGMA.sigma };
  r.sig.indiaMech = r.sig.india; r.sig.tested = r.sig.global;
  r.best = r.setting === 'slab' ? r.p.slab : r.setting === 'stable' ? r.p.india : r.p.tested;
  r.amp = G.bssaSite(r.vs30 || 760, Math.exp(r.p.tested));
  return r;
}

// ---------- instruments ----------
const SM = readJson('data/strong_motion.json');
let recs = SM.records.map((r) => predict({ ...SM.events[r.ev], ...r }));
// geometric mean of the horizontals; one-component records use max/1.1. Corrected to rock with the BSSA14 site term.
for (const r of recs) r.rock = Math.log(r.nc >= 2 ? r.gm : r.pga / 1.1) - r.amp;
const dead = recs.filter((r) => r.rock < Math.min(...KEYS.map((k) => r.p[k])) - Math.log(100));
recs = recs.filter((r) => !dead.includes(r));
// Networks that only save records above a trigger level miss the weak ones, which biases residuals upwards. Keep their
// records only where the expected shaking exceeds the assumed 0.005 g trigger; `all` keeps everything as a check.
const TRIGGERED = new Set(['G', 'PESMOS', 'IITR']), THR = 0.005;
for (const r of recs) r.keep = !TRIGGERED.has(r.sta.split('.')[0]) || r.best + r.amp >= Math.log(THR);
const kept = recs.filter((r) => r.keep), ev = (r) => r.ev;
const stat = (rows, k) => ({ ...clusterMean(rows, ev, (r) => r.rock - r.p[k]), rms: rnd(Math.sqrt(mean(rows.map((r) => (r.rock - r.p[k]) ** 2)))), eventMean: clusterMean(rows, ev, (r) => r.rock - r.p[k], { balanced: true, B: 200 }).mean });
const crust = (r) => r.setting === 'crustal';
const SETS = {
  range: ['Crustal, M5-7, within 100 km (the published model\'s own range)', (r) => crust(r) && r.mag >= 5 && r.mag <= 7 && r.rjb <= 100],
  near: ['Crustal, any size, within 100 km', (r) => crust(r) && r.rjb <= 100],
  far: ['Crustal, 100-400 km', (r) => crust(r) && r.rjb > 100],
  slab: ['Deeper than 50 km', (r) => r.setting === 'slab'],
  stable: ['Peninsula (Bhuj 2001 only)', (r) => r.setting === 'stable'],
};
const sets = {};
for (const [k, [label, f]] of Object.entries(SETS)) {
  const rows = kept.filter(f), all = recs.filter(f);
  sets[k] = { label, n: rows.length, events: new Set(rows.map(ev)).size, nUnscreened: all.length, models: Object.fromEntries(KEYS.map((m) => [m, { ...stat(rows, m), unscreened: clusterMean(all, ev, (r) => r.rock - r.p[m], { B: 200 }).mean }])) };
}
// robustness of the headline: drop records ShakeMap itself flags, or each event in turn
const inRange = kept.filter(SETS.range[1]), headline = {
  noFlagged: rnd(mean(inRange.filter((r) => !r.out).map((r) => r.rock - r.p.india))), nNoFlagged: inRange.filter((r) => !r.out).length,
  dropOne: Object.fromEntries(['india', 'tested'].map((m) => { const d = [...new Set(inRange.map(ev))].map((id) => mean(inRange.filter((r) => r.ev !== id).map((r) => r.rock - r.p[m]))); return [m, [rnd(Math.min(...d)), rnd(Math.max(...d))]]; })),
};
const BINS = { rjb: [[0, 30], [30, 60], [60, 100], [100, 200], [200, 300], [300, 400]], mag: [[4.5, 5.5], [5.5, 6.5], [6.5, 7.5], [7.5, 8.5]] };
const bins = Object.fromEntries(Object.entries(BINS).map(([v, bs]) => [v, bs.map(([a, b]) => { const x = kept.filter((r) => crust(r) && r[v] >= a && r[v] < b); return { from: a, to: b, n: x.length, events: new Set(x.map(ev)).size, models: x.length ? Object.fromEntries(['india', 'generic', 'global', 'tested'].map((m) => [m, clusterMean(x, ev, (r) => r.rock - r.p[m], { B: 500 })])) : null }; })]));
// mixed-effects bias: separates what a whole earthquake does from record-to-record scatter
const bias = (rows, m) => { const f = lme(rows, rows.map((r) => r.rock - r.p[m]), rows.map(() => [1])); return { bias: rnd(f.beta[0]), se: rnd(f.se[0]), tau: rnd(f.tau), phi: rnd(f.phi), sigma: rnd(f.sigma), n: f.n, events: f.events }; };
const mixed = { crustal: Object.fromEntries(KEYS.slice(0, 5).map((m) => [m, bias(kept.filter(crust), m)])), near: Object.fromEntries(KEYS.slice(0, 5).map((m) => [m, bias(kept.filter(SETS.near[1]), m)])), slab: Object.fromEntries(['india', 'generic', 'tested', 'slab'].map((m) => [m, bias(kept.filter(SETS.slab[1]), m)])) };

// ---------- out-of-sample score, and does a local refit help? ----------
// LLH = average surprise per record in bits (Scherbaum et al. 2009), lower is better. `published` uses each model's own
// sigma. `loeo` predicts every earthquake from a spread (and, for refits, coefficients) learned on the others only.
const reff = (r) => Math.hypot(r.rjb, 4.5) - 1, L2 = Math.LN2, nll = (e, s) => (0.5 * Math.log(2 * Math.PI) + Math.log(s) + (e * e) / (2 * s * s)) / L2;
function score(rows, cand) {
  const out = {}, ids = [...new Set(rows.map(ev))];
  for (const [name, [k, X]] of Object.entries(cand)) {
    const y = rows.map((r) => r.rock - r.p[k]), per = [];
    for (const id of ids) {
      const tr = rows.map((_, i) => i).filter((i) => rows[i].ev !== id), te = rows.map((_, i) => i).filter((i) => rows[i].ev === id);
      const m = X ? lme(tr.map((i) => rows[i]), tr.map((i) => y[i]), tr.map((i) => X(rows[i]))) : null, fit = (i) => y[i] - (m ? X(rows[i]).reduce((a, v, j) => a + v * m.beta[j], 0) : 0);
      const s = Math.sqrt(mean(tr.map((i) => fit(i) ** 2)));
      for (const i of te) per.push({ ev: id, i, v: nll(fit(i), s), e: fit(i) });
    }
    const full = X ? lme(rows, y, rows.map(X)) : null;
    out[name] = { model: k, loeo: rnd(mean(per.map((p) => p.v))), published: X ? null : rnd(mean(rows.map((r) => nll(r.rock - r.p[k], r.sig[k])))), rms: rnd(Math.sqrt(mean(per.map((p) => p.e ** 2)))), coef: full ? full.beta.map((b, j) => [rnd(b, 4), rnd(full.se[j], 4)]) : null, per };
  }
  return out;
}
const L = kept.filter((r) => r.mag >= 5 && r.rrup <= 300), one = () => [1];
const crustal = score(L.filter(crust), {
  'Sharma 2009': ['india'], 'Sharma 2009, faulting type': ['indiaMech'], Generic: ['generic'], 'BSSA14 global': ['global'], 'BSSA14 China/Turkey': ['tested'],
  'Sharma 2009 refitted': ['india', (r) => [1, r.mag - 6, Math.log(Math.max(10, r.rhypo) / 100)]], 'BSSA14 + offset': ['global', one], 'BSSA14 + offset, attenuation': ['global', (r) => [1, reff(r)]], 'BSSA14 + offset, magnitude, attenuation': ['global', (r) => [1, r.mag - 6, reff(r)]],
});
const slab = score(L.filter((r) => r.setting === 'slab'), { 'Sharma 2009': ['india'], Generic: ['generic'], 'BC Hydro slab': ['slab'], 'BC Hydro slab + offset': ['slab', one] });
// paired difference in LLH against the tested model, resampling earthquakes
const versus = (S, ref) => Object.fromEntries(Object.entries(S).filter(([n]) => n !== ref).map(([n, s]) => { const by = new Map(S[ref].per.map((p) => [p.i, p.v])); return [n, clusterMean(s.per.map((p) => ({ ev: p.ev, d: p.v - by.get(p.i) })), ev, (p) => p.d)]; }));
const llh = { crustal: { n: L.filter(crust).length, events: new Set(L.filter(crust).map(ev)).size, scores: crustal, minusTested: versus(crustal, 'BSSA14 China/Turkey') }, slab: { n: L.filter((r) => r.setting === 'slab').length, events: new Set(L.filter((r) => r.setting === 'slab').map(ev)).size, scores: slab, minusTested: versus(slab, 'BC Hydro slab') } };
// logic-tree weights of the three crustal alternatives, w ~ 2^-LLH (Scherbaum et al. 2009)
const wk = { india: 'Sharma 2009', global: 'BSSA14 global', tested: 'BSSA14 China/Turkey' }, wr = Object.fromEntries(Object.entries(wk).map(([k, n]) => [k, 2 ** -crustal[n].loeo])), ws = Object.values(wr).reduce((a, b) => a + b, 0);
const weights = Object.fromEntries(Object.entries(wr).map(([k, v]) => [k, rnd(v / ws, 2)]));
for (const S of [crustal, slab]) for (const s of Object.values(S)) delete s.per;
// regional attenuation term fitted freely, with an event bootstrap, against the published 0.0029
const C = L.filter(crust), ids = [...new Set(C.map(ev))], r0 = rng(3), bs = [];
for (let b = 0; b < 300; b++) { const rows = []; ids.map(() => ids[Math.floor(r0() * ids.length)]).forEach((id, j) => C.filter((r) => r.ev === id).forEach((r) => rows.push({ ...r, ev: j }))); bs.push(lme(rows, rows.map((r) => r.rock - r.p.global), rows.map((r) => [1, reff(r)])).beta[1]); }
const allC = kept.filter(crust), dcAll = lme(allC, allC.map((r) => r.rock - r.p.global), allC.map((r) => [1, reff(r)]));
const attenuation = { published: 0.0029, fit300km: { value: crustal['BSSA14 + offset, attenuation'].coef[1][0], lo: rnd(quant(bs, 0.025), 4), hi: rnd(quant(bs, 0.975), 4) }, fitAll: { value: rnd(dcAll.beta[1], 4), se: rnd(dcAll.se[1], 4) } };

// ---------- felt intensity ----------
const MS = readJson('data/macroseismic.json'), IK = ['india', 'indiaMech', 'generic', 'global', 'tested', 'slab'];
const obs = MS.records.map((r) => predict({ ...MS.events[r.ev], ...r })).filter((r) => r.mag >= 5);
for (const r of obs) { r.q = {}; r.q2 = {}; for (const k of IK) { r.q[k] = G.pgaToMmi(r.p[k] + r.amp); r.q2[k] = G.pgaToMmi(r.p[k] + r.amp, r.mag, r.rrup); } }
const ISETS = {
  range: ['Crustal, M5-7, within 100 km', (r) => crust(r) && r.mag <= 7 && r.rjb <= 100], assigned: ['  expert-assigned values only', (r) => crust(r) && r.mag <= 7 && r.rjb <= 100 && r.kind === 'assigned'],
  online: ['  online reports only (3 or more responses)', (r) => crust(r) && r.mag <= 7 && r.rjb <= 100 && r.kind === 'dyfi' && r.n >= 3], large: ['Crustal, M>7, within 100 km', (r) => crust(r) && r.mag > 7 && r.rjb <= 100],
  farI: ['Crustal, 100-400 km', (r) => crust(r) && r.rjb > 100], slabI: ['Deeper than 50 km', (r) => r.setting === 'slab'], stableI: ['Peninsula, within 100 km', (r) => r.setting === 'stable' && r.rjb <= 100], stableFar: ['Peninsula, beyond 100 km', (r) => r.setting === 'stable' && r.rjb > 100],
};
const intensity = Object.fromEntries(Object.entries(ISETS).map(([k, [label, f]]) => { const x = obs.filter(f); return [k, { label, n: x.length, events: new Set(x.map(ev)).size, models: Object.fromEntries(IK.map((m) => [m, { ...clusterMean(x, ev, (r) => r.mmi - r.q[m], { balanced: true, B: 1000 }), adjusted: clusterMean(x, ev, (r) => r.mmi - r.q2[m], { balanced: true, B: 50 }).mean }])) }]; }));

// points for the figures
const points = kept.filter((r) => crust(r) || r.setting === 'slab').map((r) => ({ s: r.setting[0], d: r.setting === 'slab' ? rnd(r.rhypo, 0) : rnd(Math.max(r.rjb, 1), 0), m: r.mag, i: rnd(r.rock - r.p.india, 2), t: rnd(r.rock - r.best, 2) }));
const out = {
  about: 'Residuals are ln(recorded PGA on rock) minus ln(predicted); negative = the model predicts too much shaking. Intervals resample whole earthquakes.',
  data: { records: SM.records.length, events: Object.keys(SM.events).length, dead: dead.map((r) => r.sta), screenedOut: recs.length - kept.length, used: kept.length, usedEvents: new Set(kept.map(ev)).size, span: [Math.min(...Object.values(SM.events).map((e) => new Date(e.time).getUTCFullYear())), Math.max(...Object.values(SM.events).map((e) => new Date(e.time).getUTCFullYear()))], intensities: obs.length, intensityEvents: new Set(obs.map(ev)).size, threshold: THR },
  models: MODELS, sets, headline, bins, mixed, llh, weights, attenuation, intensity, points,
};
writeJson('data/gmpe_test.json', out);
const f = (s) => `${s.mean} [${s.lo}, ${s.hi}]`;
console.log(out.data);
for (const [k, s] of Object.entries(sets)) console.log(k.padEnd(7), String(s.n).padStart(3), s.events, KEYS.map((m) => `${m} ${f(s.models[m])}`).join(' | '));
console.log('headline', JSON.stringify(headline)); console.log('mixed near', JSON.stringify(mixed.near)); console.log('mixed all', JSON.stringify(mixed.crustal)); console.log('slab', JSON.stringify(mixed.slab));
for (const [s, o] of Object.entries(llh)) { console.log(s, o.n, o.events); for (const [n, q] of Object.entries(o.scores)) console.log('  ', n.padEnd(42), 'loeo', q.loeo, 'published', q.published, 'rms', q.rms, o.minusTested[n] ? 'minus tested ' + f(o.minusTested[n]) : '', q.coef ? JSON.stringify(q.coef) : ''); }
console.log('weights', weights, 'attenuation', JSON.stringify(attenuation));
for (const [k, s] of Object.entries(intensity)) console.log(k.padEnd(9), String(s.n).padStart(4), s.events, IK.map((m) => `${m} ${f(s.models[m])} adj ${s.models[m].adjusted}`).join(' | '));
