// The trace of the Himalayan front (the Main Frontal Thrust, where the plate-boundary fault reaches the surface) from the GEM
// Global Active Faults Database (Styron & Pagani 2020, Earthquake Spectra 36(1S):160), which takes it from HimaTibetMap (Taylor
// & Yin 2009) up to 89 E and from the Earth Observatory of Singapore farther east. Licence CC BY-SA 4.0. For Kashmir, where the
// database has only folds, the trace runs straight to the fold at 73.9 E.
// Output: data/himalayan_front.json, one point every 10 km from west to east. Run: node scripts/fetch_front.mjs
import { writeJson } from './lib.mjs';
import { distKm } from '../js/hazard.js';
const URL_ = 'https://raw.githubusercontent.com/GEMScienceTools/gem-global-active-faults/master/geojson/gem_active_faults_harmonized.geojson';
const IDS = ['GAF_534', 'GAF_535', 'GAF_536', 'GAF_537', 'GAF_538', 'GAF_539', 'GAF_540', 'GAF_541', 'GAF_542', 'EOS_AF0155'];
const all = (await (await fetch(URL_)).json()).features, byId = (id) => all.find((f) => f.properties.catalog_id === id);
const line = [[73.6, 33.45], [73.94, 33.16]];
for (const id of IDS) { let c = byId(id).geometry.coordinates.map((p) => p.slice(0, 2)); if (c[0][0] > c.at(-1)[0]) c.reverse(); const last = line.at(-1)[0]; line.push(...c.filter((p) => p[0] > last)); }
const trace = [line[0]]; let left = 10;
for (let i = 1; i < line.length; i++) { let a = line[i - 1]; const b = line[i]; for (let d = distKm(a[1], a[0], b[1], b[0]); d >= left; d = distKm(a[1], a[0], b[1], b[0])) { a = [a[0] + ((b[0] - a[0]) * left) / d, a[1] + ((b[1] - a[1]) * left) / d]; trace.push(a); left = 10; } left -= distKm(a[1], a[0], b[1], b[0]); }
writeJson('data/himalayan_front.json', { source: URL_, licence: 'CC BY-SA 4.0', ids: IDS, slip: byId('GAF_534').properties.net_slip_rate, stepKm: 10, trace: trace.map((p) => p.map((v) => +v.toFixed(3))) });
console.log(trace.length, 'points,', (trace.length - 1) * 10, 'km');
