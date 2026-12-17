// Basis risk of each trigger design for every bond, under both GMPEs and both loss models.
// Repeated over several random seeds; reports the mean and standard deviation across seeds.
// Usage: node scripts/basis_study.mjs [seeds]   (writes data/basis_study.json)
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import * as R from '../js/risk.js';
import { Engine } from '../js/engine.js';

const ev = H.parseCatalogue(fs.readFileSync(new URL('../data/catalogue.csv', import.meta.url), 'utf8'));
const Y = 20000, SEEDS = Array.from({ length: +(process.argv[2] || 5) }, (_, i) => 5 + 101 * i);
const out = { generated: new Date().toISOString(), years: Y, seeds: SEEDS, results: [] };
const ms = (a) => { const m = a.reduce((x, v) => x + v, 0) / a.length; return { mean: +m.toFixed(3), sd: a.length > 1 ? +Math.sqrt(a.reduce((x, v) => x + (v - m) ** 2, 0) / (a.length - 1)).toFixed(3) : 0 }; };
// Configs: index and shaking from the same model (generic, india), and the mis-specified case where the
// contract index uses the published Indian GMPEs but real shaking follows the recalibrated model.
for (const [gmpe, truth] of [['generic', null], ['india', null], ['india', 'indiacal']]) {
  const eng = new Engine(ev, { gmpe }).build();
  for (const { bond } of eng.book) {
    const sets = SEEDS.map((sd) => R.stochasticSet(eng.grid, [bond], eng.b.b, Y, sd));
    for (const lossModel of ['composite', 'portfolio']) {
      const studies = sets.map((set, i) => R.basisStudy(R.siteEvents(set, bond, { lossModel, seed: 11 + i, truth }), Y, bond.pa, bond.pe));
      const s = studies[0];
      const row = { gmpe, truth: truth || gmpe, lossModel, id: bond.id, city: bond.city, events: s.events, layer: [+s.La.toFixed(5), +s.Le.toFixed(5)] };
      for (const k of Object.keys(s.res)) {
        const col = (f) => ms(studies.map((st) => f(st.res[k])));
        const he = col((v) => v.he), heTest = col((v) => v.heTest);
        row[k] = { he: he.mean, heSd: he.sd, heTest: heTest.mean, heTestSd: heTest.sd, corr: col((v) => v.corr).mean, missPer100: +(col((v) => v.miss).mean * 100).toFixed(2), falsePer100: +(col((v) => v.fals).mean * 100).toFixed(2) };
      }
      out.results.push(row);
      console.log(gmpe.padEnd(8), (truth || '').padEnd(9), lossModel.padEnd(10), bond.id, Object.keys(s.res).map((k) => `${k} ${(row[k].heTest * 100).toFixed(0)}±${(row[k].heTestSd * 100).toFixed(0)}`).join('  '));
    }
  }
}
fs.writeFileSync(new URL('../data/basis_study.json', import.meta.url), JSON.stringify(out, null, 1));
