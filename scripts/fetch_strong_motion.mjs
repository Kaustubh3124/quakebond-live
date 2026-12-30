// Downloads recorded peak ground accelerations and felt intensities for M >= 4.5 earthquakes in the
// India region from USGS ShakeMap station lists (including the ShakeMap Atlas of historical events, which
// holds the 1986-1999 Himalayan and Shillong strong-motion records), and writes
//   data/strong_motion.json   instrumental PGA records
//   data/macroseismic.json    observed intensities (assigned intensities and "Did You Feel It?" cells)
// Each event carries its moment-tensor rake (when USGS has one) so the style-of-faulting terms can be applied.
// Records flagged by ShakeMap as outliers are kept but marked (out = 1): the flag is relative to ShakeMap's own
// ground-motion model, so dropping them silently would bias a test of other models.
// Run: NODE_USE_ENV_PROXY=1 node scripts/fetch_strong_motion.mjs [--only ids]   (--only: read these earthquakes again, keep the rest)
import { readFileSync, writeFileSync } from 'node:fs';

const BOX = 'minlatitude=6&maxlatitude=38&minlongitude=66&maxlongitude=98';
const Q = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&producttype=shakemap&orderby=time&${BOX}&minmagnitude=4.5&starttime=1960-01-01`;
const RMAX = 400; // km
// Two stations stand at the place of a neighbour in the lists, with its coordinates and distances. Their own places:
// Bhatwari from the COSMOS part of the Indian flat-file (30 deg 48 min N, 78 deg 36 min E; Yu et al. 1995 write that it
// stood above the rupture), Utraula from its name (GeoNames). Distances are then taken to the fault of the same
// ShakeMap, and the soil from its grid (scripts/station_vs30.py), because the list gives both for the wrong place.
const PLACES = { 'usp0004y1r G.BHAT': [30.8, 78.6], 'us20002926 IITR.UTR': [27.3193, 82.4187] };
const ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;

async function getJSON(url, tries = 5) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(45000) });
      if (r.status === 204 || r.status === 404) return null;
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((res) => setTimeout(res, 800 * 2 ** i));
    }
  }
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (k < items.length) { const i = k++; out[i] = await fn(items[i], i); } }));
  return out;
}
const num = (v) => { const x = Number(v); return v === null || v === 'null' || v === '' || !isFinite(x) ? null : x; };
const rd = (v, d) => (v == null ? null : +v.toFixed(d));

// Rake of the nodal plane USGS lists first; null when there is no mechanism.
function rakeOf(p) {
  for (const k of ['moment-tensor', 'focal-mechanism']) for (const m of p[k] || []) {
    const r = num(m.properties?.['nodal-plane-1-rake']); if (r !== null) return r;
  }
  return null;
}

// Shortest distance to a fault (rrup) and to its surface projection (rjb): every part is cut into a fine mesh, as in
// scripts/indian_records.py. ShakeMap lists the top edge, then the bottom edge backwards.
function faultDistances(rupture, lat, lon) {
  const cs = Math.cos((lat * Math.PI) / 180), out = { rjb: Infinity, rrup: Infinity };
  for (const f of rupture.features) if (f.geometry.type === 'MultiPolygon') for (const ring of f.geometry.coordinates.flat()) {
    const p = ring.slice(0, -1).map(([x, y, z = 0]) => [(x - lon) * 111.195 * cs, (y - lat) * 111.195, z]), n = p.length;
    if (p.reduce((c, a, i) => { const b = p[(i + 1) % n]; return a[1] > 0 !== b[1] > 0 && a[0] - (a[1] * (b[0] - a[0])) / (b[1] - a[1]) > 0 ? !c : c; }, false)) out.rjb = 0; // above the fault
    for (let i = 0; i < n / 2 - 1; i++) for (let u = 0; u <= 60; u++) for (let v = 0; v <= 60; v++) {
      const s = u / 60, w = v / 60, [x, y, z] = [0, 1, 2].map((k) => (1 - w) * ((1 - s) * p[i][k] + s * p[i + 1][k]) + w * ((1 - s) * p[n - 1 - i][k] + s * p[n - 2 - i][k]));
      out.rjb = Math.min(out.rjb, Math.hypot(x, y)); out.rrup = Math.min(out.rrup, Math.hypot(x, y, z));
    }
  }
  return out;
}

const list = await getJSON(Q);
if (ONLY) list.features = list.features.filter((f) => ONLY.includes(f.id));
console.log(`${list.features.length} events with a ShakeMap`);
const skipped = { noList: 0, err: 0 }, sm = [], macro = [], events = {};
let done = 0;
await pool(list.features, 14, async (f) => {
  try {
    const ev = await getJSON(f.properties.detail);
    const prods = ev?.properties?.products || {};
    let feats = [], used = null;
    // Preferred ShakeMap first; fall back to other contributed maps if it lists no observations.
    for (const s of prods.shakemap || []) {
      const url = s.contents?.['download/stationlist.json']?.url; if (!url) continue;
      const st = await getJSON(url); const ok = (st?.features || []).filter((x) => x.properties?.station_type);
      if (ok.length) { feats = ok; used = s; break; }
    }
    if (!used) { skipped.noList++; return; }
    const [lon, lat, depth] = f.geometry.coordinates;
    const meta = { mag: f.properties.mag, magType: f.properties.magType, depth, lat, lon, time: new Date(f.properties.time).toISOString().slice(0, 10), place: f.properties.place, rake: rakeOf(prods), map: `${used.source}/${used.code}` };
    const rupture = Object.keys(PLACES).some((k) => k.startsWith(f.id)) && (await getJSON(used.contents['download/rupture.json'].url));
    let any = false;
    for (const s of feats) {
      const p = s.properties, place = PLACES[`${f.id} ${p.network}.${p.code}`]; let d = p.distances || {}, [slon, slat] = s.geometry.coordinates;
      if (place) {
        [slat, slon] = place; const cs = Math.cos((lat * Math.PI) / 180), repi = Math.hypot(slat - lat, (slon - lon) * cs) * 111.195;
        d = { repi, rhypo: Math.hypot(repi, depth), ...faultDistances(rupture, slat, slon) }; p.vs30 = null; p.predictions = [];
      }
      if (!(d.rrup <= RMAX)) continue;
      const base = { ev: f.id, sta: `${p.network}.${p.code}`, slat: rd(slat, 4), slon: rd(slon, 4), repi: rd(d.repi, 1), rhypo: rd(d.rhypo, 1), rjb: rd(d.rjb, 1), rrup: rd(d.rrup, 1), vs30: num(p.vs30) && Math.round(num(p.vs30)) };
      const rock = num((p.predictions || []).find((x) => x.name === 'pga')?.value_rock);
      if (p.station_type === 'seismic') {
        // Larger horizontal component; fall back to an unnamed channel, never the vertical.
        const amps = (p.channels || []).filter((c) => !/Z$|^Z|V$|UP/i.test(c.name)).flatMap((c) => (c.amplitudes || []).filter((a) => a.name === 'pga').map((a) => ({ v: num(a.value), flag: String(a.flag) })));
        const good = amps.filter((a) => a.v > 0 && (a.flag === '0' || /^[0,]*$/.test(a.flag))), outl = amps.filter((a) => a.v > 0 && /Outlier/i.test(a.flag));
        const pick = good.length ? good : outl; if (!pick.length) continue;
        const g = Math.exp(pick.reduce((a, x) => a + Math.log(x.v), 0) / pick.length);
        sm.push({ ...base, pga: +(Math.max(...pick.map((x) => x.v)) / 100).toPrecision(4), gm: +(g / 100).toPrecision(4), nc: pick.length, out: good.length ? 0 : 1, name: p.name || '', smRock: rock ? +(rock / 100).toPrecision(4) : null });
        any = true;
      } else {
        const mmi = num(p.intensity); if (mmi === null || mmi < 1) continue;
        macro.push({ ...base, mmi: +mmi.toFixed(1), n: num(p.nresp) ?? -1, kind: /DYFI|CIIM/i.test(p.network || '') || /DYFI|CIIM/i.test(p.source || '') ? 'dyfi' : 'assigned', smRock: rock ? +(rock / 100).toPrecision(4) : null });
        any = true;
      }
    }
    if (any) events[f.id] = meta;
  } catch (e) { skipped.err++; console.warn('skip', f.id, e.message); }
  if (++done % 100 === 0) console.log(`${done}/${list.features.length}`, sm.length, 'PGA', macro.length, 'intensity');
});

// Co-located instruments (within 1 km) reported by two networks for the same event are one observation.
const key = (r) => events[r.ev].time + r.ev;
sm.sort((a, b) => key(a).localeCompare(key(b)) || a.rrup - b.rrup);
const gmean = (v) => +Math.exp(v.reduce((a, x) => a + Math.log(x), 0) / v.length).toPrecision(4);
const kept = []; let dups = 0;
for (const r of sm) {
  const twin = kept.find((q) => q.ev === r.ev && Math.hypot((q.slat - r.slat) * 111, (q.slon - r.slon) * 111 * Math.cos((r.slat * Math.PI) / 180)) < 1);
  if (twin) { (twin.dup ||= [[twin.pga, twin.gm, twin.sta]]).push([r.pga, r.gm, r.sta]); [twin.pga, twin.gm] = [0, 1].map((k) => gmean(twin.dup.map((v) => v[k]))); twin.out = Math.min(twin.out, r.out); dups++; } else kept.push(r);
}
if (ONLY) { // the other earthquakes as they are in the file
  const old = JSON.parse(readFileSync(new URL('../data/strong_motion.json', import.meta.url))), rest = old.records.filter((r) => !ONLY.includes(r.ev));
  for (const [id, e] of Object.entries(old.events)) events[id] ??= e;
  const records = [...rest, ...kept].sort((a, b) => key(a).localeCompare(key(b)) || a.rrup - b.rrup);
  writeFileSync(new URL('../data/strong_motion.json', import.meta.url), JSON.stringify({ ...old, nRecords: records.length, duplicatesMerged: records.reduce((n, r) => n + (r.dup ? r.dup.length - 1 : 0), 0), events: Object.fromEntries([...new Set(records.map((r) => r.ev))].map((id) => [id, events[id]])), records }));
  console.log(`${kept.length} records of ${ONLY.length} earthquakes read again; ${records.length} in all`); process.exit();
}
macro.sort((a, b) => key(a).localeCompare(key(b)) || a.rrup - b.rrup);
const head = { generated: new Date().toISOString(), source: 'USGS ShakeMap and ShakeMap Atlas station lists', query: Q, rmaxKm: RMAX };
const pick = (ids) => Object.fromEntries(ids.map((id) => [id, events[id]]));
const sIds = [...new Set(kept.map((r) => r.ev))], mIds = [...new Set(macro.map((r) => r.ev))];
writeFileSync(new URL('../data/strong_motion.json', import.meta.url), JSON.stringify({ ...head, nEvents: sIds.length, nRecords: kept.length, duplicatesMerged: dups, skipped, events: pick(sIds), records: kept }));
writeFileSync(new URL('../data/macroseismic.json', import.meta.url), JSON.stringify({ ...head, nEvents: mIds.length, nRecords: macro.length, events: pick(mIds), records: macro }));
console.log(`${kept.length} PGA records from ${sIds.length} events (${dups} duplicates merged); ${macro.length} intensity observations from ${mIds.length} events`, skipped);
