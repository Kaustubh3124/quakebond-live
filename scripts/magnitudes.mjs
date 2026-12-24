// How do body-wave magnitudes (mb) convert to moment magnitude (Mw) in this region?
// Collects every regional earthquake that has both, and fits a line. Output: data/magnitudes.json (fit + pairs), and
// `moment`: the Mw that another agency (mostly ISC-GEM) gives to earthquakes for which USGS prefers mb or Ms. It serves to
// check the conversion in scripts/catalogue_checks.mjs and scripts/gmpe_test.mjs.
//   NODE_USE_ENV_PROXY=1 node scripts/magnitudes.mjs --fetch   download the pairs again (about 2 min)
//   node scripts/magnitudes.mjs                                refit from the stored pairs
import fs from 'node:fs';
import { toMw, MB_MW } from '../js/hazard.js';
const OUT = new URL('../data/magnitudes.json', import.meta.url), med = (a) => a.slice().sort((p, q) => p - q)[Math.floor((a.length - 1) / 2)];
let { pairs = null, moment = null } = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT)) : {};

if (process.argv.includes('--fetch') || !pairs || !moment) {
  pairs = { mb: [], ms: [] }; moment = {};
  const years = Array.from({ length: new Date().getUTCFullYear() - 1975 }, (_, i) => 1976 + i), got = {};
  const one = async (y) => {
    const q = new URLSearchParams({ format: 'quakeml', starttime: `${y}-01-01`, endtime: `${y + 1}-01-01`, minmagnitude: 4.8, includeallmagnitudes: 'true', minlatitude: 5, maxlatitude: 40, minlongitude: 60, maxlongitude: 100 });
    for (let k = 0; ; k++) {
      try { const r = await fetch('https://earthquake.usgs.gov/fdsnws/event/1/query?' + q); if (!r.ok) throw new Error(r.status); got[y] = await r.text(); return; }
      catch (e) { if (k > 3) throw e; await new Promise((f) => setTimeout(f, 2000 * 2 ** k)); }
    }
  };
  const queue = years.slice(); await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await one(queue.shift()); }));
  for (const y of years) for (const ev of got[y].split('<event ').slice(1)) {
    const g = {}, own = [], at = (k) => (ev.match(new RegExp(`catalog:${k}="([^"]+)"`)) || [])[1] || '', first = (ev.match(/<preferredMagnitudeID>([^<]+)</) || [])[1]; let prefers = '';
    for (const m of ev.matchAll(/<magnitude [\s\S]*?<\/magnitude>/g)) {
      const v = +(m[0].match(/<mag>\s*<value>([\d.]+)/) || [])[1], t = ((m[0].match(/<type>([^<]+)</) || [])[1] || '').toLowerCase();
      if (m[0].includes(`publicID="${first}"`)) prefers = t;
      if (v) (g[t.startsWith('mw') ? 'mw' : t.startsWith('ms') ? 'ms' : t] ||= []).push(v);
      if (v && t.startsWith('mw') && !/<agencyID>\s*iscgem/i.test(m[0])) own.push(v); // measured from the waveforms; the ISC-GEM catalogue also lists converted values
    }
    if (g.mw && !prefers.startsWith('mw')) moment[at('eventsource') + at('eventid')] = med(g.mw);
    if (g.mw && g.mb) pairs.mb.push([y, med(g.mb), med(g.mw), own.length ? 1 : 0]); // last: 1 if the moment magnitude was measured
    if (g.mw && g.ms) pairs.ms.push([y, med(g.ms), med(g.mw)]);
  }
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, r3 = (v) => +v.toFixed(3);
// Orthogonal regression: both magnitudes carry error of similar size.
function odr(P) {
  const mx = mean(P.map((p) => p[1])), my = mean(P.map((p) => p[2])); let a = 0, b = 0, c = 0;
  for (const p of P) { a += (p[1] - mx) ** 2; b += (p[2] - my) ** 2; c += (p[1] - mx) * (p[2] - my); }
  const s = (b - a + Math.sqrt((b - a) ** 2 + 4 * c * c)) / (2 * c), i = my - s * mx;
  return { slope: r3(s), intercept: r3(i), sd: r3(Math.sqrt(mean(P.map((p) => (p[2] - i - s * p[1]) ** 2)))), n: P.length, at50: r3(i + 5 * s), at55: r3(i + 5.5 * s) };
}
// Small events get an Mw only when they are large for their mb. A cut on mb + Mw treats both sides alike and removes that bias.
const cut = (P, x) => P.filter((p) => p[1] + p[2] >= x);
const fits = { all: odr(pairs.mb), symmetric: odr(cut(pairs.mb, 10.2)), symmetric_strict: odr(cut(pairs.mb, 10.6)), before2001: odr(cut(pairs.mb.filter((p) => p[0] <= 2000), 10.2)), after2000: odr(cut(pairs.mb.filter((p) => p[0] > 2000), 10.2)), measured: odr(cut(pairs.mb.filter((p) => p[3]), 10.2)) };
const sc = pairs.mb.map((p) => p[2] - (0.85 * p[1] + 1.03)), used = pairs.mb.map((p) => p[2] - toMw(p[1], 'mb'));
const ms = [[4, 5.5], [5.5, 6.1], [6.1, 9]].map(([a, b]) => { const q = pairs.ms.filter((p) => p[1] >= a && p[1] < b); return { from: a, to: b, n: q.length, meanMwMinusScordilis: q.length ? r3(mean(q.map((p) => p[2] - toMw(p[1], 'ms')))) : null }; });
const out = { source: 'USGS ComCat, all contributed magnitudes, 1976 on, 5-40N 60-100E, preferred M >= 4.8', used: MB_MW, fits, meanResidual: { used: r3(mean(used)), scordilis2006: r3(mean(sc)) }, ms, pairs, moment };
fs.writeFileSync(OUT, JSON.stringify(out));
console.log('Mw of other agencies', Object.keys(moment).length, 'mb-Mw pairs', pairs.mb.length, 'Ms-Mw pairs', pairs.ms.length); console.log(fits); console.log(out.meanResidual, ms);
