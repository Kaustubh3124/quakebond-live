// Prints the earthquake sources around the nine cities, as js/hazard.js uses them, and the yearly rates at which recorded shaking
// exceeds a list of levels. scripts/openquake_check.py gives the same sources to the OpenQuake engine and compares the answers.
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';
import { catalogue } from './lib.mjs';
const eng = new Engine(catalogue()).build(), g = eng.grid, RMAX = 300, LEVELS = Array.from({ length: 31 }, (_, i) => +(0.001 * 10 ** (i / 10)).toPrecision(5));
const cities = eng.book.map(({ bond: b }) => {
  const cells = [];
  for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) {
    const lat = g.lat0 + (y + 0.5) * g.cell, lon = g.lon0 + (x + 0.5) * g.cell, k = y * g.nx + x; if (Math.abs(lat - b.lat) * 111 > RMAX || H.distKm(b.lat, b.lon, lat, lon) > RMAX) continue;
    for (const [rate, z0, deep] of [[g.up[k], g.uz[k], false], [g.dn[k], g.dz[k], true]]) if (rate > 0) cells.push([+lat.toFixed(4), +lon.toFixed(4), rate, [-Math.SQRT1_2, 0, Math.SQRT1_2].map((u) => +H.spreadDepth(z0, deep, u).toFixed(3)), deep ? 'deep' : H.tectonicRegion(lat, lon) === 'active' ? 'active' : 'stable']);
  }
  const by = (model) => { const s = H.siteSources(g, b.lat, b.lon, eng.b.b, { model, full: true }); return { rates: LEVELS.map((x) => H.exceedRate(s, x)), A: H.levelForRate(s, -Math.log(1 - 0.02)), E: H.levelForRate(s, -Math.log(1 - 0.005)) }; };
  return { city: b.city, lat: b.lat, lon: b.lon, cells, ours: { tested: by('tested'), alt: by('alt') } };
});
process.stdout.write(JSON.stringify({ b: eng.b.b, mmin: H.MMIN, mmax: H.MMAX, levels: LEVELS, cities }));
