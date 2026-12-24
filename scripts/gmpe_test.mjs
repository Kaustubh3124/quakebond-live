// Which published ground-motion model fits earthquakes recorded and felt in India and its neighbours?
// Two bodies of evidence:
//   data/strong_motion.json  instrumental PGA from USGS ShakeMap station lists (scripts/fetch_strong_motion.mjs)
//   data/macroseismic.json   felt intensities from the same source
// Dozens of published models are compared (scripts/gmpe_candidates.py evaluates them with the OpenQuake engine).
// Residual = ln(recorded) - ln(predicted), so a negative mean says the model predicts too much shaking.
// Output: data/gmpe_test.json. Run: node scripts/gmpe_test.mjs
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import { readJson, writeJson, mean, rnd, groupBy, clusterMean, lme, quant } from './lib.mjs';
import { rng } from '../js/risk.js';

// The model sets of js/hazard.js, applied to each record according to where the earthquake happened.
export const MODELS = {
  india: { name: 'Sharma et al. 2009, applied for reverse faulting', short: 'Sharma 2009' },
  indiaMech: { name: 'Sharma et al. 2009 with its faulting-type term', short: 'Sharma 2009, faulting type' },
  generic: { name: 'Generic placeholder used in version 0 of this project', short: 'Generic' },
  alt: { name: 'Second set: Boore et al. 2014 (China/Turkey), BC Hydro (deep), Somerville et al. 2009 (peninsula)', short: 'Second set' },
  tested: { name: 'Best-tested set: Abrahamson et al. 2014, Parker et al. 2022 (deep), Atkinson & Adams 2013 (peninsula)', short: 'Best-tested set' },
  crust: { name: 'Abrahamson et al. 2014 wherever the earthquake was', short: 'Abrahamson 2014 everywhere' },
};
const KEYS = Object.keys(MODELS), SETKEYS = KEYS.slice(0, 5);
// Depth to the top of the rupture: 45 degree dip, vertical for strike-slip; as in scripts/gmpe_candidates.py.
const topOf = (M, z, mech) => (mech === 'ss' ? Math.max(0, z - 0.5 * 10 ** (-1.01 + 0.32 * M)) : H.topOfRupture(M, z));
// Predictions on rock for one record, from the distances ShakeMap gives (finite rupture where it has one).
function predict(r) {
  r.region = H.tectonicRegion(r.lat, r.lon); r.setting = H.settingOf(r.lat, r.lon, r.depth); r.mech = G.mechOf(r.rake);
  const deep = r.setting === 'slab', stable = r.setting === 'stable', dS = deep ? r.rrup : r.rjb, ri = stable ? G.peninsula(r.mag, r.rrup, r.region) : null;
  const crust = G.askRock(r.mag, r.rrup, topOf(r.mag, r.depth, r.mech), { mech: r.mech });
  r.p = {
    india: ri ?? G.sharma(r.mag, dS), indiaMech: ri ?? G.sharma(r.mag, dS, r.mech), generic: H.lnPGA(r.mag, r.rhypo),
    alt: stable ? G.somerville(r.mag, r.rjb) : deep ? G.slab(r.mag, r.rhypo, r.depth) : G.bssaRock(r.mag, r.rjb, { mech: r.mech }),
    tested: stable ? G.atkinsonAdams(r.mag, r.repi) : deep ? G.parkerSlab(r.mag, r.rrup, r.depth) : crust, crust,
  };
  const ask = G.askSigma(r.mag).sigma;
  r.sig = {
    india: stable ? G.peninsulaSigma(r.region) : G.SHARMA09.sigma * Math.LN10, generic: H.GMPE.sigma, crust: ask,
    alt: stable ? G.somervilleSigma() : deep ? G.SLAB_SIGMA.sigma : G.bssaSigma(r.mag, r.rjb).sigma, tested: stable ? G.atkinsonAdamsSigma() : deep ? G.parkerSigma(r.rrup).sigma : ask,
  };
  r.sig.indiaMech = r.sig.india;
  r.amp = G.bssaSite(r.vs30 || 760, Math.exp(r.p.tested));
  return r;
}

// ---------- instruments ----------
const SM = readJson('data/strong_motion.json');
const CD = readJson('data/gmpe_candidates.json'), CAND = { crustal: Object.keys(CD.crustal), slab: Object.keys(CD.slab), stable: Object.keys(CD.stable) };
let recs = SM.records.map((r, i) => { const q = predict({ ...SM.events[r.ev], ...r }); q.site = {}; for (const g of ['crustal', 'slab', 'stable']) for (const n of CAND[g]) { q.p[g + n] = CD[g][n].ln[i]; q.site[g + n] = CD[g][n].lnSite?.[i]; q.sig[g + n] = CD[g][n].sigma[i]; } return q; });
// geometric mean of the horizontals; one-component records use max/1.1. Corrected to rock with the BSSA14 site term.
for (const r of recs) { r.obs = Math.log(r.nc >= 2 ? r.gm : r.pga / 1.1); r.rock = r.obs - r.amp; }
const dead = recs.filter((r) => r.rock < Math.min(...KEYS.map((k) => r.p[k])) - Math.log(100));
recs = recs.filter((r) => !dead.includes(r));
// Networks that only save records above a trigger level miss the weak ones, which biases residuals upwards. Keep their
// records only where the expected shaking exceeds the assumed 0.005 g trigger; `unscreened` keeps everything as a check.
const TRIGGERED = new Set(['G', 'PESMOS', 'IITR']), THR = 0.005;
for (const r of recs) r.keep = !TRIGGERED.has(r.sta.split('.')[0]) || r.p.tested + r.amp >= Math.log(THR);
const kept = recs.filter((r) => r.keep), ev = (r) => r.ev, nEv = (rows) => new Set(rows.map(ev)).size;
const stat = (rows, k) => ({ ...clusterMean(rows, ev, (r) => r.rock - r.p[k]), rms: rnd(Math.sqrt(mean(rows.map((r) => (r.rock - r.p[k]) ** 2)))), eventMean: clusterMean(rows, ev, (r) => r.rock - r.p[k], { balanced: true, B: 200 }).mean });
const crust = (r) => r.setting === 'crustal', isSlab = (r) => r.setting === 'slab';
const SETS = {
  range: ['Crustal, M5-7, within 100 km (the published model\'s own range)', (r) => crust(r) && r.mag >= 5 && r.mag <= 7 && r.rjb <= 100],
  near: ['Crustal, any size, within 100 km', (r) => crust(r) && r.rjb <= 100],
  far: ['Crustal, 100-400 km', (r) => crust(r) && r.rjb > 100],
  slab: ['Deeper than 50 km', isSlab],
  stable: ['Peninsula (Bhuj 2001 only)', (r) => r.setting === 'stable'],
};
const sets = {};
for (const [k, [label, f]] of Object.entries(SETS)) {
  const rows = kept.filter(f), all = recs.filter(f);
  sets[k] = { label, n: rows.length, events: nEv(rows), nUnscreened: all.length, models: Object.fromEntries(KEYS.map((m) => [m, { ...stat(rows, m), unscreened: clusterMean(all, ev, (r) => r.rock - r.p[m], { B: 200 }).mean }])) };
}
// robustness of the headline: drop records ShakeMap itself flags, or each event in turn
const inRange = kept.filter(SETS.range[1]), dropOne = (m) => { const d = [...new Set(inRange.map(ev))].map((id) => mean(inRange.filter((r) => r.ev !== id).map((r) => r.rock - r.p[m]))); return [rnd(Math.min(...d)), rnd(Math.max(...d))]; };
const headline = { noFlagged: Object.fromEntries(['india', 'tested'].map((m) => [m, rnd(mean(inRange.filter((r) => !r.out).map((r) => r.rock - r.p[m])))])), nNoFlagged: inRange.filter((r) => !r.out).length, dropOne: Object.fromEntries(['india', 'indiaMech', 'alt', 'tested'].map((m) => [m, dropOne(m)])) };
// The records behind that comparison, one per line, so that anybody can repeat it in a spreadsheet. PGA in g.
const g4 = (x) => +Math.exp(x).toPrecision(4), PLAIN = { 'K?ngar': 'Kangar', 'Uttark?shi': 'Uttarkashi', 'Kar?mganj': 'Karimganj', 'P?palkoti': 'Pipalkoti', 'Kod?ri??': 'Kodari', 'Kod\u0101ri\u0307\u0304': 'Kodari' }, name = (e) => Object.entries(PLAIN).reduce((t, [a, b]) => t.replace(a, b), e.place), cell = (v) => (/[",]/.test(v) ? `"${v}"` : v), central = inRange.slice().sort((a, b) => a.time.localeCompare(b.time) || a.rjb - b.rjb);
fs.writeFileSync(new URL('../data/central_records.csv', import.meta.url), ['event,date,place,magnitude,depth_km,faulting,station,rjb_km,rrup_km,vs30,pga_site,pga_rock,sharma2009,sharma2009_faulting,second_set,best_tested',
  ...central.map((r) => [r.ev, r.time, name(r), r.mag, r.depth, r.mech, r.sta, r.rjb, r.rrup, r.vs30, g4(r.obs), g4(r.rock), ...['india', 'indiaMech', 'alt', 'tested'].map((m) => g4(r.p[m]))].map((v) => cell(String(v))).join(','))].join('\n') + '\n');
const centralEvents = [...groupBy(central, ev).values()].map((q) => ({ date: q[0].time, place: name(q[0]), mag: q[0].mag, depth: q[0].depth, mech: q[0].mech, n: q.length, from: Math.min(...q.map((r) => r.rjb)), to: Math.max(...q.map((r) => r.rjb)), ...Object.fromEntries(['india', 'alt', 'tested'].map((m) => [m, rnd(mean(q.map((r) => r.rock - r.p[m])))])) }));
// Earthquakes with one to three records weigh little but lie far from the average: repeat the comparison without them.
{ const many = new Set(Object.entries(Object.groupBy(central, ev)).filter(([, q]) => q.length >= 4).map(([id]) => id)), rows = central.filter((r) => many.has(r.ev)); headline.wellRecorded = { n: rows.length, events: many.size, ...Object.fromEntries(['india', 'indiaMech', 'alt', 'tested'].map((m) => [m, clusterMean(rows, ev, (r) => r.rock - r.p[m])])) }; const size = (f) => { const q = central.filter(f); return { n: q.length, events: nEv(q), from: Math.min(...q.map((r) => r.mag)), to: Math.max(...q.map((r) => r.mag)), ...Object.fromEntries(['india', 'indiaMech', 'alt', 'tested'].map((m) => [m, clusterMean(q, ev, (r) => r.rock - r.p[m])])) }; };
  headline.bySize = { small: size((r) => r.mag < 5.75), large: size((r) => r.mag >= 5.75) }; // the shaking that triggers bonds comes from the larger ones
  headline.eventsBelow = Object.fromEntries(['india', 'alt', 'tested'].map((m) => [m, centralEvents.filter((e) => e[m] < 0).length])); }
const BINS = { rjb: [[0, 30], [30, 60], [60, 100], [100, 200], [200, 300], [300, 400]], mag: [[4.5, 5.5], [5.5, 6.5], [6.5, 7.5], [7.5, 8.5]], depth: [[0, 12], [12, 25], [25, 36], [36, 50.01]] };
const bins = Object.fromEntries(Object.entries(BINS).map(([v, bs]) => [v, bs.map(([a, b]) => { const x = kept.filter((r) => crust(r) && r[v] >= a && r[v] < b); return { from: a, to: Math.floor(b), n: x.length, events: nEv(x), models: x.length ? Object.fromEntries(['india', 'generic', 'alt', 'tested'].map((m) => [m, clusterMean(x, ev, (r) => r.rock - r.p[m], { B: 500 })])) : null }; })]));
// mixed-effects bias: separates what a whole earthquake does from record-to-record scatter
const bias = (rows, m) => { const f = lme(rows, rows.map((r) => r.rock - r.p[m]), rows.map(() => [1])); return { bias: rnd(f.beta[0]), se: rnd(f.se[0]), tau: rnd(f.tau), phi: rnd(f.phi), sigma: rnd(f.sigma), n: f.n, events: f.events }; };
const biases = (rows) => Object.fromEntries(SETKEYS.map((m) => [m, bias(rows, m)]));
const mixed = { crustal: biases(kept.filter(crust)), near: biases(kept.filter(SETS.near[1])), slab: biases(kept.filter(isSlab)) };

// ---------- out-of-sample score, and does a local refit help? ----------
// LLH = average surprise per record in bits (Scherbaum et al. 2009), lower is better. `published` uses each model's own
// sigma. `loeo` predicts every earthquake from a spread (and, for refits, coefficients) learned on the others only.
const reff = (r) => r.rrup, L2 = Math.LN2, nll = (e, s) => (0.5 * Math.log(2 * Math.PI) + Math.log(s) + (e * e) / (2 * s * s)) / L2;
const rockRes = (r, k) => r.rock - r.p[k];
function score(rows, cand, res = rockRes) {
  const out = {}, ids = [...new Set(rows.map(ev))], byEv = ids.map((id) => rows.map((_, i) => i).filter((i) => rows[i].ev === id));
  for (const [name, [k, X]] of Object.entries(cand)) {
    const y = rows.map((r) => res(r, k)), per = [];
    ids.forEach((id, q) => {
      const te = byEv[q], tr = rows.map((_, i) => i).filter((i) => rows[i].ev !== id);
      const m = X ? lme(tr.map((i) => rows[i]), tr.map((i) => y[i]), tr.map((i) => X(rows[i]))) : null, fit = (i) => y[i] - (m ? X(rows[i]).reduce((a, v, j) => a + v * m.beta[j], 0) : 0);
      const s = Math.sqrt(mean(tr.map((i) => fit(i) ** 2)));
      for (const i of te) per.push({ ev: id, i, v: nll(fit(i), s), e: fit(i) });
    });
    const full = X ? lme(rows, y, rows.map(X)) : null;
    out[name] = { model: k, loeo: rnd(mean(per.map((p) => p.v))), perEvent: rnd(mean([...groupBy(per, ev).values()].map((g) => mean(g.map((p) => p.v))))), published: X || !rows[0].sig || res !== rockRes ? null : rnd(mean(rows.map((r) => nll(res(r, k), r.sig[k])))), rms: rnd(Math.sqrt(mean(per.map((p) => p.e ** 2)))), coef: full ? full.beta.map((b, j) => [rnd(b, 4), rnd(full.se[j], 4)]) : null, per };
  }
  return out;
}
const L = kept.filter((r) => r.mag >= 5 && r.rrup <= 300), one = () => [1], LC = L.filter(crust), LS = L.filter(isSlab);
const crustal = score(LC, {
  'Sharma 2009': ['india'], 'Sharma 2009, faulting type': ['indiaMech'], Generic: ['generic'], 'Boore et al. 2014, China/Turkey': ['alt'], 'Abrahamson et al. 2014': ['tested'],
  'Sharma 2009 refitted': ['india', (r) => [1, r.mag - 6, Math.log(Math.max(10, r.rhypo) / 100)]], 'Abrahamson 2014 + offset': ['tested', one], 'Abrahamson 2014 + offset, attenuation': ['tested', (r) => [1, reff(r)]], 'Abrahamson 2014 + offset, magnitude, attenuation': ['tested', (r) => [1, r.mag - 6, reff(r)]],
});
const slab = score(LS, { 'Sharma 2009': ['india'], Generic: ['generic'], 'BC Hydro 2016': ['alt'], 'Parker et al. 2022': ['tested'], 'Parker 2022 + offset': ['tested', one] });
// paired difference in LLH against a reference, resampling earthquakes
const versus = (S, ref) => Object.fromEntries(Object.entries(S).filter(([n]) => n !== ref).map(([n, s]) => { const by = new Map(S[ref].per.map((p) => [p.i, p.v])); return [n, clusterMean(s.per.map((p) => ({ ev: p.ev, d: p.v - by.get(p.i) })), ev, (p) => p.d)]; }));
const llh = { crustal: { n: LC.length, events: nEv(LC), scores: crustal, minusTested: versus(crustal, 'Abrahamson et al. 2014') }, slab: { n: LS.length, events: nEv(LS), scores: slab, minusTested: versus(slab, 'Parker et al. 2022') } };

// ---------- felt intensity ----------
const MS = readJson('data/macroseismic.json'), FD = readJson('data/gmpe_candidates_felt.json'), felt = MS.records.map((r) => predict({ ...MS.events[r.ev], ...r }));
for (const g of ['crustal', 'slab', 'stable']) FD[g].index.forEach((i, j) => { for (const n of CAND[g]) felt[i].p[g + n] = FD[g].ln[n][j]; });
const obs = felt.filter((r) => r.mag >= 5), IK = KEYS;
const mmiRes = (r, k) => r.mmi - G.pgaToMmi(r.p[k] + r.amp);
const ISETS = {
  range: ['Crustal, M5-7, within 100 km', (r) => crust(r) && r.mag <= 7 && r.rjb <= 100], assigned: ['  expert-assigned values only', (r) => crust(r) && r.mag <= 7 && r.rjb <= 100 && r.kind === 'assigned'],
  online: ['  online reports only (3 or more responses)', (r) => crust(r) && r.mag <= 7 && r.rjb <= 100 && r.kind === 'dyfi' && r.n >= 3], large: ['Crustal, M>7, within 100 km', (r) => crust(r) && r.mag > 7 && r.rjb <= 100],
  farI: ['Crustal, 100-400 km', (r) => crust(r) && r.rjb > 100], slabI: ['Deeper than 50 km', isSlab], stableI: ['Peninsula, within 100 km', (r) => r.setting === 'stable' && r.rjb <= 100], stableFar: ['Peninsula, beyond 100 km', (r) => r.setting === 'stable' && r.rjb > 100],
};
const intensity = Object.fromEntries(Object.entries(ISETS).map(([k, [label, f]]) => { const x = obs.filter(f); return [k, { label, n: x.length, events: nEv(x), models: Object.fromEntries(IK.map((m) => [m, { ...clusterMean(x, ev, (r) => mmiRes(r, m), { balanced: true, B: 1000 }), adjusted: clusterMean(x, ev, (r) => r.mmi - G.pgaToMmi(r.p[m] + r.amp, r.mag, r.rrup), { balanced: true, B: 50 }).mean }])) }]; }));

// ---------- published models: the ranking and how far to trust it ----------
// loeo: held-out score on the instruments (M >= 5, within 300 km); perEvent: the same with every earthquake counting once;
// range: only M5-7 within 100 km; ownSoil: each model with its own soil term; felt: held-out score and bias on intensities.
const field = (group, rows, near, feltRows, ref) => {
  const C = Object.fromEntries(CAND[group].map((n) => [n, [group + n]])), S = score(rows, C), d = versus(S, ref), N = score(near, C), W = score(rows, C, (r, k) => r.obs - r.site[k]), F = score(feltRows, C, mmiRes), dF = versus(F, ref);
  const list = CAND[group].map((n) => ({ name: n, loeo: S[n].loeo, published: S[n].published, minusTested: d[n] || null, perEvent: S[n].perEvent, range: N[n].loeo, ownSoil: W[n].loeo, near: clusterMean(near, ev, (r) => r.rock - r.p[group + n]), all: clusterMean(rows, ev, (r) => r.rock - r.p[group + n]), felt: { score: F[n].loeo, perEvent: F[n].perEvent, minusTested: dF[n] || null, bias: clusterMean(feltRows, ev, (r) => mmiRes(r, group + n), { balanced: true, B: 500 }) } })).sort((a, b) => a.loeo - b.loeo);
  // Is the winner just lucky? Pick the best model on all other earthquakes, score it on the one left out, repeat.
  const ids = [...new Set(rows.map(ev))], picked = {}, nested = [];
  for (const id of ids) {
    const tr = rows.filter((r) => r.ev !== id), te = rows.filter((r) => r.ev === id); let best = null;
    for (const n of CAND[group]) { const s = Math.sqrt(mean(tr.map((r) => rockRes(r, group + n) ** 2))); if (!best || s < best.s) best = { n, s }; } // with one spread per model, the smallest spread is the best score
    picked[best.n] = (picked[best.n] || 0) + 1; for (const r of te) nested.push(nll(rockRes(r, group + best.n), best.s));
  }
  // ... and how often does each model come first when the earthquakes are resampled?
  const byEv = [...groupBy(rows, ev).values()], r0 = rng(9), first = {};
  for (let b = 0; b < 2000; b++) { const pick = byEv.map(() => byEv[Math.floor(r0() * byEv.length)]); let best = null; for (const n of CAND[group]) { let s = 0; for (const g of pick) for (const r of g) s += rockRes(r, group + n) ** 2; if (!best || s < best.s) best = { n, s }; } first[best.n] = (first[best.n] || 0) + 1 / 2000; }
  return { n: rows.length, events: ids.length, nRange: near.length, eventsRange: nEv(near), nFelt: feltRows.length, eventsFelt: nEv(feltRows), ref, list, nested: { score: rnd(mean(nested)), picked }, first: Object.fromEntries(Object.entries(first).map(([k, v]) => [k, rnd(v, 3)])) };
};
const candidates = {
  source: CD.source,
  crustal: field('crustal', LC, inRange, obs.filter(ISETS.range[1]), 'Abrahamson et al. 2014'),
  slab: field('slab', LS, LS.filter((r) => r.rrup <= 200), obs.filter((r) => isSlab(r) && r.rrup <= 300), 'Parker et al. 2020'),
};
// The peninsula has instruments for one earthquake only (Bhuj 2001), so its models cannot be ranked by held-out
// earthquakes on instruments. Shown instead: the Bhuj residuals, and the held-out score on felt reports within 100 km.
const penin = (r) => r.setting === 'stable', RI = 'Raghukanth & Iyengar 2007 (peninsular India)', ASK = 'Abrahamson et al. 2014 (active crust)';
const PN = Object.fromEntries([[RI, ['india']], [ASK, ['crust']], ...CAND.stable.map((n) => [n, ['stable' + n]])]), bhuj = kept.filter(penin), feltNear = obs.filter(ISETS.stableI[1]), feltFar = obs.filter(ISETS.stableFar[1]), FP = score(feltNear, PN, mmiRes), dP = versus(FP, RI);
candidates.stable = { n: bhuj.length, nFelt: feltNear.length, eventsFelt: nEv(feltNear), nFar: feltFar.length, list: Object.entries(PN).map(([n, [k]]) => { const e = bhuj.map((r) => rockRes(r, k)); return { name: n, bhuj: rnd(mean(e)), rms: rnd(Math.sqrt(mean(e.map((v) => v * v)))), felt: { score: FP[n].loeo, perEvent: FP[n].perEvent, minusRI: dP[n] || null, bias: clusterMean(feltNear, ev, (r) => mmiRes(r, k), { balanced: true, B: 500 }), far: clusterMean(feltFar, ev, (r) => mmiRes(r, k), { balanced: true, B: 500 }) } }; }).sort((a, b) => a.felt.score - b.felt.score) };
// logic-tree weights of the three crustal alternatives, w ~ 2^-LLH (Scherbaum et al. 2009)
const wk = { india: 'Sharma 2009', alt: 'Boore et al. 2014, China/Turkey', tested: 'Abrahamson et al. 2014' }, wr = Object.fromEntries(Object.entries(wk).map(([k, n]) => [k, 2 ** -crustal[n].loeo])), ws = Object.values(wr).reduce((a, b) => a + b, 0);
const weights = Object.fromEntries(Object.entries(wr).map(([k, v]) => [k, rnd(v / ws, 2)]));
for (const S of [crustal, slab]) for (const s of Object.values(S)) delete s.per;
// does shaking fade faster or slower here than the default model says? Slope per km, with an event bootstrap
const ids = [...new Set(LC.map(ev))], r0 = rng(3), bs = [], byId = groupBy(LC, ev);
for (let b = 0; b < 300; b++) { const rows = ids.flatMap((_, j) => byId.get(ids[Math.floor(r0() * ids.length)]).map((r) => ({ ...r, ev: j }))); bs.push(lme(rows, rows.map((r) => r.rock - r.p.tested), rows.map((r) => [1, reff(r)])).beta[1]); }
const attenuation = { model: 'Abrahamson et al. 2014', value: crustal['Abrahamson 2014 + offset, attenuation'].coef[1][0], lo: rnd(quant(bs, 0.025), 4), hi: rnd(quant(bs, 0.975), 4) };

// points for the figures
const points = kept.filter((r) => crust(r) || isSlab(r)).map((r) => ({ s: r.setting[0], d: isSlab(r) ? rnd(r.rhypo, 0) : rnd(Math.max(r.rjb, 1), 0), m: r.mag, i: rnd(r.rock - r.p.india, 2), t: rnd(r.rock - r.p.tested, 2) }));
// earthquakes for the map: latitude, longitude, magnitude, instrumental records, felt reports
const seen = new Map(), note = (id, e, k) => { const q = seen.get(id) || [rnd(e.lat, 2), rnd(e.lon, 2), e.mag, 0, 0]; q[k]++; seen.set(id, q); };
for (const r of kept) note(r.ev, SM.events[r.ev], 3); for (const r of obs) note(r.ev, MS.events[r.ev], 4);
const years = Object.values(SM.events).map((e) => new Date(e.time).getUTCFullYear());
const out = {
  about: 'Residuals are ln(recorded PGA on rock) minus ln(predicted); negative = the model predicts too much shaking. Intervals resample whole earthquakes.',
  data: { records: SM.records.length, events: Object.keys(SM.events).length, dead: dead.map((r) => r.sta), screenedOut: recs.length - kept.length, used: kept.length, usedEvents: nEv(kept), span: [Math.min(...years), Math.max(...years)], intensities: obs.length, intensityEvents: nEv(obs), threshold: THR },
  models: MODELS, sets, headline, centralEvents, bins, mixed, llh, candidates, weights, attenuation, intensity, points, events: [...seen.values()],
};
writeJson('data/gmpe_test.json', out);
const f = (s) => (s ? `${s.mean} [${s.lo}, ${s.hi}]` : 'reference');
console.log(out.data);
for (const [k, s] of Object.entries(sets)) console.log(k.padEnd(7), String(s.n).padStart(3), s.events, KEYS.map((m) => `${m} ${f(s.models[m])}`).join(' | '));
console.log('headline', JSON.stringify(headline)); for (const k in mixed) console.log('mixed', k, JSON.stringify(mixed[k]));
for (const [v, b] of Object.entries(bins)) for (const q of b) if (q.models) console.log(v, q.from, q.to, q.n, q.events, Object.entries(q.models).map(([m, s]) => `${m} ${f(s)}`).join(' | '));
for (const [s, o] of Object.entries(llh)) { console.log(s, o.n, o.events); for (const [n, q] of Object.entries(o.scores)) console.log('  ', n.padEnd(50), 'loeo', q.loeo, 'published', q.published, 'rms', q.rms, o.minusTested[n] ? 'minus tested ' + f(o.minusTested[n]) : '', q.coef ? JSON.stringify(q.coef) : ''); }
console.log('weights', weights, 'attenuation', JSON.stringify(attenuation));
for (const [k, s] of Object.entries(intensity)) console.log(k.padEnd(9), String(s.n).padStart(4), s.events, IK.map((m) => `${m} ${f(s.models[m])} adj ${s.models[m].adjusted}`).join(' | '));
for (const g of ['crustal', 'slab']) {
  const c = candidates[g]; console.log(g, 'candidates', c.n, c.events, 'range', c.nRange, c.eventsRange, 'felt', c.nFelt, c.eventsFelt, 'nested', JSON.stringify(c.nested), 'first', JSON.stringify(c.first));
  for (const q of c.list) console.log('  ', q.name.padEnd(42), 'loeo', q.loeo, f(q.minusTested), '| per event', q.perEvent, '| range', q.range, '| own soil', q.ownSoil, '| near', f(q.near), '| felt', q.felt.score, q.felt.perEvent, f(q.felt.minusTested), 'bias', f(q.felt.bias));
}
{ const c = candidates.stable; console.log('stable candidates: Bhuj', c.n, 'felt', c.nFelt, c.eventsFelt, 'far', c.nFar); for (const q of c.list) console.log('  ', q.name.padEnd(52), 'Bhuj', q.bhuj, 'rms', q.rms, '| felt', q.felt.score, q.felt.perEvent, f(q.felt.minusRI), 'bias', f(q.felt.bias), 'far', f(q.felt.far)); }
