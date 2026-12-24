// What does a wrong ground-motion model do to a bond? Two cases.
//   Modelled index:  the same formula sets the trigger and settles it, so an error cancels in the attachment probability. It
//                    only moves the trigger level (and breaks the link with real losses, see basis_study.mjs).
//   Recorded index:  the level is set with a model but reached by real shaking. If the model over-predicts, the level is too
//                    high, the bond pays less often than promised, and the sponsor overpays for it.
// Here the tested set plays the role of the real world. Output: data/gmpe_compare.json. Run: node scripts/compare_gmpe.mjs
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';
import { catalogue, writeJson, rnd, mean } from './lib.mjs';
const ev = catalogue(), eng = new Engine(ev).build(), KEYS = ['tested', 'global', 'india', 'generic'], RA = -Math.log(1 - 0.02), RE = -Math.log(1 - 0.005);
// expected annual payout fraction of a layer A..E on recorded shaking
const payout = (src, A, E, n = 12) => { let s = 0; for (let i = 0; i <= n; i++) s += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * H.exceedRate(src, A + ((E - A) * i) / n); return s / (3 * n); };
const rows = eng.book.map(({ bond: b }) => {
  const rec = Object.fromEntries(KEYS.map((k) => [k, H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: k, full: true })])), idx = Object.fromEntries(KEYS.map((k) => [k, H.siteSources(eng.grid, b.lat, b.lon, eng.b.b, { model: k })]));
  const row = { id: b.id, city: b.city, region: H.tectonicRegion(b.lat, b.lon), modelled: {}, recorded: {} };
  for (const k of KEYS) {
    const A = H.levelForRate(rec[k], RA), E = Math.max(A * 1.2, H.levelForRate(rec[k], RE)), elModel = payout(rec[k], A, E), elReal = payout(rec.tested, A, E);
    row.modelled[k] = { A: rnd(H.levelForRate(idx[k], RA), 4), E: rnd(H.levelForRate(idx[k], RE), 4) };
    row.recorded[k] = { A: rnd(A, 4), E: rnd(E, 4), pReal: rnd(1 - Math.exp(-H.exceedRate(rec.tested, A)), 5), elModel: rnd(elModel, 5), elReal: rnd(elReal, 5), multiple: rnd((3 * elModel) / elReal, 1) };
  }
  return row;
});
const geo = (f) => rnd(Math.exp(mean(rows.map((r) => Math.log(f(r))))), 2), active = rows.filter((r) => r.region === 'active');
const summary = Object.fromEntries(KEYS.slice(1).map((k) => [k, { levelRatioModelled: geo((r) => r.modelled[k].A / r.modelled.tested.A), levelRatioRecorded: geo((r) => r.recorded[k].A / r.recorded.tested.A), pReal: rnd(mean(rows.map((r) => r.recorded[k].pReal)), 4), pRealActive: rnd(mean(active.map((r) => r.recorded[k].pReal)), 4), multipleActive: rnd(Math.exp(mean(active.map((r) => Math.log(r.recorded[k].multiple)))), 1) }]));
writeJson('data/gmpe_compare.json', { promised: 0.02, exhaust: 0.005, multiple: 3, rows, summary });
console.table(rows.map((r) => ({ city: r.city, ...Object.fromEntries(KEYS.flatMap((k) => [[`mod ${k}`, r.modelled[k].A], [`rec ${k}`, r.recorded[k].A], [`P ${k} %`, rnd(r.recorded[k].pReal * 100, 2)]])), mult: r.recorded.india.multiple }))); console.table(summary);
