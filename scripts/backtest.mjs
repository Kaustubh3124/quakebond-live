// Backtest: re-issue the book on the eve of each replay sequence (catalogue known then),
// play the real USGS events forward, and record price paths under each model choice.
// Usage: node scripts/backtest.mjs   (needs network to earthquake.usgs.gov; writes data/backtest.json)
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';
import { REPLAYS } from '../js/replays.js';
import * as Feed from '../js/feed.js';

const DAY = H.DAY;
const base = H.parseCatalogue(fs.readFileSync(new URL('../data/catalogue.csv', import.meta.url), 'utf8'));
const etasFit = JSON.parse(fs.readFileSync(new URL('../data/etas_fit.json', import.meta.url), 'utf8')).pricing;
const CONFIGS = {
  'generic-rj': { gmpe: 'generic', clustering: 'rj' },
  'generic-etas': { gmpe: 'generic', clustering: 'etas', etas: etasFit },
  'india-rj': { gmpe: 'india', clustering: 'rj' },
  'india-etas': { gmpe: 'india', clustering: 'etas', etas: etasFit },
};
const r2 = (v) => +v.toFixed(2), iso = (t) => new Date(t).toISOString().slice(0, 10);

const out = { generated: new Date().toISOString(), configs: Object.keys(CONFIGS), replays: [] };
for (const p of REPLAYS) {
  const start = Date.parse(p.start + 'T00:00:00Z'), end = Date.parse(p.end + 'T00:00:00Z');
  let extra = [];
  try { extra = await Feed.query(start - 2 * DAY, end + DAY, 4.5); } catch (e) { console.warn(p.id, 'FDSN failed, snapshot only:', e.message); }
  const inWin = (e) => e.t > start && e.t <= end;
  const rec = { id: p.id, name: p.name, start: p.start, end: p.end, focus: p.focus, fdsnEvents: extra.length, results: {} };
  for (const [key, cfg] of Object.entries(CONFIGS)) {
    const E = new Engine(base, cfg); E.merge(extra); E.build(start);
    // The named mainshock: the largest event in the window within 500 km of the focus bond.
    const fb = E.book.find((x) => x.bond.id === p.focus).bond;
    const main = E.events.filter((e) => inWin(e) && H.distKm(e.lat, e.lon, fb.lat, fb.lon) <= 500).reduce((a, e) => (!a || e.mag > a.mag ? e : a), null);
    rec.mainshock = main && { t: iso(main.t), mag: main.mag, lat: main.lat, lon: main.lon, place: main.place };
    const bonds = E.book.map((x) => {
      const path = E.history(x, start, end, 1), px = (t) => E.valueAt(x, t).clean;
      let lo = path[0], peakUp = 0;
      for (const q of path) if (q[1] < lo[1]) lo = q;
      for (let t = start; t <= end; t += 2 * DAY) peakUp = Math.max(peakUp, E.uplift(x, t));
      const pre = main ? px(main.t - 1) : path[0][1], post1 = main ? px(main.t + DAY) : pre, post7 = main ? px(main.t + 7 * DAY) : pre;
      const fin = E.valueAt(x, end), drop = pre - lo[1];
      let half = null; // days from the low until half of the non-writedown drop is recovered
      if (drop > 0.05 && fin.writedown === 0) { const tgt = lo[1] + drop / 2; const q = path.find(([t, v]) => t > lo[0] && v >= tgt); half = q ? r2((q[0] - lo[0]) / DAY) : null; }
      return {
        id: x.bond.id, A: +x.terms.A.toFixed(4), issueSpreadBp: Math.round(x.terms.spread * 1e4),
        pre: r2(pre), post1d: r2(post1), post7d: r2(post7), low: r2(lo[1]), lowDate: iso(lo[0]), end: r2(fin.clean),
        writedown: r2(fin.writedown), maxIndexOverA: r2(E.events.filter((e) => inWin(e) && e.mag >= H.MC).reduce((a, e) => Math.max(a, H.indexPGA(e, x.bond) / x.terms.A), 0)),
        peakUplift30d: r2(peakUp), halfRecoveryDays: half,
        path: path.filter((_, i) => i % 2 === 0).map(([t, v]) => [Math.round((t - start) / DAY), r2(v)]),
      };
    });
    rec.results[key] = bonds;
    const f = bonds.find((b) => b.id === p.focus);
    console.log(p.id.padEnd(8), key.padEnd(13), `focus ${f.id} pre ${f.pre} +1d ${f.post1d} low ${f.low} end ${f.end} w ${f.writedown} idx/A ${f.maxIndexOverA} upl ${f.peakUplift30d} half ${f.halfRecoveryDays}`);
  }
  out.replays.push(rec);
}
fs.writeFileSync(new URL('../data/backtest.json', import.meta.url), JSON.stringify(out));
console.log('wrote data/backtest.json', (fs.statSync(new URL('../data/backtest.json', import.meta.url)).size / 1024).toFixed(0), 'KB');
