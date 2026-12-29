// Which published ground-motion model fits earthquakes recorded and felt in India and its neighbours?
// Three bodies of evidence:
//   data/strong_motion.json   first set: instrumental PGA from USGS ShakeMap station lists (scripts/fetch_strong_motion.mjs)
//   data/indian_records.json  new set: PGA from Indian networks, published in 2025 (scripts/indian_records.py). The rules for
//                             using it were written before any comparison: docs/protocol-indian-records.md
//   data/macroseismic.json    felt intensities from ShakeMap
// Dozens of published models are compared (scripts/gmpe_candidates.py evaluates them with the OpenQuake engine).
// Residual = ln(recorded) - ln(predicted), so a negative mean says the model predicts too much shaking.
// Output: data/gmpe_test.json. Run: node scripts/gmpe_test.mjs
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import { INDIAN, lnMean } from '../js/indian.js';
import { readJson, writeJson, mean, rnd, groupBy, clusterMean, lme, quant, student, lnCut, lnTail, fitCut } from './lib.mjs';
import { rng } from '../js/risk.js';

// The model sets of js/hazard.js, applied to each record according to where the earthquake happened.
export const MODELS = {
  india: { name: 'Published Indian set: Sharma et al. 2009 for reverse faulting, Gupta 2010 (deep), Raghukanth & Iyengar 2007 (peninsula)', short: 'Sharma 2009' },
  indiaMech: { name: 'The same with the faulting-type term of Sharma et al. 2009', short: 'Sharma 2009, faulting type' },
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
  const deep = r.setting === 'slab', stable = r.setting === 'stable', other = stable ? G.peninsula(r.mag, r.rrup, r.region) : deep ? G.gupta(r.mag, r.rrup, r.depth) : null;
  const crust = G.askRock(r.mag, r.rrup, topOf(r.mag, r.depth, r.mech), { mech: r.mech });
  r.p = {
    india: other ?? G.sharma(r.mag, r.rjb), indiaMech: other ?? G.sharma(r.mag, r.rjb, r.mech), generic: H.lnPGA(r.mag, r.rhypo),
    alt: stable ? G.somerville(r.mag, r.rjb) : deep ? G.slab(r.mag, r.rhypo, r.depth) : G.bssaRock(r.mag, r.rjb, { mech: r.mech }),
    tested: stable ? G.atkinsonAdams(r.mag, r.repi) : deep ? G.parkerSlab(r.mag, r.rrup, r.depth) : crust, crust,
  };
  const ask = G.askSigma(r.mag).sigma;
  r.sig = {
    india: stable ? G.peninsulaSigma(r.region) : (deep ? G.GUPTA10 : G.SHARMA09).sigma * Math.LN10, generic: H.GMPE.sigma, crust: ask,
    alt: stable ? G.somervilleSigma() : deep ? G.SLAB_SIGMA.sigma : G.bssaSigma(r.mag, r.rjb).sigma, tested: stable ? G.atkinsonAdamsSigma() : deep ? G.parkerSigma(r.rrup).sigma : ask,
  };
  r.sig.indiaMech = r.sig.india;
  r.amp = G.bssaSite(r.vs30, Math.exp(r.p.tested));
  return r;
}

// ---------- instruments ----------
const FIRST = readJson('data/strong_motion.json'), NEW = readJson('data/indian_records.json'), EV = { ...NEW.events, ...FIRST.events }, GRID = readJson('data/station_vs30.json').vs30, MAGS = readJson('data/magnitudes.json'), MOMENT = MAGS.moment, MEASURED = [MAGS.fits.measured.slope, MAGS.fits.measured.intercept];
// Moment magnitude; Vs30 of the station list, or of the ShakeMap grid where the list has only the default of 760 m/s
const Mw = (e) => rnd(H.toMw(e.mag, e.magType), 2), grid = (r) => GRID[`${r.slat.toFixed(4)},${r.slon.toFixed(4)}`] ?? 760, soil = (r) => (r.vs30 && r.vs30 !== 760 ? r.vs30 : grid(r));
const CD = readJson('data/gmpe_candidates.json'), CAND = { crustal: Object.keys(CD.crustal), slab: Object.keys(CD.slab), stable: Object.keys(CD.stable) };
// Networks that only save records above a trigger level miss the weak ones, which biases residuals upwards. Keep their
// records only where the expected shaking exceeds the assumed 0.005 g trigger; `unscreened` keeps everything as a check.
const TRIGGERED = new Set(['G', 'PESMOS', 'IITR']), THR = 0.005;
// All records with predictions and `rock`, the recorded ln PGA corrected to rock with the BSSA14 site term. Sets: first, new,
// ktm (Kathmandu valley, kept apart). The options are the sensitivity runs of the protocol.
function build({ peak = 'pga', own = false, gridAll = false, old = false, best = false, line = null, noSite = false, soilConstant = false } = {}) {
  // `best`: Mw of another agency instead of a converted one; `line`: another conversion of mb, [slope, intercept]
  const M = (id) => { const e = EV[id], k = H.magKind(e.magType); return best && MOMENT[id] && k !== 'mw' ? MOMENT[id] : line && k === 'mb' ? rnd(line[0] * e.mag + line[1], 2) : Mw(e); };
  const first = FIRST.records.map((r) => ({ ...EV[r.ev], ...r, set: 'first', mag: old ? EV[r.ev].mag : M(r.ev), vs30: old ? r.vs30 || 760 : gridAll ? grid(r) : soil(r), obs: Math.log(r.nc >= 2 ? r.gm : r.pga / 1.1) })); // geometric mean of the horizontals; one-component records use max/1.1
  const fresh = NEW.records.map((r) => {
    const q = { ...EV[r.ev], ...r, set: r.sta.startsWith('KTM.') ? 'ktm' : 'new', mag: M(r.ev), vs30: grid(r), obs: Math.log(r[peak]) }; if ((best || line) && !q.finite) { q.rjb = H.rjbApprox(q.repi, q.mag); q.rrup = Math.hypot(q.rjb, H.topOfRupture(q.mag, q.depth)); } if (!own) return q;
    const { mag, depth, repi } = r.own, rjb = H.rjbApprox(repi, mag); return { ...q, mag, depth, repi, rjb, rhypo: Math.hypot(repi, depth), rrup: Math.hypot(rjb, H.topOfRupture(mag, depth)) };
  });
  const rows = [...first, ...fresh].map((r, i) => { const q = predict(r); if (soilConstant && crust(q)) for (const k of ['india', 'indiaMech']) q.p[k] -= G.SHARMA09.b5 * Math.LN10; q.site = {}; for (const g of ['crustal', 'slab', 'stable']) for (const n of CAND[g]) { q.p[g + n] = CD[g][n].ln[i]; q.site[g + n] = CD[g][n].lnSite?.[i]; q.sig[g + n] = CD[g][n].sigma[i]; } q.rock = noSite ? q.obs : q.obs - q.amp; q.keep = !TRIGGERED.has(q.sta.split('.')[0]) || q.p.tested + q.amp >= Math.log(THR); return q; });
  const dead = rows.filter((r) => r.rock < Math.min(...KEYS.map((k) => r.p[k])) - Math.log(100)); // a hundred times below every model: the instrument failed
  return { dead, rows: rows.filter((r) => !dead.includes(r)) };
}
const crust = (r) => r.setting === 'crustal', isSlab = (r) => r.setting === 'slab';
const base = build(), clean = (r) => !r.doubt, noKtm = (r) => r.set !== 'ktm', { dead } = base, recs = base.rows.filter((r) => clean(r) && noKtm(r));
const kept = recs.filter((r) => r.keep), ev = (r) => r.ev, nEv = (rows) => new Set(rows.map(ev)).size;
const stat = (rows, k) => ({ ...clusterMean(rows, ev, (r) => r.rock - r.p[k]), rms: rnd(Math.sqrt(mean(rows.map((r) => (r.rock - r.p[k]) ** 2)))), eventMean: clusterMean(rows, ev, (r) => r.rock - r.p[k], { balanced: true, B: 200 }).mean });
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
const g4 = (x) => +Math.exp(x).toPrecision(4), PLAIN = { 'K?ngar': 'Kangar', 'Uttark?shi': 'Uttarkashi', 'Kar?mganj': 'Karimganj', 'P?palkoti': 'Pipalkoti', 'Kod?ri??': 'Kodari', 'Kod\u0101ri\u0307\u0304': 'Kodari', 'Dh?rchula': 'Dharchula', 'D?rchul?': 'Darchula', 'Rang?p?ra': 'Rangapara', 'Bhadarw?h': 'Bhadarwah', 'Kishtw?r': 'Kishtwar', 'Num?ligarh': 'Numaligarh', '?mb?sa': 'Ambasa' }, name = (e) => Object.entries(PLAIN).reduce((t, [a, b]) => t.replace(a, b), e.place), cell = (v) => (/[",]/.test(v) ? `"${v}"` : v), central = inRange.slice().sort((a, b) => a.time.localeCompare(b.time) || a.rjb - b.rjb);
fs.writeFileSync(new URL('../data/central_records.csv', import.meta.url), ['event,date,place,magnitude,depth_km,faulting,station,rjb_km,rrup_km,vs30,pga_site,pga_rock,sharma2009,sharma2009_faulting,second_set,best_tested,set',
  ...central.map((r) => [r.ev, r.time, name(r), r.mag, r.depth, r.mech, r.sta, r.rjb, r.rrup, r.vs30, g4(r.obs), g4(r.rock), ...['india', 'indiaMech', 'alt', 'tested'].map((m) => g4(r.p[m])), r.set].map((v) => cell(String(v))).join(','))].join('\n') + '\n');
const centralEvents = [...groupBy(central, ev).values()].map((q) => ({ set: q[0].set, date: q[0].time, place: name(q[0]), mag: q[0].mag, converted: H.magKind(q[0].magType) !== 'mw', depth: q[0].depth, mech: q[0].mech, n: q.length, from: Math.min(...q.map((r) => r.rjb)), to: Math.max(...q.map((r) => r.rjb)), ...Object.fromEntries(['india', 'alt', 'tested'].map((m) => [m, rnd(mean(q.map((r) => r.rock - r.p[m])))])) }));
// Earthquakes with one to three records weigh little but lie far from the average: repeat the comparison without them.
{ const many = new Set(Object.entries(Object.groupBy(central, ev)).filter(([, q]) => q.length >= 4).map(([id]) => id)), rows = central.filter((r) => many.has(r.ev)); headline.wellRecorded = { n: rows.length, events: many.size, ...Object.fromEntries(['india', 'indiaMech', 'alt', 'tested'].map((m) => [m, clusterMean(rows, ev, (r) => r.rock - r.p[m])])) }; const size = (f) => { const q = central.filter(f); return { n: q.length, events: nEv(q), from: Math.min(...q.map((r) => r.mag)), to: Math.max(...q.map((r) => r.mag)), ...Object.fromEntries(['india', 'indiaMech', 'alt', 'tested'].map((m) => [m, clusterMean(q, ev, (r) => r.rock - r.p[m])])) }; };
  headline.bySize = { small: size((r) => r.mag < 5.75), large: size((r) => r.mag >= 5.75) }; // the shaking that triggers bonds comes from the larger ones
  headline.eventsBelow = Object.fromEntries(['india', 'alt', 'tested'].map((m) => [m, centralEvents.filter((e) => e[m] < 0).length])); }
const BINS = { rjb: [[0, 30], [30, 60], [60, 100], [100, 200], [200, 300], [300, 400]], mag: [[4.5, 5.5], [5.5, 6.5], [6.5, 7.5], [7.5, 8.5]], depth: [[0, 12], [12, 25], [25, 36], [36, 50.01]] };
const bins = Object.fromEntries(Object.entries(BINS).map(([v, bs]) => [v, bs.map(([a, b]) => { const x = kept.filter((r) => crust(r) && r[v] >= a && r[v] < b); return { from: a, to: Math.floor(b), n: x.length, events: nEv(x), models: x.length ? Object.fromEntries(['india', 'generic', 'alt', 'tested'].map((m) => [m, clusterMean(x, ev, (r) => r.rock - r.p[m])])) : null }; })]));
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
const slab = score(LS, { 'Gupta 2010': ['india'], Generic: ['generic'], 'BC Hydro 2016': ['alt'], 'Parker et al. 2022': ['tested'], 'Parker 2022 + offset': ['tested', one] });
// paired difference in LLH against a reference, resampling earthquakes
const versus = (S, ref) => Object.fromEntries(Object.entries(S).filter(([n]) => n !== ref).map(([n, s]) => { const by = new Map(S[ref].per.map((p) => [p.i, p.v])); return [n, clusterMean(s.per.map((p) => ({ ev: p.ev, d: p.v - by.get(p.i) })), ev, (p) => p.d)]; }));
const llh = { crustal: { n: LC.length, events: nEv(LC), scores: crustal, minusTested: versus(crustal, 'Abrahamson et al. 2014') }, slab: { n: LS.length, events: nEv(LS), scores: slab, minusTested: versus(slab, 'Parker et al. 2022') } };

// ---------- felt intensity ----------
const MS = readJson('data/macroseismic.json'), FD = readJson('data/gmpe_candidates_felt.json'), felt = MS.records.map((r) => predict({ ...MS.events[r.ev], ...r, mag: Mw(MS.events[r.ev]), vs30: soil(r) }));
for (const g of ['crustal', 'slab', 'stable']) FD[g].index.forEach((i, j) => { for (const n of CAND[g]) felt[i].p[g + n] = FD[g].ln[n][j]; });
const obs = felt.filter((r) => r.mag >= 5), IK = KEYS;
// Observed minus predicted intensity. `relation` names another conversion from PGA to intensity (GMICE in js/gmm.js).
const mmiRes = (r, k, relation) => r.mmi - G.pgaToMmi(r.p[k] + r.amp, relation), OTHERS = ['california', 'himalaya'], withOthers = (f) => Object.fromEntries(OTHERS.map((g) => [g, f(g)]));
const ISETS = {
  range: ['Crustal, M5-7, within 100 km', (r) => crust(r) && r.mag <= 7 && r.rjb <= 100], assigned: ['  expert-assigned values only', (r) => crust(r) && r.mag <= 7 && r.rjb <= 100 && r.kind === 'assigned'],
  online: ['  online reports only (3 or more responses)', (r) => crust(r) && r.mag <= 7 && r.rjb <= 100 && r.kind === 'dyfi' && r.n >= 3], large: ['Crustal, M>7, within 100 km', (r) => crust(r) && r.mag > 7 && r.rjb <= 100],
  smallI: ['  M5-5.7 within 100 km', (r) => crust(r) && r.mag < 5.75 && r.rjb <= 100], midI: ['  M5.8-7 within 100 km', (r) => crust(r) && r.mag >= 5.75 && r.mag <= 7 && r.rjb <= 100],
  farI: ['Crustal, 100-400 km', (r) => crust(r) && r.rjb > 100], slabI: ['Deeper than 50 km', isSlab], slabFar: ['  beyond 300 km', (r) => isSlab(r) && r.rrup > 300], stableI: ['Peninsula, within 100 km', (r) => r.setting === 'stable' && r.rjb <= 100], stableFar: ['Peninsula, beyond 100 km', (r) => r.setting === 'stable' && r.rjb > 100],
};
const intensity = Object.fromEntries(Object.entries(ISETS).map(([k, [label, f]]) => { const x = obs.filter(f); return [k, { label, n: x.length, events: nEv(x), models: Object.fromEntries(IK.map((m) => { const c = (relation) => clusterMean(x, ev, (r) => mmiRes(r, m, relation), { balanced: true }); return [m, { ...c(), other: withOthers(c) }]; })) }]; }));

// Added on 29 December 2026: which conversion from PGA to intensity holds here? Until that day the Californian one was used. This
// check needs no ground-motion model: a felt report is compared with what each conversion gives for the peak that a station
// recorded in the same earthquake, at most 5 km away (the nearest report counts). The peak is the geometric mean of the two
// horizontals, as the models predict it. Every earthquake counts once, unless noted.
const reportsOf = groupBy(felt, ev), larger = (r) => (r.set === 'first' ? Math.log(r.nc >= 2 ? r.pga ?? r.gm : r.pga) : r.obs + Math.log(1.1));
const pairsWithin = (km) => recs.flatMap((r) => { const c = (reportsOf.get(r.ev) || []).map((q) => ({ q, d: H.distKm(r.slat, r.slon, q.slat, q.slon) })).filter((x) => x.d <= km).sort((a, b) => a.d - b.d)[0]; return c ? [{ ev: r.ev, r, ...c, pga: Math.exp(r.obs) }] : []; });
const pairs = (() => {
  const P = pairsWithin(5), wide = pairsWithin(10), LEVELS = [0, 0.01, 0.03, 0.1, Infinity], ground = (p) => p.r.obs - G.bssaSite(p.r.vs30, p.pga) + G.bssaSite(p.q.vs30, p.pga), ln = (p) => p.r.obs;
  const conversions = Object.entries(G.GMICE).map(([key, { name, region }]) => {
    const gap = (rows, f = ln, o = { balanced: true }) => (rows.length ? clusterMean(rows, ev, (p) => p.q.mmi - G.pgaToMmi(f(p), key), o) : null), only = (f) => gap(P.filter(f)), all = P.map((p) => p.q.mmi - G.pgaToMmi(ln(p), key)), m = mean(all);
    return { key, name, region, all: gap(P), everyPair: gap(P, ln, {}), sd: rnd(Math.sqrt(mean(all.map((v) => (v - m) ** 2))), 2), levels: LEVELS.slice(1).map((hi, i) => only((p) => p.pga >= LEVELS[i] && p.pga < hi)), experts: only((p) => p.q.kind === 'assigned'), online: only((p) => p.q.kind === 'dyfi'), apart: only((p) => p.d > 0.05), small: only((p) => p.r.mag < 5.75), large: only((p) => p.r.mag >= 5.75), shallow: only((p) => crust(p.r)), deep: only((p) => isSlab(p.r)), wide: gap(wide), ground: gap(P, ground), larger: gap(P, (p) => larger(p.r)) };
  });
  return { km: 5, n: P.length, events: nEv(P), nWide: wide.length, eventsWide: nEv(wide), levels: LEVELS.slice(0, 4), conversions, list: P.map((p) => [p.r.time, p.r.mag, p.r.sta, +p.pga.toPrecision(3), p.q.mmi, p.q.kind === 'assigned' ? 'expert' : 'online', rnd(p.d, 1)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[6] - b[6])) };
})();

// ---------- published models: the ranking and how far to trust it ----------
// loeo: held-out score on the instruments (M >= 5, within 300 km); perEvent: the same with every earthquake counting once;
// range: only M5-7 within 100 km; small, large: M5-5.7 and M5.8-7 of these; ownSoil: each model with its own soil term; felt: held-out score and bias on intensities.
const field = (group, rows, near, feltRows, ref) => {
  const small = (list) => list.filter((r) => r.mag < 5.75), large = (list) => list.filter((r) => r.mag >= 5.75);
  const C = Object.fromEntries(CAND[group].map((n) => [n, [group + n]])), S = score(rows, C), d = versus(S, ref), N = score(near, C), W = score(rows, C, (r, k) => r.obs - r.site[k]), F = score(feltRows, C, mmiRes), dF = versus(F, ref), X = withOthers((g) => { const res = (r, k) => mmiRes(r, k, g), Q = score(feltRows, C, res); return { res, Q, d: versus(Q, ref) }; });
  const list = CAND[group].map((n) => ({ name: n, loeo: S[n].loeo, published: S[n].published, minusTested: d[n] || null, perEvent: S[n].perEvent, range: N[n].loeo, ownSoil: W[n].loeo, near: clusterMean(near, ev, (r) => r.rock - r.p[group + n]), small: clusterMean(small(near), ev, (r) => r.rock - r.p[group + n]), large: clusterMean(large(near), ev, (r) => r.rock - r.p[group + n]), all: clusterMean(rows, ev, (r) => r.rock - r.p[group + n]), felt: { score: F[n].loeo, perEvent: F[n].perEvent, minusTested: dF[n] || null, bias: clusterMean(feltRows, ev, (r) => mmiRes(r, group + n), { balanced: true }), small: clusterMean(small(feltRows), ev, (r) => mmiRes(r, group + n), { balanced: true }), large: clusterMean(large(feltRows), ev, (r) => mmiRes(r, group + n), { balanced: true }), other: withOthers((g) => ({ score: X[g].Q[n].loeo, minusTested: X[g].d[n] || null, bias: clusterMean(feltRows, ev, (r) => X[g].res(r, group + n), { balanced: true }) })) } })).sort((a, b) => a.loeo - b.loeo);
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
// ---------- the second test: are the findings of the first set confirmed by the new records? ----------
// Questions, rules and sensitivity runs as fixed beforehand in docs/protocol-indian-records.md.
const MAIN = ['india', 'indiaMech', 'alt', 'tested'], isCentral = SETS.range[1], isScored = (r) => crust(r) && r.mag >= 5 && r.rrup <= 300, of = (s) => (r) => r.set === s, ratio = (rows, m) => clusterMean(rows, ev, (r) => r.rock - r.p[m]);
const group = (rows) => ({ n: rows.length, events: nEv(rows), mag: [Math.min(...rows.map((r) => r.mag)), Math.max(...rows.map((r) => r.mag))], below: Object.fromEntries(MAIN.map((m) => [m, [...groupBy(rows, ev).values()].filter((q) => mean(q.map((r) => r.rock - r.p[m])) < 0).length])), models: Object.fromEntries(MAIN.map((m) => [m, ratio(rows, m)])) });
const ktm = base.rows.filter((r) => clean(r) && r.set === 'ktm' && r.keep), verdict = (c) => (c.hi < 0 ? 'confirmed' : c.lo > 0 ? 'contradicted' : 'not confirmed');
// score on new earthquakes with the spread of each model learned on the first set only, and the difference to a reference
const transfer = (train, test, keys, ref) => { const v = Object.fromEntries(keys.map((k) => { const s = Math.sqrt(mean(train.map((r) => rockRes(r, k) ** 2))); return [k, test.map((r) => nll(rockRes(r, k), s))]; })); return Object.fromEntries(keys.map((k) => [k, { score: rnd(mean(v[k])), minusRef: k === ref ? null : clusterMean(test.map((r, i) => ({ ev: r.ev, d: v[k][i] - v[ref][i] })), ev, (q) => q.d) }])); };
const LF = LC.filter(of('first')), LN = LC.filter(of('new')), SHALLOW = CAND.crustal.filter((n) => !/2014, China$/.test(n)), CK = SHALLOW.map((n) => 'crustal' + n); // its version for China gives the same PGA and would count twice
const onFirst = score(LF, Object.fromEntries(CK.map((k) => [k, [k]]))), onNew = transfer(LF, LN, [...MAIN, ...CK], 'tested'), rankOf = (f) => { const o = CK.slice().sort((a, b) => f(a) - f(b)); return Object.fromEntries(CK.map((k) => [k, o.indexOf(k) + 1])); };
const r1 = rankOf((k) => onFirst[k].loeo), r2 = rankOf((k) => onNew[k].score), nC = CK.length;
const sensitivity = Object.entries({
  main: ['Main comparison', {}], filtered: ['Peaks computed by the authors after filtering', { peak: 'filtered' }], doubtful: ['With the doubtful peaks', { doubt: true }], own: ['Distances, depths and magnitudes of the flat-file', { own: true }],
  gridAll: ['Vs30 from the grid for every station', { gridAll: true }], unscreened: ['Without the screen for weak shaking', { screen: false }], kathmandu: ['With the Kathmandu valley', { ktm: true }], old: ['First set as in version 2 (mb kept, default soil)', { old: true }],
  best: ['Mw of other agencies in place of converted mb', { best: true, post: true }], measured: ['mb converted with measured moment magnitudes only', { line: MEASURED, post: true }], tensor: ['Only earthquakes with a USGS moment magnitude', { tensor: true, post: true }],
  noSite: ['Recorded peaks without any soil correction', { noSite: true, post: true }], rock: ['New set: only stations that the network classes as rock', { rock: true, post: true }], // these five were added after the comparison
  soilConstant: ['Sharma et al. with its soil constant (our error until 29 December 2026)', { soilConstant: true, post: true }],
}).map(([key, [label, o]]) => {
  const rows = build(o).rows.filter((r) => (o.doubt || clean(r)) && (o.ktm || noKtm(r)) && (o.screen === false || r.keep) && (!o.tensor || H.magKind(r.magType) === 'mw') && (!o.rock || r.set === 'first' || r.cls === 'A')), c = rows.filter(isCentral), n = c.filter((r) => r.set !== 'first'), l = rows.filter(isScored);
  const t = transfer(l.filter(of('first')), l.filter((r) => r.set !== 'first'), ['india', 'tested'], 'tested').india.minusRef, two = (q) => ({ n: q.length, events: nEv(q), india: ratio(q, 'india'), tested: ratio(q, 'tested') });
  return { key, label, post: !!o.post, fresh: two(n), both: two(c), sharmaMinusAsk: t };
});
// Added after the comparison: the error of every model depends on the size of the earthquake. How the default set would have to
// change to fit the central range: ln(recorded / predicted) = a + b (M - 6), and the same line for resampled earthquakes.
const line = (rows) => lme(rows, rows.map((r) => r.rock - r.p.tested), rows.map((r) => [1, r.mag - 6])).beta, byQuake = [...groupBy(central, ev).values()], r5 = rng(5);
const local = { coef: line(central).map((v) => rnd(v, 3)), draws: Array.from({ length: 200 }, () => line(byQuake.flatMap((_, j) => byQuake[Math.floor(r5() * byQuake.length)].map((r) => ({ ...r, ev: j })))).map((v) => rnd(v, 3))) };
const bySize = Object.fromEntries([['small', (r) => r.mag < 5.75], ['large', (r) => r.mag >= 5.75]].map(([k, f]) => [k, Object.fromEntries([['first', of('first')], ['fresh', of('new')], ['both', () => true]].map(([s, g]) => [s, group(central.filter((r) => f(r) && g(r)))]))]));
// Added after the comparison: do the ranges depend on resampling? Two other averages with Student intervals, the mean of a
// mixed-effects model and the plain mean of the earthquake averages. Both give earthquakes with few records more weight.
const averages = (rows) => Object.fromEntries(MAIN.map((m) => {
  const y = rows.map((r) => r.rock - r.p[m]), k = nEv(rows), t = student(k - 1), q = lme(rows, y, rows.map(() => [1])), e = [...groupBy(rows, ev).values()].map((v) => mean(v.map((r) => r.rock - r.p[m]))), c = mean(e), se = Math.sqrt(e.reduce((a, v) => a + (v - c) ** 2, 0) / (k - 1) / k), I = (v, s) => ({ mean: rnd(v), lo: rnd(v - t * s), hi: rnd(v + t * s) });
  return [m, { mixed: I(q.beta[0], q.se[0]), byEvent: I(c, se) }];
}));
const SLF = LS.filter(of('first')), SLN = LS.filter(of('new')), slabNew = transfer(SLF, SLN, [...['india', 'alt', 'tested'], ...CAND.slab.map((n) => 'slab' + n)], 'tested');
const second = {
  protocol: 'docs/protocol-indian-records.md', source: NEW.source, listed: NEW.listed, dropped: NEW.dropped, bothSets: NEW.bothSets, nBothSets: NEW.overlap.length, cosmos: NEW.cosmos,
  groups: { first: group(central.filter(of('first'))), fresh: group(central.filter(of('new'))), both: group(central), kathmandu: group(ktm.filter(isCentral)) },
  primary: verdict(ratio(central.filter(of('new')), 'india')),
  scores: { nFirst: LF.length, eventsFirst: nEv(LF), n: LN.length, events: nEv(LN), models: Object.fromEntries(MAIN.map((k) => [k, onNew[k]])), ranking: SHALLOW.map((n) => ({ name: n, first: { score: onFirst['crustal' + n].loeo, rank: r1['crustal' + n] }, fresh: { ...onNew['crustal' + n], rank: r2['crustal' + n] } })).sort((a, b) => a.fresh.rank - b.fresh.rank), spearman: rnd(1 - (6 * CK.reduce((a, k) => a + (r1[k] - r2[k]) ** 2, 0)) / (nC * (nC * nC - 1)), 2) },
  deep: { n: SLN.length, events: nEv(SLN), models: slabNew, bias: Object.fromEntries(['india', 'alt', 'tested'].map((m) => [m, ratio(SLN, m)])) },
  sensitivity, bySize, local, averages: { first: averages(central.filter(of('first'))), fresh: averages(central.filter(of('new'))), both: averages(central), small: averages(central.filter((r) => r.mag < 5.75)), large: averages(central.filter((r) => r.mag >= 5.75)) },
};

// ---------- added on 29 December 2026: every published equation fitted to Himalayan records (js/indian.js) ----------
// Most of them have no term for the soil, so each is compared twice: with the records corrected to rock, and with the records
// as they are (`site`). The reference, Abrahamson et al. (2014), is always corrected for soil. `best` is the treatment that suits
// the equation better, over the records used for the scores.
for (const r of [...recs, ...obs]) for (const q of INDIAN) { r.p['own' + q.key] = lnMean(q, r.mag, r.rhypo, r.repi); if (q.asPrinted) r.p['print' + q.key] = lnMean({ ...q, ln: q.asPrinted }, r.mag, r.rhypo, r.repi); }
const FAMILY = [...INDIAN.map((q) => ({ key: q.key, k: 'own' + q.key, name: q.name, region: q.region, dist: q.dist, scale: q.scale, larger: !!q.larger, reading: !!q.reading, records: q.records, quakes: q.quakes, mag: q.mag, sec: q.sec, checked: q.checked ?? null })), { key: 'sharma09', k: 'india', checked: 'paper', name: 'Sharma et al. 2009', region: 'Himalaya and Zagros', dist: 'rjb', scale: 'Mw', records: 201, quakes: 16, mag: [5.0, 7.0], sec: '4.187' }];
const family = (() => {
  const C = Object.fromEntries([['Abrahamson et al. 2014', ['tested']], ...FAMILY.map((q) => [q.name, [q.k]])]), asIs = (r, k) => (k === 'tested' ? r.rock : r.obs) - r.p[k], A = score(LC, C), B = score(LC, C, asIs), dA = versus(A, 'Abrahamson et al. 2014'), dB = versus(B, 'Abrahamson et al. 2014');
  // the same on two parts of the records: the central range (M5-7 within 100 km), which decides a bond, and beyond 100 km
  const partly = (rows) => Object.fromEntries([['rock', rockRes], ['site', asIs]].map(([t, res]) => { const S = score(rows, C, res); return [t, { S, d: versus(S, 'Abrahamson et al. 2014') }]; })), distant = LC.filter((r) => r.rjb > 100), near = partly(central), far = partly(distant);
  const at = (rows, k) => { const g = [...groupBy(rows, ev).values()], one = (f) => ({ ...clusterMean(rows, ev, f), below: g.filter((q) => mean(q.map(f)) < 0).length }); return { rock: one((r) => r.rock - r.p[k]), site: one((r) => r.obs - r.p[k]) }; }, small = central.filter((r) => r.mag < 5.75), large = central.filter((r) => r.mag >= 5.75);
  const list = FAMILY.map(({ k, ...q }) => ({ ...q, central: at(central, k), first: at(central.filter(of('first')), k), fresh: at(central.filter(of('new')), k), small: at(small, k), large: at(large, k), loeo: { rock: A[q.name].loeo, site: B[q.name].loeo }, minusTested: { rock: dA[q.name], site: dB[q.name] }, best: A[q.name].loeo <= B[q.name].loeo ? 'rock' : 'site' })).map((q) => ({ ...q, near: { score: near[q.best].S[q.name].loeo, minusTested: near[q.best].d[q.name] }, far: { score: far[q.best].S[q.name].loeo, minusTested: far[q.best].d[q.name] } })).sort((x, y) => x.loeo[x.best] - y.loeo[y.best]);
  // The felt reports, a second and independent kind of evidence, with the treatment of the ground that suits the records better.
  // The intensity is predicted from the PGA at the place: the equation times the soil factor, or the equation as it is.
  const reports = obs.filter(ISETS.range[1]), mild = reports.filter((r) => r.mag < 5.75), strong = reports.filter((r) => r.mag >= 5.75);
  const scored = (relation) => { const soil = (r, k) => mmiRes(r, k, relation), plain = (r, k) => (k === 'tested' ? soil(r, k) : r.mmi - G.pgaToMmi(r.p[k], relation)); return Object.fromEntries([['rock', soil], ['site', plain]].map(([t, res]) => { const S = score(reports, C, res); return [t, { res, S, d: versus(S, 'Abrahamson et al. 2014') }]; })); };
  const F0 = scored(), FX = withOthers(scored);
  const felt = (k, name, best) => { const { res, S, d } = F0[best], b = (rows, f = res) => clusterMean(rows, ev, (r) => f(r, k), { balanced: true }); return { score: S[name].loeo, minusTested: d[name], bias: b(reports), small: b(mild), large: b(strong), otherGround: b(reports, F0[best === 'rock' ? 'site' : 'rock'].res), other: withOthers((g) => ({ score: FX[g][best].S[name].loeo, minusTested: FX[g][best].d[name], bias: b(reports, FX[g][best].res) })) }; };
  for (const q of list) q.felt = felt(FAMILY.find((x) => x.name === q.name).k, q.name, q.best);
  // the two equations that the compendium misprints, as it prints them (used here until 29 December 2026)
  const asPrinted = Object.fromEntries(INDIAN.filter((q) => q.asPrinted).map((q) => { const t = list.find((x) => x.key === q.key).best, k = 'print' + q.key; return [q.key, { near: versus(score(central, { [q.name]: [k], 'Abrahamson et al. 2014': ['tested'] }, t === 'rock' ? rockRes : asIs), 'Abrahamson et al. 2014')[q.name], central: at(central, k)[t] }]; }));
  // how far apart the equations are for the same earthquake and place, at the central records: highest over lowest median
  const spread = central.map((r) => { const v = FAMILY.map((q) => r.p[q.k]); return Math.max(...v) - Math.min(...v); });
  return { n: LC.length, events: nEv(LC), nCentral: central.length, eventsCentral: nEv(central), reference: crustal['Abrahamson et al. 2014'].loeo, referenceNear: near.rock.S['Abrahamson et al. 2014'].loeo, referenceFar: far.rock.S['Abrahamson et al. 2014'].loeo, nFar: distant.length, eventsFar: nEv(distant), nFelt: reports.length, eventsFelt: nEv(reports), referenceFelt: F0.rock.S['Abrahamson et al. 2014'].loeo, list, asPrinted, spread: { median: rnd(Math.exp(quant(spread, 0.5)), 1), max: rnd(Math.exp(Math.max(...spread)), 1) } };
})();

// ---------- added on 29 December 2026: deep earthquakes by region ----------
// The deep model is needed for the Indo-Burma zone (Imphal, Guwahati, Gangtok), but half of the deep records come from the Hindu
// Kush. Gupta (2010) was fitted to three Indo-Burma earthquakes of 1988 to 1995; only that of 1988 is in the data.
const REGIONS = { burma: ['Indo-Burma', (r) => r.lon > 88 && r.lat > 15 && r.lat < 30], burmaNew: ['Indo-Burma without 1988', (r) => r.lon > 88 && r.lat > 15 && r.lat < 30 && !r.time.startsWith('1988')], burma1988: ['Indo-Burma, 6 August 1988', (r) => r.lon > 88 && r.time.startsWith('1988')], kush: ['Hindu Kush', (r) => r.lon < 80 && r.lat > 30] };
candidates.slab.regions = Object.fromEntries(Object.entries(REGIONS).map(([k, [label, f]]) => {
  const rows = kept.filter((r) => isSlab(r) && f(r)), q = rows.filter((r) => r.mag >= 5 && r.rrup <= 300), S = nEv(q) > 1 ? score(q, Object.fromEntries(CAND.slab.map((n) => [n, ['slab' + n]]))) : null;
  return [k, { label, n: rows.length, events: nEv(rows), models: Object.fromEntries(['india', 'alt', 'tested'].map((m) => [m, clusterMean(rows, ev, (r) => rockRes(r, m))])), nScore: q.length, eventsScore: nEv(q), ranking: S && Object.entries(S).map(([name, s]) => ({ name, score: s.loeo, perEvent: s.perEvent })).sort((a, b) => a.score - b.score) }];
}));

// ---------- added on 29 December 2026: the trigger of the instruments inside the likelihood ----------
// The screen (THR) drops records where little shaking was expected. But a station that stayed silent because the shaking was weaker
// than expected leaves no trace. Here every record of a triggered network counts with its density given that it passed the
// threshold, and records below the threshold are left out. Three choices of the threshold: 0.002 g; 0.005 g as in the screen; and by
// network, 0.01 g for the arrays of 1986-2001 (Kumar et al. 2017 give this value, and almost no saved peak is lower) and 0.002 g for
// the others, of which few saved peaks are lower.
const net = (r) => r.sta.split('.')[0], trig = (r) => TRIGGERED.has(net(r)), LEVELS = [() => 0.002, () => THR, (r) => (net(r) === 'G' ? 0.01 : 0.002)];
const passed = (rows, g) => rows.filter((r) => !trig(r) || r.obs >= Math.log(g(r))), cutOf = (r, k, g) => (trig(r) ? Math.log(g(r)) - r.amp - r.p[k] : -Infinity);
const trigger = (() => {
  const bias = (rows, k, g) => { const q = passed(rows, g), fit = (v) => fitCut(v.map((r) => rockRes(r, k)), v.map((r) => cutOf(r, k, g))), by = [...groupBy(q, ev).values()], rand = rng(7), b = Array.from({ length: 300 }, () => fit(Array.from(by, () => by[Math.floor(rand() * by.length)]).flat())[0]), [m, s] = fit(q); return { mean: rnd(m), lo: rnd(quant(b, 0.025)), hi: rnd(quant(b, 0.975)), s: rnd(s), n: q.length, events: nEv(q) }; };
  const groups = Object.fromEntries(['range', 'far', 'slab'].map((s) => { const rows = recs.filter(SETS[s][1]); return [s, { n: rows.length, triggered: rows.filter(trig).length, models: Object.fromEntries(['india', 'alt', 'tested'].map((m) => [m, { screened: sets[s].models[m], cut: LEVELS.map((g) => bias(rows, m, g)) }])) }]; }));
  // the ranking with this density: each earthquake scored with the scatter learned on the others
  const loeo = (rows, k, g) => { let v = 0; for (const te of groupBy(rows, ev).values()) { const tr = rows.filter((r) => r.ev !== te[0].ev), [, s] = fitCut(tr.map((r) => rockRes(r, k)), tr.map((r) => cutOf(r, k, g)), { bias: false }); for (const r of te) v -= lnCut(rockRes(r, k), cutOf(r, k, g), 0, s) / L2; } return v / rows.length; };
  const ranking = Object.fromEntries([['crustal', crust], ['slab', isSlab]].map(([c, f]) => { const all = recs.filter((r) => f(r) && r.mag >= 5 && r.rrup <= 300), rows = LEVELS.map((g) => passed(all, g)), v = CAND[c].map((name) => ({ name, now: candidates[c].list.find((q) => q.name === name).loeo, cut: LEVELS.map((g, i) => rnd(loeo(rows[i], c + name, g))) })), place = (get) => { const o = v.slice().sort((a, b) => get(a) - get(b)); return (q) => o.indexOf(q) + 1; }, P = [(q) => q.now, ...LEVELS.map((_, i) => (q) => q.cut[i])].map(place); return [c, { n: rows.map((q) => q.length), events: rows.map(nEv), list: v.map((q) => ({ ...q, rank: P.map((g) => g(q)) })).sort((a, b) => a.now - b.now) }]; }));
  const lowest = ['G', 'PESMOS'].map((id) => { const v = recs.filter((r) => net(r) === id).map((r) => Math.exp(r.obs)), under = (g) => v.filter((x) => x < g).length; return { id, n: v.length, min: rnd(Math.min(...v), 4), below: { 0.01: under(0.01), 0.005: under(0.005), 0.002: under(0.002) } }; });
  return { thresholds: [0.002, THR, { G: 0.01, others: 0.002 }], lowest, groups, ranking };
})();

// ---------- added on 29 December 2026: strong shaking ----------
// A bond pays when shaking passes a level. So a model must not only be right on average, it must also expect the right number of
// strong records. Here the records of the central range that pass a level, on rock, are counted and compared with the sum of the
// probabilities that the model gives with its published scatter, as in the calculation of a bond. A station that stayed silent is
// not in the data. It did not see such shaking, so with the silent stations every model would expect even more records than are seen.
const strong = (() => {
  const LV = [0.05, 0.1, 0.2], [a, b] = local.coef, set = (k) => [(r) => r.p[k], (r) => r.sig[k]], fixed = [(r) => r.p.tested + a + b * (r.mag - 6), (r) => r.sig.tested];
  const count = (rows, [p, s], ground = false) => LV.map((g) => {
    const by = [...groupBy(rows, ev).values()].map((v) => [v.filter((r) => (ground ? r.obs : r.rock) >= Math.log(g)).length, v.reduce((q, r) => q + Math.exp(lnTail((Math.log(g) - p(r) - (ground ? r.amp : 0)) / s(r))), 0)]);
    const of = (v) => v.reduce((q, x) => q + x[0], 0) / v.reduce((q, x) => q + x[1], 0), rand = rng(11), d = Array.from({ length: 2000 }, () => of(by.map(() => by[Math.floor(rand() * by.length)])));
    return { expected: rnd(by.reduce((q, x) => q + x[1], 0), 1), mean: rnd(of(by)), lo: rnd(quant(d, 0.025)), hi: rnd(quant(d, 0.975)) };
  });
  const seen = (rows, ground = false) => LV.map((g) => { const q = rows.filter((r) => (ground ? r.obs : r.rock) >= Math.log(g)); return { n: q.length, events: nEv(q) }; });
  const main = { india: set('india'), indiaMech: set('indiaMech'), alt: set('alt'), tested: set('tested'), corrected: fixed }, four = (rows, ground = false) => ({ n: rows.length, events: nEv(rows), seen: seen(rows, ground), models: Object.fromEntries(Object.entries(main).map(([k, m]) => [k, count(rows, m, ground)])) });
  // A few earthquakes supply most of the strong records. How often would chance alone give as few (or as many) if a model were exactly
  // right? Every earthquake and every record draw their own deviation; the first gets its share of the variance in Abrahamson et al.
  // (2014), about a third, or `part` of it.
  const chance = ([p, s], part, N = 20000) => {
    const L = LV.map(Math.log), was = LV.map((g) => central.filter((r) => r.rock >= Math.log(g)).length), few = LV.map(() => 0), many = LV.map(() => 0), rand = rng(3), normal = () => { let u = 0; while (!u) u = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); };
    const groups = [...groupBy(central, ev).values()].map((q) => q.map((r) => { const S = G.askSigma(r.mag), w = part ?? (S.tau / S.sigma) ** 2; return [p(r), s(r) * Math.sqrt(w), s(r) * Math.sqrt(1 - w)]; }));
    for (let i = 0; i < N; i++) { const c = LV.map(() => 0); for (const q of groups) { const e = normal(); for (const [m, t, f] of q) { const y = m + t * e + f * normal(); L.forEach((l, j) => { if (y >= l) c[j]++; }); } } c.forEach((v, j) => { if (v <= was[j]) few[j]++; if (v >= was[j]) many[j]++; }); }
    return { few: few.map((v) => rnd(v / N, 4)), many: many.map((v) => rnd(v / N, 4)) };
  };
  const shallowAll = kept.filter((r) => crust(r) && r.mag >= 5 && r.rjb <= 300), deep = kept.filter((r) => isSlab(r) && r.mag >= 5 && r.rrup <= 300), loud = central.filter((r) => r.rock >= Math.log(0.1));
  const parts = [['as recorded, not corrected to rock', central, true], ['first set only', central.filter(of('first'))], ['new set only', central.filter(of('new'))], ['M5–5.7', central.filter((r) => r.mag < 5.75)], ['M5.8–7', central.filter((r) => r.mag >= 5.75)], ['only magnitudes reported as Mw', central.filter((r) => H.magKind(r.magType) === 'mw')], ['M5 and above up to 300 km', shallowAll]].map(([label, rows, ground]) => ({ label, ...four(rows, !!ground) }));
  // where a model expects strong shaking: recorded over predicted, and felt intensity minus predicted
  const reports = obs.filter(ISETS.range[1]), sides = (k) => { const x = (r) => r.p[k] + r.amp, G1 = Math.log(0.1), side = (rows, f) => ({ n: rows.length, events: nEv(rows), ...f(rows) }), bal = (rows) => clusterMean(rows, ev, (r) => mmiRes(r, k), { balanced: true }); return { records: side(central.filter((r) => r.p[k] >= G1), (q) => clusterMean(q, ev, (r) => rockRes(r, k))), felt: { above: side(reports.filter((r) => x(r) >= G1), bal), below: side(reports.filter((r) => x(r) < G1), bal), experts: side(reports.filter((r) => r.kind === 'assigned' && x(r) >= G1), bal) } }; };
  // Errors in distance and magnitude spread the predictions and so raise the expected number of strong records. By how much would
  // further errors of 5 km and 0.2 units, on top of those that the data have, raise it for the reference?
  const blur = (() => {
    const rand = rng(9), normal = () => { let u = 0; while (!u) u = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); }, byQ = [...groupBy(central, ev).values()], K = 200;
    const total = (km, dm) => { const t = LV.map(() => 0); for (const q of byQ) { const e = dm * normal(); for (const r of q) { const M = r.mag + e, rjb = Math.abs(r.rjb + km * normal()), top = topOf(M, r.depth, r.mech), m = G.askRock(M, Math.hypot(rjb, top), top, { mech: r.mech }), sg = G.askSigma(M).sigma; LV.forEach((g, j) => { t[j] += Math.exp(lnTail((Math.log(g) - m) / sg)); }); } } return t; };
    const none = total(0, 0), sum = LV.map(() => 0); for (let i = 0; i < K; i++) total(5, 0.2).forEach((v, j) => { sum[j] += v / K; });
    return { km: 5, mag: 0.2, factor: sum.map((v, j) => rnd(v / none[j])) };
  })();
  const odds = Object.fromEntries([...Object.entries(main), ['kanno', set('crustalKanno et al. 2006 (Japan)')]].map(([k, m]) => [k, chance(m)])); odds.tested.parts = [0.2, 0.5].map((v) => chance(main.tested, v).few);
  return { levels: LV, ...four(central), chance: odds, blur, quakes: [...groupBy(loud, ev).values()].map((q) => ({ date: q[0].time.slice(0, 10), place: name(q[0]), mag: q[0].mag, n: q.length })).sort((x, y) => x.date.localeCompare(y.date)),
    published: CAND.crustal.map((n) => ({ name: n, count: count(central, set('crustal' + n)) })), own: INDIAN.map((q) => ({ key: q.key, name: q.name, count: count(central, [(r) => r.p['own' + q.key], (r) => r.sig.tested]) })), parts,
    deep: { n: deep.length, events: nEv(deep), seen: seen(deep), models: Object.fromEntries(['india', 'alt', 'tested'].map((k) => [k, count(deep, set(k)).map((q) => q.expected)])) }, sides: Object.fromEntries([['india', 'india'], ['alt', 'alt'], ['tested', 'tested'], ['kanno', 'crustalKanno et al. 2006 (Japan)']].map(([n, k]) => [n, sides(k)])) };
})();

// The peninsula has instruments for one earthquake only (Bhuj 2001), so its models cannot be ranked by held-out
// earthquakes on instruments. Shown instead: the Bhuj residuals, and the held-out score on felt reports within 100 km.
const penin = (r) => r.setting === 'stable', RI = 'Raghukanth & Iyengar 2007 (peninsular India)', ASK = 'Abrahamson et al. 2014 (active crust)', CHOSEN = 'Atkinson & Adams 2013 (eastern Canada)';
const PN = Object.fromEntries([[RI, ['india']], [ASK, ['crust']], ...CAND.stable.map((n) => [n, ['stable' + n]])]), bhuj = kept.filter(penin), feltNear = obs.filter(ISETS.stableI[1]), feltFar = obs.filter(ISETS.stableFar[1]), FP = score(feltNear, PN, mmiRes), dP = versus(FP, RI), dC = versus(FP, CHOSEN), XP = withOthers((g) => { const res = (r, k) => mmiRes(r, k, g), S = score(feltNear, PN, res); return { res, S, d: versus(S, CHOSEN) }; });
candidates.stable = { n: bhuj.length, nFelt: feltNear.length, eventsFelt: nEv(feltNear), nFar: feltFar.length, list: Object.entries(PN).map(([n, [k]]) => { const e = bhuj.map((r) => rockRes(r, k)); return { name: n, bhuj: rnd(mean(e)), rms: rnd(Math.sqrt(mean(e.map((v) => v * v)))), felt: { score: FP[n].loeo, perEvent: FP[n].perEvent, minusRI: dP[n] || null, minusChosen: dC[n] || null, bias: clusterMean(feltNear, ev, (r) => mmiRes(r, k), { balanced: true }), far: clusterMean(feltFar, ev, (r) => mmiRes(r, k), { balanced: true }), other: withOthers((g) => ({ score: XP[g].S[n].loeo, minusChosen: XP[g].d[n] || null, bias: clusterMean(feltNear, ev, (r) => XP[g].res(r, k), { balanced: true }) })) } }; }).sort((a, b) => a.felt.score - b.felt.score) };
// logic-tree weights of the three crustal alternatives, w ~ 2^-LLH (Scherbaum et al. 2009)
const wk = { india: 'Sharma 2009', alt: 'Boore et al. 2014, China/Turkey', tested: 'Abrahamson et al. 2014' }, wr = Object.fromEntries(Object.entries(wk).map(([k, n]) => [k, 2 ** -crustal[n].loeo])), ws = Object.values(wr).reduce((a, b) => a + b, 0);
const weights = Object.fromEntries(Object.entries(wr).map(([k, v]) => [k, rnd(v / ws, 2)]));
for (const S of [crustal, slab]) for (const s of Object.values(S)) delete s.per;
// does shaking fade faster or slower here than the default model says? Slope per km, with an event bootstrap
const ids = [...new Set(LC.map(ev))], r0 = rng(3), bs = [], byId = groupBy(LC, ev);
for (let b = 0; b < 300; b++) { const rows = ids.flatMap((_, j) => byId.get(ids[Math.floor(r0() * ids.length)]).map((r) => ({ ...r, ev: j }))); bs.push(lme(rows, rows.map((r) => r.rock - r.p.tested), rows.map((r) => [1, reff(r)])).beta[1]); }
const attenuation = { model: 'Abrahamson et al. 2014', value: crustal['Abrahamson 2014 + offset, attenuation'].coef[1][0], lo: rnd(quant(bs, 0.025), 4), hi: rnd(quant(bs, 0.975), 4) };

// points for the figures
const points = kept.filter((r) => crust(r) || isSlab(r)).map((r) => ({ s: r.setting[0], d: isSlab(r) ? rnd(r.rhypo, 0) : rnd(Math.max(r.rjb, 1), 0), n: r.set === 'new' ? 1 : 0, m: r.mag, i: rnd(r.rock - r.p.india, 2), t: rnd(r.rock - r.p.tested, 2) }));
// earthquakes for the map: latitude, longitude, magnitude, instrumental records, felt reports
const seen = new Map(), note = (id, e, k) => { const q = seen.get(id) || [rnd(e.lat, 2), rnd(e.lon, 2), e.mag, 0, 0]; q[k]++; seen.set(id, q); };
for (const r of kept) note(r.ev, EV[r.ev], 3); for (const r of obs) note(r.ev, MS.events[r.ev], 4);
const years = recs.map((r) => +r.time.slice(0, 4)), count = (f) => { const a = recs.filter(f), k = a.filter((r) => r.keep); return { records: a.length, events: nEv(a), used: k.length, usedEvents: nEv(k), dead: dead.filter(f).length }; };
const out = {
  about: 'Residuals are ln(recorded PGA on rock) minus ln(predicted); negative = the model predicts too much shaking. Intervals resample whole earthquakes.',
  data: { records: recs.length + dead.filter((r) => clean(r) && noKtm(r)).length, events: nEv(recs), dead: dead.filter((r) => clean(r) && noKtm(r)).map((r) => r.sta), first: count(of('first')), fresh: count(of('new')), doubtful: NEW.nDoubtful, kathmandu: { records: ktm.length, events: nEv(ktm) }, screenedOut: recs.length - kept.length, used: kept.length, usedEvents: nEv(kept), span: [Math.min(...years), Math.max(...years)], intensities: obs.length, intensityEvents: nEv(obs), threshold: THR },
  models: MODELS, sets, headline, centralEvents, bins, mixed, llh, candidates, second, family, trigger, strong, weights, attenuation, intensity, pairs, points, events: [...seen.values()],
};
writeJson('data/gmpe_test.json', out);
const f = (s) => (s ? `${s.mean} [${s.lo}, ${s.hi}]` : 'reference');
console.log(out.data);
for (const [k, s] of Object.entries(sets)) console.log(k.padEnd(7), String(s.n).padStart(3), s.events, KEYS.map((m) => `${m} ${f(s.models[m])}`).join(' | '));
console.log('headline', JSON.stringify(headline)); for (const k in mixed) console.log('mixed', k, JSON.stringify(mixed[k]));
for (const [v, b] of Object.entries(bins)) for (const q of b) if (q.models) console.log(v, q.from, q.to, q.n, q.events, Object.entries(q.models).map(([m, s]) => `${m} ${f(s)}`).join(' | '));
for (const [s, o] of Object.entries(llh)) { console.log(s, o.n, o.events); for (const [n, q] of Object.entries(o.scores)) console.log('  ', n.padEnd(50), 'loeo', q.loeo, 'published', q.published, 'rms', q.rms, o.minusTested[n] ? 'minus tested ' + f(o.minusTested[n]) : '', q.coef ? JSON.stringify(q.coef) : ''); }
console.log('weights', weights, 'attenuation', JSON.stringify(attenuation));
for (const [k, s] of Object.entries(intensity)) console.log(k.padEnd(9), String(s.n).padStart(4), s.events, IK.map((m) => `${m} ${f(s.models[m])} (${OTHERS.map((g) => s.models[m].other[g].mean).join(', ')})`).join(' | '));
for (const g of ['crustal', 'slab']) {
  const c = candidates[g]; console.log(g, 'candidates', c.n, c.events, 'range', c.nRange, c.eventsRange, 'felt', c.nFelt, c.eventsFelt, 'nested', JSON.stringify(c.nested), 'first', JSON.stringify(c.first));
  for (const q of c.list) console.log('  ', q.name.padEnd(42), 'loeo', q.loeo, f(q.minusTested), '| per event', q.perEvent, '| range', q.range, '| own soil', q.ownSoil, '| near', f(q.near), '| felt', q.felt.score, q.felt.perEvent, f(q.felt.minusTested), 'bias', f(q.felt.bias), '| other conversions', OTHERS.map((g) => `${q.felt.other[g].score} ${f(q.felt.other[g].minusTested)} bias ${q.felt.other[g].bias.mean}`).join(' ; '));
}
console.log('PAIRS', pairs.n, pairs.events, 'within 10 km', pairs.nWide, pairs.eventsWide); for (const c of pairs.conversions) console.log('  ', c.name.padEnd(24), f(c.all), 'every pair', f(c.everyPair), 'sd', c.sd, '| levels', c.levels.map(f).join(' '), '|', ['experts', 'online', 'apart', 'small', 'large', 'shallow', 'deep', 'wide', 'ground', 'larger'].map((k) => `${k} ${f(c[k])}`).join(' | '));
{ const pct = (c) => `${(100 * Math.exp(c.mean)).toFixed(0)}% [${(100 * Math.exp(c.lo)).toFixed(0)}, ${(100 * Math.exp(c.hi)).toFixed(0)}]`; console.log('INDIAN EQUATIONS, scored on', family.n, family.events, 'reference', family.reference, 'spread between them', JSON.stringify(family.spread)); for (const q of family.list) console.log('   felt', q.name.padEnd(26), q.best, 'score', q.felt.score, f(q.felt.minusTested), '| bias', f(q.felt.bias), '| M<5.8', f(q.felt.small), '| M>=5.8', f(q.felt.large), '| other ground', f(q.felt.otherGround), '| other conversions', OTHERS.map((g) => `${q.felt.other[g].score} ${f(q.felt.other[g].minusTested)} bias ${q.felt.other[g].bias.mean}`).join(' ; ')); for (const q of family.list) console.log('  ', q.name.padEnd(26), q.best, 'score', q.loeo.rock, q.loeo.site, f(q.minusTested[q.best]), '| near only', q.near.score, f(q.near.minusTested), '| far only', q.far.score, f(q.far.minusTested), '| central, rock', pct(q.central.rock), 'as recorded', pct(q.central.site), '| M<5.8', pct(q.small.rock), pct(q.small.site), '| M>=5.8', pct(q.large.rock), pct(q.large.site)); }
{ const pct = (c) => `${(100 * Math.exp(c.mean)).toFixed(0)}% [${(100 * Math.exp(c.lo)).toFixed(0)}, ${(100 * Math.exp(c.hi)).toFixed(0)}]`; console.log('AS PRINTED IN THE COMPENDIUM', Object.entries(family.asPrinted).map(([k, q]) => `${k} near ${f(q.near)} central ${pct(q.central)}`).join(' | '));
  console.log('TRIGGER IN THE LIKELIHOOD, thresholds', JSON.stringify(trigger.thresholds), 'lowest saved peaks', JSON.stringify(trigger.lowest)); for (const [k, g] of Object.entries(trigger.groups)) console.log('  ', k, g.n, 'triggered', g.triggered, Object.entries(g.models).map(([m, q]) => `${m} ${pct(q.screened)} -> ${q.cut.map((c) => `${pct(c)} n ${c.n}`).join(', ')}`).join(' | '));
  for (const [c, r] of Object.entries(trigger.ranking)) { console.log('   ranking', c, 'n', r.n.join(', '), 'events', r.events.join(', ')); for (const q of r.list) console.log('     ', q.name.padEnd(42), q.now, q.cut.join(' '), 'rank', q.rank.join(' ')); }
  for (const r of Object.values(candidates.slab.regions)) console.log('  deep,', r.label, r.n, r.events, Object.entries(r.models).map(([m, q]) => `${m} ${pct(q)}`).join(' | '), r.ranking ? `| scored ${r.nScore} ${r.eventsScore}: ${r.ranking.slice(0, 4).map((q) => `${q.name} ${q.score}`).join(', ')} ... Gupta ${r.ranking.findIndex((q) => /^Gupta/.test(q.name)) + 1} of ${r.ranking.length}` : ''); }
{ const show = (label, q) => console.log('  ', label.padEnd(46), q.map((c, i) => `${strong.levels[i]} g: expected ${String(c.expected).padStart(5)}, seen/expected ${c.mean} [${c.lo}, ${c.hi}]`).join(' | ')); console.log('STRONG SHAKING, records', strong.n, strong.events, 'seen', JSON.stringify(strong.seen), 'above 0.1 g:', JSON.stringify(strong.quakes));
  for (const [k, q] of Object.entries(strong.models)) show(k, q); for (const q of [...strong.published, ...strong.own]) show(q.name, q.count); for (const p of strong.parts) { console.log('  ', p.label, p.n, p.events, 'seen', p.seen.map((q) => `${q.n} (${q.events})`).join(', ')); for (const [k, q] of Object.entries(p.models)) show('  ' + k, q); }
  console.log('   by chance as few or fewer, as many or more', JSON.stringify(strong.chance), 'with further errors of 5 km and 0.2 units the reference expects more by', JSON.stringify(strong.blur.factor));
  console.log('   deep', JSON.stringify(strong.deep)); for (const [k, q] of Object.entries(strong.sides)) console.log('   where', k, 'expects 0.1 g or more: records', q.records.n, q.records.events, f(q.records), '| felt', q.felt.above.n, q.felt.above.events, f(q.felt.above), 'experts', q.felt.experts.n, q.felt.experts.events, f(q.felt.experts), '| below 0.1 g', q.felt.below.n, q.felt.below.events, f(q.felt.below)); }
{ const c = candidates.stable; console.log('stable candidates: Bhuj', c.n, 'felt', c.nFelt, c.eventsFelt, 'far', c.nFar); for (const q of c.list) console.log('  ', q.name.padEnd(52), 'Bhuj', q.bhuj, 'rms', q.rms, '| felt', q.felt.score, q.felt.perEvent, 'minus chosen', f(q.felt.minusChosen), 'bias', f(q.felt.bias), 'far', f(q.felt.far), '| other conversions', OTHERS.map((g) => `${q.felt.other[g].score} ${f(q.felt.other[g].minusChosen)} bias ${q.felt.other[g].bias.mean}`).join(' ; ')); }
{ const pct = (c) => `${(100 * Math.exp(c.mean)).toFixed(0)}% [${(100 * Math.exp(c.lo)).toFixed(0)}, ${(100 * Math.exp(c.hi)).toFixed(0)}]`; console.log('SECOND TEST, primary question:', second.primary);
  for (const [k, g] of Object.entries(second.groups)) console.log('  recorded / predicted', k.padEnd(10), String(g.n).padStart(3), g.events, MAIN.map((m) => `${m} ${pct(g.models[m])}, ${g.below[m]} below`).join(' | '));
  console.log('  scores on the new set', second.scores.n, second.scores.events, MAIN.map((m) => `${m} ${second.scores.models[m].score} ${f(second.scores.models[m].minusRef)}`).join(' | '), '| rank correlation', second.scores.spearman);
  for (const q of second.scores.ranking) console.log('   ', String(q.fresh.rank).padStart(2), String(q.first.rank).padStart(2), q.name.padEnd(42), q.fresh.score, q.first.score, f(q.fresh.minusRef));
  console.log('  deep', second.deep.n, second.deep.events, JSON.stringify(second.deep.bias), Object.entries(second.deep.models).map(([k, q]) => `${k} ${q.score}`).join(' | '));
  for (const [k, q] of Object.entries(bySize)) for (const [s, g] of Object.entries(q)) console.log('  ', k, s.padEnd(6), g.n, g.events, MAIN.map((m) => `${m} ${pct(g.models[m])}`).join(' | ')); console.log('  local correction', local.coef);
  for (const q of sensitivity) console.log('  ', q.label.padEnd(52), 'new', q.fresh.n, q.fresh.events, pct(q.fresh.india), pct(q.fresh.tested), '| both', q.both.n, q.both.events, pct(q.both.india), pct(q.both.tested), '| Sharma - ASK', f(q.sharmaMinusAsk)); }
