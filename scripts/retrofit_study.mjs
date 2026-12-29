// Does strengthening concrete-frame houses pay for itself, and what does it do for a cat bond?
//   Part 1  Expected annual loss of each concrete-frame class, as built (GEM class CDL) and strengthened to moderate or
//           high ductility (CDM, CDH), by integrating the vulnerability curve over the full hazard curve. The break-even
//           cost is the most a retrofit may cost, as a share of the building's replacement cost, and still pay for itself:
//           present value over 50 years of the avoided damage, and of the avoided damage plus avoided deaths.
//           The curves begin at 0.05 g, and so does the integral. `below` is what the break-even cost would gain if damage
//           fell linearly from there to zero, as in the simulated portfolios.
//   Part 2  The same upgrade applied to every concrete frame of a simulated city portfolio (54% of its value): what happens
//           to rare losses and to the cost of a fixed layer of risk transfer.
// Deaths are valued at US$ 420,000, the average value of a statistical life in lower-middle-income countries (Viscusi &
// Masterman 2017). Occupants present at any time are taken as 65% of residents (assumption). Downtime is not counted.
// Output: data/retrofit_study.json. Run: node scripts/retrofit_study.mjs
import { isMainThread, parentPort } from 'node:worker_threads';
import * as H from '../js/hazard.js';
import * as R from '../js/risk.js';
import { Engine, BOOK } from '../js/engine.js';
import { catalogue, loadBuildings, writeJson, pool, mean, rnd } from './lib.mjs';
const YEARS = 20000, SEEDS = 4, HORIZON = 50, RATES = [0.04, 0.08, 0.12], VSL = 420000, PRESENT = 0.65, MODELS = ['tested', 'alt', 'india', 'careful'], LEVELS = ['moderate', 'high'], MULTIPLE = 3;
const af = (r) => (1 - (1 + r) ** -HORIZON) / r;
const WEAK = Array.from({ length: 41 }, (_, i) => R.GRID.first * 100 ** (i / 40 - 1)); // 0.0005 to 0.05 g
const below = (lr, lam) => WEAK.slice(1).reduce((a, x, i) => a + ((lam[i] - lam[i + 1]) * lr[0] * (x + WEAK[i])) / 2 / R.GRID.first, 0);
if (!isMainThread) {
  const eng = new Engine(catalogue()).build(), B = loadBuildings(), RC = B.filter((c) => c.up.moderate);
  parentPort.on('message', ({ id, model, seed }) => {
    const { bond } = eng.book.find((x) => x.bond.id === id);
    if (model) { // part 1
      const lam = R.SOILS.map(([, vs30]) => [0, 1, 2, 3].map((im) => R.hazardCurve(eng.grid, bond, eng.b.b, { im, vs30, model })));
      const weak = model === 'tested' ? R.SOILS.map(([, vs30]) => [0, 1, 2, 3].map((im) => { const src = H.siteSources(eng.grid, bond.lat, bond.lon, eng.b.b, { im, model, full: true, rmax: 300, vs30 }); return WEAK.map((x) => H.exceedRate(src, x)); })) : null;
      const cells = RC.flatMap((c) => R.SOILS.map(([w, vs30], s) => {
        const ann = (v) => ({ loss: R.annualLoss(v.lr, lam[s][v.im]) * (1 + c.contents), death: R.annualLoss(v.fatal, lam[s][v.im]) }), base = ann(c), perCost = (c.occupantsPerM2 * PRESENT) / c.costPerM2;
        return { w: w * c.share, label: c.label, vs30, base: base.loss, deaths: base.death * PRESENT, below: weak ? (below(c.lr, weak[s][c.im]) - below(c.up.high.lr, weak[s][c.up.high.im])) * (1 + c.contents) : 0, ...Object.fromEntries(LEVELS.map((l) => { const u = ann(c.up[l]); return [l, { loss: u.loss, dLoss: base.loss - u.loss, dLives: (base.death - u.death) * perCost * VSL }]; })) };
      })), W = cells.reduce((a, c) => a + c.w, 0), avg = (f) => cells.reduce((a, c) => a + c.w * f(c), 0) / W;
      parentPort.postMessage({ id, model, r: { eal: avg((c) => c.base), below: avg((c) => c.below), deathsPerMillion: avg((c) => c.deaths) * 1e6, levels: Object.fromEntries(LEVELS.map((l) => [l, { eal: avg((c) => c[l].loss), dLoss: avg((c) => c[l].dLoss), dLives: avg((c) => c[l].dLives) }])), cells: cells.map((c) => ({ label: c.label, vs30: c.vs30, w: c.w / W, base: c.base, moderate: [c.moderate.dLoss, c.moderate.dLives], high: [c.high.dLoss, c.high.dLives] })) } });
    } else { // part 2: common random numbers for the three versions of the portfolio
      const pf = R.portfolio(bond, { seed: 700 + seed }), set = R.stochasticSet(eng.grid, [bond], eng.b.b, YEARS, 1000 * seed + 7), out = {};
      for (const l of ['asBuilt', ...LEVELS]) { const p = l === 'asBuilt' ? pf : pf.map((q) => (q.c.up[l] ? { ...q, c: { ...q.c, im: q.c.up[l].im, lr: q.c.up[l].lr } } : q)), y = new Float64Array(YEARS); for (const v of R.siteEvents(set, bond, { pf: p, seed: seed + 50, ims: 4, stations: 1 })) y[v.year] += v.loss; out[l] = y; }
      const rp = (y, T) => Float64Array.from(y).sort().reverse()[Math.round(YEARS / T) - 1], La = rp(out.asBuilt, 50), Le = rp(out.asBuilt, 250), layer = (y) => y.reduce((a, v) => a + Math.min(Math.max(v - La, 0), Le - La), 0) / YEARS / (Le - La);
      parentPort.postMessage({ id, seed, r: Object.fromEntries(Object.entries(out).map(([l, y]) => [l, { eal: y.reduce((a, v) => a + v, 0) / YEARS, loss100: rp(y, 100), loss250: rp(y, 250), layerEL: layer(y) }])), La, Le });
    }
  });
} else {
  const jobs = [...BOOK.flatMap(({ id }) => Array.from({ length: SEEDS }, (_, i) => ({ id, seed: i + 1 }))), ...MODELS.flatMap((model) => BOOK.map(({ id }) => ({ id, model })))], t0 = Date.now(), res = await pool(import.meta.url, jobs);
  const R3 = (v, d = 7) => rnd(v, d), models = Object.fromEntries(MODELS.map((m) => [m, BOOK.map(({ id, city }) => { const { r } = res.find((x) => x.id === id && x.model === m); return { id, city, eal: R3(r.eal), ...(m === 'tested' ? { below: rnd(af(0.08) * r.below, 5) } : {}), deathsPerMillion: rnd(r.deathsPerMillion, 2), levels: Object.fromEntries(LEVELS.map((l) => { const q = r.levels[l]; return [l, { eal: R3(q.eal), cut: rnd(1 - q.eal / r.eal, 3), breakEven: Object.fromEntries(RATES.map((d) => [d, [rnd(af(d) * q.dLoss, 5), rnd(af(d) * (q.dLoss + q.dLives), 5)]])) }]; })) }; })]));
  // best and worst cases among class x soil x city, at 8%
  const cells = BOOK.flatMap(({ id, city }) => res.find((x) => x.id === id && x.model === 'tested').r.cells.map((c) => ({ city, label: c.label, vs30: c.vs30, w: c.w, damage: af(0.08) * c.high[0], withLives: af(0.08) * (c.high[0] + c.high[1]) }))), share = (f, t) => rnd(cells.filter((c) => f(c) > t).length / cells.length, 3);
  const top = cells.slice().sort((a, b) => b.withLives - a.withLives).slice(0, 8).map((c) => ({ ...c, w: undefined, damage: rnd(c.damage, 4), withLives: rnd(c.withLives, 4) }));
  const bond = BOOK.map(({ id, city }) => { const x = res.filter((q) => q.id === id && q.seed), av = (f) => mean(x.map(f)), o = { id, city, La: rnd(av((q) => q.La), 5), Le: rnd(av((q) => q.Le), 5) }; for (const l of ['asBuilt', ...LEVELS]) o[l] = { eal: R3(av((q) => q.r[l].eal)), loss100: rnd(av((q) => q.r[l].loss100), 5), loss250: rnd(av((q) => q.r[l].loss250), 5), layerEL: rnd(av((q) => q.r[l].layerEL), 5) }; o.layerCut = Object.fromEntries(LEVELS.map((l) => [l, rnd(1 - o[l].layerEL / o.asBuilt.layerEL, 3)])); o.premiumPV8 = Object.fromEntries(LEVELS.map((l) => [l, rnd(af(0.08) * MULTIPLE * (o.asBuilt.layerEL - o[l].layerEL) * (o.Le - o.La), 5)])); return o; });
  writeJson('data/retrofit_study.json', { horizon: HORIZON, rates: RATES, vsl: VSL, present: PRESENT, multiple: MULTIPLE, years: YEARS, seeds: SEEDS, models, cells: { n: cells.length, damageOver5: share((c) => c.damage, 0.05), livesOver5: share((c) => c.withLives, 0.05), livesOver15: share((c) => c.withLives, 0.15), livesOver30: share((c) => c.withLives, 0.3), top }, bond });
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s; break-even cost as % of building value at 8%: damage only / with lives`);
  console.table(BOOK.map(({ city }, i) => ({ city, 'EAL ‰': rnd(models.tested[i].eal * 1e3, 3), 'deaths/M/yr': models.tested[i].deathsPerMillion, ...Object.fromEntries(MODELS.flatMap((m) => LEVELS.map((l) => [`${m} ${l}`, models[m][i].levels[l].breakEven[0.08].map((v) => (v * 100).toFixed(2)).join(' / ')]))) })));
  console.table(bond.map((b) => ({ city: b.city, 'loss250 %': [b.asBuilt, b.moderate, b.high].map((q) => (q.loss250 * 100).toFixed(2)).join(' > '), 'layer EL %': [b.asBuilt, b.moderate, b.high].map((q) => (q.layerEL * 100).toFixed(2)).join(' > '), cut: b.layerCut.high, 'PV premium saved %': (b.premiumPV8.high * 100).toFixed(2) }))); console.log({ damageOver5: share((c) => c.damage, 0.05), livesOver5: share((c) => c.withLives, 0.05), livesOver15: share((c) => c.withLives, 0.15) }); console.table(top);
}
