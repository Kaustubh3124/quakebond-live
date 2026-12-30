// The central result of the paper, recomputed from the published list of records with nothing but the formula of Sharma et al. (2009).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../js/hazard.js';
import * as G from '../js/gmm.js';
import { near, read, json } from './helpers.mjs';
const FIRST = json('data/strong_motion.json'), NEW = json('data/indian_records.json'), GT = json('data/gmpe_test.json'), EV = { ...NEW.events, ...FIRST.events }, ALL = [...FIRST.records, ...NEW.records], Mw = (e) => Math.round(H.toMw(e.mag, e.magType) * 100) / 100;

test('the central comparison follows from data/central_records.csv', () => {
  const [head, ...lines] = read('data/central_records.csv').trim().split('\n').map((l) => l.match(/("[^"]*"|[^,]*)(,|$)/g).slice(0, 17).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '')));
  const rows = lines.map((l) => Object.fromEntries(head.map((h, i) => [h, l[i]]))), gt = json('data/gmpe_test.json'), avg = (a, f) => a.reduce((s, x) => s + f(x), 0) / a.length;
  assert.equal(rows.length, gt.sets.range.n); assert.equal(new Set(rows.map((r) => r.event)).size, gt.sets.range.events);
  // log10 y (m/s2) = 1.017 + 0.1046 M - 1.007 log10 sqrt(R^2 + 15^2) - 0.0735 for reverse faulting on rock
  for (const r of rows) near(+r.sharma2009, 10 ** (1.017 + 0.1046 * r.magnitude - 1.007 * Math.log10(Math.hypot(r.rjb_km, 15)) - 0.0735) / 9.80665, 2e-4, r.station);
  for (const [col, key] of [['sharma2009', 'india'], ['sharma2009_faulting', 'indiaMech'], ['second_set', 'alt'], ['best_tested', 'tested']]) near(avg(rows, (r) => Math.log(r.pga_rock / r[col])), gt.sets.range.models[key].mean, 1e-3, col);
  // strong records, seen and expected by Sharma et al. (2009), whose scatter on rock is the same everywhere (0.3227 in log10 at 0.04 s)
  const tail = (z) => { const n = 4000, h = (9 - z) / n; let t = 0; for (let i = 0; i <= n; i++) t += (i % n ? (i % 2 ? 4 : 2) : 1) * Math.exp(-((z + i * h) ** 2) / 2); return t * h / 3 / Math.sqrt(2 * Math.PI); };
  gt.strong.levels.forEach((g, j) => { const q = rows.filter((r) => +r.pga_rock >= g); assert.equal(q.length, gt.strong.seen[j].n); assert.equal(new Set(q.map((r) => r.event)).size, gt.strong.seen[j].events); near(rows.reduce((t, r) => t + tail((Math.log10(g) - Math.log10(r.sharma2009)) / 0.3227), 0), gt.strong.models.india[j].expected, 0.15, `above ${g} g`); });
  for (const [set, key] of [['first', 'first'], ['new', 'fresh']]) { // each set on its own
    const q = rows.filter((r) => r.set === set), g = gt.second.groups[key]; assert.equal(q.length, g.n); assert.equal(new Set(q.map((r) => r.event)).size, g.events);
    near(avg(q, (r) => Math.log(r.pga_rock / r.sharma2009)), g.models.india.mean, 1e-3, set); near(avg(q, (r) => Math.log(r.pga_rock / r.best_tested)), g.models.tested.mean, 1e-3, set);
  }
});

test('merged records belong to one station, count with their mean, and misplaced stations stand at their own place', () => {
  // The U.S. list of 1991 gives Bhatwari the coordinates of Barkot, so the two had been merged. It stood above the rupture (Yu et al. 1995).
  const code = (s) => s.split('.')[1].replace(/\d+$/, ''), at = (ev, sta) => FIRST.records.find((r) => r.ev === ev && r.sta === sta), avg = (v) => v.reduce((t, x) => t + Math.log(x), 0) / v.length;
  for (const r of FIRST.records.filter((q) => q.dup)) { assert.deepEqual([...new Set(r.dup.map((d) => code(d[2])))], [code(r.sta)], r.ev); near(Math.log(r.pga), avg(r.dup.map((d) => d[0])), 1e-3); near(Math.log(r.gm), avg(r.dup.map((d) => d[1])), 1e-3); }
  for (const [ev, sta, other, km] of [['usp0004y1r', 'G.BHAT', 'G.BARK', 36], ['us20002926', 'IITR.UTR', 'IITR.MAH', 112]]) { const a = at(ev, sta), b = at(ev, other); near(H.distKm(a.slat, a.slon, b.slat, b.slon), km, 1.5); }
  assert.equal(at('usp0004y1r', 'G.BHAT').rjb, 0); assert.equal(FIRST.nRecords, FIRST.records.length);
});

test('the new records: counts of the protocol, distances and magnitudes', () => {
  const text = read('docs/protocol-indian-records.md'), row = (t) => +text.split('\n').find((l) => l.startsWith('|') && l.includes(t)).match(/\| \**(\d+)\** \|$/)[1], d = NEW.dropped;
  for (const [t, v] of [['COSMOS', NEW.cosmos.records], ['at the less common place', d['station listed at two places, less common place']], ['exactly the same place', d['two stations at one place']], ['listed twice', d['listed twice']], ['the same peak at two places', d['same peak at two places or in two earthquakes']],
    ['not in the USGS catalogue', d['earthquake not in the USGS catalogue']], ['smaller than M4.5', d['smaller than M4.5 in the USGS catalogue']], ['farther than 400 km', d['beyond 400 km']], ['already in the first set', d['already in the first set']], ['Merged', d['merged with an instrument within 1 km']], ['New records', NEW.records.length], ['marked doubtful', NEW.nDoubtful]]) assert.equal(row(t), v, t);
  assert.equal(NEW.listed - NEW.cosmos.records - Object.entries(d).filter(([k]) => !/^repaired/.test(k)).reduce((a, [, v]) => a + v, 0), NEW.records.length);
  assert.equal(GT.second.groups.fresh.n + GT.second.groups.first.n, GT.second.groups.both.n);
  for (const r of NEW.records) { const e = EV[r.ev]; if (e.finite) continue; const x = H.rjbApprox(r.repi, Mw(e)); near(r.rjb, x, 0.15, r.sta); near(r.rrup, Math.hypot(x, H.topOfRupture(Mw(e), e.depth)), 0.15, r.sta); }
  const seen = new Set(FIRST.records.map((r) => r.ev)); for (const r of NEW.records) if (seen.has(r.ev)) for (const q of FIRST.records) if (q.ev === r.ev) assert.ok(H.distKm(r.slat, r.slon, q.slat, q.slon) > 3, `${r.sta} is already in the first set`);
});

test('our Abrahamson et al. (2014) and that of OpenQuake agree at every shallow record', () => {
  const ln = json('data/gmpe_candidates.json').crustal['Abrahamson et al. 2014'].ln; assert.equal(ln.length, ALL.length); let n = 0;
  ALL.forEach((r, i) => { const e = EV[r.ev], M = Mw(e), mech = G.mechOf(e.rake); if (H.settingOf(e.lat, e.lon, e.depth) !== 'crustal' || mech === 'ss') return; n++; near(G.askRock(M, r.rrup, H.topOfRupture(M, e.depth), { mech }), ln[i], 0.02, `${r.ev} ${r.sta}`); });
  assert.ok(n > 300);
});

test('the grid that lets the ground follow another model gives back our own Abrahamson et al. (2014)', () => {
  const T = json('data/gmpe_grid.json'), t = T.models['Abrahamson et al. 2014'], nd = T.dist.length, nz = T.depths.length; assert.equal(Object.keys(T.models).length, 13);
  T.mags.forEach((m, a) => T.depths.forEach((z, j) => T.dist.forEach((d, k) => { near(t.ln[(a * nz + j) * nd + k], H.gm(m, d, z, 30, 80, 'tested'), 0.02, `M${m} ${d} km ${z} km`); near(t.sigma[(a * nz + j) * nd + k], H.gmSigma(m, d, z, 30, 80, 'tested').sigma, 0.006); })));
});
