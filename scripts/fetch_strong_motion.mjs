// Downloads recorded peak ground accelerations and felt intensities for M >= 4.5 earthquakes in the
// India region from USGS ShakeMap station lists (including the ShakeMap Atlas of historical events, which
// holds the 1986-1999 Himalayan and Shillong strong-motion records), and writes
//   data/strong_motion.json   instrumental PGA records
//   data/macroseismic.json    observed intensities (assigned intensities and "Did You Feel It?" cells)
// Each event carries its moment-tensor rake (when USGS has one) so the style-of-faulting terms can be applied.
// Records flagged by ShakeMap as outliers are kept but marked (out = 1): the flag is relative to ShakeMap's own
// ground-motion model, so dropping them silently would bias a test of other models.
// Run: NODE_USE_ENV_PROXY=1 node scripts/fetch_strong_motion.mjs
import { writeFileSync } from 'node:fs';

const BOX = 'minlatitude=6&maxlatitude=38&minlongitude=66&maxlongitude=98';
const Q = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&producttype=shakemap&orderby=time&${BOX}&minmagnitude=4.5&starttime=1960-01-01`;
const RMAX = 400; // km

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

const list = await getJSON(Q);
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
    let any = false;
    for (const s of feats) {
      const p = s.properties, d = p.distances || {};
      if (!(d.rrup <= RMAX)) continue;
      const [slon, slat] = s.geometry.coordinates;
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
const kept = []; let dups = 0;
for (const r of sm) {
  const twin = kept.find((q) => q.ev === r.ev && Math.hypot((q.slat - r.slat) * 111, (q.slon - r.slon) * 111 * Math.cos((r.slat * Math.PI) / 180)) < 1);
  if (twin) { (twin.dup ||= [twin.pga]).push(r.pga); twin.pga = +Math.exp(twin.dup.reduce((a, v) => a + Math.log(v), 0) / twin.dup.length).toPrecision(4); twin.out = Math.min(twin.out, r.out); dups++; } else kept.push(r);
}
macro.sort((a, b) => key(a).localeCompare(key(b)) || a.rrup - b.rrup);
const head = { generated: new Date().toISOString(), source: 'USGS ShakeMap and ShakeMap Atlas station lists', query: Q, rmaxKm: RMAX };
const pick = (ids) => Object.fromEntries(ids.map((id) => [id, events[id]]));
const sIds = [...new Set(kept.map((r) => r.ev))], mIds = [...new Set(macro.map((r) => r.ev))];
writeFileSync(new URL('../data/strong_motion.json', import.meta.url), JSON.stringify({ ...head, nEvents: sIds.length, nRecords: kept.length, duplicatesMerged: dups, skipped, events: pick(sIds), records: kept }));
writeFileSync(new URL('../data/macroseismic.json', import.meta.url), JSON.stringify({ ...head, nEvents: mIds.length, nRecords: macro.length, events: pick(mIds), records: macro }));
console.log(`${kept.length} PGA records from ${sIds.length} events (${dups} duplicates merged); ${macro.length} intensity observations from ${mIds.length} events`, skipped);
