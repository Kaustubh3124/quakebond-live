// Risk lab: basis risk of trigger designs, book tail risk, and the bond designer.
import * as H from './hazard.js';
import * as R from './risk.js';
import { laneSpread } from './pricing.js';
import { esc, curveChart, scatterChart } from './charts.js';

const $ = (id) => document.getElementById(id);
const money = (m) => `US$${m >= 100 ? m.toFixed(0) : m >= 10 ? m.toFixed(1) : m.toFixed(2)}m`;
const pct = (p, d = 1) => `${(p * 100).toFixed(d)}%`;
const bp = (s) => `${Math.round(s * 1e4).toLocaleString()} bp`;
const per100 = (r) => (r * 100).toFixed(2);
const seedOf = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const fmtIdx = (k, v) => (k === 'box' ? `M${v.toFixed(2)}` : `${v.toFixed(3)} g`);

export function createLab(ctx) {
  let tab = 'basis', scKey = 'station', lastKey = '';
  const cache = new WeakMap();
  const memo = (eng) => { let c = cache.get(eng); if (!c) { c = { basis: new Map() }; cache.set(eng, c); } return c; };

  for (const t of ['basis', 'book', 'design']) $('t-' + t).onclick = () => { tab = t; lastKey = ''; render(true); };
  $('brBond').onchange = () => render(true);
  $('brSeg').innerHTML = Object.entries(R.TRIGGERS).map(([k, v]) => `<button type="button" data-k="${k}" aria-pressed="${k === scKey}">${esc(v.name)}</button>`).join('');
  $('brSeg').onclick = (e) => { const k = e.target.dataset?.k; if (!k) return; scKey = k; render(true); };
  $('dsForm').onsubmit = (e) => { e.preventDefault(); design(); };
  $('dsPick').onclick = () => ctx.pick((lat, lon) => { $('dsLat').value = lat.toFixed(2); $('dsLon').value = lon.toFixed(2); $('dsName').value = `Site ${lat.toFixed(1)}°N ${lon.toFixed(1)}°E`; $('lab').scrollIntoView({ behavior: 'smooth' }); design(); });
  $('dsOut').onclick = (e) => {
    if (e.target.id === 'dsAdd' && lastDesign) ctx.addBond(lastDesign.def);
    const rm = e.target.dataset?.rm; if (rm) ctx.removeBond(rm);
  };

  function basisFor(eng, bond) {
    const m = memo(eng); let s = m.basis.get(bond.id);
    if (!s) {
      const Y = 20000, set = R.stochasticSet(eng.grid, [bond], eng.b.b, Y, seedOf(bond.id));
      s = R.basisStudy(R.siteEvents(set, bond), Y, bond.pa, bond.pe); s.years = Y; m.basis.set(bond.id, s);
    }
    return s;
  }
  function bookFor(eng) {
    const m = memo(eng);
    if (!m.book) { const set = R.stochasticSet(eng.grid, eng.book.map((x) => x.bond), eng.b.b, 10000, 9); m.book = R.bookRisk(set, eng.book); }
    return m.book;
  }

  function render(force = false) {
    const eng = ctx.eng(); if (!eng) return;
    const key = `${tab}|${ctx.sel()}|${eng.book.length}|${eng.issue}`;
    if (!force && key === lastKey) return; lastKey = key;
    for (const t of ['basis', 'book', 'design']) { $('t-' + t).setAttribute('aria-selected', t === tab); $('tab-' + t).hidden = t !== tab; }
    if (tab === 'basis') renderBasis(eng); else if (tab === 'book') renderBook(eng); else renderCustoms();
  }

  function renderBasis(eng) {
    const sel = $('brBond'), want = sel.value || ctx.sel();
    sel.innerHTML = eng.book.map((x) => `<option value="${x.bond.id}">${esc(x.bond.city)}</option>`).join('');
    sel.value = eng.book.some((x) => x.bond.id === want) ? want : eng.book[0].bond.id;
    const bond = eng.book.find((x) => x.bond.id === sel.value).bond, s = basisFor(eng, bond);
    const keys = Object.keys(R.TRIGGERS), best = keys.reduce((a, k) => (s.res[k].he > s.res[a].he ? k : a), keys[0]);
    $('brTitle').textContent = `${bond.city}: ${R.TRIGGERS[best].name.toLowerCase()} hedges ${pct(Math.max(0, s.res[best].he), 0)} of the loss`;
    const rows = [
      ['How it pays', (k) => esc(R.TRIGGERS[k].note)],
      ['Attaches at', (k) => fmtIdx(k, s.res[k].A)], ['Exhausts at', (k) => fmtIdx(k, s.res[k].E)],
      ['P(attach) a year', (k) => pct(s.res[k].pfl, 2)], ['Expected payout a year', (k) => pct(s.res[k].el, 2)],
      ['Hedge effectiveness', (k) => pct(s.res[k].he, 0)], ['Correlation with loss', (k) => s.res[k].corr.toFixed(2)],
      ['Missed payouts per 100 yrs', (k) => per100(s.res[k].miss)], ['Payouts with no loss per 100 yrs', (k) => per100(s.res[k].fals)],
    ];
    $('brTab').innerHTML = `<thead><tr><th></th>${keys.map((k) => `<th class="n${k === best ? ' best' : ''}">${esc(R.TRIGGERS[k].name)}</th>`).join('')}</tr></thead><tbody>${rows.map(([l, f]) => `<tr><td>${l}</td>${keys.map((k) => `<td class="n${k === best && l === 'Hedge effectiveness' ? ' best' : ''}">${f(k)}</td>`).join('')}</tr>`).join('')}</tbody>`;
    $('brNote').textContent = `${s.events.toLocaleString()} synthetic M≥5 quakes within 300 km over ${s.years.toLocaleString()} years. Every trigger is calibrated to the same attachment probability, so the differences are pure basis risk. The loss layer attaches at ${pct(s.La, 2)} and exhausts at ${pct(s.Le, 2)} of city value.`;
    $('brScTitle').textContent = `${R.TRIGGERS[scKey].name}: payout vs loss`;
    $('brSeg').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === scKey));
    scatterChart($('brSc'), s.res[scKey].pts, { xl: 'Share of the loss layer hit', yl: 'Bond payout' });
  }

  function renderBook(eng) {
    const r = bookFor(eng), tot = eng.book.reduce((a, x) => a + x.bond.notional, 0);
    const worst = r.curve.length ? r.curve[0][1] : 0;
    const kp = [
      ['Expected payout a year', money(r.el), `${pct(r.el / tot, 2)} of ${money(tot)}`],
      ['1-in-100 year loss (VaR 99%)', money(r.var99), `${pct(r.var99 / tot, 1)} of notional`],
      ['Average beyond 1-in-100 (TVaR)', money(r.tvar99), 'mean of the worst 1% of years'],
      ['Years with any payout', pct(r.pAny, 1), `about 1 year in ${Math.round(1 / Math.max(r.pAny, 1e-9))}`],
      ['Diversification benefit', pct(r.divBenefit, 0), `book TVaR vs ${money(r.sumTvar)} standalone`],
      ['Worst simulated year', money(worst), `of ${r.years.toLocaleString()} years`],
    ];
    $('rkKpis').innerHTML = kp.map(([l, v, s]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join('');
    const at = (T) => { const p = r.curve.find((c) => c[0] <= T); return p ? p[1] : 0; };
    $('rkCurveTitle').textContent = `A 1-in-100 year costs the book about ${money(at(100))}`;
    curveChart($('rkCurve'), r.curve, { fmtY: (v) => '$' + v.toFixed(0) + 'm', marks: [[100, at(100), '1-in-100'], [250, at(250), '1-in-250']] });
    const n = eng.book.length, ids = eng.book.map((x) => x.bond.id);
    $('rkCorr').style.gridTemplateColumns = `48px repeat(${n}, minmax(0, 1fr))`;
    $('rkCorr').innerHTML = '<div></div>' + ids.map((i) => `<div class="h">${esc(i)}</div>`).join('') + r.corr.map((row, i) => `<div class="h">${esc(ids[i])}</div>` + row.map((c, j) => `<div title="${esc(eng.book[i].bond.city)} – ${esc(eng.book[j].bond.city)}: ${c.toFixed(2)}" style="background:color-mix(in srgb, var(--accent) ${Math.round(Math.max(0, Math.min(1, i === j ? 1 : c * 3)) * 70)}%, var(--soft))">${i === j ? '' : c.toFixed(2)}</div>`).join('')).join('');
    $('rkVal').innerHTML = `<thead><tr><th>Bond</th><th class="n">P(attach), analytic</th><th class="n">simulated</th><th class="n">EL, analytic</th><th class="n">simulated</th></tr></thead><tbody>${eng.book.map((x, j) => `<tr><td>${esc(x.bond.city)}</td><td class="n">${pct(x.terms.pfl, 2)}</td><td class="n">${pct(r.perBond[j].pAny, 2)}</td><td class="n">${pct(x.terms.el, 2)}</td><td class="n">${pct(r.perBond[j].el, 2)}</td></tr>`).join('')}</tbody>`;
  }

  let lastDesign = null;
  function design() {
    const eng = ctx.eng(); if (!eng) return;
    const name = ($('dsName').value || 'New bond').trim().slice(0, 24), lat = +$('dsLat').value, lon = +$('dsLon').value;
    const notional = Math.max(1, +$('dsNot').value || 50), pa = Math.min(0.1, Math.max(0.002, +$('dsPa').value / 100)), pe = Math.min(pa * 0.9, Math.max(0.0005, +$('dsPe').value / 100)), boxKm = +$('dsBox').value || 100;
    if (!(lat >= H.BBOX.lat0 && lat <= H.BBOX.lat1 && lon >= H.BBOX.lon0 && lon <= H.BBOX.lon1)) { $('dsOut').innerHTML = '<p class="down">The location must lie within 5–40°N and 60–100°E, the area the hazard model covers.</p>'; return; }
    const site = { lat, lon }, Y = 20000;
    const s = R.basisStudy(R.siteEvents(R.stochasticSet(eng.grid, [site], eng.b.b, Y, seedOf(name)), site, { boxKm }), Y, pa, pe);
    const set = ctx.settings(), keys = Object.keys(R.TRIGGERS);
    const price = (k) => { const v = s.res[k]; const sp = set.model === 'lane' ? laneSpread(v.pfl, v.pfl > 0 ? v.el / v.pfl : 0) : set.multiple * v.el; return { sp, coupon: set.rf + sp, prem: sp * notional }; };
    const best = keys.reduce((a, k) => (s.res[k].he > s.res[a].he ? k : a), keys[0]);
    const rows = [
      ['Attaches → exhausts', (k) => `${fmtIdx(k, s.res[k].A)} → ${fmtIdx(k, s.res[k].E)}`],
      ['P(attach) a year', (k) => pct(s.res[k].pfl, 2)], ['Expected loss a year', (k) => pct(s.res[k].el, 2)],
      ['Spread', (k) => bp(price(k).sp)], ['Coupon', (k) => pct(price(k).coupon, 2)], ['Sponsor premium a year', (k) => money(price(k).prem)],
      ['Hedge effectiveness', (k) => pct(s.res[k].he, 0)], ['Missed payouts per 100 yrs', (k) => per100(s.res[k].miss)],
    ];
    const id = 'X' + (seedOf(name + lat + lon) % 900 + 100);
    lastDesign = { def: { id, city: name, lat, lon, zone: '–', notional, pa, pe, custom: true } };
    const thin = s.events < 200;
    $('dsOut').innerHTML = `<p class="verdict">${esc(name)}: the ${esc(R.TRIGGERS[best].name.toLowerCase())} trigger hedges ${pct(Math.max(0, s.res[best].he), 0)} of losses for ${bp(price(best).sp)}.</p>
      ${thin ? '<p class="small down">Few quakes reach this site, so these estimates are noisy.</p>' : ''}
      <div class="scroll"><table><thead><tr><th></th>${keys.map((k) => `<th class="n${k === best ? ' best' : ''}">${esc(R.TRIGGERS[k].name)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([l, f]) => `<tr><td>${l}</td>${keys.map((k) => `<td class="n">${f(k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="small muted">${s.events.toLocaleString()} synthetic quakes within 300 km over ${Y.toLocaleString()} years. Spread from the ${set.model === 'lane' ? 'Lane (2000) model' : `${set.multiple}× expected-loss multiple`}, collateral yield ${pct(set.rf, 2)}.</p>
      <div class="btnrow"><button type="button" class="pri" id="dsAdd">Add to the live book (point-PGA trigger)</button></div>
      <p class="small muted">The live book values point-PGA triggers only; the other designs are priced here.</p>
      ${customList()}`;
  }
  const customList = () => { const c = ctx.customs(); return c.length ? `<h3>Your bonds in the live book</h3><ul class="scnlist">${c.map((b) => `<li><span>${esc(b.city)} · ${money(b.notional)}</span><button type="button" data-rm="${b.id}">Remove</button></li>`).join('')}</ul>` : ''; };
  function renderCustoms() { if (!lastDesign) { const c = customList(); if (c) $('dsOut').innerHTML = '<p class="muted">Set a location and press “Price the three triggers”.</p>' + c; } else design(); }

  return { render, invalidate: () => { lastKey = ''; } };
}
