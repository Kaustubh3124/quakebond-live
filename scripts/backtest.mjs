// Backtest: re-issue the book on the eve of seven real sequences, using only the earthquakes known then, and play the
// real events forward. Prices use the contract as issued; nothing is refitted during a sequence.
// Four versions: the tested or the published Indian ground-motion models, with the fitted ETAS or the generic
// Reasenberg-Jones aftershock model. ETAS was fitted to 1975-2015, so only the sequences from 2016 on are unseen by it.
// Output: data/backtest.json. Run: node scripts/backtest.mjs
import { isMainThread, parentPort } from 'node:worker_threads';
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';
import { REPLAYS } from '../js/replays.js';
import { catalogue, readJson, writeJson, pool, rnd } from './lib.mjs';
const DAY = H.DAY, etas = readJson('data/etas_fit.json').pricing, iso = (t) => new Date(t).toISOString().slice(0, 10);
const CONFIGS = { 'tested-etas': { gmpe: 'tested', clustering: 'etas', etas }, 'tested-rj': { gmpe: 'tested', clustering: 'rj' }, 'india-etas': { gmpe: 'india', clustering: 'etas', etas }, 'india-rj': { gmpe: 'india', clustering: 'rj' } };
if (!isMainThread) {
  const base = catalogue();
  parentPort.on('message', ({ i, key }) => {
    const p = REPLAYS[i], start = Date.parse(p.start + 'T00:00:00Z'), end = Date.parse(p.end + 'T00:00:00Z'), E = new Engine(base, CONFIGS[key]).build(start), inWin = (e) => e.t > start && e.t <= end, fb = E.book.find((x) => x.bond.id === p.focus).bond;
    // the mainshock: the largest event of the window within 500 km of the focus city
    const near = E.events.filter((e) => inWin(e) && H.distKm(e.lat, e.lon, fb.lat, fb.lon) <= 500), main = near.reduce((a, e) => (!a || e.mag > a.mag ? e : a), null);
    const bonds = E.book.map((x) => {
      const path = E.history(x, start, end, 1), px = (t) => E.valueAt(x, t).clean, low = path.reduce((a, q) => (q[1] < a[1] ? q : a), path[0]); let up = 0;
      for (let t = start; t <= end; t += 2 * DAY) up = Math.max(up, E.uplift(x, t));
      const after = E.uplift(x, main.t + 0.5 * DAY), fin = E.valueAt(x, end), pre = px(main.t - 1), drop = pre - low[1], back = drop > 0.05 && !fin.writedown ? path.find(([t, v]) => t > low[0] && v >= low[1] + drop / 2) : null;
      return { id: x.bond.id, A: rnd(x.terms.A, 4), E: rnd(x.terms.E, 4), pfl: rnd(x.terms.pfl, 5), spread: rnd(x.terms.spread * 1e4, 1), pre: rnd(pre, 2), day1: rnd(px(main.t + DAY), 2), day7: rnd(px(main.t + 7 * DAY), 2), low: rnd(low[1], 2), lowDate: iso(low[0]), end: rnd(fin.clean, 2), writedown: rnd(fin.writedown), index: rnd(near.filter((e) => e.mag >= H.MMIN).reduce((a, e) => Math.max(a, H.indexPGA(e, x.bond)), 0) / x.terms.A, 2), upliftDay: rnd(after, 2), upliftPeak: rnd(up, 2), halfBack: back ? rnd((back[0] - low[0]) / DAY, 1) : null, path: x.bond.id === p.focus ? path.map(([t, v]) => [Math.round((t - start) / DAY), rnd(v, 2)]) : undefined };
    });
    parentPort.postMessage({ i, key, bonds, m5: E.events.filter((e) => inWin(e) && e.mag >= H.MC).length, main: { t: iso(main.t), mag: main.m0 ?? main.mag, mw: rnd(main.mag, 2), lat: main.lat, lon: main.lon, place: main.place, km: Math.round(H.distKm(main.lat, main.lon, fb.lat, fb.lon)) } });
  });
} else {
  const res = await pool(import.meta.url, REPLAYS.flatMap((_, i) => Object.keys(CONFIGS).map((key) => ({ i, key }))));
  const replays = REPLAYS.map((p, i) => { const q = res.filter((r) => r.i === i); return { id: p.id, name: p.name, start: p.start, end: p.end, focus: p.focus, events: q[0].m5, mainshock: q[0].main, results: Object.fromEntries(Object.keys(CONFIGS).map((k) => [k, q.find((r) => r.key === k).bonds])) }; });
  writeJson('data/backtest.json', { configs: Object.keys(CONFIGS), etasTrainedTo: '2015-12-31', replays });
  console.table(replays.flatMap((p) => Object.entries(p.results).map(([k, bs]) => { const b = bs.find((x) => x.id === p.focus); return { seq: p.id, km: p.mainshock.km, bond: b.id, model: k, A: b.A, pfl: (b.pfl * 100).toFixed(2), bp: b.spread, pre: b.pre, day1: b.day1, low: b.low, end: b.end, w: b.writedown, 'idx/A': b.index, uplift: b.upliftDay, back: b.halfBack }; })));
  console.log('write-downs anywhere in the book:', replays.flatMap((p) => Object.entries(p.results).flatMap(([k, bs]) => bs.filter((b) => b.writedown > 0).map((b) => `${p.id}/${k}/${b.id} ${b.writedown}`))).join(', '));
}
