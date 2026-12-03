// Basis risk of each trigger design for every bond, under both GMPEs and both loss models.
// Usage: node scripts/basis_study.mjs   (writes data/basis_study.json)
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import * as R from '../js/risk.js';
import { Engine } from '../js/engine.js';

const ev = H.parseCatalogue(fs.readFileSync(new URL('../data/catalogue.csv', import.meta.url), 'utf8'));
const Y = 20000, out = { generated: new Date().toISOString(), years: Y, seed: 5, results: [] };
for (const gmpe of ['generic', 'india']) {
  const eng = new Engine(ev, { gmpe }).build();
  for (const { bond } of eng.book) {
    const set = R.stochasticSet(eng.grid, [bond], eng.b.b, Y, 5);
    for (const lossModel of ['composite', 'portfolio']) {
      const s = R.basisStudy(R.siteEvents(set, bond, { lossModel }), Y, bond.pa, bond.pe);
      const row = { gmpe, lossModel, id: bond.id, city: bond.city, events: s.events, layer: [+s.La.toFixed(5), +s.Le.toFixed(5)] };
      for (const [k, v] of Object.entries(s.res)) row[k] = { he: +v.he.toFixed(3), heTest: +v.heTest.toFixed(3), corr: +v.corr.toFixed(3), missPer100: +(v.miss * 100).toFixed(2), falsePer100: +(v.fals * 100).toFixed(2) };
      out.results.push(row);
      console.log(gmpe.padEnd(8), lossModel.padEnd(10), bond.id, Object.keys(s.res).map((k) => `${k} ${(row[k].he * 100).toFixed(0)}/${(row[k].heTest * 100).toFixed(0)}`).join('  '));
    }
  }
}
fs.writeFileSync(new URL('../data/basis_study.json', import.meta.url), JSON.stringify(out, null, 1));
