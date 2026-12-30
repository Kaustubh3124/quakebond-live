// Prints the earthquake sources around the nine cities, as js/hazard.js uses them, and the yearly rates at which recorded shaking
// exceeds a list of levels, with the levels that the published Indian models set for 2% a year and how often these are reached if the
// best-tested models are right. scripts/openquake_check.py and openquake_bonds.py give the same sources to the OpenQuake engine and compare the answers.
import * as H from '../js/hazard.js';
import { Engine } from '../js/engine.js';
import { catalogue } from './lib.mjs';
const eng = new Engine(catalogue()).build(), g = eng.grid, RMAX = 300, LEVELS = Array.from({ length: 31 }, (_, i) => +(0.001 * 10 ** (i / 10)).toPrecision(5));
const cities = eng.book.map(({ bond: b }) => {
  const cells = [];
  for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) {
    const lat = g.lat0 + (y + 0.5) * g.cell, lon = g.lon0 + (x + 0.5) * g.cell, k = y * g.nx + x; if (Math.abs(lat - b.lat) * 111 > RMAX || H.distKm(b.lat, b.lon, lat, lon) > RMAX) continue;
    const region = H.tectonicRegion(lat, lon);
    for (const [rate, z0, deep] of [[g.up[k], g.uz[k], false], [g.dn[k], g.dz[k], true]]) if (rate > 0) cells.push([+lat.toFixed(4), +lon.toFixed(4), rate, [-Math.SQRT1_2, 0, Math.SQRT1_2].map((u) => +H.spreadDepth(z0, deep, u).toFixed(3)), deep ? 'deep' : region === 'active' ? 'active' : 'stable', region]);
  }
  const at = (model) => H.siteSources(g, b.lat, b.lon, eng.b.b, { model, full: true }), truth = at('tested');
  const by = (model) => { const s = at(model), A = H.levelForRate(s, -Math.log(1 - 0.02)); return { rates: LEVELS.map((x) => H.exceedRate(s, x)), A, E: H.levelForRate(s, -Math.log(1 - 0.005)), chance: 1 - Math.exp(-H.exceedRate(truth, A)) }; };
  return { id: b.id, city: b.city, lat: b.lat, lon: b.lon, cells, ours: Object.fromEntries(['tested', 'alt', 'india', 'careful'].map((m) => [m, by(m)])) };
});
process.stdout.write(JSON.stringify({ b: eng.b.b, mmin: H.MMIN, mmax: H.MMAX, levels: LEVELS, cities }));
