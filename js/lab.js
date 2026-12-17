// Risk lab: basis risk of trigger designs, book tail risk, and the bond designer.
import * as H from './hazard.js';
import * as R from './risk.js';
import { laneSpread } from './pricing.js';
import { esc, curveChart, scatterChart, multiChart, legendHtml, cssVar } from './charts.js';

const $ = (id) => document.getElementById(id);
const money = (m) => `US$${m >= 100 ? m.toFixed(0) : m >= 10 ? m.toFixed(1) : m.toFixed(2)}m`;
const pct = (p, d = 1) => `${(p * 100).toFixed(d)}%`;
const bp = (s) => `${Math.round(s * 1e4).toLocaleString()} bp`;
const per100 = (r) => (r * 100).toFixed(2);
const seedOf = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const fmtIdx = (k, v) => (k === 'box' ? `M${v.toFixed(2)}` : k === 'ml' ? `${(v * 100).toFixed(2)}% loss` : `${v.toFixed(3)} g`);

const TABS = ['basis', 'book', 'design', 'research'];

export function createLab(ctx) {
  let tab = 'basis', scKey = 'station', lastKey = '';
  const cache = new WeakMap();
  const memo = (eng) => { let c = cache.get(eng); if (!c) { c = { basis: new Map() }; cache.set(eng, c); } return c; };

  for (const t of TABS) $('t-' + t).onclick = () => { tab = t; lastKey = ''; render(true); };
  $('brBond').onchange = () => render(true);
  $('brLoss').onchange = () => render(true);
  $('brSeg').innerHTML = Object.entries(R.TRIGGERS).map(([k, v]) => `<button type="button" data-k="${k}" aria-pressed="${k === scKey}">${esc(v.name)}</button>`).join('');
  $('brSeg').onclick = (e) => { const k = e.target.dataset?.k; if (!k) return; scKey = k; render(true); };
  $('dsForm').onsubmit = (e) => { e.preventDefault(); design(); };
  $('dsPick').onclick = () => ctx.pick((lat, lon) => { $('dsLat').value = lat.toFixed(2); $('dsLon').value = lon.toFixed(2); $('dsName').value = `Site ${lat.toFixed(1)}°N ${lon.toFixed(1)}°E`; $('lab').scrollIntoView({ behavior: 'smooth' }); design(); });
  $('dsOut').onclick = (e) => {
    if (e.target.id === 'dsAdd' && lastDesign) ctx.addBond(lastDesign.def);
    const rm = e.target.dataset?.rm; if (rm) ctx.removeBond(rm);
  };

  function basisFor(eng, bond) {
    const lossModel = $('brLoss').value, key = bond.id + '|' + lossModel, m = memo(eng); let s = m.basis.get(key);
    if (!s) {
      const Y = lossModel === 'portfolio' ? 10000 : 20000, set = R.stochasticSet(eng.grid, [bond], eng.b.b, Y, seedOf(bond.id));
      s = R.basisStudy(R.siteEvents(set, bond, { lossModel }), Y, bond.pa, bond.pe); s.years = Y; s.lossModel = lossModel; m.basis.set(key, s);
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
    for (const t of TABS) { $('t-' + t).setAttribute('aria-selected', t === tab); $('tab-' + t).hidden = t !== tab; }
    if (tab === 'basis') renderBasis(eng); else if (tab === 'book') renderBook(eng); else if (tab === 'design') renderCustoms(); else renderResearch();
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
      ['Hedge effectiveness', (k) => pct(s.res[k].he, 0)], ['… on held-out years', (k) => pct(s.res[k].heTest, 0)], ['Correlation with loss', (k) => s.res[k].corr.toFixed(2)],
      ['Missed payouts per 100 yrs', (k) => per100(s.res[k].miss)], ['Payouts with no loss per 100 yrs', (k) => per100(s.res[k].fals)],
    ];
    $('brTab').innerHTML = `<thead><tr><th></th>${keys.map((k) => `<th class="n${k === best ? ' best' : ''}">${esc(R.TRIGGERS[k].name)}</th>`).join('')}</tr></thead><tbody>${rows.map(([l, f]) => `<tr><td>${l}</td>${keys.map((k) => `<td class="n${k === best && l === 'Hedge effectiveness' ? ' best' : ''}">${f(k)}</td>`).join('')}</tr>`).join('')}</tbody>`;
    $('brNote').textContent = `${s.events.toLocaleString()} synthetic M≥5 quakes within 300 km over ${s.years.toLocaleString()} years. Every trigger is calibrated to the same attachment probability, so the differences are pure basis risk. ${s.lossModel === 'portfolio' ? 'Losses are summed building by building over a synthetic 150-building RC portfolio (fragility from the companion Seismic Risk Lab)' : 'Losses come from one city-wide vulnerability curve on nine exposure points'}; the loss layer attaches at ${pct(s.La, 2)} and exhausts at ${pct(s.Le, 2)} of value. The ML index is fitted on the first half of the years; “held-out years” scores every trigger on the second half only.`;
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
  function renderCustoms() { if (!lastDesign) { const c = customList(); if (c) $('dsOut').innerHTML = '<p class="muted">Set a location and press “Price the four triggers”.</p>' + c; } else design(); }

  // ---------- research findings (precomputed by scripts/*.mjs) ----------
  let RS = null, rsReplay = 'gorkha', rsLoading = false;
  async function renderResearch() {
    if (!RS) {
      if (rsLoading) return; rsLoading = true;
      try {
        const get = async (f) => { const r = await fetch('data/' + f); if (!r.ok) throw new Error(f); return r.json(); };
        const [gm, etas, bt, sm, lt, rf] = await Promise.all(['gmpe_compare.json', 'etas_fit.json', 'backtest.json', 'gmpe_residuals.json', 'logic_tree.json', 'retrofit_study.json'].map(get));
        RS = { gm, etas, bt, sm, lt, rf };
      } catch (e) { $('rsOut').innerHTML = `<p class="down">Could not load the research results (${esc(e.message)}).</p>`; rsLoading = false; return; }
      rsLoading = false;
    }
    const { gm, etas, bt, sm, lt, rf } = RS, g3 = (v) => v.toFixed(3), sg = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
    const cfgName = { 'generic-rj': 'Generic GMPE · RJ', 'generic-etas': 'Generic GMPE · ETAS', 'india-rj': 'Indian GMPEs · RJ', 'india-etas': 'Indian GMPEs · ETAS' };
    const p = bt.replays.find((r) => r.id === rsReplay) || bt.replays[0];
    const main = p.mainshock, mDay = main ? Math.round((Date.parse(main.t) - Date.parse(p.start)) / 864e5) : null;
    const T = (head, rows) => `<div class="scroll"><table><thead><tr>${head.map((h, i) => `<th${i ? ' class="n"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const t = etas.test;
    $('rsOut').innerHTML = `
      <div class="lab-grid">
        <section class="card"><div class="card-hd"><h2>1 · Indian GMPEs move the triggers</h2></div>
          <p class="small">Sharma et al. (2009) for Himalayan and Indo-Burman sources, Raghukanth &amp; Iyengar (2007) regional tables for the peninsula, coefficients as implemented in OpenQuake. Median PGA at Vs30 760 m/s against sourced records:</p>
          ${T(['Event at site', 'Observed', 'Generic', 'Indian'], gm.checks.map((c) => [esc(c.name), c.observedG == null ? '–' : c.observedG.toFixed(2) + ' g', g3(c.generic) + ' g', g3(c.india) + ' g']))}
          <p class="small muted">Both models under-predict Ahmedabad in 2001 by about 3×. The record was on deep alluvium and both models are evaluated at a Vs30 760 m/s reference, so some under-prediction is expected. Sources: ${gm.checks.filter((c) => c.observedG != null).map((c) => esc(c.source)).join('; ')}.</p>
          ${T(['Bond', 'Attach, generic', 'Attach, Indian', 'Spread, generic', 'Spread, Indian'], gm.bonds.map((b) => [esc(b.city), g3(b.generic.A) + ' g', g3(b.india.A) + ' g', bp(b.generic.spread), bp(b.india.spread)]))}
          <p class="small muted">Long-run spreads at a 3× expected-loss multiple. Sharma et al.'s weak magnitude scaling (b₂ = 0.10 in log₁₀ units) makes frequent M5–6 events close to a city shake harder, so Himalayan attachment levels roughly double while expected losses fall slightly. Peninsular bonds stay at the 0.02 g floor, but Raghukanth &amp; Iyengar predict more shaking from moderate nearby events, so their expected loss and spread roughly triple.</p>
        </section>
        <section class="card"><div class="card-hd"><h2>2 · ETAS beats generic Reasenberg–Jones</h2></div>
          <p class="small">Space-time ETAS fitted by maximum likelihood to ${etas.data.nTrain.toLocaleString()} M≥5 events (${etas.data.train.join(' to ')}), then scored on ${etas.data.nTest} events from ${etas.data.test.join(' to ')} that it never saw.</p>
          ${T(['Model', 'Test log-lik.', 'Info. gain / event', `Expected (observed ${etas.data.nTest})`, 'AIC (train)'], [['Poisson', t.poisson.ll.toFixed(0), '0', t.poisson.expected.toFixed(0), etas.aic.poisson.toFixed(0)], ['Reasenberg–Jones', t.rj.ll.toFixed(0), t.rj.gainPerEvent.toFixed(2), t.rj.expected.toFixed(0), etas.aic.rj.toFixed(0)], ['ETAS (fitted)', t.etas.ll.toFixed(0), t.etas.gainPerEvent.toFixed(2), t.etas.expected.toFixed(0), etas.aic.etas.toFixed(0)]].map((r) => r.map(String)))}
          ${T(['Parameter', 'Generic RJ', 'Fitted ETAS'], [['Productivity K (per day)', RS.etas.rj.K.toFixed(4), etas.etas.K.toFixed(4)], ['Magnitude scaling α', RS.etas.rj.alpha.toFixed(2), etas.etas.alpha.toFixed(2)], ['c (days)', String(RS.etas.rj.c), etas.etas.c.toFixed(4)], ['p', String(RS.etas.rj.p), etas.etas.p.toFixed(3)], ['Branching ratio n', '–', etas.etas.branching.toFixed(2)]])}
          <p class="small muted">The fit gives α ≈ 1.15 against RJ's 2.10, so large mainshocks trigger far fewer M≥5 aftershocks than the generic model assumes; RJ over-forecasts the test period by ${Math.round((t.rj.expected / etas.data.nTest - 1) * 100)}%. A low α is a known bias of isotropic spatial kernels (Hainzl et al. 2008), so treat it as an upper bound on the difference.</p>
        </section>
      </div>
      <section class="card" style="margin-top:16px"><div class="card-hd"><h2>3 · Backtest of every replay</h2><select id="rsReplay" aria-label="Sequence">${bt.replays.map((r) => `<option value="${r.id}"${r.id === p.id ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
        <p class="small">Book re-issued on ${esc(p.start)} from the catalogue known then; real USGS events (${p.fdsnEvents} from FDSN, M≥4.5) played forward. Focus bond: ${esc(p.focus)}. Mainshock: ${main ? `M${main.mag} on ${esc(main.t)}, ${esc(main.place)}` : 'none'}.</p>
        <div class="fig" id="rsChart"></div><div id="rsLegend"></div>
        ${T(['Model', 'Day before', 'Day after', '7 days after', 'Low', 'End', 'Written down', 'Max index / attach', 'Peak 30-day uplift'], Object.entries(p.results).map(([k, bs]) => { const b = bs.find((x) => x.id === p.focus); return [cfgName[k], b.pre.toFixed(1), b.post1d.toFixed(1), b.post7d.toFixed(1), b.low.toFixed(1), b.end.toFixed(1), pct(b.writedown, 0), b.maxIndexOverA.toFixed(2), b.peakUplift30d >= 10 ? '×' + Math.round(b.peakUplift30d + 1) : pct(b.peakUplift30d, 0)]; }))}
      </section>
      <div class="lab-grid" style="margin-top:16px">
        <section class="card"><div class="card-hd"><h2>5 · Ground motion against ${sm.nRecords} recorded PGAs</h2></div>
          <p class="small">Instrumental records from ${sm.nEvents} M5.5+ earthquakes (USGS ShakeMap station lists, within 300 km). Bias is the mean ln(recorded / predicted) after correcting records to Vs30 760 m/s.</p>
          ${T(['Model', 'Bias, all', 'Bias, M≥6.5', 'LLH (bits)'], [['Generic placeholder', 'generic'], ['Indian GMPEs', 'india'], ['Indian, recalibrated (LOEO)', 'cal']].map(([lab, k]) => k === 'cal' ? [lab, sg(sm.calibration.loeo.india.mean), sg(sm.calibration.loeo.india.meanLarge), sm.calibration.loeo.india.llh.toFixed(2)] : [lab, sg(sm.subsets.all.models[k].bias), sg(sm.subsets.large.models[k].bias), sm.subsets.all.models[k].llh.toFixed(2)]))}
          <p class="small muted">The Indian models are unbiased for the great earthquakes that trigger bonds but over-predict M5.5–6.4 shaking about ${Math.round(Math.exp(-sm.subsets.all.models.india.bias))}-fold. The recalibrated model (choose it in Settings) is scored leaving each earthquake out in turn.</p>
        </section>
        <section class="card"><div class="card-hd"><h2>6 · Price uncertainty and retrofit</h2></div>
          <p class="small">A ${lt.nBranches}-branch logic tree re-prices the issued contracts: book spread ${bp(lt.book.base)} at issue, ${bp(lt.book.p5)}–${bp(lt.book.p95)} (5–95%). The background-rate floor explains ${pct(lt.varShare[0].share, 0)} of the variance.</p>
          ${T(['City', 'Spread range', 'Retrofit break-even'], lt.bonds.map((b, i) => [esc(b.city), `${bp(b.spread.p5)}–${bp(b.spread.p95)}`, pct(rf.models.indiacal.cities[i].breakEven8.p50, 2)]))}
          <p class="small muted">Break-even: the most a retrofit of a pre-2016 RC building can cost (share of its value, 8%, 50 years, direct losses only) and still pay for itself, with recalibrated ground motion. Full analysis in the <a href="paper.html">research paper</a>.</p>
        </section>
      </div>
      <section class="card" style="margin-top:16px"><div class="card-hd"><h2>4 · How real cat bonds traded after real quakes</h2></div>
        <ul class="small facts">
          <li><b>Tohoku 2011, Muteki Ltd (US$300m, parametric).</b> Notes fell sharply in secondary trading; Moody's cut them from Ba2 to C at the end of March and the total loss was confirmed in May (index 1,815 against attachment 984 and exhaustion 1,400). Of ten cat bonds worth US$1.7bn exposed to the quake, Muteki was the only total loss. <a href="https://www.artemis.bm/blog/2011/05/07/muteki-ltd-catastrophe-bond-triggered-by-japan-earthquake-confirmed-as-total-loss/" rel="noopener">Artemis</a></li>
          <li><b>Chiapas M8.1, September 2017, IBRD FONDEN 2017 Class A (US$150m, parametric).</b> Secondary pricing sheets showed bids as low as 5 within days, before the calculation agent reported; the 100% payout was confirmed about five weeks after the quake. <a href="https://www.artemis.bm/blog/2017/09/12/private-ils-maybe-exposed-to-mexico-quake-fonden-cat-bond-loss-expected/" rel="noopener">Artemis, 12 Sep 2017</a> · <a href="https://www.artemis.bm/news/mexico-confirms-150m-cat-bond-payout-for-quake/" rel="noopener">Artemis, Oct 2017</a></li>
        </ul>
        <p class="small">What the backtest shows against this: when the modelled index clearly exceeds the exhaustion level (Bhuj, Kashmir and, after the M7.3 aftershock, Gorkha under the generic model), the model marks the bond to near zero the day after the quake, as the market did for Muteki and FONDEN, but without the weeks of uncertainty before the calculation agent reports. The large difference lies in near misses. Generic Reasenberg–Jones clustering, priced at three times expected loss, can mark an untriggered bond down by more than half (Patna after Gorkha under the Indian GMPEs); the fitted ETAS model gives much smaller, faster-healing markdowns. The 2011 experience, where nine of ten exposed bonds did not lose principal, is the pattern to test these near-miss markdowns against. Bond-level secondary prices (for example from broker pricing sheets or the Swiss Re cat bond indices) are needed for a quantitative comparison; none are bundled here.</p>
      </section>`;
    $('rsReplay').onchange = (e) => { rsReplay = e.target.value; renderResearch(); };
    const col = { 'generic-rj': [cssVar('--old'), '5 4'], 'generic-etas': [cssVar('--old'), ''], 'india-rj': [cssVar('--accent'), '5 4'], 'india-etas': [cssVar('--accent'), ''] };
    const series = Object.entries(p.results).map(([k, bs]) => ({ name: cfgName[k], pts: bs.find((x) => x.id === p.focus).path, color: col[k][0], dash: col[k][1] }));
    multiChart($('rsChart'), series, { mark: mDay }); $('rsLegend').innerHTML = legendHtml(series);
  }

  return { render, invalidate: () => { lastKey = ''; } };
}
