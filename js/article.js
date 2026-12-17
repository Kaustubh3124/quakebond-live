// Fills the tables and draws the figures of the articles from the same data files the app
// uses (data/*.json), so the numbers in the write-ups always match the published results.
import * as H from './hazard.js';
import { multiChart, legendHtml } from './charts.js';

const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
const bp = (v) => `${Math.round(v * 1e4)} bp`;
const get = async (f) => { const r = await fetch('data/' + f); if (!r.ok) throw new Error(f); return r.json(); };
const table = (head, rows, num = (i) => i > 0) => `<div class="tbl"><table><thead><tr>${head.map((h, i) => `<th${num(i) ? ' class="n"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${r.cls ? ` class="${r.cls}"` : ''}>${r.map((c, i) => `<td${num(i) ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const TRIG = { point: ['Point PGA', '--c1'], station: ['Station network', '--c2'], ml: ['ML station index', '--accent'], box: ['Cat-in-a-box', '--c4'] };
const CFG = { 'generic-rj': 'Generic GMPE · RJ', 'generic-etas': 'Generic GMPE · ETAS', 'india-rj': 'Indian GMPEs · RJ', 'india-etas': 'Indian GMPEs · ETAS' };
const mean = (a) => a.reduce((x, v) => x + v, 0) / a.length;
// Basis-study configurations: [index GMPE, shaking GMPE, label].
const BCFG = [['generic', 'generic', 'Generic'], ['india', 'india', 'Indian'], ['india', 'indiacal', 'Indian index, recalibrated shaking']];
const bsel = (basis, g, t, lm) => basis.results.filter((r) => r.gmpe === g && (r.truth || r.gmpe) === t && r.lossModel === lm);
const gx = (v, d = 2) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d);
const per = (v, d = 2) => `${(v * 1e3).toFixed(d)}‰`;

const FILL = {
  'gmpe-checks': ({ gm }) => table(['Event at site', 'Observed', 'Generic', 'Indian'], gm.checks.map((c) => [esc(c.name), c.observedG == null ? '–' : c.observedG.toFixed(2) + ' g', c.generic.toFixed(3) + ' g', c.india.toFixed(3) + ' g'])),
  'gmpe-bonds': ({ gm }) => table(['Bond', 'Source region', 'Attach, generic', 'Attach, Indian', 'Spread, generic', 'Spread, Indian'], gm.bonds.map((b) => [esc(b.city), { active: 'Himalaya / NE', wc: 'Peninsula (W-central)', south: 'Peninsula (south)' }[b.region] || b.region, b.generic.A.toFixed(3) + ' g', b.india.A.toFixed(3) + ' g', bp(b.generic.spread), bp(b.india.spread)]), (i) => i > 1),
  'etas-test': ({ etas }) => { const t = etas.test; return table(['Model', 'Free parameters', 'Test log-likelihood', 'Gain per event (nats)', `Expected events (observed ${etas.data.nTest})`, 'AIC (training)'], [
    ['Poisson (no clustering)', 1, t.poisson.ll.toFixed(0), '0', t.poisson.expected.toFixed(0), etas.aic.poisson.toFixed(0)],
    ['Reasenberg–Jones, generic', 1, t.rj.ll.toFixed(0), t.rj.gainPerEvent.toFixed(2), t.rj.expected.toFixed(0), etas.aic.rj.toFixed(0)],
    ['<b>ETAS, fitted</b>', 5, `<b>${t.etas.ll.toFixed(0)}</b>`, `<b>${t.etas.gainPerEvent.toFixed(2)}</b>`, `<b>${t.etas.expected.toFixed(0)}</b>`, `<b>${etas.aic.etas.toFixed(0)}</b>`]]); },
  'etas-params': ({ etas }) => { const e = etas.etas, s = e.se || {}, f = (k, d) => `${e[k].toFixed(d)}${s[k] ? ' ± ' + s[k].toFixed(d) : ''}`; return table(['Parameter', 'Generic RJ (as ETAS)', 'Fitted ETAS ± 1 s.e.'], [
    ['Productivity K (per day)', etas.rj.K.toFixed(4), f('K', 4)], ['Magnitude scaling α', etas.rj.alpha.toFixed(2), f('alpha', 2)], ['c (days)', etas.rj.c, f('c', 4)], ['p (Omori decay)', etas.rj.p, f('p', 3)],
    ['Background rate (M≥5 per year)', etas.rj.nuPerYear.toFixed(1), e.nuPerYear.toFixed(1)], ['Branching ratio n', '–', e.branching.toFixed(2)]]); },
  recovery: ({ rec }) => { const rows = []; for (const [name, sc] of Object.entries(rec.scenarios)) { const lab = name === 'fitted' ? `Real-data fit (≈${sc.meanEvents.toLocaleString()} events)` : `High α = 1.8 (≈${sc.meanEvents.toLocaleString()} events)`; Object.entries(sc.summary).forEach(([k, v], i) => { const r = [i ? '' : lab, k === 'alpha' ? 'α' : k === 'nu' ? 'ν' : k, v.true, v.mean, (v.biasPct > 0 ? '+' : '') + v.biasPct + '%', v.sdAcross, v.meanSE, v.coverage95.toFixed(2)]; if (!i && rows.length) r.cls = 'sub'; rows.push(r); }); } return table(['Scenario', 'Parameter', 'True', 'Mean estimate', 'Bias', 'Spread across fits', 'Mean s.e.', '95% coverage'], rows, (i) => i > 1); },
  'basis-summary': ({ basis }) => { const rows = []; for (const [g, t, lab] of BCFG) for (const lm of ['composite', 'portfolio']) { const rs = bsel(basis, g, t, lm); if (!rs.length) continue; const m = Object.fromEntries(Object.keys(TRIG).map((k) => [k, mean(rs.map((r) => r[k].heTest))])), top = Object.keys(m).reduce((a, k) => (m[k] > m[a] ? k : a)); const wins = rs.filter((r) => r.ml.heTest >= Math.max(r.point.heTest, r.station.heTest, r.box.heTest)).length; rows.push([lab, lm === 'portfolio' ? '<b>RC portfolio</b>' : 'City curve', ...Object.keys(TRIG).map((k) => `<span class="${k === top ? 'best' : ''}">${pct(m[k])}</span>`), `${wins} of ${rs.length}`]); } return table(['Ground motion', 'Loss model', ...Object.values(TRIG).map((t) => t[0]), 'ML best'], rows, (i) => i > 1); },
  'basis-cities': ({ basis }, el) => table(['City', ...Object.values(TRIG).map((t) => t[0])], bsel(basis, 'india', el?.dataset.truth || 'india', 'portfolio').map((r) => { const top = Object.keys(TRIG).reduce((a, k) => (r[k].heTest > r[a].heTest ? k : a)); return [esc(r.city), ...Object.keys(TRIG).map((k) => `<span class="${k === top ? 'best' : ''}">${pct(r[k].heTest)} ± ${pct(r[k].heTestSd)}</span>`)]; })),
  sensitivity: ({ sens }) => { const b = sens.baseline, row = (lab, x) => [lab, x.book.toFixed(0), x.bonds.GAU.spread.toFixed(0), x.bonds.DEL.spread.toFixed(0), x.bonds.BOM.spread.toFixed(0)]; const rows = [row('<b>Baseline</b>', b)]; for (const f of sens.factors) for (const s of [f.low, f.high]) if (s) rows.push(row(`${esc(f.name)}: ${esc(s.label)}`, s)); return table(['Assumption', 'Book (bp)', 'Guwahati', 'Delhi', 'Mumbai'], rows); },
  backtest: ({ bt }) => table(['Sequence', 'Focus bond', 'Model', 'Day before', 'Day after', 'Low', 'End', 'Written down'], bt.replays.flatMap((p) => ['generic-rj', 'india-etas'].map((k, i) => { const b = p.results[k].find((x) => x.id === p.focus); const r = [i ? '' : esc(p.name), i ? '' : p.focus, CFG[k], b.pre.toFixed(1), b.post1d.toFixed(1), b.low.toFixed(1), b.end.toFixed(1), pct(b.writedown)]; if (!i) r.cls = 'sub'; return r; })), (i) => i > 2),

  'sm-events': ({ sm }) => table(['Earthquake', 'Date', 'M', 'Records', 'Nearest (km)', 'Largest PGA'], sm.events.filter((e) => e.mag >= 6.5 || e.n >= 4).map((e) => [esc(e.place.replace(/\?/g, '')), e.time, e.mag.toFixed(1), e.n, e.minR.toFixed(0), e.maxPga.toFixed(3) + ' g']), (i) => i > 1),
  'sm-resid': ({ sm }) => { const rows = []; const L = { generic: 'Generic placeholder', india: 'Indian GMPEs (as priced)', indiaRup: 'Indian, rupture distance', genericRup: 'Generic, rupture distance', indiaCal: 'Indian, recalibrated (in-sample)' }; for (const [sub, lab] of [['all', 'All records'], ['large', 'M ≥ 6.5']]) { const S = sm.subsets[sub]; Object.keys(L).forEach((k, i) => { const m = S.models[k]; if (!m) return; const r = [i ? '' : `${lab} (${S.n} rec., ${S.nEvents} ev.)`, L[k], `${gx(m.bias)} ± ${m.biasSE.toFixed(2)}`, m.tau.toFixed(2), m.phi.toFixed(2), `${m.sigma.toFixed(2)} (${m.modelSigma.toFixed(2)})`, m.llh.toFixed(2), pct(m.within1)]; if (!i && rows.length) r.cls = 'sub'; rows.push(r); }); } return table(['Records', 'Model', 'Bias (ln)', 'τ', 'φ', 'σ (published)', 'LLH (bits)', 'Within ±1σ'], rows, (i) => i > 1); },
  'sm-cal': ({ sm }) => { const c = sm.calibration, rows = [['Indian GMPEs', 'india'], ['Generic', 'generic']].map(([lab, k]) => [lab, gx(c.coef[k].c0), gx(c.coef[k].c1), gx(c.coef[k].c2), sm.subsets.all.models[k].llh.toFixed(2), c.loeo[k].llh.toFixed(2), gx(c.loeo[k].mean), gx(c.loeo[k].meanLarge)]); return table(['Model', 'c₀', 'c₁ (per M)', 'c₂ (per ln R)', 'LLH, published', 'LLH, recalibrated (LOEO)', 'LOEO bias, all', 'LOEO bias, M ≥ 6.5'], rows); },
  'lt-bonds': ({ lt }) => table(['Bond', 'Attach', 'Spread, base model', 'Tree mean', '5–95% range', 'P(coupon too low)'], lt.bonds.map((b) => [esc(b.city), b.A.toFixed(3) + ' g', bp(b.base.spread), bp(b.spread.mean), `${bp(b.spread.p5)} – ${bp(b.spread.p95)}`, pct(b.pUnderpriced)]).concat([[`<b>Book</b> (${lt.nBranches} branches)`, '', `<b>${bp(lt.book.base)}</b>`, `<b>${bp(lt.book.mean)}</b>`, `<b>${bp(lt.book.p5)} – ${bp(lt.book.p95)}</b>`, '']])),
  'lt-var': ({ lt }) => table(['Branch set', 'Options (weights)', 'Book spread by option', 'Share of variance'], lt.varShare.map((v, i) => [esc(v.name), lt.branches[i].options.map((o) => `${esc(o.label)} (${o.w})`).join(', '), v.cond.map((c) => bp(c.book)).join(' / '), pct(v.share)]), (i) => i > 2),
  'idx-basis': ({ lt }) => table(['Bond', 'False triggers, epicentral', 'Missed exceedances, epicentral', 'False triggers, rupture', 'Missed exceedances, rupture'], lt.basis.map((b) => [esc(b.city), pct(b.epicentral.falseShare), pct(b.epicentral.missShare), pct(b.rupture.falseShare), pct(b.rupture.missShare)]).concat([['<b>Mean</b>', ...['epicentral', 'rupture'].flatMap((k) => [`<b>${pct(lt.basisMean[k].falseShare)}</b>`, `<b>${pct(lt.basisMean[k].missShare)}</b>`])]])),
  'retro-cities': ({ rf }) => { const a = rf.models.indiacal.cities, b = rf.models.india.cities; return table(['City', 'EAL as built', 'EAL retrofitted', '1-in-250 loss, built → retrofitted', 'Break-even cost (median / max)', 'Layer EL, built → retrofitted', 'Break-even, published GMPEs (median)'], a.map((c, i) => [esc(c.city), per(c.ealPermille / 1e3), per(c.ealRetroPermille / 1e3), `${pct(c.pml250, 1)} → ${pct(c.pml250Retro, 1)}`, `${pct(c.breakEven8.p50, 2)} / ${pct(c.breakEven8.max, 1)}`, `${pct(c.layer.elAsIs, 2)} → ${pct(c.layer.elRetro, 2)}`, pct(b[i].breakEven8.p50, 1)])); },
  'retro-groups': ({ rf }) => { const A = rf.models.indiacal.groups, B = rf.models.india.groups; const keys = ['era:pre-2002', 'era:2002–2016', 'soil:rock/stiff', 'soil:medium', 'soil:soft', 'irregular:no', 'irregular:yes', 'height:1–3', 'height:4–7', 'height:8+']; return table(['Building group', 'Buildings', 'Break-even, recalibrated (mean / 90th pct)', 'Break-even, published (mean / 90th pct)', 'Share above 10%, published'], keys.map((k) => { const [g, v] = k.split(':'); return [`${{ era: 'Built', soil: 'Soil', irregular: 'Irregular', height: 'Storeys' }[g]}: ${esc(v)}`, A[k].n, `${pct(A[k].mean, 2)} / ${pct(A[k].p90, 2)}`, `${pct(B[k].mean, 1)} / ${pct(B[k].p90, 1)}`, pct(B[k].share10)]; })); },

};

// ---------- figures ----------
function axes(W, Hh, m, xt, yt, X, Y, fx, fy) {
  return yt.map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fy(v)}</text>`).join('') +
    xt.map((v) => `<text x="${X(v)}" y="${Hh - m.b + 18}" text-anchor="middle">${fx(v)}</text>`).join('');
}
const FIG = {
  attenuation(el) {
    const W = el.clientWidth, Hh = el.clientHeight, m = { l: 52, r: 12, t: 10, b: 40 }, w = W - m.l - m.r, h = Hh - m.t - m.b;
    const X = (d) => m.l + (d / 300) * w, ly0 = Math.log10(0.003), ly1 = Math.log10(1.5), Y = (g) => m.t + h - ((Math.log10(g) - ly0) / (ly1 - ly0)) * h;
    const series = [];
    for (const [M, dash] of [[7.5, ''], [6, '5 4']]) {
      series.push({ name: `Generic, M${M}`, color: css('--c4'), dash, f: (d) => H.gm(M, d, 15, 30, 80, 'generic') });
      series.push({ name: `Sharma 2009 (Himalaya), M${M}`, color: css('--accent'), dash, f: (d) => H.gm(M, d, 15, 30, 80, 'india') });
      series.push({ name: `Raghukanth–Iyengar (peninsula), M${M}`, color: css('--c1'), dash, f: (d) => H.gm(M, d, 15, 22.5, 75, 'india') });
    }
    const path = (f) => Array.from({ length: 120 }, (_, i) => 2 + i * 2.5).map((d, i) => `${i ? 'L' : 'M'}${X(d).toFixed(1)},${Y(Math.min(1.5, Math.max(0.003, Math.exp(f(d))))).toFixed(1)}`).join('');
    el.innerHTML = `<svg role="img" aria-label="PGA against distance for three ground-motion models">${axes(W, Hh, m, [0, 50, 100, 150, 200, 250, 300], [0.003, 0.01, 0.03, 0.1, 0.3, 1], X, Y, (v) => v + ' km', (v) => v + ' g')}
      <text x="${m.l + w}" y="${Hh - 4}" text-anchor="end">Epicentral distance</text>
      ${series.map((s) => `<path d="${path(s.f)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-dasharray="${s.dash}"/>`).join('')}</svg>`;
    el.insertAdjacentHTML('afterend', legendHtml(series.filter((_, i) => i < 3).map((s) => ({ ...s, name: s.name.replace(', M7.5', '') }))) + '<div class="legend"><span>solid: M7.5 · dashed: M6.0, depth 15 km, Vs30 760 m/s</span></div>');
  },
  basis(el, { basis }) {
    const groups = [];
    for (const [g, t, lab] of BCFG) for (const lm of ['composite', 'portfolio']) { const rs = bsel(basis, g, t, lm); if (rs.length) groups.push({ label: `${t === 'indiacal' ? 'Mis-specified' : lab} · ${lm === 'portfolio' ? 'portf.' : 'curve'}`, v: Object.keys(TRIG).map((k) => mean(rs.map((r) => r[k].heTest))) }); }
    const W = el.clientWidth, Hh = el.clientHeight, m = { l: 44, r: 8, t: 10, b: 44 }, w = W - m.l - m.r, h = Hh - m.t - m.b, lo = -0.6, hi = 1;
    const Y = (v) => m.t + h - ((v - lo) / (hi - lo)) * h, gw = w / groups.length, bw = Math.max(3, Math.min(28, (gw - 12) / 4));
    const keys = Object.keys(TRIG);
    el.innerHTML = `<svg role="img" aria-label="Hedge effectiveness by trigger design">${[-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8, 1].map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"${v === 0 ? ' style="stroke:var(--muted)"' : ''}/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${Math.round(v * 100)}%</text>`).join('')}
      ${groups.map((g, gi) => { const x0 = m.l + gi * gw + (gw - bw * 4 - 6) / 2; return g.v.map((v, k) => `<rect x="${x0 + k * (bw + 2)}" y="${Math.min(Y(Math.max(lo, v)), Y(0))}" width="${bw}" height="${Math.abs(Y(Math.max(lo, v)) - Y(0))}" fill="${css(TRIG[keys[k]][1])}" rx="2"><title>${TRIG[keys[k]][0]}: ${pct(v)}</title></rect>`).join('') + g.label.split(' · ').map((t, i) => `<text x="${m.l + gi * gw + gw / 2}" y="${Hh - m.b + 16 + i * 14}" text-anchor="middle">${t}</text>`).join(''); }).join('')}</svg>`;
    el.insertAdjacentHTML('afterend', `<div class="legend">${keys.map((k) => `<span><i style="background:${css(TRIG[k][1])}"></i>${TRIG[k][0]}</span>`).join('')}</div>`);
  },
  tornado(el, { sens }) {
    const base = sens.baseline.book, rows = sens.factors.map((f) => ({ name: f.name, lo: f.low?.book ?? base, hi: f.high?.book ?? base, ll: f.low?.label, hl: f.high?.label })).sort((a, b) => Math.abs(b.hi - b.lo) + Math.abs(b.lo - base) - (Math.abs(a.hi - a.lo) + Math.abs(a.lo - base)));
    const W = el.clientWidth, Hh = el.clientHeight, lab = Math.min(170, W * 0.38), m = { l: lab, r: 16, t: 8, b: 30 }, w = W - m.l - m.r, rh = (Hh - m.t - m.b) / rows.length;
    const vs = rows.flatMap((r) => [r.lo, r.hi]).concat(base), x0 = Math.floor(Math.min(...vs) / 20) * 20, x1 = Math.ceil(Math.max(...vs) / 20) * 20, X = (v) => m.l + ((v - x0) / (x1 - x0)) * w;
    const ticks = []; for (let v = x0; v <= x1; v += 20) ticks.push(v);
    el.innerHTML = `<svg role="img" aria-label="Sensitivity of the book spread">${ticks.map((v) => `<line class="grid" x1="${X(v)}" x2="${X(v)}" y1="${m.t}" y2="${Hh - m.b}"/><text x="${X(v)}" y="${Hh - m.b + 16}" text-anchor="middle">${v}</text>`).join('')}
      ${rows.map((r, i) => { const y = m.t + i * rh + rh * 0.2, bh = rh * 0.6; return `<text x="${m.l - 8}" y="${y + bh / 2 + 4}" text-anchor="end" style="fill:var(--ink)">${esc(r.name)}</text>` + [[r.lo, css('--c1')], [r.hi, css('--accent')]].map(([v, c]) => `<rect x="${Math.min(X(v), X(base))}" y="${y}" width="${Math.max(1, Math.abs(X(v) - X(base)))}" height="${bh}" fill="${c}" rx="2"/>`).join(''); }).join('')}
      <line x1="${X(base)}" x2="${X(base)}" y1="${m.t}" y2="${Hh - m.b}" stroke="var(--ink)" stroke-width="1.5"/><text x="${X(base) + 4}" y="${Hh - 2}" style="fill:var(--ink)">baseline ${base.toFixed(0)} bp</text></svg>`;
    el.insertAdjacentHTML('afterend', `<div class="legend"><span><i style="background:${css('--c1')}"></i>low setting</span><span><i style="background:${css('--accent')}"></i>high setting</span><span>Notional-weighted long-run spread of the nine-bond book, bp</span></div>`);
  },
  resid(el, { sm }) {
    // Event-mean residual (recorded / predicted, ln) against magnitude, with the fitted correction at 100 km.
    const ev = new Map();
    for (const r of sm.records) { const e = ev.get(r.ev) || { m: r.mag, g: 0, i: 0, n: 0 }; e.g += r.res.generic; e.i += r.res.india; e.n++; ev.set(r.ev, e); }
    const pts = [...ev.values()].map((e) => ({ m: e.m, g: e.g / e.n, i: e.i / e.n, n: e.n }));
    const W = el.clientWidth, Hh = el.clientHeight, m = { l: 44, r: 12, t: 10, b: 40 }, w = W - m.l - m.r, h = Hh - m.t - m.b;
    const X = (v) => m.l + ((v - 5.4) / (8 - 5.4)) * w, lo = -5, hi = 1.5, Y = (v) => m.t + h - ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * h;
    const cal = (k) => (M) => { const c = sm.calibration.coef[k]; return c.c0 + c.c1 * (Math.min(7.8, Math.max(5.5, M)) - 6); };
    const line = (f) => [5.5, 7.8].map((M, i) => `${i ? 'L' : 'M'}${X(M).toFixed(1)},${Y(f(M)).toFixed(1)}`).join('');
    const ci = css('--accent'), cg = css('--c4');
    el.innerHTML = `<svg role="img" aria-label="Event-average ground-motion residual against magnitude">${axes(W, Hh, m, [5.5, 6, 6.5, 7, 7.5, 8], [-5, -4, -3, -2, -1, 0, 1], X, Y, (v) => 'M' + v, (v) => (v > 0 ? '+' : '') + v)}
      <line x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--muted)"/>
      <text x="${m.l + 4}" y="${m.t + 12}">ln(recorded / predicted), event mean</text>
      ${pts.map((p) => `<circle cx="${X(p.m - 0.02)}" cy="${Y(p.g)}" r="${2.5 + Math.sqrt(p.n)}" fill="none" stroke="${cg}" stroke-width="1.5"><title>M${p.m}: generic ${p.g.toFixed(2)} (${p.n} rec.)</title></circle><circle cx="${X(p.m + 0.02)}" cy="${Y(p.i)}" r="${2.5 + Math.sqrt(p.n)}" fill="${ci}" fill-opacity="0.55"><title>M${p.m}: Indian ${p.i.toFixed(2)} (${p.n} rec.)</title></circle>`).join('')}
      <path d="${line(cal('india'))}" stroke="${ci}" stroke-width="2.5" fill="none"/><path d="${line(cal('generic'))}" stroke="${cg}" stroke-width="2" stroke-dasharray="5 4" fill="none"/></svg>`;
    el.insertAdjacentHTML('afterend', legendHtml([{ name: 'Indian GMPEs (dots: events; line: fitted correction at 100 km)', color: ci }, { name: 'Generic placeholder (rings; dashed line)', color: cg, dash: '5 4' }]) + '<div class="legend"><span>Marker size grows with the number of records. Values below −5 are drawn at −5.</span></div>');
  },
  lt(el, { lt }) {
    const rows = lt.bonds, W = el.clientWidth, Hh = el.clientHeight, lab = Math.min(110, W * 0.28), m = { l: lab, r: 16, t: 8, b: 30 }, w = W - m.l - m.r, rh = (Hh - m.t - m.b) / rows.length;
    const x1 = Math.ceil(Math.max(...rows.map((b) => b.spread.p95)) * 1e4 / 100) * 100, X = (v) => m.l + (v * 1e4 / x1) * w;
    const ticks = []; for (let v = 0; v <= x1; v += 100) ticks.push(v);
    el.innerHTML = `<svg role="img" aria-label="Logic-tree range of fair spreads by bond">${ticks.map((v) => `<line class="grid" x1="${X(v / 1e4)}" x2="${X(v / 1e4)}" y1="${m.t}" y2="${Hh - m.b}"/><text x="${X(v / 1e4)}" y="${Hh - m.b + 16}" text-anchor="middle">${v}</text>`).join('')}
      ${rows.map((b, i) => { const y = m.t + i * rh + rh / 2; return `<text x="${m.l - 8}" y="${y + 4}" text-anchor="end" style="fill:var(--ink)">${esc(b.city)}</text>
        <line x1="${X(b.spread.p5)}" x2="${X(b.spread.p95)}" y1="${y}" y2="${y}" stroke="${css('--c1')}" stroke-width="${Math.max(4, rh * 0.35)}" stroke-linecap="round" opacity="0.45"/>
        <circle cx="${X(b.spread.mean)}" cy="${y}" r="5" fill="${css('--accent')}"><title>mean ${bp(b.spread.mean)}</title></circle>
        <line x1="${X(b.base.spread)}" x2="${X(b.base.spread)}" y1="${y - rh * 0.32}" y2="${y + rh * 0.32}" stroke="var(--ink)" stroke-width="2.5"><title>coupon spread ${bp(b.base.spread)}</title></line>`; }).join('')}
      <text x="${m.l + w}" y="${Hh - 2}" text-anchor="end">fair spread, bp</text></svg>`;
    el.insertAdjacentHTML('afterend', `<div class="legend"><span><i style="background:${css('--c1')};opacity:.5"></i>5–95% range over ${lt.nBranches} branches</span><span><i style="background:${css('--accent')}"></i>weighted mean</span><span><i style="background:var(--ink)"></i>spread set at issue (base model)</span></div>`);
  },
  retro(el, { rf }) {
    const A = rf.models.indiacal.cities, B = rf.models.india.cities, W = el.clientWidth, Hh = el.clientHeight, lab = Math.min(110, W * 0.28), m = { l: lab, r: 16, t: 8, b: 30 }, w = W - m.l - m.r, rh = (Hh - m.t - m.b) / A.length;
    const l0 = Math.log10(0.0001), l1 = Math.log10(1), X = (v) => m.l + ((Math.log10(Math.max(1e-4, v)) - l0) / (l1 - l0)) * w;
    const ticks = [0.0001, 0.001, 0.01, 0.1, 1];
    el.innerHTML = `<svg role="img" aria-label="Break-even retrofit cost by city under two ground-motion models">
      <rect x="${X(0.05)}" y="${m.t}" width="${X(0.2) - X(0.05)}" height="${Hh - m.t - m.b}" fill="var(--muted)" opacity="0.12"/>
      <text x="${(X(0.05) + X(0.2)) / 2}" y="${m.t + 10}" text-anchor="middle">assumed cost 5–20%</text>
      ${ticks.map((v) => `<line class="grid" x1="${X(v)}" x2="${X(v)}" y1="${m.t}" y2="${Hh - m.b}"/><text x="${X(v)}" y="${Hh - m.b + 16}" text-anchor="middle">${+(v * 100).toPrecision(2)}%</text>`).join('')}
      ${A.map((c, i) => { const y = m.t + i * rh + rh / 2, b = B[i]; return `<text x="${m.l - 8}" y="${y + 4}" text-anchor="end" style="fill:var(--ink)">${esc(c.city)}</text>
        <line x1="${X(c.breakEven8.p50)}" x2="${X(b.breakEven8.p50)}" y1="${y}" y2="${y}" stroke="var(--muted)"/>
        <circle cx="${X(c.breakEven8.p50)}" cy="${y}" r="5.5" fill="${css('--accent')}"><title>recalibrated ${pct(c.breakEven8.p50, 2)}</title></circle>
        <circle cx="${X(b.breakEven8.p50)}" cy="${y}" r="5.5" fill="none" stroke="${css('--c4')}" stroke-width="2"><title>published ${pct(b.breakEven8.p50, 1)}</title></circle>`; }).join('')}
      <text x="${m.l + w}" y="${Hh - 2}" text-anchor="end">median break-even retrofit cost (share of building value, 8%, 50 yr)</text></svg>`;
    el.insertAdjacentHTML('afterend', `<div class="legend"><span><i style="background:${css('--accent')}"></i>Indian GMPEs recalibrated to recorded PGA</span><span><i style="background:none;border:2px solid ${css('--c4')}"></i>published Indian GMPEs</span><span>shaded: retrofit costs assumed in the study (5–20% of value)</span></div>`);
  },
  backtest(el, { bt }) {
    const p = bt.replays.find((r) => r.id === (el.dataset.replay || 'gorkha'));
    const col = { 'generic-rj': [css('--c4'), '5 4'], 'generic-etas': [css('--c4'), ''], 'india-rj': [css('--accent'), '5 4'], 'india-etas': [css('--accent'), ''] };
    const series = Object.entries(p.results).map(([k, bs]) => ({ name: CFG[k], pts: bs.find((x) => x.id === p.focus).path, color: col[k][0], dash: col[k][1] }));
    multiChart(el, series, { mark: Math.round((Date.parse(p.mainshock.t) - Date.parse(p.start)) / 864e5) });
    el.insertAdjacentHTML('afterend', legendHtml(series));
  },
};

async function main() {
  const need = new Set([...document.querySelectorAll('[data-fill],[data-fig]')].map((e) => e.dataset.fill || e.dataset.fig));
  const files = { gm: 'gmpe_compare.json', etas: 'etas_fit.json', rec: 'etas_recovery.json', basis: 'basis_study.json', sens: 'sensitivity.json', bt: 'backtest.json', sm: 'gmpe_residuals.json', lt: 'logic_tree.json', rf: 'retrofit_study.json' };
  const D = {};
  try { if (need.size) await Promise.all(Object.entries(files).map(async ([k, f]) => { D[k] = await get(f); })); }
  catch (e) { document.querySelectorAll('[data-fill]').forEach((el) => { el.innerHTML = `<p class="cap">Could not load ${esc(e.message)}.</p>`; }); }
  for (const el of document.querySelectorAll('[data-fill]')) if (D.gm) el.innerHTML = FILL[el.dataset.fill](D, el);
  const draw = () => { document.querySelectorAll('.fig + .legend, .fig + .legend + .legend').forEach((n) => n.remove()); for (const el of document.querySelectorAll('[data-fig]')) if (D.gm || el.dataset.fig === 'attenuation') FIG[el.dataset.fig](el, D); };
  draw();
  let t; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(draw, 150); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
  document.body.dataset.ready = '1';
}
main();
