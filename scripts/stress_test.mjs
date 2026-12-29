// How far do the results of the trigger study (scripts/basis_study.mjs) depend on what it takes for granted? Each case changes one
// thing. Triggers are designed on 20,000 simulated years and scored on 20,000 others, for the five cities whose insured layer lies
// in the range of the damage curves (see basis_study.mjs) and three random seeds; the tree ensembles and the neural network are
// not repeated here. Output: data/stress_test.json. Run: node scripts/stress_test.mjs   (about 5 minutes on 4 cores)
import { isMainThread, parentPort } from 'node:worker_threads';
import * as H from '../js/hazard.js';
import * as R from '../js/risk.js';
import * as F from './front.mjs';
import { Engine, BOOK } from '../js/engine.js';
import { catalogue, loadBuildings, writeJson, mean, rnd, pool, CORE } from './lib.mjs';
const YEARS = 20000, SEEDS = 3, NEAR_FRONT = ['GAU', 'GTK', 'DDN', 'SXR'];
// name -> [label, { damage: scatter of the damage that a given shaking does, soil: scatter of the unknown ground under each station,
// km: radius of the insured area and of the stations, cut: no loss below the first step of the damage curves, front: fault in the
// design world and in the scoring world, only: cities }]
const CASES = {
  base: ['As in the trigger study', {}],
  damage30: ['The same shaking does 30% more or less damage from one earthquake to the next', { damage: 0.3 }], damage60: ['The same, 60% more or less', { damage: 0.6 }],
  soil: ['The ground under each station changes its recordings by an unknown 35%', { soil: 0.35 }],
  wide4: ['Insured houses spread over 50 km around the city, 4 stations', { km: 50 }], wide16: ['The same, 16 stations', { km: 50, stations: 16 }],
  cut: ['No loss from shaking below 0.05 g, where the damage curves begin', { cut: true }],
  baseFront: ['Four cities near the Himalayan front, as in the trigger study', { only: NEAR_FRONT }],
  front: ['The same with the front as a fault', { only: NEAR_FRONT, front: [1, 1] }], blind: ['The same, but the designer does not know the fault', { only: NEAR_FRONT, front: [0, 1] }],
};
if (!isMainThread) {
  const eng = new Engine(catalogue()).build(), B = F.budget(eng), c = F.CASES[0]; loadBuildings();
  parentPort.on('message', ({ id, name, seed }) => {
    const [, x] = CASES[name], { bond } = eng.book.find((b) => b.bond.id === id), pf = R.portfolio(bond, { seed: 700 + seed, ...(x.km ? { radiusKm: x.km } : {}) }), r = R.rng(31 * seed + 5), n = x.stations || 4, siteTerm = x.soil ? Array.from({ length: n }, () => x.soil * R.gauss(r)) : [];
    const sim = (k, world) => {
      let set = R.stochasticSet(eng.grid, [bond], eng.b.b, YEARS, 1000 * seed + k); if (x.front?.[world]) set = F.withFront(set, B, bond, c, B.rates[0], R.rng(7000 * seed + k));
      const ev = R.siteEvents(set, bond, { pf, stations: n, stationKm: x.km || 10, siteTerm: world ? siteTerm : [], cut: x.cut, seed: 1000 * seed + k + 1 });
      if (x.damage) { const s = Math.sqrt(Math.log(1 + x.damage ** 2)), q = R.rng(900 * seed + k); for (const v of ev) v.loss = Math.min(1, v.loss * Math.exp(s * R.gauss(q) - s * s / 2)); } return ev;
    };
    const s = R.basisStudy(sim(1, 0), sim(3, 1), YEARS, bond.pa, bond.pe); for (const q of Object.values(s.res)) delete q.pts; parentPort.postMessage({ id, name, seed, s });
  });
} else {
  const t0 = Date.now(), busy = { IMF: 3, GAU: 2, GTK: 2 }, jobs = Object.entries(CASES).flatMap(([name, [, x]]) => BOOK.filter(({ id }) => (x.only || CORE).includes(id)).flatMap(({ id }) => Array.from({ length: SEEDS }, (_, i) => ({ id, name, seed: i + 1 })))).sort((a, b) => (busy[b.id] || 0) - (busy[a.id] || 0)), all = await pool(import.meta.url, jobs), out = { years: YEARS, seeds: SEEDS, cases: {} };
  for (const [name, [label]] of Object.entries(CASES)) {
    const q = all.filter((m) => m.name === name), keys = Object.keys(q[0].s.res), avg = Object.fromEntries(keys.map((k) => [k, Object.fromEntries(['he', 'es', 'pfl', 'missShare', 'falseShare'].map((f) => [f, rnd(mean(q.map((m) => m.s.res[k][f])), 4)]))]));
    out.cases[name] = { label, cities: new Set(q.map((m) => m.id)).size, lossP: rnd(mean(q.map((m) => m.s.lossP)), 4), avg };
    console.log(name.padEnd(10), String(out.cases[name].cities).padStart(2), keys.map((k) => `${k} ${(100 * avg[k].he).toFixed(0)} (tail ${(100 * avg[k].es).toFixed(0)}, pays ${(100 * avg[k].pfl).toFixed(1)}%)`).join('  '), '| loss', (100 * out.cases[name].lossP).toFixed(2) + '%');
  }
  writeJson('data/stress_test.json', out); console.log(((Date.now() - t0) / 1000).toFixed(0), 's');
}
