// Compare trigger levels and spreads under the generic and Indian GMPEs.
// Usage: node scripts/compare_gmpe.mjs  (writes data/gmpe_compare.json)
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';

const ev = H.parseCatalogue(fs.readFileSync(new URL('../data/catalogue.csv', import.meta.url), 'utf8'));
// Observed PGA with sources; null where no single citable record was found.
const scen = [
  ['Gorkha 2015 at Kathmandu (KATNP, soil)', 7.8, 28.23, 84.73, 8.2, 27.70, 85.32, 0.16, 'USGS NetQuakes station NQ.KATNP (pubs.usgs.gov/publication/70160353)'],
  ['Gorkha 2015 at Kathmandu (KTP, rock)', 7.8, 28.23, 84.73, 8.2, 27.68, 85.27, 0.25, 'Takai et al. (2016), Earth Planets Space: 241 cm/s2 EW at rock site KTP'],
  ['Bhuj 2001 at Ahmedabad (Passport Office)', 7.7, 23.42, 70.23, 16, 23.02, 72.57, 0.11, 'Only strong-motion record of the event; EERI/NICEE reconnaissance'],
  ['Sikkim 2011 at Gangtok', 6.9, 27.73, 88.16, 50, 27.33, 88.61, null, 'no single citable record used'],
];
const out = { generated: new Date().toISOString(), checks: [], bonds: [] };
for (const [name, M, la, lo, d, sla, slo, obs, source] of scen) {
  const repi = H.distKm(la, lo, sla, slo), row = { name, M, repiKm: +repi.toFixed(1), observedG: obs, source };
  for (const k of Object.keys(H.GMPES)) row[k] = +Math.exp(H.gm(M, repi, d, la, lo, k)).toFixed(3);
  out.checks.push(row);
}
const res = {};
for (const k of Object.keys(H.GMPES)) { H.setGMPE(k); res[k] = new Engine(ev, { gmpe: k }).build(); }
H.setGMPE('generic');
res.generic.book.forEach((x, i) => {
  const y = res.india.book[i], f = (t) => ({ A: +t.A.toFixed(4), E: +t.E.toFixed(4), el: +t.el.toFixed(5), spread: +t.longRunSpread.toFixed(5), issueSpread: +t.spread.toFixed(5) });
  out.bonds.push({ id: x.bond.id, city: x.bond.city, region: H.tectonicRegion(x.bond.lat, x.bond.lon), generic: f(x.terms), india: f(y.terms) });
});
fs.writeFileSync(new URL('../data/gmpe_compare.json', import.meta.url), JSON.stringify(out, null, 1));
console.table(out.checks.map(({ source, ...r }) => r));
console.table(out.bonds.map((b) => ({ id: b.id, reg: b.region, A_gen: b.generic.A, A_ind: b.india.A, E_gen: b.generic.E, E_ind: b.india.E, s_gen: (b.generic.spread * 1e4).toFixed(0), s_ind: (b.india.spread * 1e4).toFixed(0), el_gen: b.generic.el, el_ind: b.india.el })));
