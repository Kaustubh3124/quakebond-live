// Drawing helpers: the canvas map and the SVG charts.
import { BBOX } from './hazard.js';

export const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDate = (t, withYear = true) => { const d = new Date(t); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}${withYear ? ' ' + d.getUTCFullYear() : ''}`; };

export function niceTicks(lo, hi, n = 5) {
  const span = hi - lo || 1, raw = span / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p, out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toFixed(10));
  return out;
}
function timeTicks(t0, t1, W) {
  const span = (t1 - t0) / 864e5, maxN = Math.max(2, Math.floor(W / 80)), out = [];
  const months = span > 75 ? Math.max(1, Math.ceil(span / 30 / maxN)) : 0;
  if (months) {
    const d = new Date(t0); let y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
    for (;;) { const t = Date.UTC(y, m, 1); if (t > t1) break; if (m % months === 0) out.push([t, `${MON[m % 12]}${m % 12 === 0 || out.length === 0 ? ' ' + String(y + Math.floor(m / 12)).slice(2) : ''}`]); m++; if (m >= 12) { m -= 12; y++; } }
  } else {
    const step = Math.max(1, Math.ceil(span / maxN)) * 864e5;
    for (let t = Math.ceil(t0 / 864e5) * 864e5; t <= t1; t += step) out.push([t, fmtDate(t, false)]);
  }
  return out;
}

// ---------- map ----------
export function projection(W, H) {
  const { lon0, lon1, lat0, lat1 } = BBOX, k = Math.cos((22.5 * Math.PI) / 180);
  const s = Math.min(W / ((lon1 - lon0) * k), H / (lat1 - lat0));
  const ox = (W - (lon1 - lon0) * k * s) / 2, oy = (H - (lat1 - lat0) * s) / 2;
  return { x: (lon) => ox + (lon - lon0) * k * s, y: (lat) => oy + (lat1 - lat) * s, inv: (px, py) => [lat1 - (py - oy) / s, lon0 + (px - ox) / (k * s)], kmPx: s / 111.2 };
}

// Heat image of the smoothed-seismicity grid (one pixel per cell).
export function heatImage(grid, rgb) {
  const c = document.createElement('canvas'); c.width = grid.nx; c.height = grid.ny;
  const g = c.getContext('2d'), img = g.createImageData(grid.nx, grid.ny);
  const logs = Array.from(grid.rate, (r) => Math.log10(r)).sort((a, b) => a - b);
  const lo = logs[Math.floor(logs.length * 0.55)], hi = logs[Math.floor(logs.length * 0.995)];
  for (let y = 0; y < grid.ny; y++) for (let x = 0; x < grid.nx; x++) {
    const v = Math.log10(grid.rate[y * grid.nx + x]), a = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
    const i = ((grid.ny - 1 - y) * grid.nx + x) * 4; // row 0 is the northern edge
    img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2]; img.data[i + 3] = Math.round(a ** 1.3 * 150);
  }
  g.putImageData(img, 0, 0); return c;
}
export const hexRgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map((c) => c + c).join(''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };

// ---------- SVG line chart with optional area, markers and hover ----------
export function priceChart(el, { pts, y0, y1, markers = [], issue, fmtY = (v) => v.toFixed(2), label }) {
  const W = el.clientWidth, H = el.clientHeight; if (!W || !pts.length) { el.innerHTML = ''; return; }
  const m = { l: 48, r: 14, t: 14, b: 28 }, w = W - m.l - m.r, h = H - m.t - m.b;
  const t0 = pts[0][0], t1 = Math.max(pts[pts.length - 1][0], t0 + 864e5);
  const X = (t) => m.l + ((t - t0) / (t1 - t0)) * w, Y = (v) => m.t + h - ((Math.min(Math.max(v, y0), y1) - y0) / (y1 - y0)) * h;
  const yt = niceTicks(y0, y1, 4), xt = timeTicks(t0, t1, w);
  const d = pts.map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  el.innerHTML = `<svg role="img" aria-label="${esc(label || 'Price history')}">
    ${yt.map((v) => `<line class="grid" x1="${m.l}" x2="${m.l + w}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ax" x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtY(v)}</text>`).join('')}
    ${xt.map(([t, s]) => `<text class="ax" x="${X(t)}" y="${m.t + h + 18}" text-anchor="middle">${esc(s)}</text>`).join('')}
    ${issue && issue > t0 ? `<line class="par" x1="${X(issue)}" x2="${X(issue)}" y1="${m.t}" y2="${m.t + h}"/>` : ''}
    ${markers.map((k) => `<line class="mk${k.scenario ? ' scn' : ''}" x1="${X(k.t)}" x2="${X(k.t)}" y1="${m.t}" y2="${m.t + h}"/><text class="mkl" x="${Math.min(X(k.t) + 4, m.l + w - 30)}" y="${m.t + 12}">M${k.mag.toFixed(1)}</text>`).join('')}
    <path class="area" d="${d}L${X(last[0])},${m.t + h}L${X(t0)},${m.t + h}Z"/><path class="line" d="${d}"/>
    <circle class="dot" cx="${X(last[0])}" cy="${Y(last[1])}" r="4"/>
    <g class="hov" visibility="hidden"><line x1="0" x2="0" y1="${m.t}" y2="${m.t + h}"/><circle r="4"/><text y="${m.t + 12}"></text></g>
    <rect x="${m.l}" y="${m.t}" width="${w}" height="${h}" fill="transparent"/></svg>`;
  const svg = el.firstElementChild, g = svg.querySelector('.hov');
  svg.onpointermove = (e) => {
    const r = svg.getBoundingClientRect(), px = e.clientX - r.left;
    if (px < m.l || px > m.l + w) { g.setAttribute('visibility', 'hidden'); return; }
    const t = t0 + ((px - m.l) / w) * (t1 - t0); let best = pts[0];
    for (const p of pts) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
    const bx = X(best[0]); g.setAttribute('visibility', 'visible');
    g.querySelector('line').setAttribute('x1', bx); g.querySelector('line').setAttribute('x2', bx);
    g.querySelector('circle').setAttribute('cx', bx); g.querySelector('circle').setAttribute('cy', Y(best[1]));
    const tx = g.querySelector('text'); tx.textContent = `${fmtDate(best[0])}  ${fmtY(best[1])}`;
    tx.setAttribute('x', bx > m.l + w / 2 ? bx - 8 : bx + 8); tx.setAttribute('text-anchor', bx > m.l + w / 2 ? 'end' : 'start');
  };
  svg.onpointerleave = () => g.setAttribute('visibility', 'hidden');
}

// Stacked area: background vs clustering payout intensity over the next year.
export function forecastChart(el, pts) {
  const W = el.clientWidth, H = el.clientHeight; if (!W || !pts.length) return;
  const m = { l: 48, r: 14, t: 14, b: 28 }, w = W - m.l - m.r, h = H - m.t - m.b;
  const ymax = Math.max(...pts.map(([, v]) => v.bg + v.cl)) * 1.1 * 100;
  const yt = niceTicks(0, ymax, 4), top = Math.max(yt[yt.length - 1] || 0, ymax);
  const X = (d) => m.l + (d / pts[pts.length - 1][0]) * w, Y = (v) => m.t + h - (v * 100 / top) * h;
  const bgD = pts.map(([d, v], i) => `${i ? 'L' : 'M'}${X(d).toFixed(1)},${Y(v.bg).toFixed(1)}`).join('');
  const tot = pts.map(([d, v], i) => `${i ? 'L' : 'M'}${X(d).toFixed(1)},${Y(v.bg + v.cl).toFixed(1)}`).join('');
  const back = pts.slice().reverse().map(([d, v]) => `L${X(d).toFixed(1)},${Y(v.bg).toFixed(1)}`).join('');
  el.innerHTML = `<svg role="img" aria-label="Payout intensity forecast">
    ${yt.map((v) => `<line class="grid" x1="${m.l}" x2="${m.l + w}" y1="${Y(v / 100)}" y2="${Y(v / 100)}"/><text class="ax" x="${m.l - 6}" y="${Y(v / 100) + 4}" text-anchor="end">${v < 1 ? v.toFixed(2) : v.toFixed(1)}%</text>`).join('')}
    ${[0, 90, 180, 270, 365].map((d) => `<text class="ax" x="${X(d)}" y="${m.t + h + 18}" text-anchor="${d ? (d === 365 ? 'end' : 'middle') : 'start'}">${d ? '+' + d + 'd' : 'now'}</text>`).join('')}
    <path class="bgarea" d="${bgD}L${X(pts[pts.length - 1][0])},${m.t + h}L${m.l},${m.t + h}Z"/>
    <path class="clarea" d="${tot}${back}Z"/><path class="line" d="${tot}"/></svg>`;
}

// Annual loss vs return period (log x).
export function curveChart(el, pts, { fmtY = (v) => v.toFixed(0), marks = [] } = {}) {
  const W = el.clientWidth, H = el.clientHeight; if (!W) return;
  if (!pts.length) { el.innerHTML = '<p class="muted small">No simulated year triggered a payout.</p>'; return; }
  const m = { l: 52, r: 16, t: 14, b: 30 }, w = W - m.l - m.r, h = H - m.t - m.b;
  const xmax = Math.max(...pts.map((p) => p[0])), lx = Math.log10(xmax), ymax = Math.max(...pts.map((p) => p[1])) * 1.08;
  const yt = niceTicks(0, ymax, 4), top = Math.max(yt.at(-1) || 0, ymax);
  const X = (T) => m.l + (Math.log10(Math.max(1, T)) / lx) * w, Y = (v) => m.t + h - (v / top) * h;
  const d = pts.slice().sort((a, b) => a[0] - b[0]).map(([T, v], i) => `${i ? 'L' : 'M'}${X(T).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  const xt = [1, 10, 100, 1000, 10000, 100000].filter((T) => T <= xmax);
  el.innerHTML = `<svg role="img" aria-label="Exceedance curve">
    ${yt.map((v) => `<line class="grid" x1="${m.l}" x2="${m.l + w}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ax" x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtY(v)}</text>`).join('')}
    ${xt.map((T) => `<text class="ax" x="${X(T)}" y="${m.t + h + 18}" text-anchor="${T === 1 ? 'start' : 'middle'}">${T.toLocaleString()} yr</text>`).join('')}
    <path class="line" d="${d}"/>
    ${marks.filter(([T]) => T <= xmax).map(([T, v, lab]) => `<circle class="dot" cx="${X(T)}" cy="${Y(v)}" r="4"/><text class="mkl" x="${X(T) - 8}" y="${Y(v) - 9}" text-anchor="end">${esc(lab)}</text>`).join('')}</svg>`;
}

// Scatter of payout (y) against the loss-layer share (x), both 0..1.
export function scatterChart(el, pts, { xl = 'Loss layer hit', yl = 'Payout' } = {}) {
  const W = el.clientWidth, H = el.clientHeight; if (!W) return;
  const m = { l: 44, r: 14, t: 12, b: 36 }, w = W - m.l - m.r, h = H - m.t - m.b, X = (v) => m.l + v * w, Y = (v) => m.t + h - v * h;
  el.innerHTML = `<svg role="img" aria-label="Payout against loss">
    <rect x="${m.l}" y="${m.t}" width="${w}" height="${h}" fill="none" class="frame"/>
    <line class="par" x1="${X(0)}" y1="${Y(0)}" x2="${X(1)}" y2="${Y(1)}"/>
    ${[0, 0.5, 1].map((v) => `<text class="ax" x="${X(v)}" y="${m.t + h + 16}" text-anchor="middle">${v * 100}%</text><text class="ax" x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v * 100}%</text>`).join('')}
    <text class="ax" x="${m.l + w}" y="${m.t + h + 32}" text-anchor="end">${esc(xl)}</text>
    <text class="ax" x="${m.l + 6}" y="${m.t + 14}">${esc(yl)}</text>
    <text class="ax" x="${m.l + w - 6}" y="${Y(0) - 8}" text-anchor="end">missed payouts</text>
    <text class="ax" x="${m.l + 8}" y="${Y(0.5)}" >paid, no loss</text>
    ${pts.map(([a, b]) => `<circle class="sc" cx="${X(a).toFixed(1)}" cy="${Y(b).toFixed(1)}" r="3"/>`).join('')}</svg>`;
}

// Legend for multiChart, as HTML so it wraps on narrow screens.
export const legendHtml = (series) => `<div class="legend">${series.map((s) => `<span><svg width="22" height="10" aria-hidden="true"><line x1="0" x2="22" y1="5" y2="5" stroke="${s.color}" stroke-width="2.2" stroke-dasharray="${s.dash || ''}"/></svg>${esc(s.name)}</span>`).join('')}</div>`;
// Several price paths against days since issue. series: [{ name, pts: [[day, price]], color, dash }]
export function multiChart(el, series, { mark } = {}) {
  const W = el.clientWidth, H = el.clientHeight; if (!W) return;
  const m = { l: 44, r: 14, t: 14, b: 30 }, w = W - m.l - m.r, h = H - m.t - m.b;
  const all = series.flatMap((s) => s.pts), xmax = Math.max(...all.map((p) => p[0]), 1);
  const yt = niceTicks(0, 100, 4), X = (d) => m.l + (d / xmax) * w, Y = (v) => m.t + h - (v / 100) * h;
  const xt = niceTicks(0, xmax, Math.max(2, Math.floor(w / 90)));
  el.innerHTML = `<svg role="img" aria-label="Price paths by model">
    ${yt.map((v) => `<line class="grid" x1="${m.l}" x2="${m.l + w}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ax" x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    ${xt.map((d) => `<text class="ax" x="${X(d)}" y="${m.t + h + 18}" text-anchor="middle">${d === 0 ? 'issue' : 'day ' + d}</text>`).join('')}
    ${mark != null ? `<line class="grid" x1="${X(mark)}" x2="${X(mark)}" y1="${m.t}" y2="${m.t + h}" stroke-dasharray="3 3"/><text class="ax" x="${X(mark) + 4}" y="${m.t + 12}">mainshock</text>` : ''}
    ${series.map((s) => `<path fill="none" stroke="${s.color}" stroke-width="2" stroke-dasharray="${s.dash || ''}" d="${s.pts.map(([d, v], i) => `${i ? 'L' : 'M'}${X(d).toFixed(1)},${Y(v).toFixed(1)}`).join('')}"/>`).join('')}</svg>`;
}
