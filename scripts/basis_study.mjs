// Which trigger design hedges a city's building losses best, and what happens when the bond is designed with a wrong
// ground-motion model? Every trigger is designed on 20,000 simulated years and scored on 20,000 others, for several random
// seeds. Machine-learning triggers are trained by scripts/ml_triggers.py on the same design years, with the right model and
// with the wrong ones. Output: data/basis_study.json. Run: node scripts/basis_study.mjs [seeds] [cases]
// (about 20 minutes on 4 cores; with a list like n1,n2 only these cases are run and written into the file)
//
// The averages (avg) cover the CORE cities: those where the insured layer, up to its upper end, lies in the range of the damage
// curves. In the other cities even the 1-in-200-year loss is smaller than the curves' first value (at 0.05 g), so the layer
// there follows our straight line from that value to zero and not published damage. Their average is kept apart (quiet).
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as R from '../js/risk.js';
import { Engine, BOOK } from '../js/engine.js';
import { catalogue, loadBuildings, writeJson, mean, rnd, CORE } from './lib.mjs';

const YEARS = +(process.env.YEARS || 20000);
// name -> [label, options of the design world, options of the scoring world, extra]
const CASES = {
  base: ['Right model, 4 stations', {}, {}],
  wrong: ['Trigger and loss layer from the published Indian model', { truth: 'india', contract: 'india' }, { truth: 'tested', contract: 'india' }],
  wrongtrig: ['Trigger only from the published Indian model', { truth: 'india', contract: 'india' }, { truth: 'tested', contract: 'india' }, { trueLayer: true }],
  careful: ['Trigger and loss layer, Indian model within its range only', { truth: 'careful', contract: 'careful' }, { truth: 'tested', contract: 'careful' }],
  carefultrig: ['Trigger only, Indian model within its range only', { truth: 'careful', contract: 'careful' }, { truth: 'tested', contract: 'careful' }, { trueLayer: true }],
  slight: ['Trigger and loss layer from the second model set', { truth: 'alt', contract: 'alt' }, { truth: 'tested', contract: 'alt' }],
  n1: ['1 station', { stations: 1 }, { stations: 1 }], n2: ['2 stations', { stations: 2 }, { stations: 2 }], n8: ['8 stations', { stations: 8 }, { stations: 8 }], n16: ['16 stations', { stations: 16 }, { stations: 16 }],
  outage: ['4 stations, each fails 1 time in 4', { outage: 0.25 }, { outage: 0.25 }],
  patchy: ['Shaking correlated over 8.5 km, not 40.7 km', { clustered: false }, { clustered: false }],
  mapwrong: ['Same, but the map assumes 40.7 km', { clustered: false, mapClustered: true }, { clustered: false, mapClustered: true }],
  struct: ['Structure 70% of building value', {}, {}, { split: 0.7 }], nonstruct: ['Structure 30% of building value', {}, {}, { split: 0.3 }],
  remote: ['Layer: 1-in-100 to 1-in-500 years', {}, {}, { pa: 0.01, pe: 0.002 }],
};
const FULL = ['base', 'wrong', 'wrongtrig', 'slight', 'careful', 'carefultrig']; // run with every seed and with the ML triggers; the others with two seeds
const DATA = { base: 'base', wrong: 'wrong', wrongtrig: 'wrong', careful: 'careful', carefultrig: 'careful', slight: 'slight' }; // "…trig" is the same simulation as the case without "trig"; only the loss layer differs
const TWIN = { wrong: 'wrongtrig', careful: 'carefultrig' }, SIDE_SEEDS = 3; // seeds of the cases without the ML triggers

if (!isMainThread) {
  const eng = new Engine(catalogue()).build(); let split = null;
  parentPort.on('message', ({ id, name, seed, dir, tune }) => {
    const [, d, t, x = {}] = CASES[name], want = x.split ?? 0.5; if (split !== want) { loadBuildings({ split: want }); split = want; }
    const { bond } = eng.book.find((b) => b.bond.id === id), pf = R.portfolio(bond, { seed: 700 + seed }), sim = (o, k) => R.siteEvents(R.stochasticSet(eng.grid, [bond], eng.b.b, YEARS, 1000 * seed + k), bond, { ...o, pf, seed: 1000 * seed + k + 1 });
    const D = sim(d, 1), S = sim(t, 3), study = (trueLayer) => R.basisStudy(D, S, YEARS, x.pa ?? bond.pa, x.pe ?? bond.pe, { trueLayer }), s = study(false), out = [{ id, name, seed, s, tune }];
    if (dir) { // data for the machine-learning models
      const line = (v, w) => [w, v.year, v.loss.toPrecision(6), Math.min(1, Math.max(0, (v.loss - s.La) / (s.Le - s.La))).toFixed(5), Math.log(v.point).toFixed(4), ...v.rec.map((r) => r.toFixed(4)), v.M.toFixed(3), Math.log(v.dr + 10).toFixed(4), v.depth.toFixed(1)].join(',');
      fs.writeFileSync(path.join(dir, `${tune ? 'TUNE_' : ''}${name}_${id}_${seed}.csv`), ['set,year,loss,layer,point,r1,r2,r3,r4,M,lnd,depth', ...D.map((v) => line(v, 0)), ...S.map((v) => line(v, 1))].join('\n'));
    }
    if (TWIN[name]) out.push({ id, name: TWIN[name], seed, s: study(true) });
    for (const m of out) for (const r of Object.values(m.s.res)) delete r.pts;
    parentPort.postMessage(out);
  });
} else {
  const N = +(process.argv[2] || 5), only = process.argv[3]?.split(','), names = Object.keys(CASES).filter((k) => !only || only.includes(k)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'basis-')), t0 = Date.now(), jobs = [], all = [];
  for (const name of names) if (!Object.values(TWIN).includes(name)) for (const { id } of BOOK) if (FULL.includes(name) || CORE.includes(id)) for (let seed = 1; seed <= (FULL.includes(name) ? N : Math.min(SIDE_SEEDS, N)); seed++) jobs.push({ id, name, seed, dir: DATA[name] === name ? dir : null });
  if (!only) jobs.push({ id: 'GAU', name: 'base', seed: 99, dir, tune: true }); // for choosing ML hyper-parameters only
  const busy = { IMF: 3, GAU: 2, GTK: 2, SXR: 1, DDN: 1 }; jobs.sort((a, b) => (busy[b.id] || 0) - (busy[a.id] || 0)); // long jobs first
  await Promise.all(Array.from({ length: Math.min(os.cpus().length, 8) }, () => new Promise((done, fail) => {
    const w = new Worker(new URL(import.meta.url)), next = () => { const j = jobs.shift(); if (j) w.postMessage(j); else { w.terminate(); done(); } };
    w.on('message', (ms) => { all.push(...ms.filter((m) => !m.tune)); next(); }); w.on('error', fail); next();
  })));
  all.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id) || a.seed - b.seed); // not the order in which the workers finished
  console.log(`${all.length} simulations in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  // tree ensembles and a neural network, trained on the design years only
  if (only?.some((k) => DATA[k])) throw new Error('cases with machine learning need the full run');
  if (!only) execFileSync('python3', [new URL('ml_triggers.py', import.meta.url).pathname, dir], { stdio: 'inherit' });
  const old = only ? JSON.parse(fs.readFileSync(new URL('../data/basis_study.json', import.meta.url))) : null, info = old ? old.ml : JSON.parse(fs.readFileSync(path.join(dir, 'info.json')));
  for (const m of all.filter((q) => DATA[q.name])) {
    const [head, ...rows] = fs.readFileSync(path.join(dir, `${DATA[m.name]}_${m.id}_${m.seed}.out.csv`), 'utf8').trim().split('\n').map((l) => l.split(',')), ev = rows.map((r) => Object.fromEntries(head.map((h, i) => [h, +r[i]]))), b = BOOK.find((q) => q.id === m.id);
    const D = ev.filter((v) => !v.set), S = ev.filter((v) => v.set), d = R.designTriggers(D, YEARS, b.pa, b.pe, { keys: ['gbm', 'rf', 'nn'] }); d.layer = { A: m.s.La, E: m.s.Le }; // the layer of the other triggers
    for (const k of ['best_all', 'best_src']) d.trig[k] = { A: 0, E: 1, fn: (v) => v[k] }; // these predict the payout itself
    const s = R.scoreTriggers(S, YEARS, d); if (Math.abs(s.lossP - m.s.lossP) * YEARS > 2 || Math.abs(s.lossEL / m.s.lossEL - 1) > 1e-4) throw new Error(`${m.name} ${m.id} ${m.seed}: the learned triggers face other losses than the rest`);
    for (const r of Object.values(s.res)) delete r.pts; Object.assign(m.s.res, s.res);
  }
  fs.rmSync(dir, { recursive: true });

  // mean over seeds, spread between seeds, and the mean over cities with its Monte Carlo standard error
  loadBuildings(); const first = R.buildings().reduce((a, c) => a + c.share * c.lr[0], 0); // mean loss ratio at the first step of the curves
  const F = ['he', 'corr', 'pfl', 'el', 'missShare', 'falseShare', 'es', 'miss', 'fals'], // the last two are shares of all years, so averages of them can be compared (tests/triggers.test.mjs)
     out = { years: YEARS, seeds: N, ml: info, core: CORE, first: rnd(first, 6), cases: {} };
  if (old && (old.seeds !== N || old.years !== YEARS)) throw new Error('other seeds or years than in the file');
  for (const [name, [label]] of Object.entries(CASES)) {
    if (!names.includes(name)) { if (old.cases[name]) out.cases[name] = old.cases[name]; continue; }
    const rs = all.filter((m) => m.name === name), keys = Object.keys(rs[0].s.res), seeds = [...new Set(rs.map((m) => m.seed))], cities = {};
    for (const { id, city } of BOOK) {
      const c = rs.filter((m) => m.id === id); if (!c.length) continue; const sd = (v) => { const m = mean(v); return v.length > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1)) : 0; };
      cities[id] = { city, La: rnd(mean(c.map((m) => m.s.La)), 5), Le: rnd(mean(c.map((m) => m.s.Le)), 5), lossP: rnd(mean(c.map((m) => m.s.lossP)), 4), lossEL: rnd(mean(c.map((m) => m.s.lossEL)), 5), low: rnd(mean(c.map((m) => m.s.low)), 4), events: Math.round(mean(c.map((m) => m.s.events))), t: Object.fromEntries(keys.map((k) => [k, { ...Object.fromEntries(F.map((f) => [f, rnd(mean(c.map((m) => m.s.res[k][f])), 4)])), heSd: rnd(sd(c.map((m) => m.s.res[k].he))), A: rnd(mean(c.map((m) => m.s.res[k].A)), 5), E: rnd(mean(c.map((m) => m.s.res[k].E)), 5), ...(k === 'box' ? { radius: c.map((m) => m.s.res[k].radius) } : {}) }])) };
    }
    const over = (rs) => Object.fromEntries(keys.map((k) => { const per = seeds.map((q) => mean(rs.filter((m) => m.seed === q).map((m) => m.s.res[k].he))), m = mean(per), se = per.length > 1 ? Math.sqrt(per.reduce((a, x) => a + (x - m) ** 2, 0) / (per.length - 1) / per.length) : null; return [k, { he: rnd(m), se: rnd(se), ...Object.fromEntries(F.slice(2).map((f) => [f, rnd(mean(rs.map((q) => q.s.res[k][f])), 4)])) }]; }));
    const core = rs.filter((m) => CORE.includes(m.id)), rest = rs.filter((m) => !CORE.includes(m.id)), avg = over(core);
    if (name === 'base') for (const [id, c] of Object.entries(cities)) if (c.Le > first !== CORE.includes(id)) throw new Error(`${id}: the list of core cities does not fit the simulated layers`);
    out.cases[name] = { label, seeds: seeds.length, lossP: rnd(mean(core.map((m) => m.s.lossP)), 4), avg, ...(rest.length ? { quiet: over(rest) } : {}), cities };
    console.log(name.padEnd(9), label.padEnd(54), keys.map((k) => `${k} ${(avg[k].he * 100).toFixed(0)}±${((avg[k].se || 0) * 100).toFixed(1)}`).join('  '), '| P(payout)', keys.slice(0, 6).map((k) => (avg[k].pfl * 100).toFixed(1)).join('/'), 'P(loss)', (out.cases[name].lossP * 100).toFixed(1));
  }
  writeJson('data/basis_study.json', out); console.log(`total ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
