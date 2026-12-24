// QuakeBond Live: application controller.
import * as H from './hazard.js';
import { Engine, DEFAULTS } from './engine.js';
import * as Feed from './feed.js';
import { cssVar, esc, fmtDate, projection, heatImage, hexRgb, priceChart, forecastChart } from './charts.js';
import * as R from './risk.js';
import { createLab } from './lab.js';
import { REPLAYS } from './replays.js';

const $ = (id) => document.getElementById(id);
const DAY = H.DAY, POLL_MS = 60000;

// ---------- state ----------
const store = { get(k, d) { try { const v = localStorage.getItem('qbl.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('qbl.' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
const S = {
  mode: 'live', live: null, eng: null, sel: store.get('sel', 'GAU'), online: null, err: '', lastSync: 0, nextPoll: 0,
  armed: false, newIds: new Set(), replay: null, hist: new Map(), rows: [], lcId: null, pickCb: null,
  custom: store.get('custom', []), alerts: store.get('alerts', false),
  settings: { ...{ model: DEFAULTS.model, multiple: DEFAULTS.multiple, rf: DEFAULTS.rf, gmpe: DEFAULTS.gmpe, clustering: 'etas' }, ...store.get('settings2', {}) }, // settings2: version 1 stored other ground-motion models
  etas: null, buildings: null,
};
const now = () => (S.mode === 'replay' ? S.replay.t : Date.now());
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- formatting ----------
const money = (m) => `US$${m >= 100 || Number.isInteger(m) ? m.toFixed(0) : m.toFixed(1)}m`;
const bp = (s) => `${Math.round(s * 1e4).toLocaleString()} bp`;
const pct = (p, d = 1) => `${(p * 100).toFixed(d)}%`;
const signed = (v, d = 2) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(d);
const cls = (v, eps = 0.005) => (v > eps ? 'up' : v < -eps ? 'down' : '');
function ago(t, ref = now()) {
  const s = Math.max(0, (ref - t) / 1000);
  return s < 60 ? `${Math.round(s)} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
}
const mg = (e) => (e.m0 ?? e.mag).toFixed(1); // magnitude as published; prices use the moment magnitude
const utc = (t) => { const d = new Date(t); return `${fmtDate(t)} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`; };
const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
function loading(msg) {
  let el = document.querySelector('.loading');
  if (!msg) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.className = 'loading'; document.body.append(el); }
  el.textContent = msg;
}

// ---------- boot and live feed ----------
async function boot() {
  buildReplayMenu(); bindUI();
  loading('Loading a century of earthquakes…');
  let events;
  try { events = await Feed.loadSnapshot(); } catch (e) { loading('Could not load the catalogue snapshot. Serve this folder over HTTP (see README).'); return; }
  const get = async (f) => { try { const r = await fetch(f); return r.ok ? await r.json() : null; } catch { return null; } };
  const [fit, buildings] = await Promise.all([get('data/etas_fit.json'), get('data/gem/buildings.json')]);
  S.etas = fit?.pricing ?? null; // without it, aftershocks fall back to Reasenberg-Jones
  S.buildings = buildings;
  loading('Declustering, smoothing seismicity and structuring the book…'); await frame();
  S.live = new Engine(events, engOpts()).build(); S.eng = S.live;
  loading(); renderAll();
  try {
    const add = await Feed.query(events[events.length - 1].t - 2 * DAY, null, 4.5);
    S.live.merge(add); setOnline(true);
  } catch (e) { setOnline(false, e); }
  if (S.mode === 'live') renderAll();
  S.nextPoll = Date.now() + POLL_MS;
  setInterval(pollNow, POLL_MS);
  setInterval(clockTick, 1000); clockTick();
}
async function pollNow() {
  try {
    const { events } = await Feed.poll();
    const r = S.live.merge(events);
    r.added.forEach((e) => S.newIds.add(e.id));
    notify(r.added);
    setOnline(true);
  } catch (e) { setOnline(false, e); }
  S.nextPoll = Date.now() + POLL_MS;
  if (S.mode === 'live') renderAll();
}
function setOnline(ok, e) { S.online = ok; S.err = e ? String(e.message || e) : ''; if (ok) S.lastSync = Date.now(); clockTick(); }
function clockTick() {
  const dot = $('dot'), st = $('statusText');
  if (S.mode === 'replay') {
    dot.className = 'dot'; st.textContent = `Replay · ${S.replay.p.name} · ${S.replay.playing ? 'playing' : 'paused'}`;
    $('clock').textContent = utc(S.replay.t);
  } else {
    if (S.online) { dot.className = 'dot live'; st.textContent = `Live · USGS synced ${ago(S.lastSync, Date.now())} · next check in ${Math.max(0, Math.round((S.nextPoll - Date.now()) / 1000))} s`; }
    else if (S.online === false) { dot.className = 'dot err'; st.textContent = `Offline · showing catalogue to ${fmtDate(S.live?.events.at(-1)?.t ?? Date.now())}`; st.title = S.err; }
    $('clock').textContent = utc(Date.now());
  }
}

// ---------- valuation snapshot ----------
function histKey(x) { const E = S.eng; return `${x.bond.id}|${E.events.length}|${E.scenarios.length}|${Math.floor(now() / 36e5)}|${E.events.at(-1)?.mag}`; }
function history(x) {
  if (S.mode === 'replay') return S.replay.paths.get(x.bond.id) || [];
  const k = histKey(x); let h = S.hist.get(x.bond.id);
  if (!h || h.k !== k) { h = { k, pts: S.eng.history(x, x.bond.issue, now()) }; S.hist.set(x.bond.id, h); }
  return h.pts;
}
function compute() {
  const t = now(), E = S.eng;
  S.rows = E.book.map((x) => {
    const v = E.valueAt(x, t), v1 = E.valueAt(x, t - DAY);
    return { x, v, d24: v.clean - v1.clean, uplift: v.matured || v.writedown >= 0.999 ? 0 : E.uplift(x, t) };
  });
}

// ---------- render ----------
function renderAll() {
  if (!S.eng) return;
  compute();
  if (!S.eng.book.some((x) => x.bond.id === S.sel)) S.sel = S.eng.book[0].bond.id;
  renderHead(); renderBook(); renderDetail(); renderEvents(); renderStats(); renderScenarios();
  drawMapBase(); clockTick(); lab.render();
}
const selRow = () => S.rows.find((r) => r.x.bond.id === S.sel);
const recentEvents = (days = 30, minM = 4.5) => { const t = now(); return S.eng.all.filter((e) => e.t <= t && e.t > t - days * DAY && e.mag >= minM); };

function renderHead() {
  const rows = S.rows, tot = rows.reduce((a, r) => a + r.x.bond.notional, 0);
  const mtm = rows.reduce((a, r) => a + r.x.bond.notional * r.v.clean / 100, 0);
  const pnl = rows.reduce((a, r) => a + r.x.bond.notional * r.d24 / 100, 0);
  const fair = rows.reduce((a, r) => a + r.x.bond.notional * r.v.fair, 0) / tot;
  const iss = rows.reduce((a, r) => a + r.x.bond.notional * r.x.terms.spread, 0) / tot;
  const el = rows.reduce((a, r) => a + r.x.bond.notional * (r.v.elTerm + r.v.writedown), 0);
  const top = rows.slice().sort((a, b) => b.uplift - a.uplift)[0];
  const rec = recentEvents(30, 4.5), last = rec.at(-1);
  const n5 = rec.filter((e) => e.mag >= 5).length, exp5 = (S.eng.hist.perYear5 * 30) / 365.25;
  const hit = rows.filter((r) => r.v.writedown > 0).sort((a, b) => b.v.writedown - a.v.writedown)[0];
  const kp = [
    ['Book value', money(mtm), `<span class="${cls(pnl, 0.0005)}">${signed(pnl, 2)}m</span> in 24 h on ${money(tot)} notional`],
    ['Fair spread, book', bp(fair), `issued at ${bp(iss)}`],
    ['Expected loss to maturity', money(el), `${pct(el / tot, 2)} of notional`],
    ['Aftershock uplift, 30 days', top.uplift > 0.005 ? `+${pct(top.uplift, 0)}` : 'None', top.uplift > 0.005 ? `${esc(top.x.bond.city)} payout risk` : 'All cities at background rate'],
    ['Latest regional quake', last ? `M${mg(last)}` : '–', last ? `${esc(last.place || 'Region')} · ${ago(last.t)}` : 'None in 30 days'],
    ['M≥5 in last 30 days', `${n5}`, `long-term average ${exp5.toFixed(1)}`],
  ];
  $('kpis').innerHTML = kp.map(([l, v, s]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join('');
  let h;
  if (hit) { const ev = hit.v.hits.at(-1).e; h = `${hit.x.bond.city} bond triggered: ${pct(hit.v.writedown, 0)} of principal paid after the M${mg(ev)}${ev.scenario ? ' scenario' : ''}`; }
  else if (top.uplift > 0.1) h = `Aftershocks lift ${top.x.bond.city} payout risk ${pct(top.uplift, 0)} above normal for the next 30 days`;
  else h = `Book steady at ${money(mtm)}: no trigger has fired and aftershock risk is near background`;
  $('headline').textContent = h;
  $('lede').textContent = S.mode === 'replay'
    ? `Replaying ${S.replay.p.name}. The book was re-issued on ${fmtDate(S.replay.start)} using only the catalogue known then; real USGS events arrive in order.`
    : 'Nine hypothetical parametric cat bonds on Indian cities, structured from the earthquake record since 1900 and revalued whenever the live USGS feed reports a quake in the region.';
}

function spark(pts) {
  if (pts.length < 2) return '';
  const ys = pts.map((p) => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1, t0 = pts[0][0], t1 = pts.at(-1)[0] || t0 + 1;
  const d = pts.map(([t, v], i) => `${i ? 'L' : 'M'}${((t - t0) / (t1 - t0 || 1) * 68 + 1).toFixed(1)},${(21 - (v - lo) / span * 20).toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 70 22" aria-hidden="true"><path d="${d}"/></svg>`;
}
function status(r) {
  if (r.v.matured) return '<span class="pill ok">Matured</span>';
  if (r.v.writedown >= 0.999) return '<span class="pill hit">Exhausted</span>';
  if (r.v.writedown > 0) return `<span class="pill hit">Paid ${pct(r.v.writedown, 0)}</span>`;
  if (r.uplift > 0.1) return '<span class="pill warn">Elevated</span>';
  return '<span class="pill ok">Normal</span>';
}
function renderBook() {
  $('bookNote').textContent = `Clean price per 100 · as of ${utc(now())}`;
  $('bookTab').innerHTML = `<thead><tr><th>Bond</th><th class="n">Price</th><th class="n">24 h</th><th class="n">Fair spread</th><th class="n hide-s">P(trigger)</th><th class="n hide-s">Uplift</th><th>Status</th><th class="hide-s">Since issue</th></tr></thead><tbody>${S.rows.map((r) => {
    const b = r.x.bond, ch = r.v.clean - 100;
    return `<tr data-id="${b.id}" class="${b.id === S.sel ? 'sel' : ''}"><td class="city"><b>${esc(b.city)}</b><span>${money(b.notional)} · Z${b.zone}</span></td>
      <td class="n"><b>${r.v.clean.toFixed(2)}</b></td><td class="n ${cls(r.d24)}">${signed(r.d24)}</td>
      <td class="n">${r.v.writedown >= 0.999 || r.v.matured ? '–' : bp(r.v.fair)}</td><td class="n hide-s">${pct(r.v.paTerm, 1)}</td>
      <td class="n hide-s ${r.uplift > 0.1 ? 'acc' : ''}">${r.uplift > 0.005 ? '+' + pct(r.uplift, 0) : '–'}</td><td>${status(r)}</td><td class="hide-s" title="${ch >= 0 ? '+' : ''}${ch.toFixed(2)} since issue">${spark(history(r.x))}</td></tr>`;
  }).join('')}</tbody>`;
}

function renderDetail() {
  const r = selRow(), x = r.x, b = x.bond, T = x.terms, t = now();
  const pts = history(x);
  const ys = pts.map((p) => p[1]).concat([100]), lo = Math.min(...ys), hi = Math.max(...ys), pad = Math.max((hi - lo) * 0.15, 0.15);
  const evs = S.eng.all.filter((e) => e.t > b.issue && e.t <= t && (e.scenario || (e.mag >= 5.5 && H.indexPGA(e, b) >= 0.3 * T.A)));
  const markers = evs.sort((a, c) => c.mag - a.mag).slice(0, 6);
  $('pxTitle').textContent = `${b.city}: ${r.v.clean.toFixed(2)} (${signed(r.v.clean - 100)} since issue)`;
  $('pxSub').textContent = 'Clean price per 100. Lines mark quakes that moved it.';
  priceChart($('pxChart'), { pts, y0: Math.max(0, lo - pad), y1: hi + pad, markers, label: `${b.city} bond price history` });
  const fc = S.eng.forecast(x, t), up = r.uplift;
  $('fcTitle').textContent = up > 0.005 ? `Aftershocks add ${pct(up, 0)} to ${b.city} payout risk over the next 30 days` : `${b.city} payout risk is at its long-term rate`;
  forecastChart($('fcChart'), fc);
  // trigger meter: largest index since issue
  let best = null;
  for (const e of S.eng.all) { if (e.t <= b.issue || e.t > t || e.mag < H.MMIN) continue; const v = H.indexPGA(e, b); if (!best || v > best.v) best = { v, e }; }
  const top = T.E * 1.4, P = (v) => Math.min(100, (v / top) * 100);
  $('meter').innerHTML = `<div class="trk"><div class="zone" style="left:${P(T.A)}%;width:${P(T.E) - P(T.A)}%"></div>${best ? `<div class="val" style="left:calc(${P(best.v)}% - 1px)"></div>` : ''}</div>
    <div class="cap"><span>Largest index since issue, M≥5.5: <b>${best ? best.v.toFixed(3) + ' g' : '–'}</b>${best ? ` (M${mg(best.e)}, ${fmtDate(best.e.t)})` : ''}</span><span>${pct(best ? best.v / T.A : 0, 0)} of attachment</span></div>`;
  $('tsTitle').textContent = `${b.city} term sheet`;
  const rows = [
    ['Notional', money(b.notional)], ['Term', `${fmtDate(b.issue)} – ${fmtDate(b.maturity)}`],
    ['Trigger', 'Modelled PGA at city centre'], ['Attachment', `${T.A.toFixed(3)} g`], ['Exhaustion', `${T.E.toFixed(3)} g`],
    ['Annual P(attach) at issue', pct(T.pfl, 2)], ['Annual expected loss', pct(T.el, 2)],
    ['Issue spread', `${bp(T.spread)}${Math.abs(T.spread - T.longRunSpread) > 5e-5 ? ` (long-run ${bp(T.longRunSpread)})` : ''}`],
    ['Coupon', `${pct(T.rf, 2)} + ${bp(T.spread)} = ${pct(T.coupon, 2)}`], ['Risk loading θ', `${T.theta.toFixed(2)}× EL`],
    ['Principal paid out', r.v.writedown > 0 ? pct(r.v.writedown, 1) : 'None'],
  ];
  $('tsTab').innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join('');
}

function renderEvents() {
  const t = now(), E = S.eng;
  const list = recentEvents(30, 4.5).sort((a, b) => b.t - a.t).slice(0, 25);
  $('evTitle').textContent = list.length ? `Regional events, last 30 days (${list.length})` : 'Regional events, last 30 days';
  if (!list.length) { $('liveCat').hidden = true; $('evTab').innerHTML = '<tbody><tr><td class="muted">No M≥4.5 events in the India–Himalaya window in the last 30 days.</td></tr></tbody>'; return; }
  const base = new Map(S.rows.map((r) => [r.x.bond.id, r.v.clean]));
  const lcEv = renderLiveCat(list);
  $('evTab').innerHTML = `<thead><tr><th>When</th><th>M</th><th>Where</th><th class="n hide-s">Depth</th><th>Nearest bond</th><th class="n">Index</th><th class="n">Impact</th></tr></thead><tbody>${list.map((e) => {
    let near = null; for (const x of E.book) { const d = H.distKm(e.lat, e.lon, x.bond.lat, x.bond.lon); if (!near || d < near.d) near = { x, d }; }
    const idx = H.indexPGA(e, near.x.bond), rel = idx / near.x.terms.A;
    const imp = base.get(near.x.bond.id) - E.valueAt(near.x, t, e).clean;
    const mc = e.mag >= 6 ? 'm6' : e.mag >= 5 ? 'm5' : '';
    const place = e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.place)}</a>` : esc(e.place);
    return `<tr data-ev="${esc(e.id)}" class="${e.scenario ? 'scn' : ''}${lcEv && e.id === lcEv.id ? ' pick' : ''}"><td title="${utc(e.t)}">${S.newIds.has(e.id) ? '<b class="acc">New</b> ' : ''}${ago(e.t, t)}</td><td><span class="mag ${mc}" title="Moment magnitude used: ${e.mag.toFixed(2)}">${mg(e)}</span></td>
      <td class="place">${place}</td><td class="n hide-s">${e.depth.toFixed(0)} km</td><td>${esc(near.x.bond.city)} <span class="muted">${near.d.toFixed(0)} km</span></td>
      <td class="n ${rel >= 1 ? 'down' : ''}">${idx.toFixed(3)} g <span class="muted">${pct(rel, 0)}</span></td><td class="n ${cls(-imp, 0.0005)}">${Math.abs(imp) < 0.0005 ? '–' : signed(-imp, 3)}</td></tr>`;
  }).join('')}</tbody>`;
}

function renderStats() {
  const E = S.eng, hs = E.hist, clusters = E.book.reduce((a, x) => a + E.clusters(x, now()).length, 0);
  const rows = [
    ['Events used before issue', `${hs.n.toLocaleString()} since ${new Date(hs.start).getUTCFullYear()}`], ['Mainshocks after declustering', hs.nMain.toLocaleString()],
    ['b-value (Weichert)', `${E.b.b.toFixed(2)} ± ${E.b.se.toFixed(2)}`], ['Mainshocks a year, M≥5.5', E.b.rate.toFixed(1)], ['Earthquakes a year, M≥5', hs.perYear5.toFixed(0)],
    ['Event–bond pairs with live clustering', clusters.toLocaleString()], ['Events in catalogue', E.events.length.toLocaleString()],
    ['Ground motion', H.GMPES[E.opts.gmpe].name], ['Clustering', H.getClustering() === 'etas' ? `ETAS fit (n = ${S.etas.n.toFixed(2)}, p = ${S.etas.p.toFixed(2)})` : 'Reasenberg–Jones generic'],
    ['Spread model', S.settings.model === 'lane' ? 'Lane (2000)' : `${S.settings.multiple}× expected loss`], ['Model build', `${Math.round(E.buildMs)} ms in your browser`],
  ];
  $('statTab').innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join('');
}
function renderScenarios() {
  const sc = S.eng.scenarios;
  $('clearScn').hidden = !sc.length;
  $('scnList').innerHTML = sc.length ? sc.map((s) => `<li><span><span class="mag m6">${s.mag.toFixed(1)}</span> ${s.lat.toFixed(2)}°N ${s.lon.toFixed(2)}°E · ${fmtDate(s.t)}</span><button type="button" data-rm="${s.id}" aria-label="Remove scenario">Remove</button></li>`).join('')
    : '<li class="muted">None. Use “Drop a quake” on the map to stress the book.</li>';
}

// ---------- map ----------
const M = { land: null, heat: null, heatKey: null, base: null, P: null, W: 0, H: 0, anim: 0 };
async function loadLand() { try { M.land = await (await fetch('data/land.json')).json(); } catch { M.land = []; } }
function drawMapBase() {
  const box = $('map'), c = $('mapc'), W = box.clientWidth, Hh = box.clientHeight; if (!W || !S.eng) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(Hh * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(Hh * dpr); }
  M.W = W; M.H = Hh; const P = (M.P = projection(W, Hh));
  const base = (M.base ||= document.createElement('canvas')); base.width = c.width; base.height = c.height;
  const g = base.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const col = { sea: cssVar('--sea'), land: cssVar('--land'), coast: cssVar('--coast'), acc: cssVar('--accent'), old: cssVar('--old'), ink: cssVar('--ink'), panel: cssVar('--panel'), muted: cssVar('--muted'), down: cssVar('--down') };
  g.fillStyle = col.sea; g.fillRect(0, 0, W, Hh);
  if (M.land) {
    g.beginPath();
    for (const ring of M.land) ring.forEach(([lo, la], i) => (i ? g.lineTo(P.x(lo), P.y(la)) : g.moveTo(P.x(lo), P.y(la))));
    g.fillStyle = col.land; g.fill(); g.strokeStyle = col.coast; g.lineWidth = 1; g.stroke();
  }
  const hk = `${S.eng.issue}|${col.acc}`;
  if (M.heatKey !== hk) { M.heat = heatImage(S.eng.grid, hexRgb(col.acc)); M.heatKey = hk; }
  g.imageSmoothingEnabled = true; g.drawImage(M.heat, P.x(H.BBOX.lon0), P.y(H.BBOX.lat1), P.x(H.BBOX.lon1) - P.x(H.BBOX.lon0), P.y(H.BBOX.lat0) - P.y(H.BBOX.lat1));
  g.font = '11px "IBM Plex Sans", sans-serif'; g.fillStyle = col.muted; g.strokeStyle = col.coast; g.globalAlpha = 0.5; g.lineWidth = 0.5;
  for (let lo = 70; lo <= 90; lo += 10) { g.beginPath(); g.moveTo(P.x(lo), 0); g.lineTo(P.x(lo), Hh); g.stroke(); g.fillText(`${lo}°E`, P.x(lo) + 3, Hh - 6); }
  for (let la = 10; la <= 35; la += 5) { g.beginPath(); g.moveTo(0, P.y(la)); g.lineTo(W, P.y(la)); g.stroke(); g.fillText(`${la}°N`, 4, P.y(la) - 3); }
  g.globalAlpha = 1;
  const t = now(), recent = t - 30 * DAY;
  g.fillStyle = col.old; g.globalAlpha = 0.4;
  for (const e of S.eng.events) { if (e.t >= recent || e.t > t || e.mag < 5) continue; g.beginPath(); g.arc(P.x(e.lon), P.y(e.lat), 0.8 + (e.mag - 5) * 1.3, 0, 7); g.fill(); }
  g.globalAlpha = 1;
  for (const e of S.eng.all) {
    if (e.t < recent || e.t > t) continue;
    const r = 3 + (e.mag - 4.5) * 3.2, a = 1 - (t - e.t) / (30 * DAY) * 0.6;
    g.beginPath(); g.arc(P.x(e.lon), P.y(e.lat), r, 0, 7); g.globalAlpha = a * (e.scenario ? 0.9 : 0.75); g.fillStyle = col.acc; g.fill();
    g.globalAlpha = 1; g.lineWidth = 1.2; g.strokeStyle = col.panel; g.stroke();
    if (e.scenario) { g.setLineDash([3, 3]); g.strokeStyle = col.acc; g.beginPath(); g.arc(P.x(e.lon), P.y(e.lat), r + 5, 0, 7); g.stroke(); g.setLineDash([]); }
  }
  g.font = '600 12px "IBM Plex Sans", sans-serif';
  for (const r of S.rows) {
    const b = r.x.bond, px = P.x(b.lon), py = P.y(b.lat), sel = b.id === S.sel;
    if (sel) {
      for (const [m, dash] of [[7.5, []], [6.5, [4, 4]]]) { const rr = H.reachKm(m, r.x.terms.A, 15, r.x.bond.lat, r.x.bond.lon) * P.kmPx; g.setLineDash(dash); g.strokeStyle = col.ink; g.lineWidth = 1.3; g.beginPath(); g.arc(px, py, rr, 0, 7); g.stroke(); }
      g.setLineDash([]);
    }
    g.fillStyle = r.v.writedown > 0 ? col.down : col.ink; g.fillRect(px - 4, py - 4, 8, 8);
    g.lineWidth = 3; g.strokeStyle = col.panel; g.strokeText(b.city, px + 7, py + 4); g.fillStyle = col.ink; g.fillText(b.city, px + 7, py + 4);
  }
  M.pulse = S.eng.all.filter((e) => e.t <= t && e.t > t - DAY);
  composeMap();
  if (M.pulse.length && !reduceMotion && !M.anim) M.anim = requestAnimationFrame(animate);
}
function composeMap(phase = 0) {
  const c = $('mapc'), g = c.getContext('2d'); if (!M.base) return;
  g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(M.base, 0, 0);
  if (!M.pulse?.length) return;
  const dpr = c.width / M.W; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.strokeStyle = cssVar('--accent');
  for (const e of M.pulse) { const r = 4 + (e.mag - 4.5) * 3.2 + phase * 22; g.globalAlpha = 1 - phase; g.lineWidth = 2; g.beginPath(); g.arc(M.P.x(e.lon), M.P.y(e.lat), r, 0, 7); g.stroke(); }
  g.globalAlpha = 1;
}
function animate(ts) { M.anim = 0; if (!M.pulse?.length || document.hidden) { composeMap(); return; } composeMap((ts % 1800) / 1800); M.anim = requestAnimationFrame(animate); }
function mapHit(px, py) {
  const P = M.P; if (!P) return null; let best = null;
  const consider = (kind, obj, x, y) => { const d = Math.hypot(x - px, y - py); if (d < 12 && (!best || d < best.d)) best = { kind, obj, d }; };
  for (const r of S.rows) consider('city', r, P.x(r.x.bond.lon), P.y(r.x.bond.lat));
  const t = now();
  for (const e of S.eng.all) if (e.t <= t && (e.t > t - 30 * DAY || e.mag >= 6)) consider('event', e, P.x(e.lon), P.y(e.lat));
  return best;
}
function mapTip(hit, px, py) {
  const tip = $('tip'); if (!hit) { tip.hidden = true; return; }
  const sel = selRow().x;
  if (hit.kind === 'city') { const T = hit.obj.x.terms; tip.innerHTML = `<b>${esc(hit.obj.x.bond.city)}</b> · ${hit.obj.v.clean.toFixed(2)}<br>Attaches at ${T.A.toFixed(3)} g, exhausts at ${T.E.toFixed(3)} g`; }
  else { const e = hit.obj, idx = H.indexPGA(e, sel.bond); tip.innerHTML = `<b>M${mg(e)}</b> · ${fmtDate(e.t)}<br>${esc(e.place)}<br>Index at ${esc(sel.bond.city)}: ${idx.toFixed(3)} g (${pct(idx / sel.terms.A, 0)} of attachment)`; }
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${Math.min(M.W - w - 6, px + 12)}px`; tip.style.top = `${py + h + 16 > M.H ? py - h - 10 : py + 14}px`;
}

// ---------- replay ----------
function buildReplayMenu() { $('rpPreset').innerHTML = REPLAYS.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join(''); }
async function startReplay(id) {
  const p = REPLAYS.find((r) => r.id === id), start = Date.parse(p.start + 'T00:00:00Z'), end = Date.parse(p.end + 'T00:00:00Z');
  stopPlay();
  loading(`Fetching ${p.name} from USGS…`);
  const E = new Engine(S.live.events, engOpts());
  try { E.merge(await Feed.query(start - 2 * DAY, end + DAY, 4.5)); } catch { /* snapshot only */ }
  loading(`Re-issuing the book as of ${fmtDate(start)} with the catalogue known then…`); await frame();
  E.build(start);
  S.eng = E; S.mode = 'replay'; S.sel = p.focus;
  S.replay = { p, start, end, t: start, playing: false, speed: +$('rpSpeed').value, paths: new Map(), timer: 0 };
  record(); loading(); syncModes(); renderAll();
}
function record() {
  const R = S.replay;
  for (const x of S.eng.book) { const path = R.paths.get(x.bond.id) || []; path.push([R.t, S.eng.valueAt(x, R.t).clean]); R.paths.set(x.bond.id, path); }
  $('rpScrub').value = Math.round(((R.t - R.start) / (R.end - R.start)) * 1000);
  $('rpInfo').textContent = `${fmtDate(R.t)} · day ${Math.round((R.t - R.start) / DAY)} of ${Math.round((R.end - R.start) / DAY)}`;
}
function rebuildPaths() {
  const R = S.replay, step = Math.max(0.25, (R.t - R.start) / DAY / 160);
  for (const x of S.eng.book) R.paths.set(x.bond.id, R.t > R.start ? S.eng.history(x, R.start, R.t, step) : []);
  record();
}
function play() {
  const R = S.replay; if (!R) return; if (R.t >= R.end) { R.t = R.start; R.paths = new Map(); }
  R.playing = true; $('rpPlay').textContent = 'Pause';
  R.timer = setInterval(() => {
    R.t = Math.min(R.end, R.t + (R.speed * DAY) / 8); record(); renderAll();
    if (R.t >= R.end) stopPlay();
  }, 125);
}
function stopPlay() { const R = S.replay; if (!R) return; clearInterval(R.timer); R.playing = false; $('rpPlay').textContent = R.t >= R.end ? 'Replay again' : 'Play'; clockTick(); }
function syncModes() {
  $('mLive').setAttribute('aria-pressed', S.mode === 'live'); $('mReplay').setAttribute('aria-pressed', S.mode === 'replay');
  $('replayBar').hidden = S.mode !== 'replay';
}

// ---------- UI wiring ----------
function bindUI() {
  $('mLive').onclick = () => { stopPlay(); S.mode = 'live'; S.eng = S.live; syncModes(); renderAll(); };
  $('mReplay').onclick = () => startReplay($('rpPreset').value);
  $('rpPreset').onchange = () => startReplay($('rpPreset').value);
  $('rpPlay').onclick = () => (S.replay?.playing ? stopPlay() : play());
  $('rpSpeed').onchange = () => { if (S.replay) S.replay.speed = +$('rpSpeed').value; };
  $('rpScrub').oninput = () => { const R = S.replay; if (!R) return; stopPlay(); R.t = R.start + ($('rpScrub').value / 1000) * (R.end - R.start); rebuildPaths(); renderAll(); };
  $('bookTab').onclick = (e) => { const tr = e.target.closest('tr[data-id]'); if (!tr) return; S.sel = tr.dataset.id; store.set('sel', S.sel); renderAll(); };
  $('scM').oninput = () => { $('scMv').textContent = (+$('scM').value).toFixed(1); $('armM').textContent = (+$('scM').value).toFixed(1); };
  $('arm').onclick = () => { S.pickCb = null; setArmed(!S.armed); };
  $('evTab').onclick = (e) => { if (e.target.closest('a')) return; const tr = e.target.closest('tr[data-ev]'); if (!tr) return; S.lcId = tr.dataset.ev; renderEvents(); };
  $('alertBtn').onclick = toggleAlerts; syncAlerts();
  addEventListener('focus', () => { document.title = 'QuakeBond Live'; });
  $('clearScn').onclick = () => { S.eng.clearScenarios(); afterScenario(); };
  $('scnList').onclick = (e) => { const id = e.target.dataset?.rm; if (!id) return; S.eng.removeScenario(id); afterScenario(); };
  const c = $('mapc');
  c.onpointermove = (e) => { const r = c.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top; mapTip(S.armed ? null : mapHit(px, py), px, py); };
  c.onpointerleave = () => mapTip(null);
  c.onclick = (e) => {
    const r = c.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    if (S.armed) {
      const [lat, lon] = M.P.inv(px, py);
      if (lat < H.BBOX.lat0 || lat > H.BBOX.lat1 || lon < H.BBOX.lon0 || lon > H.BBOX.lon1) return;
      if (S.pickCb) { const cb = S.pickCb; S.pickCb = null; setArmed(false); cb(lat, lon); return; }
      S.eng.addScenario(+lat.toFixed(2), +lon.toFixed(2), +$('scM').value, 15, now() - 1000);
      setArmed(false); afterScenario(); return;
    }
    const hit = mapHit(px, py);
    if (hit?.kind === 'city') { S.sel = hit.obj.x.bond.id; store.set('sel', S.sel); renderAll(); }
  };
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.armed) setArmed(false); });
  $('stGmpe').value = S.settings.gmpe; $('stClust').value = S.settings.clustering;
  $('stModel').value = S.settings.model; $('stMult').value = S.settings.multiple; $('stRf').value = (S.settings.rf * 100).toFixed(2);
  $('stApply').onclick = async () => {
    S.settings = { model: $('stModel').value, multiple: Math.max(1, +$('stMult').value || 3), rf: Math.max(0, +$('stRf').value || 0) / 100, gmpe: $('stGmpe').value, clustering: $('stClust').value };
    store.set('settings2', S.settings);
    loading('Re-structuring the book…'); await frame();
    await rebuildLive();
    if (S.mode === 'replay') { const R = S.replay, E = new Engine(S.eng.events, engOpts()).build(R.start); E.scenarios = S.eng.scenarios; S.eng = E; rebuildPaths(); } else S.eng = S.live;
    S.hist.clear(); M.heatKey = null; loading(); lab.invalidate(); renderAll();
  };
  $('dlCsv').onclick = downloadCsv;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(M.rz); M.rz = requestAnimationFrame(() => { if (S.eng) { drawMapBase(); renderDetail(); } }); });
  ro.observe($('map')); ro.observe($('pxChart'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { M.heatKey = null; renderAll(); });
  new MutationObserver(() => { M.heatKey = null; renderAll(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
function setArmed(on, pick = false) {
  if (!on) S.pickCb = null;
  $('armnote').firstChild.textContent = pick ? 'Click the map to place the new bond' : 'Click anywhere on the map to drop an M';
  $('armM').hidden = pick; $('armnote').lastChild.textContent = pick ? '' : ' earthquake now';
  S.armed = on; $('arm').setAttribute('aria-pressed', on); $('armnote').hidden = !on; $('map').classList.toggle('armed', on); }
function afterScenario() { S.hist.clear(); if (S.mode === 'replay') rebuildPaths(); renderAll(); }
function downloadCsv() {
  const E = S.eng, cols = E.book.map((x) => x.bond.city);
  const series = E.book.map((x) => history(x)), n = Math.max(...series.map((s) => s.length));
  const lines = ['date,' + cols.join(',')];
  for (let i = 0; i < n; i++) { const t = series[0][i]?.[0]; if (t == null) continue; lines.push(new Date(t).toISOString().slice(0, 10) + ',' + series.map((s) => s[i]?.[1]?.toFixed(4) ?? '').join(',')); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  a.download = `quakebond-prices-${S.mode}.csv`; document.body.append(a); a.click(); a.remove();
}

// ---------- custom bonds, live-cat, alerts ----------
function engOpts() { return { ...S.settings, clustering: S.etas ? S.settings.clustering : 'rj', etas: S.etas, extra: S.custom }; }
async function rebuildLive() {
  const sc = S.live.scenarios; S.live = new Engine(S.live.events, engOpts()).build(); S.live.scenarios = sc;
  if (S.mode === 'live') S.eng = S.live;
}
async function addBond(def) {
  if (S.custom.some((b) => b.id === def.id)) { S.sel = def.id; renderAll(); $('map').scrollIntoView({ behavior: 'smooth' }); return; }
  S.custom = S.custom.concat(def); store.set('custom', S.custom);
  loading(`Structuring the ${def.city} bond…`); await frame(); await rebuildLive();
  if (S.mode === 'replay') { $('mLive').click(); }
  S.sel = def.id; S.hist.clear(); loading(); lab.invalidate(); renderAll(); $('map').scrollIntoView({ behavior: 'smooth' });
}
async function removeBond(id) {
  S.custom = S.custom.filter((b) => b.id !== id); store.set('custom', S.custom);
  loading('Re-structuring the book…'); await frame(); await rebuildLive(); S.hist.clear(); loading(); lab.invalidate(); renderAll();
}
const lab = createLab({
  eng: () => S.eng, sel: () => S.sel, settings: () => S.settings, buildings: () => S.buildings, customs: () => S.custom, addBond, removeBond,
  pick: (cb) => { S.pickCb = cb; setArmed(true, true); $('map').scrollIntoView({ behavior: 'smooth', block: 'center' }); },
});

// Event response for the chosen (or most consequential) recent event.
function renderLiveCat(list) {
  const el = $('liveCat'), book = S.eng.book;
  let ev = list.find((e) => e.id === S.lcId), auto = false;
  const target = (e) => book.reduce((a, x) => { const q = H.indexPGA(e, x.bond) / x.terms.A; return !a || q > a.q ? { x, q } : a; }, null);
  if (!ev) { let best = null; for (const e of list) { const t = target(e); if (!best || t.q > best.q) best = { e, q: t.q }; } ev = best?.e; auto = true; }
  if (!ev) { el.hidden = true; return null; }
  const { x } = target(ev), T = x.terms, r = R.eventResponse(ev, x.bond, T.A, T.E);
  const top = Math.max(T.E * 1.4, r.p95 * 1.15), P = (v) => Math.min(100, (v / top) * 100);
  el.hidden = false;
  el.innerHTML = `<h3>Event response: M${mg(ev)} ${esc(ev.place)} → ${esc(x.bond.city)}</h3>
    <p class="small muted" style="margin:0 0 8px">${auto ? 'Most consequential event of the last 30 days. ' : ''}While USGS revises magnitude (±0.2), location (±10 km) and depth (±5 km), the final index could land anywhere in the shaded band.</p>
    <div class="meter"><div class="trk"><div class="zone" style="left:${P(T.A)}%;width:${P(T.E) - P(T.A)}%"></div><div class="band90" style="left:${P(r.p5)}%;width:${Math.max(0.8, P(r.p95) - P(r.p5))}%"></div><div class="val" style="left:calc(${P(r.p50)}% - 1px)"></div></div>
    <div class="cap"><span>Index 90% range ${r.p5.toFixed(3)}–${r.p95.toFixed(3)} g, median ${r.p50.toFixed(3)} g</span><span>Attaches ${T.A.toFixed(3)} g</span></div></div>
    <div class="lc-stats"><div><b class="${r.pAny > 0.05 ? 'down' : ''}">${pct(r.pAny, 1)}</b><span>chance of any payout</span></div><div><b>${money(r.ef * x.bond.notional)}</b><span>expected payout</span></div><div><b>${pct(r.pFull, 1)}</b><span>chance of total loss</span></div><div><b>${(100 * (1 - r.ef)).toFixed(2)}</b><span>event-adjusted price per 100</span></div></div>`;
  return ev;
}

function syncAlerts() { $('alertBtn').setAttribute('aria-pressed', S.alerts); $('alertBtn').textContent = S.alerts ? 'Alerts on: M≥5 within 600 km' : 'Alert me about nearby quakes'; }
async function toggleAlerts() {
  const note = (t) => { $('alertNote').textContent = t; };
  if (!S.alerts) {
    if (!('Notification' in window)) { note('This browser does not support notifications.'); return; }
    let p = Notification.permission;
    try { if (p === 'default') p = await Notification.requestPermission(); } catch { p = 'denied'; }
    if (p !== 'granted') { note('Notifications are blocked for this site. Allow them in your browser settings, then try again.'); return; }
    note('You will get a notification while this tab is open.');
  } else note('');
  S.alerts = !S.alerts; store.set('alerts', S.alerts); syncAlerts();
}
function notify(added) {
  for (const e of added) {
    if (e.mag < 5) continue;
    const near = S.live.book.reduce((a, x) => { const d = H.distKm(e.lat, e.lon, x.bond.lat, x.bond.lon); return !a || d < a.d ? { x, d } : a; }, null);
    if (!near || near.d > 600) continue;
    document.title = `● M${mg(e)} near ${near.x.bond.city} · QuakeBond Live`;
    if (!S.alerts) continue;
    try { new Notification(`M${mg(e)} · ${e.place}`, { body: `${near.d.toFixed(0)} km from ${near.x.bond.city}. Index ${pct(H.indexPGA(e, near.x.bond) / near.x.terms.A, 0)} of attachment.`, tag: e.id }); } catch { /* not allowed here */ }
  }
}

await loadLand();
boot();
