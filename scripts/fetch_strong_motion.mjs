// Downloads instrumental peak ground accelerations recorded for M>=5.5 earthquakes in the
// India region (2000 onwards) from USGS ShakeMap station lists, and writes data/strong_motion.json.
// Only "seismic" (instrumental) stations are kept; macroseismic (Did-You-Feel-It) entries are dropped,
// as are amplitudes that ShakeMap itself flagged as outliers.
// Run: NODE_USE_ENV_PROXY=1 node scripts/fetch_strong_motion.mjs
import { writeFileSync } from 'node:fs';

const Q = 'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&producttype=shakemap&orderby=time'
  + '&minlatitude=6&maxlatitude=38&minlongitude=66&maxlongitude=98&minmagnitude=5.5&starttime=2000-01-01';
const RMAX = 300; // km, the distance range that matters for the bond triggers

async function getJSON(url, tries = 4) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((res) => setTimeout(res, 1000 * 2 ** i));
    }
  }
}

async function pool(items, n, fn) {
  const out = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (k < items.length) { const i = k++; out[i] = await fn(items[i]); } }));
  return out;
}

const list = await getJSON(Q);
console.log(`${list.features.length} events with a ShakeMap`);
const skipped = { noList: 0, err: 0 };
const perEvent = await pool(list.features, 6, async (f) => {
  try {
    const ev = await getJSON(f.properties.detail);
    const sm = ev.properties.products.shakemap?.[0];
    const url = sm?.contents?.['download/stationlist.json']?.url;
    if (!url) { skipped.noList++; return []; }
    const st = await getJSON(url);
    const [lon, lat, depth] = f.geometry.coordinates;
    const recs = [];
    for (const s of st.features) {
      const p = s.properties;
      if (p.station_type !== 'seismic') continue;
      const pga = Number(p.pga);
      if (!(pga > 0)) continue;
      const ok = (p.channels || []).some((c) => (c.amplitudes || []).some((a) => a.name === 'pga' && String(a.flag) === '0'));
      if (!ok) continue;
      const d = p.distances || {};
      if (!(d.rrup <= RMAX)) continue;
      recs.push({
        ev: f.id, mag: f.properties.mag, magType: f.properties.magType, depth, lat, lon,
        time: new Date(f.properties.time).toISOString().slice(0, 10), place: f.properties.place,
        sta: `${p.network}.${p.code}`, slat: s.geometry.coordinates[1], slon: s.geometry.coordinates[0],
        repi: d.repi, rhypo: d.rhypo, rjb: d.rjb, rrup: d.rrup, vs30: Number(p.vs30) || null,
        pga: pga / 100, // g
      });
    }
    return recs;
  } catch (e) { skipped.err++; console.warn('skip', f.id, e.message); return []; }
});
const records = perEvent.flat();
const events = new Set(records.map((r) => r.ev)).size;
writeFileSync(new URL('../data/strong_motion.json', import.meta.url), JSON.stringify({
  generated: new Date().toISOString(), source: 'USGS ShakeMap station lists (instrumental stations only)',
  query: Q, rmaxKm: RMAX, nEvents: events, nRecords: records.length, skipped, records,
}));
console.log(`${records.length} records from ${events} events`, skipped);
