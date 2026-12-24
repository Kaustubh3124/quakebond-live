// How uncertain is the payout probability of the bonds as issued? The contract fixes the trigger levels; what is uncertain
// is how often they are reached. Every branch of the tree rebuilds the hazard and re-prices the same terms.
//   Tree 1, modelled index:  2,187 branches on seismicity. The ground-motion formula is part of the contract, so it is no
//                            branch.
//   Tree 2, recorded index:  the same plus three sets of ground-motion models, weighted by how well each predicts unseen
//                            earthquakes (Scherbaum et al. 2009; weights from gmpe_test.mjs), without index-revision noise.
// Output: data/logic_tree.json. Run: node scripts/logic_tree.mjs
import { isMainThread, parentPort } from 'node:worker_threads';
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';
import { catalogue, readJson, writeJson, pool, rnd } from './lib.mjs';
const Y = (y) => Date.UTC(y, 0, 1), W3 = [0.25, 0.5, 0.25], B3 = [0.2, 0.6, 0.2], GW = readJson('data/gmpe_test.json').weights;
// branches that change the map of earthquakes
const MAP = [['Uniform background share', [['1%', { bgFloor: 0.01 }], ['5%', {}], ['15%', { bgFloor: 0.15 }]], W3], ['Smoothing widths', [['× 0.7', { smooth: 0.7 }], ['× 1', {}], ['× 1.4', { smooth: 1.4 }]], W3], ['Catalogue used', [['1900 on, by size', {}], ['M≥5.5 since 1975', { histStart: Y(1975) }], ['since 1990', { histStart: Y(1990) }]], [0.6, 0.25, 0.15]], ['Depth of shallow earthquakes', [['10 km', { shallowKm: 10 }], ['measured', {}], ['25 km', { shallowKm: 25 }]], B3]];
// branches applied to a given map
const SRC = [['b-value', [['−0.06', -0.06], ['fitted', 0], ['+0.06', 0.06]], B3], ['Maximum magnitude', [['−0.3', -0.3], ['base', 0], ['+0.3', 0.3]], B3]], SIG = ['Index revision σ', [['0.15', 0.15], ['0.25', 0.25], ['0.35', 0.35]], W3], GM = ['Ground-motion model', Object.keys(GW).map((k) => [{ india: 'Published Indian', alt: 'Second set', tested: 'Best-tested set' }[k], k]), Object.values(GW)];
const LEVELS = (eng) => eng.book.map(({ bond, terms }) => { const s = H.siteSources(eng.grid, bond.lat, bond.lon, eng.b.b, { full: true }); return { id: bond.id, city: bond.city, lat: bond.lat, lon: bond.lon, notional: bond.notional, A: terms.A, E: terms.E, pfl: terms.pfl, el: terms.el, spread: terms.longRunSpread ?? terms.spread, Ar: H.levelForRate(s, -Math.log(1 - 0.02)) }; });
if (!isMainThread) {
  const ev = catalogue(), base = LEVELS(new Engine(ev).build());
  parentPort.on('message', ({ i, j, k, l }) => {
    const E = new Engine(ev, { ...MAP[0][1][i][1], ...MAP[1][1][j][1], ...MAP[2][1][k][1], ...MAP[3][1][l][1] }).build(), wm = MAP[0][2][i] * MAP[1][2][j] * MAP[2][2][k] * MAP[3][2][l], t1 = [], t2 = [];
    const at = (o) => base.map((c) => H.siteHistogram(E.grid, c.lat, c.lon, { extra: 0.3, ...o })), hist = at({}), rec = GM[1].map(([, g]) => at({ full: true, model: g }));
    SRC[0][1].forEach(([, db], ib) => SRC[1][1].forEach(([, dm], im) => {
      const w = wm * B3[ib] * B3[im], b = E.b.b + db;
      H.setAssumptions({ mmaxShift: dm });
      const src = hist.map((h) => H.sourcesFrom(h, b));
      SIG[1].forEach(([, s], is) => { H.setAssumptions({ mmaxShift: dm, indexSigma: s }); t1.push({ w: w * W3[is], x: [i, j, k, l, ib, im, is], v: src.map((q, n) => { const r = H.backgroundRates(q, base[n].A, base[n].E); return [r.f, r.pa]; }) }); });
      GM[1].forEach((_, ig) => t2.push({ w: w * GM[2][ig], x: [i, j, k, l, ib, im, ig], v: base.map((c, n) => H.exceedRate(H.sourcesFrom(rec[ig][n], b), c.Ar)) }));
    }));
    H.setAssumptions(); parentPort.postMessage({ t1, t2 });
  });
} else {
  const T = [0, 1, 2], jobs = T.flatMap((i) => T.flatMap((j) => T.flatMap((k) => T.map((l) => ({ i, j, k, l }))))), t0 = Date.now(), res = await pool(import.meta.url, jobs), base = LEVELS(new Engine(catalogue()).build());
  const t1 = res.flatMap((r) => r.t1), t2 = res.flatMap((r) => r.t2), P = (r) => 1 - Math.exp(-r), tot = base.reduce((a, c) => a + c.notional, 0);
  const stats = (T, f) => { const v = T.map((t) => [f(t), t.w]).sort((a, b) => a[0] - b[0]), W = v.reduce((a, x) => a + x[1], 0), q = (p) => { let s = 0; for (const [x, w] of v) { s += w / W; if (s >= p) return x; } return v.at(-1)[0]; }, m = v.reduce((a, [x, w]) => a + x * w, 0) / W; return { mean: m, p5: q(0.05), p50: q(0.5), p95: q(0.95), sd: Math.sqrt(v.reduce((a, [x, w]) => a + w * (x - m) ** 2, 0) / W) }; };
  // first-order share of the variance explained by each set of branches
  const shares = (T, defs, f) => { const all = stats(T, f); return defs.map(([name, opts, w], d) => { const c = opts.map(([label], o) => { const x = T.filter((t) => t.x[d] === o), W = x.reduce((a, t) => a + t.w, 0); return { label, w: w[o], mean: x.reduce((a, t) => a + t.w * f(t), 0) / W }; }); return { name, options: c, share: c.reduce((a, q) => a + q.w * (q.mean - all.mean) ** 2, 0) / all.sd ** 2 }; }); };
  const D1 = [...MAP, ...SRC, SIG], D2 = [...MAP, ...SRC, GM], book1 = (t) => t.v.reduce((a, [f], n) => a + 3 * f * base[n].notional, 0) / tot, book2 = (t) => t.v.reduce((a, r, n) => a + P(r) * base[n].notional, 0) / tot;
  const R = (o, d) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, rnd(v, d)])), S = (x) => x.map((q) => ({ name: q.name, share: rnd(q.share), options: q.options.map((o) => ({ label: o.label, w: rnd(o.w, 2), mean: rnd(o.mean, 6) })) }));
  const out = { branches: [t1.length, t2.length], gmpeWeights: GW,
    modelled: { bonds: base.map((c, n) => ({ id: c.id, city: c.city, A: rnd(c.A, 4), base: { spread: rnd(c.spread, 5), pfl: rnd(c.pfl, 5) }, spread: R(stats(t1, (t) => 3 * t.v[n][0]), 6), pfl: R(stats(t1, (t) => P(t.v[n][1])), 6), pLow: rnd(t1.reduce((a, t) => a + (3 * t.v[n][0] > c.spread ? t.w : 0), 0), 3) })), book: { base: rnd(base.reduce((a, c) => a + c.spread * c.notional, 0) / tot, 5), ...R(stats(t1, book1), 6) }, variance: S(shares(t1, D1, book1)) },
    recorded: { bonds: base.map((c, n) => ({ id: c.id, city: c.city, A: rnd(c.Ar, 4), pfl: R(stats(t2, (t) => P(t.v[n])), 6) })), book: { base: 0.02, ...R(stats(t2, book2), 6) }, variance: S(shares(t2, D2, book2)) } };
  writeJson('data/logic_tree.json', out); const bp = (v) => (v * 1e4).toFixed(0), pc = (v) => (v * 100).toFixed(2);
  console.log(out.branches, `${((Date.now() - t0) / 1000).toFixed(0)} s`, 'book', bp(out.modelled.book.base), 'mean', bp(out.modelled.book.mean), `[${bp(out.modelled.book.p5)}, ${bp(out.modelled.book.p95)}]`);
  for (const b of out.modelled.bonds) console.log(b.city.padEnd(11), 'spread', bp(b.base.spread), 'tree', bp(b.spread.mean), `[${bp(b.spread.p5)}, ${bp(b.spread.p95)}]`, 'P(too low)', b.pLow);
  console.log(out.modelled.variance.map((v) => `${v.name} ${(v.share * 100).toFixed(0)}% (${v.options.map((o) => bp(o.mean)).join('/')})`).join(' | '));
  console.log('recorded: P(attach) %', pc(out.recorded.book.mean), `[${pc(out.recorded.book.p5)}, ${pc(out.recorded.book.p95)}]`, out.recorded.bonds.map((b) => `${b.id} ${pc(b.pfl.mean)} [${pc(b.pfl.p5)}, ${pc(b.pfl.p95)}]`).join(' | ')); console.log(out.recorded.variance.map((v) => `${v.name} ${(v.share * 100).toFixed(0)}% (${v.options.map((o) => pc(o.mean)).join('/')})`).join(' | '));
}
