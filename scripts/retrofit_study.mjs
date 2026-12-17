// Topic B: is seismic retrofit of the RC building stock worth it, and how does it interact with a cat bond?
// For each city's synthetic 150-building portfolio (same model as the basis-risk study):
//  - expected annual loss (EAL) as built and after retrofitting pre-2016 buildings to current-code fragility;
//  - break-even retrofit cost = present value of the EAL reduction / building value (the most a retrofit
//    can cost, as a share of replacement value, and still pay for itself on direct building losses alone);
//  - share of buildings, and portfolio NPV, at assumed retrofit costs of 5 / 10 / 20 % of value;
//  - the tail: 1-in-100 and 1-in-250 portfolio loss, and the expected loss and premium of a risk-transfer
//    layer fixed in rupees (attaching at the as-built 1-in-50 loss, exhausting at the as-built 1-in-250 loss).
// Direct building damage only: no contents, downtime, injuries or deaths, so retrofit benefits are understated.
// Usage: node scripts/retrofit_study.mjs [years]   (writes data/retrofit_study.json)
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import * as R from '../js/risk.js';
import { Engine } from '../js/engine.js';

const ev = H.parseCatalogue(fs.readFileSync(new URL('../data/catalogue.csv', import.meta.url), 'utf8'));
const etas = JSON.parse(fs.readFileSync(new URL('../data/etas_fit.json', import.meta.url), 'utf8')).pricing;
const Y = +(process.argv[2] || 20000), HORIZON = 50, RATES = [0.04, 0.08, 0.12], COSTS = [0.05, 0.1, 0.2], MULTIPLE = 3;
const af = (r) => (1 - (1 + r) ** -HORIZON) / r;
const eng = new Engine(ev, { gmpe: 'india', clustering: 'etas', etas }).build();
const rp = (arr, T) => { const s = Float64Array.from(arr).sort().reverse(); return s[Math.max(0, Math.round(Y / T) - 1)]; };
const layerEL = (arr, a, e) => arr.reduce((acc, v) => acc + Math.min(Math.max(v - a, 0), e - a), 0) / arr.length;
const out = { generated: new Date().toISOString(), years: Y, horizon: HORIZON, rates: RATES, costs: COSTS, multiple: MULTIPLE, models: {} };
const sets = new Map(eng.book.map(({ bond }) => [bond.id, R.stochasticSet(eng.grid, [bond], eng.b.b, Y, 5)]));
// Central case: Indian GMPEs recalibrated to recorded PGA. Sensitivity: the published Indian GMPEs.
for (const gmpe of ['indiacal', 'india']) {
H.setGMPE(gmpe);
const cur = { cities: [], groups: {} }; out.models[gmpe] = cur;
const groupAcc = {};
console.log('==', gmpe);
for (const { bond } of eng.book) {
  const set = sets.get(bond.id);
  const res = R.retrofitLosses(set, bond);
  const { B, value } = res.pf;
  const eal = res.eal.reduce((a, v) => a + v, 0), ealR = res.ealRetro.reduce((a, v) => a + v, 0);
  const elig = B.map((q, i) => i).filter((i) => B[i].era < 2);
  const be = (r) => elig.map((i) => (af(r) * (res.eal[i] - res.ealRetro[i])) / B[i].value);
  const npv = {};
  for (const r of RATES) {
    const b = be(r);
    npv[r] = COSTS.map((c) => {
      const pos = elig.filter((_, k) => b[k] > c);
      const val = (ids) => ids.reduce((a, i) => a + af(r) * (res.eal[i] - res.ealRetro[i]) - c * B[i].value, 0);
      return { cost: c, sharePositive: pos.length / elig.length, npvTargeted: val(pos) / value, npvAll: val(elig) / value };
    });
  }
  const b8 = be(0.08).sort((a, b) => a - b);
  // Tail and risk transfer, layer fixed in rupees from the as-built distribution.
  const La = rp(res.yAsIs, 50), Le = rp(res.yAsIs, 250);
  const lay0 = layerEL(res.yAsIs, La, Le), lay1 = layerEL(res.yRetro, La, Le);
  const row = {
    id: bond.id, city: bond.city, nBuildings: B.length, nEligible: elig.length, value,
    ealPermille: (eal / value) * 1e3, ealRetroPermille: (ealR / value) * 1e3, ealCut: 1 - ealR / eal,
    pml100: rp(res.yAsIs, 100) / value, pml100Retro: rp(res.yRetro, 100) / value,
    pml250: rp(res.yAsIs, 250) / value, pml250Retro: rp(res.yRetro, 250) / value,
    breakEven8: { p25: b8[Math.floor(b8.length * 0.25)], p50: b8[Math.floor(b8.length * 0.5)], p75: b8[Math.floor(b8.length * 0.75)], max: b8[b8.length - 1] },
    npv,
    layer: { attach: La / value, exhaust: Le / value, elAsIs: lay0 / (Le - La), elRetro: lay1 / (Le - La), premiumAsIs: (MULTIPLE * lay0) / value, premiumRetro: (MULTIPLE * lay1) / value,
      // Present value at 8 % of the premium saved on the layer, as a share of portfolio value.
      pvPremiumSaving8: (af(0.08) * MULTIPLE * (lay0 - lay1)) / value },
  };
  cur.cities.push(row);
  // Break-even by building group (8 %), pooled across cities.
  elig.forEach((i) => {
    const q = B[i], k = [`era:${q.era === 0 ? 'pre-2002' : '2002–2016'}`, `soil:${['rock/stiff', 'medium', 'soft'][q.soil]}`, `irregular:${q.irr ? 'yes' : 'no'}`, `height:${q.st <= 3 ? '1–3' : q.st <= 7 ? '4–7' : '8+'}`];
    const v = (af(0.08) * (res.eal[i] - res.ealRetro[i])) / q.value;
    for (const g of k) { (groupAcc[g] ||= []).push(v); }
    (groupAcc[`city:${bond.id}`] ||= []).push(v);
  });
  console.log(bond.id, `EAL ${row.ealPermille.toFixed(2)}‰ → ${row.ealRetroPermille.toFixed(2)}‰ (−${(row.ealCut * 100).toFixed(0)}%)`,
    `PML100 ${(row.pml100 * 100).toFixed(1)}% → ${(row.pml100Retro * 100).toFixed(1)}%`, `BE8 median ${(row.breakEven8.p50 * 100).toFixed(1)}% p75 ${(row.breakEven8.p75 * 100).toFixed(1)}%`,
    `layer EL ${(row.layer.elAsIs * 100).toFixed(2)}% → ${(row.layer.elRetro * 100).toFixed(2)}%`, `NPV@8%,10% targeted ${(row.npv[0.08][1].npvTargeted * 1e3).toFixed(2)}‰ share+ ${(row.npv[0.08][1].sharePositive * 100).toFixed(0)}%`);
}
for (const [g, v] of Object.entries(groupAcc)) {
  const s = v.slice().sort((a, b) => a - b);
  cur.groups[g] = { n: s.length, mean: s.reduce((a, x) => a + x, 0) / s.length, p50: s[Math.floor(s.length / 2)], p90: s[Math.floor(s.length * 0.9)], share10: s.filter((x) => x > 0.1).length / s.length };
}
console.log(Object.entries(cur.groups).filter(([g]) => !g.startsWith('city')).map(([g, v]) => `${g} n${v.n} mean ${(v.mean * 100).toFixed(1)}% p90 ${(v.p90 * 100).toFixed(1)}% >10%: ${(v.share10 * 100).toFixed(0)}%`).join('\n'));
}
H.setGMPE('generic');
fs.writeFileSync(new URL('../data/retrofit_study.json', import.meta.url), JSON.stringify(out, null, 1));
