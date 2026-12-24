// USGS data access. Feeds send Access-Control-Allow-Origin: *, so the browser
// reads them directly and the site needs no server.
import { parseCatalogue, toMw, BBOX } from './hazard.js';

const FDSN = 'https://earthquake.usgs.gov/fdsnws/event/1/query';
const FEED = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson';
const inBox = (e) => e.lat >= BBOX.lat0 && e.lat <= BBOX.lat1 && e.lon >= BBOX.lon0 && e.lon <= BBOX.lon1;

export async function loadSnapshot(url = 'data/catalogue.csv') {
  const r = await fetch(url); if (!r.ok) throw new Error('snapshot ' + r.status);
  return parseCatalogue(await r.text());
}

// mag is converted to moment magnitude, as in the stored catalogue; m0 and mt keep what USGS published.
function fromFeature(f) {
  const [lon, lat, depth] = f.geometry.coordinates, p = f.properties;
  return { id: f.id, t: p.time, lat: +lat.toFixed(3), lon: +lon.toFixed(3), depth: +(depth ?? 10).toFixed(1), mag: +toMw(+p.mag, p.magType).toFixed(2), m0: +p.mag, mt: p.magType || '', place: p.place || '', url: p.url, alert: p.alert, updated: p.updated };
}

// Catalogue query between two times (ms) for the study region.
export async function query(start, end, minmag = 4.5, signal) {
  const q = new URLSearchParams({ format: 'geojson', starttime: new Date(start).toISOString(), minmagnitude: minmag, orderby: 'time-asc', minlatitude: BBOX.lat0, maxlatitude: BBOX.lat1, minlongitude: BBOX.lon0, maxlongitude: BBOX.lon1 });
  if (end) q.set('endtime', new Date(end).toISOString());
  const r = await fetch(`${FDSN}?${q}`, { signal }); if (!r.ok) throw new Error('USGS query ' + r.status);
  const j = await r.json();
  return j.features.filter((f) => f.properties.type === 'earthquake' && f.properties.mag != null).map(fromFeature).filter(inBox);
}

// Real-time summary feed (last 24 h, M2.5+ worldwide), filtered to the region.
export async function poll(minmag = 4.5, signal) {
  const r = await fetch(FEED, { cache: 'no-store', signal }); if (!r.ok) throw new Error('USGS feed ' + r.status);
  const j = await r.json();
  return { events: j.features.filter((f) => f.properties.type === 'earthquake' && f.properties.mag >= minmag).map(fromFeature).filter(inBox), generated: j.metadata.generated };
}
