// Figures of the paper, the supplement and the guide as pure functions of the result files: FIGS.name(data, width)
// returns { svg, legend, height }. The browser draws them at the width of the page, scripts/figures.mjs writes the same
// drawings as PDF for LaTeX. One colour per model set everywhere: blue = best-tested, orange = published Indian, green =
// second set. Marks carry data-t with the text of their tooltip.
import * as G from './gmm.js';
import { TRIG, design, frontCase, local, num, pct } from './tables.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const C = { tested: 'var(--s1)', india: 'var(--s2)', alt: 'var(--s3)', grey: 'var(--muted)', ink: 'var(--ink)' };
const NAME = { tested: 'Best-tested models', india: 'Published Indian models', alt: 'Second set' };
const f1 = (v) => v.toFixed(1), short = (s) => s.replace(/ \(.*\)/, '').replace(' NCR', '');
const text = (x, y, s, a = 'start', o = '') => `<text x="${f1(x)}" y="${f1(y)}" text-anchor="${a}"${o}>${esc(s)}</text>`;
const HALO = 'paint-order:stroke;stroke:var(--panel);stroke-width:4px', INK = ' style="fill:var(--ink)"', BOLD = ' style="fill:var(--ink);font-weight:600"';
const wrap = (W, H, body, label) => `<svg viewBox="0 0 ${W} ${f1(H)}" width="${W}" height="${f1(H)}" role="img" aria-label="${esc(label)}">${body}</svg>`;
const dot = (x, y, c, { r = 5, hollow = false, t = '' } = {}) => `<g data-t="${esc(t)}"><circle cx="${f1(x)}" cy="${f1(y)}" r="${r + 6}" fill="transparent"/><circle cx="${f1(x)}" cy="${f1(y)}" r="${r}" fill="${hollow ? 'var(--panel)' : c}" stroke="${hollow ? c : 'var(--panel)'}" stroke-width="${hollow ? 2 : 1.5}"/></g>`;
export const legend = (items) => `<div class="legend">${items.map((i) => `<span><svg width="${i.line ? 24 : 14}" height="12" aria-hidden="true">${i.line ? `<line x1="1" x2="23" y1="6" y2="6" stroke="${i.c}" stroke-width="${i.wide || 2}" stroke-linecap="round" opacity="${i.wide ? 0.4 : 1}"${i.dash ? ` stroke-dasharray="${i.dash}"` : ''}/>` : i.tick ? `<line x1="7" x2="7" y1="0" y2="12" stroke="${i.c}" stroke-width="2"/>` : `<circle cx="7" cy="6" r="4.5" fill="${i.hollow ? 'none' : i.c}" stroke="${i.c}" stroke-width="${i.hollow ? 2 : 0}"/>`}</svg>${esc(i.name)}</span>`).join('')}</div>`;
const sets = (...k) => k.map((m) => ({ name: NAME[m], c: C[m] }));

// Rows of dots with optional ranges, in one or more panels that share the row labels.
// item: { v, lo, hi, c, hollow, tick, wide, t }; several items in a row are spread vertically unless `flat`.
function rowsChart(W, rows, panels, { rh: rowHeight = 28, label = '', flat = false } = {}) {
  if (panels.length > 1 && W < 560) { // stack the panels on narrow screens
    const parts = panels.map((p) => rowsChart(W, rows, [p], { rh: rowHeight, label: p.title || label, flat })); return { svg: parts.map((q) => q.svg).join(''), height: parts.reduce((a, q) => a + q.height, 0) };
  }
  const narrow = W < 640, names = rows.map((r) => (narrow ? short(r.label) : r.label)), need = Math.max(...names.map((n) => n.length)) * 6.9 + 18;
  const stack = need > W * 0.42, lab = stack ? 22 : need, rh = rowHeight + (stack ? 14 : 0), gap = 44, w = (W - lab - 20 - gap * (panels.length - 1)) / panels.length; // labels above the marks when they would take too much room
  const fold = (t) => t.split(' ').reduce((l, q) => { if (l.length && (l[l.length - 1] + q).length * 6.4 < w + (panels.length > 1 ? 0 : lab)) l[l.length - 1] += ' ' + q; else l.push(q); return l; }, []);
  const axes = panels.map((p) => (p.axis ? fold(p.axis) : [])), top = panels.some((p) => p.title) ? 40 : 22, bot = 28 + 16 * Math.max(...axes.map((l) => l.length)), H = top + rows.length * rh + bot; let s = '';
  const y = (i) => top + i * rh + (stack ? 14 : 0) + rowHeight / 2;
  rows.forEach((r, i) => { s += stack ? '' : text(lab - 10, y(i) + 4, names[i], 'end', r.bold ? BOLD : INK); if (r.rule) s += `<line class="grid" x1="0" x2="${W}" y1="${f1(top + i * rh)}" y2="${f1(top + i * rh)}"/>`; });
  panels.forEach((p, k) => {
    const x0 = lab + k * (w + gap), tr = p.log ? Math.log10 : (v) => v, X = (v) => x0 + ((tr(Math.min(p.hi, Math.max(p.lo, v))) - tr(p.lo)) / (tr(p.hi) - tr(p.lo))) * w;
    if (p.title) s += text(x0, 14, p.title, 'start', BOLD);
    for (const b of p.bands || []) s += `<rect x="${f1(X(b.a))}" y="${top}" width="${f1(X(b.b) - X(b.a))}" height="${rows.length * rh}" fill="var(--muted)" opacity="0.13"/>` + text((X(b.a) + X(b.b)) / 2, top - 6, b.text, 'middle');
    for (const v of p.ticks) s += `<line class="grid" x1="${f1(X(v))}" x2="${f1(X(v))}" y1="${top}" y2="${top + rows.length * rh}"/>` + text(X(v), top + rows.length * rh + 16, p.fmt(v), 'middle');
    for (const q of p.refs || []) s += `<line x1="${f1(X(q.v))}" x2="${f1(X(q.v))}" y1="${top - 3}" y2="${top + rows.length * rh}" stroke="var(--ink)" stroke-width="1.5"${q.solid ? '' : ' stroke-dasharray="6 4"'}/>` + (q.text ? text(X(q.v) + (q.right ? 5 : 0), top - 7, q.text, q.right ? 'start' : 'middle', INK) : '');
    axes[k].forEach((l, i) => { s += text(x0 + w, top + rows.length * rh + 36 + 16 * i, l, 'end'); });
    rows.forEach((r, i) => { const it = p.items(r, i).filter((q) => q && q.v != null), n = it.length; it.forEach((q, j) => {
      const yy = y(i) + (flat || n < 2 ? 0 : (j - (n - 1) / 2) * Math.min(9, (rowHeight - 8) / (n - 1)));
      if (q.lo != null) s += `<line x1="${f1(X(q.lo))}" x2="${f1(X(q.hi))}" y1="${f1(yy)}" y2="${f1(yy)}" stroke="${q.c}" stroke-width="${q.wide || 2}" stroke-linecap="round" opacity="${q.wide ? 0.35 : 0.75}"/>`;
      if (q.from != null) s += `<line x1="${f1(X(q.from))}" x2="${f1(X(q.v))}" y1="${f1(yy)}" y2="${f1(yy)}" stroke="${q.c}" stroke-width="2" opacity="0.55"/>`;
      if (q.v < p.lo || q.v > p.hi) { const l = q.v < p.lo, xe = l ? x0 : x0 + w; s += `<path data-t="${esc(q.t || '')}" d="M${f1(xe + (l ? 9 : -9))},${f1(yy - 5)}L${f1(xe + (l ? 1 : -1))},${f1(yy)}L${f1(xe + (l ? 9 : -9))},${f1(yy + 5)}Z" fill="${q.c}"/>` + text(xe + (l ? 13 : -13), yy + 4, p.fmt(q.v), l ? 'start' : 'end', INK); } // beyond the axis: an arrow with the value
      else if (q.tick) s += `<line data-t="${esc(q.t || '')}" x1="${f1(X(q.v))}" x2="${f1(X(q.v))}" y1="${f1(yy - 8)}" y2="${f1(yy + 8)}" stroke="${q.c}" stroke-width="2.5"/>`;
      else s += dot(X(q.v), yy, q.c, { hollow: q.hollow, t: q.t });
      if (q.name && !narrow) s += text(X(q.v) + 9 * q.side, yy + 4, q.name, q.side > 0 ? 'start' : 'end', ` style="${HALO}"`);
    }); });
  });
  if (stack) rows.forEach((r, i) => { s += text(0, top + i * rh + 13, names[i], 'start', ` style="fill:var(--ink);${HALO}${r.bold ? ';font-weight:600' : ''}"`); });
  return { svg: wrap(W, H, s, label), height: H };
}
// Result files each figure needs (keys of FILES in tables.js).
export const NEEDS = { map: ['gt', 'land', 'himalayan_front'], family: ['gt'], pairs: ['gt'], designs: ['dm'], front: ['fr'], resid: ['gt'], second: ['gt'], ranking: ['gt'], attenuation: [], delivered: ['gc'], hedge: ['bs'], tree: ['lt'], drivers: ['lt'], attach: ['tc'], retro: ['rs'], tornado: ['se'], paths: ['bt'] };
const lines = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

export const FIGS = {
  // Where the evidence comes from: earthquakes with instrumental records or felt reports, and the nine cities.
  map({ gt, land, himalayan_front: hf }, W0) {
    const W = Math.min(W0, 620), box = { a: 5, b: 38.5, l: 65.5, r: 98.5 }, k = Math.cos((22 * Math.PI) / 180), s = W / ((box.r - box.l) * k), H = (box.b - box.a) * s, X = (lo) => (lo - box.l) * k * s, Y = (la) => (box.b - la) * s;
    const poly = land.map((r) => 'M' + r.map(([lo, la]) => `${f1(X(lo))},${f1(Y(la))}`).join('L') + 'Z').join('');
    const R = (m) => 1.6 + 1.5 * Math.max(0, m - 4.5), ev = gt.events.slice().sort((p, q) => q[2] - p[2]);
    const mark = ([la, lo, m, n, f]) => `<circle data-t="${esc(`M${m.toFixed(1)}: ${n} instrumental record${n === 1 ? '' : 's'}, ${f} felt report${f === 1 ? '' : 's'}`)}" cx="${f1(X(lo))}" cy="${f1(Y(la))}" r="${f1(R(m) + 1)}" fill="${n ? 'var(--s1)' : 'none'}" fill-opacity="0.6" stroke="${n ? 'var(--s1)' : 'var(--muted)'}" stroke-width="1.3"/>`;
    const CITY = [['Delhi', 28.61, 77.21, 'end'], ['Guwahati', 26.14, 91.74, 'end'], ['Imphal', 24.82, 93.94, 'start'], ['Gangtok', 27.33, 88.61, 'end'], ['Dehradun', 30.32, 78.03, 'start'], ['Srinagar', 34.08, 74.8, 'end'], ['Patna', 25.59, 85.14, 'end'], ['Ahmedabad', 23.02, 72.57, 'start'], ['Mumbai', 19.08, 72.88, 'start']];
    const city = CITY.map(([n, la, lo, a]) => `<rect x="${f1(X(lo) - 3.5)}" y="${f1(Y(la) - 3.5)}" width="7" height="7" fill="var(--ink)" stroke="var(--panel)" stroke-width="1.5"/><text x="${f1(X(lo) + (a === 'end' ? -8 : 8))}" y="${f1(Y(la) + 4)}" text-anchor="${a}" style="fill:var(--ink);font-weight:600;paint-order:stroke;stroke:var(--panel);stroke-width:3px">${n}</text>`).join('');
    const grid = [70, 80, 90].map((lo) => `<line class="grid" x1="${f1(X(lo))}" x2="${f1(X(lo))}" y1="0" y2="${f1(H)}"/>` + text(X(lo) + 3, H - 5, `${lo}°E`)).join('') + [10, 20, 30].map((la) => `<line class="grid" x1="0" x2="${W}" y1="${f1(Y(la))}" y2="${f1(Y(la))}"/>` + text(4, Y(la) - 4, `${la}°N`)).join('');
    return { svg: `<svg viewBox="0 0 ${W} ${f1(H)}" width="${W}" height="${f1(H)}" role="img" aria-label="Map of the earthquakes used and the nine cities" style="overflow:hidden"><rect width="${W}" height="${f1(H)}" fill="var(--sea, var(--soft))"/><path d="${poly}" fill="var(--panel)" stroke="var(--rule)"/>${grid}${ev.map(mark).join('')}<path data-t="Himalayan front" d="${hf.trace.map(([lo, la], i) => `${i ? 'L' : 'M'}${f1(X(lo))},${f1(Y(la))}`).join('')}" fill="none" stroke="var(--panel)" stroke-width="4"/><path d="${hf.trace.map(([lo, la], i) => `${i ? 'L' : 'M'}${f1(X(lo))},${f1(Y(la))}`).join('')}" fill="none" stroke="var(--ink)" stroke-width="1.6"/>${city}</svg>`, height: H,
      legend: legend([{ name: 'Earthquake with instrumental records', c: C.tested }, { name: 'Earthquake with felt reports only', c: C.grey, hollow: true }]).replace('</div>', '<span>Size grows with magnitude (M' + Math.min(...ev.map((q) => q[2])).toFixed(1) + ' to M' + Math.max(...ev.map((q) => q[2])).toFixed(1) + ')</span><span><svg width="14" height="12" aria-hidden="true"><rect x="3" y="2" width="8" height="8" fill="var(--ink)"/></svg>City with an example bond</span><span><svg width="24" height="12" aria-hidden="true"><line x1="1" x2="23" y1="6" y2="6" stroke="var(--ink)" stroke-width="1.6"/></svg>Himalayan front</span></div>') };
  },
  // Recorded over predicted shaking against distance, shallow earthquakes.
  resid({ gt }, W) {
    const two = W >= 560, w = two ? (W - 56 - 26) / 2 : W - 62, h = 250, top = 30, lo = Math.log(1 / 300), hi = Math.log(20), T = [[1 / 100, '1/100'], [1 / 10, '1/10'], [1 / 3, '1/3'], [1, '1'], [3, '3'], [10, '10']];
    const panel = (key, m, x0, y0) => {
      const X = (d) => x0 + (Math.log10(Math.max(1, d)) / Math.log10(400)) * w, Y = (e) => y0 + top + h - ((Math.max(lo, Math.min(hi, e)) - lo) / (hi - lo)) * h, pts = gt.points.filter((p) => p.s === 'c');
      let s = text(x0, y0 + 14, NAME[m], 'start', BOLD) + T.map(([r, l]) => `<line class="grid" x1="${x0}" x2="${f1(x0 + w)}" y1="${f1(Y(Math.log(r)))}" y2="${f1(Y(Math.log(r)))}"/>` + (x0 < 60 ? text(x0 - 6, Y(Math.log(r)) + 4, l, 'end') : '')).join('');
      s += [1, 3, 10, 30, 100, 300].map((d) => text(X(d), y0 + top + h + 16, d, 'middle')).join('') + text(x0 + w, y0 + top + h + 32, 'Distance from the rupture (km)', 'end');
      s += `<line x1="${x0}" x2="${f1(x0 + w)}" y1="${f1(Y(0))}" y2="${f1(Y(0))}" stroke="var(--ink)" stroke-width="1.5"/>`;
      s += pts.map((p) => `<circle data-t="${esc(`M${p.m}, ${p.d} km: recorded ÷ predicted = ${Math.exp(p[key]).toPrecision(2)}`)}" cx="${f1(X(p.d))}" cy="${f1(Y(p[key]))}" r="3.5" fill="${C[m]}" fill-opacity="0.45"/>`).join('');
      s += gt.bins.rjb.filter((b) => b.models).map((b) => { const q = b.models[m], x = X(Math.sqrt(Math.max(8, b.from) * b.to)); return `<g data-t="${esc(`${b.from}–${b.to} km: average ${Math.exp(q.mean).toPrecision(2)} [${Math.exp(q.lo).toPrecision(2)}, ${Math.exp(q.hi).toPrecision(2)}], ${b.n} records`)}"><line x1="${f1(x)}" x2="${f1(x)}" y1="${f1(Y(q.lo))}" y2="${f1(Y(q.hi))}" stroke="var(--ink)" stroke-width="2"/><rect x="${f1(x - 4)}" y="${f1(Y(q.mean) - 4)}" width="8" height="8" fill="var(--ink)" stroke="var(--panel)" stroke-width="1.5"/></g>`; }).join('');
      return s;
    };
    const ph = top + h + 42, H = two ? ph : 2 * ph + 10;
    return { svg: wrap(W, H, panel('i', 'india', 50, 0) + (two ? panel('t', 'tested', 50 + w + 26, 0) : panel('t', 'tested', 50, ph + 10)), 'Recorded over predicted peak acceleration against distance for two model sets'), height: H,
      legend: `<div class="legend"><span>Vertical axis: recorded ÷ predicted peak acceleration (1 = right on average)</span><span><svg width="14" height="12" aria-hidden="true"><rect x="3" y="2" width="8" height="8" fill="var(--ink)"/></svg>Average of a distance band, with 95% range</span></div>` };
  },
  // Recorded shaking as a share of the predicted shaking, in the first and the new set of records and by size of the earthquake.
  second({ gt }, W) {
    const S = gt.second, K = [['tested', C.tested, false, 'Abrahamson et al. (2014)'], ['alt', C.alt, false, 'Boore et al. (2014), China/Turkey'], ['indiaMech', C.india, true, 'Sharma et al. (2009), with its faulting term'], ['india', C.india, false, 'Sharma et al. (2009)']];
    const row = (label, g, o = {}) => ({ label: `${label}, ${g.n}/${g.events}`, g, ...o }), size = (k) => `M${num(S.bySize[k].both.mag[0], 1)}–${num(S.bySize[k].both.mag[1], 1)}`;
    const rows = [row('First set', S.groups.first), row('New set', S.groups.fresh), row('Both sets', S.groups.both, { bold: true }), row(size('small'), S.bySize.small.both, { rule: true }), row(size('large'), S.bySize.large.both)];
    const r = rowsChart(W, rows, [{ lo: 0.08, hi: 1.6, log: true, ticks: W < 480 ? [0.1, 0.2, 0.5, 1] : [0.1, 0.2, 0.3, 0.5, 0.7, 1, 1.5], fmt: (v) => pct(v), refs: [{ v: 1, solid: true, text: 'no bias' }], axis: 'recorded shaking as a share of predicted shaking', items: (q) => K.map(([m, c, hollow, n]) => { const s = q.g.models[m]; return { v: Math.exp(s.mean), lo: Math.exp(s.lo), hi: Math.min(1.6, Math.exp(s.hi)), c, hollow, t: `${n}, ${q.label.replace('/', ' records from ')} earthquakes: ${pct(Math.exp(s.mean))} [${pct(Math.exp(s.lo))}, ${pct(Math.exp(s.hi))}]` }; }) }], { rh: 44, label: 'Recorded over predicted peak acceleration in two sets of records' });
    return { ...r, legend: legend([...K.map(([, c, hollow, name]) => ({ name, c, hollow })), { name: '95% range', c: C.grey, line: true }]) };
  },
  // Held-out score of every shallow model relative to Abrahamson et al. (2014).
  ranking({ gt }, W) {
    const L = gt.candidates.crustal.list.filter((q) => !/2014, China$/.test(q.name)), col = (n) => (/^Sharma/.test(n) ? C.india : /China\/Turkey/.test(n) ? C.alt : /^Abrahamson/.test(n) ? C.tested : C.grey);
    const P = (title, get, hi) => ({ title, lo: -0.5, hi, ticks: lines(0, hi - 0.2, Math.round((hi - 0.2) / 0.4)), fmt: (v) => (v > 0 ? '+' : '') + num(v, 1), refs: [{ v: 0, solid: true }], axis: 'extra surprise (bits) →', items: (r) => { const d = get(r.q); return [d ? { v: d.mean, lo: d.lo, hi: d.hi, c: col(r.q.name), t: `${r.label}: ${num(d.mean)} [${num(d.lo)}, ${num(d.hi)}] bits` } : { v: 0, c: col(r.q.name), t: `${r.label}: the reference` }]; } });
    const r = rowsChart(W, L.map((q) => ({ label: q.name, q, bold: /^(Sharma|Abrahamson)/.test(q.name) })), [P('Instruments', (q) => q.minusTested, 1.4), P('Felt reports', (q) => q.felt.minusTested, 1.4)], { rh: 23, label: 'Score of thirteen ground-motion models relative to Abrahamson et al. 2014' });
    return { ...r, legend: legend([{ name: 'In the best-tested set', c: C.tested }, { name: 'In the second set', c: C.alt }, { name: 'In the published Indian set', c: C.india }, { name: 'Other candidates', c: C.grey }, { name: '95% range', c: C.grey, line: true }]) };
  },
  // The thirteen local equations against the same reference: near records, distant records, felt reports.
  family({ gt }, W) {
    const F = gt.family, P = (title, get) => ({ title, lo: -0.6, hi: 1.6, ticks: [-0.5, 0, 0.5, 1, 1.5], fmt: (v) => num(v, v % 1 ? 1 : 0), refs: [{ v: 0, solid: true }], axis: 'extra surprise (bits) →', items: ({ q }) => { const d = get(q), ok = d.lo <= 0; return [{ v: d.mean, lo: d.lo, hi: d.hi, c: ok ? C.ink : C.india, hollow: !ok, t: `${q.name}: ${num(d.mean)} [${num(d.lo)}, ${num(d.hi)}] bits` }]; } });
    const r = rowsChart(W, F.list.map((q) => ({ label: q.name, q, bold: q.key === 'sharma09' })), [P('Records ≤ 100 km', (q) => q.near.minusTested), P('Records 100–300 km', (q) => q.far.minusTested), P('Felt ≤ 100 km', (q) => q.felt.minusTested)], { rh: 21, label: 'Score of thirteen local equations relative to Abrahamson et al. 2014' });
    return { ...r, legend: legend([{ name: 'Not worse than Abrahamson et al. (2014) by more than chance', c: C.ink }, { name: 'Worse by more than chance', c: C.india, hollow: true }, { name: '95% range', c: C.grey, line: true }]) };
  },
  // Felt reports beside a station that recorded the same earthquake, and what three published conversions give.
  pairs({ gt }, W0) {
    const W = Math.min(W0, 560), x0 = 44, w = W - x0 - 14, h = 280, top = 14, lo = 1, hi = 10, a = Math.log10(0.001), b = Math.log10(1), X = (g) => x0 + ((Math.log10(g) - a) / (b - a)) * w, Y = (m) => top + h - ((m - lo) / (hi - lo)) * h, N = 60;
    const K = [['himalaya', C.alt], ['california', C.india], ['global', C.tested]], curve = (k) => lines(a, b, N).map((v, i) => `${i ? 'L' : 'M'}${f1(X(10 ** v))},${f1(Y(G.pgaToMmi(v * Math.LN10, k)))}`).join('');
    const s = [2, 4, 6, 8, 10].map((v) => `<line class="grid" x1="${x0}" x2="${f1(x0 + w)}" y1="${f1(Y(v))}" y2="${f1(Y(v))}"/>` + text(x0 - 7, Y(v) + 4, v, 'end')).join('') + [0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1].map((v) => text(X(v), top + h + 16, v, 'middle')).join('') + text(x0 + w, top + h + 33, 'recorded peak acceleration (g)', 'end') + text(x0 + 4, top + 11, 'felt intensity', 'start', INK) +
      K.map(([k, c]) => `<path fill="none" stroke="${c}" stroke-width="${k === 'global' ? 3 : 2}" d="${curve(k)}"/>`).join('') + gt.pairs.list.map(([date, mag, sta, g, mmi, kind, d]) => dot(X(g), Y(mmi), C.ink, { r: 4, hollow: kind === 'online', t: `${date}, M${num(mag, 1)}, ${sta}: ${g} g recorded, intensity ${mmi} ${kind === 'online' ? 'reported online' : 'assigned by experts'}, ${d} km away` })).join('');
    return { svg: wrap(W, top + h + 42, s, 'Felt intensity against recorded peak acceleration at the same place'), height: top + h + 42, legend: legend([{ name: 'Intensity assigned by experts', c: C.ink }, { name: 'Intensity reported online', c: C.ink, hollow: true }, ...K.slice().reverse().map(([k, c]) => ({ name: `${G.GMICE[k].name}, ${G.GMICE[k].region}`, c, line: true }))]) };
  },
  // Shaking predicted for a strong and a great earthquake.
  attenuation(_, W) {
    const two = W >= 560, w = two ? (W - 70 - 30) / 2 : W - 72, h = 220, top = 30, y0 = Math.log10(0.002), y1 = Math.log10(1), T = [0.003, 0.01, 0.03, 0.1, 0.3, 1];
    const D = Array.from({ length: 70 }, (_, i) => 3 * 100 ** (i / 69)), F = { tested: (M, d) => G.askRock(M, Math.hypot(d, 5), 5), alt: (M, d) => G.bssaRock(M, d, { mech: 'rs' }), india: (M, d) => G.sharma(M, d) };
    const panel = (M, x0, oy) => { const X = (d) => x0 + (Math.log10(d / 3) / 2) * w, Y = (v) => oy + top + h - ((Math.log10(Math.max(0.002, v)) - y0) / (y1 - y0)) * h;
      return text(x0, oy + 14, `Magnitude ${M}`, 'start', BOLD) + T.map((v) => `<line class="grid" x1="${x0}" x2="${f1(x0 + w)}" y1="${f1(Y(v))}" y2="${f1(Y(v))}"/>` + (x0 < 60 ? text(x0 - 6, Y(v) + 4, v + ' g', 'end') : '')).join('') + [3, 10, 30, 100, 300].map((d) => text(X(d), oy + top + h + 16, d, 'middle')).join('') + text(x0 + w, oy + top + h + 32, 'Distance (km)', 'end') +
        ['alt', 'tested', 'india'].map((m) => `<path fill="none" stroke="${C[m]}" stroke-width="2.2" stroke-linejoin="round" d="${D.map((d) => [d, Math.exp(F[m](M, d))]).filter(([, v]) => v >= 0.002).map(([d, v], i) => `${i ? 'L' : 'M'}${f1(X(d))},${f1(Y(v))}`).join('')}"/>`).join(''); };
    const ph = top + h + 42, H = two ? ph : 2 * ph + 10;
    return { svg: wrap(W, H, panel(5.5, 54, 0) + (two ? panel(7.5, 54 + w + 30, 0) : panel(7.5, 54, ph + 10)), 'Predicted peak acceleration against distance'), height: H, legend: legend([{ name: 'Abrahamson et al. 2014', c: C.tested, line: true }, { name: 'Boore et al. 2014, China/Turkey', c: C.alt, line: true }, { name: 'Sharma et al. 2009', c: C.india, line: true }]).replace('</div>', '<span>Reverse faulting, rock</span></div>') };
  },
  // Real attachment probability of a trigger set for 2% a year with another model set.
  delivered({ gc }, W) {
    const five = gc.rows.filter((r) => gc.core.includes(r.id)), four = gc.rows.filter((r) => !gc.core.includes(r.id)), city = (r) => ({ label: r.city.replace(' NCR', ''), r: r.recorded }), av = (l, label) => ({ label, bold: true, r: Object.fromEntries(['india', 'careful', 'alt'].map((m) => [m, { pReal: l.reduce((a, r) => a + r.recorded[m].pReal, 0) / l.length }])) });
    const rows = [...five.map(city), av(five, 'These five'), ...four.map(city).map((q, i) => ({ ...q, rule: !i })), { ...av(gc.rows, 'All nine'), rule: true }];
    const r = rowsChart(W, rows, [{ lo: 0, hi: 0.04, ticks: [0, 0.01, 0.02, 0.03, 0.04], fmt: (v) => pct(v), refs: [{ v: 0.02, text: 'promised: 2% a year' }], axis: 'real chance that the bond attaches in a year', items: (q) => [['india', C.india], ['careful', C.india, true], ['alt', C.alt]].map(([m, c, hollow]) => ({ v: q.r[m].pReal, from: 0.02, c, hollow, t: `${q.label}, trigger set with the ${m === 'careful' ? 'published Indian models, the Himalayan one within its range' : NAME[m].toLowerCase().replace('indian', 'Indian')}: ${pct(q.r[m].pReal, 2)} a year` })) }], { rh: 32, label: 'Real attachment probability by city' });
    return { ...r, legend: legend([{ name: 'Trigger set with the published Indian models', c: C.india }, { name: 'the same, Himalayan model within its range', c: C.india, hollow: true }, { name: 'Trigger set with the second set', c: C.alt }]) };
  },
  // The same by the model used in the design: five sets of models and thirteen single equations, average of the six cities of the belt.
  designs({ dm }, W) {
    const S = [['tested', C.tested, 'Best-tested set'], ['alt', C.alt, 'Second set'], ['national', C.ink, 'Logic tree of the national map'], ['india', C.india, 'Published Indian set'], ['careful', C.india, 'the same, within its range']], L = local(dm).slice().sort((a, b) => b.active.real - a.active.real);
    const rows = [...S.map(([k, c, label]) => ({ label, c, q: design(dm, k).active, bold: true })), ...L.map((q, i) => ({ label: q.name, c: C.india, hollow: true, q: q.active, near: q.near, rule: !i }))];
    const r = rowsChart(W, rows, [{ lo: 0, hi: 0.052, ticks: [0, 0.01, 0.02, 0.03, 0.04, 0.05], fmt: (v) => pct(v), refs: [{ v: 0.02, text: 'promised: 2% a year' }], axis: 'real chance that the bond attaches in a year', items: ({ label, q, c, hollow, near }) => [{ v: q.real, lo: q.pairs[0], hi: q.pairs[1], wide: 8, c, hollow, t: `${label}: ${pct(q.real, 2)} a year if the best-tested set is right, ${pct(q.pairs[0], 2)} to ${pct(q.pairs[1], 2)} with other models` }, near && { v: near.real, tick: true, c: C.ink, t: `${label}, used only within 100 km: ${pct(near.real, 2)} a year` }] }], { rh: 21, flat: true, label: 'Real attachment probability by the model used in the design' });
    return { ...r, legend: legend([{ name: 'If the best-tested set is right', c: C.grey }, { name: `If one of ${dm.nShallow * dm.nDeep} other pairs of models is right`, c: C.grey, line: true, wide: 8 }, { name: 'Bond set with a single equation for the Himalaya or the north-east, at all distances', c: C.india, hollow: true }, { name: 'the same equation used only within 100 km', c: C.ink, tick: true }]) };
  },
  // What the Himalayan front as a fault does to bonds that were set without it.
  front({ fr }, W) {
    const near = fr.rows.filter((r) => fr.cities.includes(r.city)), K = ['m9', 'm86', 'm9all'], get = (r, k, d) => r.chance[k][d].any, rows = [...near.map((r) => ({ label: short(r.city), f: (k, d) => get(r, k, d) })), { label: 'Average', bold: true, rule: true, f: (k, d) => frontCase(fr, k).chance[d].any }];
    const r = rowsChart(W, rows, [{ lo: 0, hi: 0.042, ticks: [0, 0.01, 0.02, 0.03, 0.04], fmt: (v) => pct(v), refs: [{ v: 0.02, text: 'promised: 2% a year' }], axis: 'real chance that the bond attaches in a year', items: (q) => [['tested', C.tested, 'Best-tested models'], ['india', C.india, 'Published Indian models']].map(([d, c, n]) => { const v = K.map((k) => q.f(k, d)); return { v: v[0], lo: Math.min(...v), hi: Math.max(...v), c, t: `${q.label}, trigger set with the ${n[0].toLowerCase() + n.slice(1)}: ${pct(v[0], 2)} (${pct(Math.min(...v), 2)} to ${pct(Math.max(...v), 2)})` }; }) }], { label: 'Real attachment probability with the Himalayan front as a fault' });
    return { ...r, legend: legend([{ name: 'Trigger set with the best-tested models', c: C.tested }, { name: 'Trigger set with the published Indian models', c: C.india }, { name: 'Range of the three cases', c: C.grey, line: true }]) };
  },
  // Hedge effectiveness when the bond is designed with the right or a wrong model.
  hedge({ bs }, W) {
    const K = ['box', 'point', 'model', 'best_src', 'station', 'ml', 'rf', 'shakemap', 'best_all'], S = [['base', C.tested, false, 'Right model'], ['slight', C.alt, false, 'Second set'], ['wrongtrig', C.india, true, 'Published Indian models, trigger only'], ['wrong', C.india, false, 'Published Indian models, trigger and loss layer'], ['careful', C.india, false, 'The same, Himalayan model within its range', true]];
    const r = rowsChart(W, K.map((k) => ({ label: TRIG[k], k, rule: k === 'station' })), [{ lo: -1, hi: 1, ticks: [-1, -0.5, 0, 0.5, 1], fmt: (v) => pct(v), refs: [{ v: 0, solid: true, text: 'no hedge' }], axis: 'share of loss variance removed', items: (q) => S.map(([c, col, hollow, n, tick]) => { const a = bs.cases[c].avg[q.k]; return a && { v: a.he, c: col, hollow, tick, t: `${q.label}, ${n[0].toLowerCase() + n.slice(1)}: ${pct(a.he)}` }; }) }], { rh: 47, label: 'Hedge effectiveness of nine triggers' });
    return { ...r, legend: legend(S.map(([, c, hollow, name, tick]) => ({ name: name === 'Right model' ? 'Designed with the right model' : name, c, hollow, tick }))) };
  },
  // Range of fair spreads over the logic tree.
  tree({ lt }, W) {
    const rows = lt.modelled.bonds.map((b) => ({ label: b.city.replace(' NCR', ''), b, s: b.spread, i: b.base.spread })); rows.push({ label: 'All nine', bold: true, rule: true, s: lt.modelled.book, i: lt.modelled.book.base });
    const B = (v) => Math.round(v * 1e4), r = rowsChart(W, rows, [{ lo: 0, hi: 0.04, ticks: [0, 0.01, 0.02, 0.03, 0.04], fmt: B, axis: 'fair spread (basis points a year)', items: (q) => [{ v: q.s.mean, lo: q.s.p5, hi: q.s.p95, wide: 9, c: C.tested, t: `${q.label}: mean ${B(q.s.mean)} bp, 5–95% ${B(q.s.p5)}–${B(q.s.p95)} bp` }, { v: q.i, tick: true, c: C.ink, t: `${q.label}: ${B(q.i)} bp at issue` }] }], { flat: true, label: 'Range of fair spreads by city' });
    return { ...r, legend: legend([{ name: '5–95% of the logic tree', c: C.tested, line: true, wide: 9 }, { name: 'Mean of the tree', c: C.tested }, { name: 'Spread at issue', c: C.ink, tick: true }]) };
  },
  // Shares of variance for the two kinds of index.
  drivers({ lt }, W) {
    const a = lt.modelled.variance, b = lt.recorded.variance, names = [...new Set([...a, ...b].map((v) => v.name))], get = (l, n) => l.find((v) => v.name === n), rows = names.map((n) => ({ label: n, a: get(a, n), b: get(b, n) })).sort((p, q) => Math.max(q.a?.share ?? 0, q.b?.share ?? 0) - Math.max(p.a?.share ?? 0, p.b?.share ?? 0));
    const P = (title, k) => ({ title, lo: 0, hi: 1, ticks: [0, 0.5, 1], fmt: (v) => pct(v), axis: 'share of variance', items: (r) => (r[k] ? [{ v: r[k].share, from: 0, c: C.ink, t: `${r.label}: ${pct(r[k].share)}` }] : []) });
    return { ...rowsChart(W, rows, [P('Spread, modelled index', 'a'), P('Attachment, recorded index', 'b')], { rh: 24, label: 'What drives the uncertainty' }), legend: '' };
  },
  // Attachments seen against attachments promised, 1990 on.
  attach({ tc }, W) {
    const rows = tc.models.tested.pooled.flatMap((q) => [['All 72 cities', q], ['   mountains and plains', q.zones.active], ['   peninsula', q.zones.stable]].map(([n, z], i) => ({ label: i ? n.trim() : `${pct(q.p)} a year, all cities`, bold: !i, rule: !i && q.p < 0.05, z })));
    const r = rowsChart(W, rows, [{ lo: 0, hi: 2.4, ticks: [0, 0.5, 1, 1.5, 2], fmt: (v) => num(v, 1), refs: [{ v: 1, text: 'as promised' }], axis: 'attachments seen ÷ expected', items: ({ z, label }) => [{ v: z.observed / z.simMean, lo: z.lo / z.simMean, hi: z.hi / z.simMean, wide: 9, c: z.observed < z.lo ? C.india : C.tested, t: `${label}: ${z.observed} seen, ${Math.round(z.simMean)} expected, range ${z.lo}–${z.hi}` }] }], { rh: 25, label: 'Attachments seen against expected' });
    return { ...r, legend: legend([{ name: 'Range that chance allows (95%)', c: C.tested, line: true, wide: 9 }, { name: 'Seen, within the range', c: C.tested }, { name: 'Seen, outside the range', c: C.india }]) };
  },
  // Break-even cost of strengthening concrete frames.
  retro({ rs }, W) {
    const rows = rs.models.tested.map((c, i) => ({ label: c.city.replace(' NCR', ''), a: c.levels.high.breakEven['0.08'][1], b: rs.models.india[i].levels.high.breakEven['0.08'][1] }));
    const r = rowsChart(W, rows, [{ lo: 1e-4, hi: 0.8, log: true, ticks: [1e-4, 1e-3, 0.01, 0.1], fmt: (v) => `${+(v * 100).toPrecision(2)}%`, bands: [{ a: 0.1, b: 0.6, text: 'California' }], axis: 'highest retrofit cost that pays for itself, share of building value', items: (q) => [{ v: q.a, c: C.tested, t: `${q.label}, best-tested models: ${pct(q.a, 2)}` }, { v: q.b, c: C.india, t: `${q.label}, published Indian models: ${pct(q.b, 2)}` }] }], { label: 'Break-even retrofit cost by city' });
    return { ...r, legend: legend(sets('tested', 'india')) };
  },
  // One assumption at a time; the label of each option stands beside its dot.
  tornado({ se }, W) {
    const base = se.baseline.book, rows = se.factors.map((f) => ({ label: f.name.replace(/ ± .*/, ''), f })).sort((p, q) => Math.abs(q.f.high.book - q.f.low.book) - Math.abs(p.f.high.book - p.f.low.book));
    const r = rowsChart(W, rows, [{ lo: 55, hi: 170, ticks: [60, 80, 100, 120, 140, 160], fmt: (v) => v.toFixed(0), refs: [{ v: base, text: `base ${base.toFixed(0)} bp` }], axis: 'average spread of the nine bonds (basis points)', items: ({ f }) => [f.low, f.high].map((o, i, a) => ({ v: o.book, from: base, c: C.ink, side: o.book === a[1 - i].book ? (i ? 1 : -1) : o.book > a[1 - i].book ? 1 : -1, name: o.label, t: `${o.label}: ${o.book.toFixed(0)} bp` })) }], { flat: true, rh: 25, label: 'Sensitivity of the average spread' });
    return { ...r, legend: '' };
  },
  // Price of the nearest bond through three sequences that triggered it.
  paths({ bt }, W) {
    const list = ['kashmir', 'sikkim', 'manipur'].map((id) => bt.replays.find((r) => r.id === id)), n = W >= 640 ? list.length : 1, gap = 34, w = (W - 40 - gap * (n - 1)) / n, h = 170, top = 40, ph = top + h + 30; let s = '';
    list.forEach((p, i) => { const x0 = 36 + (i % n) * (w + gap), oy = Math.floor(i / n) * (ph + 8), S = [['india-etas', C.india], ['tested-etas', C.tested]].map(([k, c]) => [c, p.results[k].find((b) => b.id === p.focus).path]), xm = Math.max(...S.flatMap(([, q]) => q.map((v) => v[0]))), X = (d) => x0 + (d / xm) * w, Y = (v) => oy + top + h - (v / 100) * h;
      s += text(x0, oy + 14, p.name.split(' · ')[0], 'start', BOLD) + text(x0, oy + 28, `${p.name.split(' · ')[1] || ''}, ${{ SXR: 'Srinagar', GTK: 'Gangtok', IMF: 'Imphal' }[p.focus]} bond`) + [0, 50, 100].map((v) => `<line class="grid" x1="${f1(x0)}" x2="${f1(x0 + w)}" y1="${f1(Y(v))}" y2="${f1(Y(v))}"/>` + text(x0 - 5, Y(v) + 4, v, 'end')).join('') + text(x0, oy + top + h + 16, 'issue') + text(x0 + w, oy + top + h + 16, `day ${Math.round(xm)}`, 'end') + S.map(([c, q]) => `<path fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round" d="${q.map(([d, v], j) => `${j ? 'L' : 'M'}${f1(X(d))},${f1(Y(v))}`).join('')}"/>`).join(''); });
    const H = Math.ceil(list.length / n) * (ph + 8); return { svg: wrap(W, H, s, 'Bond prices through three real sequences'), height: H, legend: legend([{ name: NAME.tested, c: C.tested, line: true }, { name: NAME.india, c: C.india, line: true }]).replace('</div>', '<span>Clean price per 100</span></div>') };
  },
};

// One tooltip for every element that carries data-t (browser only).
export function tips(root = document) {
  let tip = document.getElementById('figtip'); if (!tip) { tip = Object.assign(document.createElement('div'), { id: 'figtip', hidden: true }); tip.setAttribute('role', 'status'); document.body.append(tip); }
  root.addEventListener('pointermove', (e) => { const g = e.target.closest?.('[data-t]'); if (!g || !g.dataset.t) { tip.hidden = true; return; } tip.textContent = g.dataset.t; tip.hidden = false; const w = tip.offsetWidth, x = Math.min(innerWidth - w - 8, Math.max(8, e.clientX - w / 2)); tip.style.left = `${x}px`; tip.style.top = `${e.clientY - tip.offsetHeight - 12 < 4 ? e.clientY + 16 : e.clientY - tip.offsetHeight - 12}px`; });
  root.addEventListener('pointerleave', () => { tip.hidden = true; });
}
