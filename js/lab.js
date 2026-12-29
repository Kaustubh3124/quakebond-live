// Risk lab: basis risk of trigger designs, book tail risk, and the bond designer.
import * as H from './hazard.js';
import * as R from './risk.js';
import { simulate } from './sim.js';
import { esc, curveChart, scatterChart, multiChart, legendHtml } from './charts.js';
import { TABLES, tableHtml, num, others, local, design as designed, frontCase, cityHe, median } from './tables.js';
import { drawFigures, load } from './article.js';

const $ = (id) => document.getElementById(id);
const money = (m) => `US$${m >= 100 ? m.toFixed(0) : m >= 10 ? m.toFixed(1) : m.toFixed(2)}m`;
const pct = (p, d = 1) => `${(p * 100).toFixed(d)}%`.replace(/^-0(\.0+)?%$/, '0$1%').replace('-', '−');
const bp = (s) => `${Math.round(s * 1e4).toLocaleString()} bp`;
const per100 = (r) => (r * 100).toFixed(2);
const seedOf = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const fmtIdx = (k, v) => (k === 'box' ? `M${v.toFixed(2)}` : k === 'point' || k === 'station' ? `${v.toFixed(3)} g` : `${(v * 100).toFixed(2)}% loss`);
const YEARS = 20000;

// In quiet cities the insured layer lies below 0.05 g, where the damage curves have no values: say so next to the numbers.
const weakLayer = (s) => (s.low > 0.25 ? ` Read these numbers with care: ${pct(s.low, 0)} of the insured loss comes from shaking below 0.05 g, where the published damage curves have no values and our straight line to zero takes over. The paper compares triggers only in cities where this part is small.` : '');
const TABS = ['basis', 'book', 'design', 'research'];

export function createLab(ctx) {
  let tab = 'basis', scKey = 'station', lastKey = '';
  const cache = new WeakMap();
  const memo = (eng) => { let c = cache.get(eng); if (!c) { c = { basis: new Map() }; cache.set(eng, c); } return c; };

  for (const t of TABS) $('t-' + t).onclick = () => { tab = t; lastKey = ''; render(true); };
  $('brBond').onchange = () => render(true);
  $('brWorld').onchange = () => render(true);
  $('brSeg').innerHTML = Object.entries(R.TRIGGERS).map(([k, v]) => `<button type="button" data-k="${k}" aria-pressed="${k === scKey}">${esc(v.name)}</button>`).join('');
  $('brSeg').onclick = (e) => { const k = e.target.dataset?.k; if (!k) return; scKey = k; render(true); };
  $('dsForm').onsubmit = (e) => { e.preventDefault(); design(); };
  $('dsPick').onclick = () => ctx.pick((lat, lon) => { $('dsLat').value = lat.toFixed(2); $('dsLon').value = lon.toFixed(2); $('dsName').value = `Site ${lat.toFixed(1)}°N ${lon.toFixed(1)}°E`; $('lab').scrollIntoView({ behavior: 'smooth' }); design(); });
  $('dsOut').onclick = (e) => {
    if (e.target.id === 'dsAdd' && lastDesign) ctx.addBond(lastDesign.def);
    const rm = e.target.dataset?.rm; if (rm) ctx.removeBond(rm);
  };

  // Trigger simulation for one site, cached per book. Returns a promise the first time and the result afterwards.
  function basisFor(eng, site, pa, pe, world = 'same') {
    const gmpe = eng.opts.gmpe, contract = world === 'same' ? gmpe : world, key = [site.lat, site.lon, pa, pe, contract].join('|'), m = memo(eng).basis;
    if (!m.has(key)) m.set(key, simulate({ grid: eng.grid, b: eng.b.b, site: { lat: site.lat, lon: site.lon }, gmpe, contract, years: YEARS, pa, pe, seed: seedOf(key) % 1e6, buildings: ctx.buildings() }).then((r) => { m.set(key, r); return r; }, (e) => { m.delete(key); throw e; }));
    return m.get(key);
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

  async function renderBasis(eng) {
    const sel = $('brBond'), want = sel.value || ctx.sel();
    sel.innerHTML = eng.book.map((x) => `<option value="${x.bond.id}">${esc(x.bond.city)}</option>`).join('');
    sel.value = eng.book.some((x) => x.bond.id === want) ? want : eng.book[0].bond.id;
    const bond = eng.book.find((x) => x.bond.id === sel.value).bond, world = $('brWorld').value, keys = Object.keys(R.TRIGGERS);
    if (!ctx.buildings()) { $('brNote').textContent = 'Could not load the building curves (data/gem/buildings.json).'; return; }
    let s = basisFor(eng, bond, bond.pa, bond.pe, world);
    if (s.then) {
      $('brTitle').textContent = `${bond.city}: simulating ${(2 * YEARS).toLocaleString()} years of earthquakes…`; $('brTab').innerHTML = ''; $('brNote').textContent = ''; $('brSc').innerHTML = '';
      try { s = await s; } catch (e) { $('brTitle').textContent = 'The simulation failed'; $('brNote').textContent = String(e.message || e); return; }
      if (tab !== 'basis' || sel.value !== bond.id || $('brWorld').value !== world || ctx.eng() !== eng) return; // the user moved on
    }
    const best = keys.reduce((a, k) => (s.res[k].he > s.res[a].he ? k : a), keys[0]);
    $('brTitle').textContent = `${bond.city}: ${R.TRIGGERS[best].name} hedges ${pct(Math.max(0, s.res[best].he), 0)} of the layer`;
    const rows = [
      ['How it pays', (k) => esc(R.TRIGGERS[k].note)],
      ['Attaches at', (k) => fmtIdx(k, s.res[k].A) + (k === 'box' ? ` within ${s.res[k].radius} km` : '')], ['Exhausts at', (k) => fmtIdx(k, s.res[k].E)],
      ['P(attach) a year', (k) => pct(s.res[k].pfl, 2)], ['Expected payout a year', (k) => pct(s.res[k].el, 2)],
      ['Hedge effectiveness', (k) => pct(s.res[k].he, 0)], ['Correlation with loss', (k) => s.res[k].corr.toFixed(2)],
      ['Loss years with no payout', (k) => pct(s.res[k].missShare, 0)], ['Payout years with no loss', (k) => pct(s.res[k].falseShare, 0)],
    ];
    $('brTab').innerHTML = `<thead><tr><th></th>${keys.map((k) => `<th class="n${k === best ? ' best' : ''}">${esc(R.TRIGGERS[k].name)}</th>`).join('')}</tr></thead><tbody>${rows.map(([l, f], i) => `<tr${i ? '' : ' class="how"'}><td>${l}</td>${keys.map((k) => `<td class="n${k === best && l === 'Hedge effectiveness' ? ' best' : ''}">${f(k)}</td>`).join('')}</tr>`).join('')}</tbody>`;
    $('brNote').textContent = `Every trigger was designed on ${YEARS.toLocaleString()} simulated years to attach with a ${pct(bond.pa, 0)} chance a year, and scored on ${YEARS.toLocaleString()} other years with ${s.events.toLocaleString()} quakes of M≥5.5 within 300 km. Losses are those of 150 homes within 10 km, with GEM Foundation building classes and curves for India; the loss layer runs from ${pct(s.La, 2)} to ${pct(s.Le, 2)} of value. Hedge effectiveness is the share of the variance of that layer which the payouts remove; below zero, the bond adds risk. ${world === 'same' ? '' : `Here the triggers were designed with the ${H.GMPES[world].short}, while the ground shakes according to the ${H.GMPES[eng.opts.gmpe].short}.`} One random history: the paper averages five.${weakLayer(s)}`;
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

  let lastDesign = null, designId = 0;
  async function design() {
    const eng = ctx.eng(); if (!eng) return;
    const name = ($('dsName').value || 'New bond').trim().slice(0, 24), lat = +$('dsLat').value, lon = +$('dsLon').value;
    const notional = Math.max(1, +$('dsNot').value || 50), pa = Math.min(0.1, Math.max(0.002, +$('dsPa').value / 100)), pe = Math.min(pa * 0.9, Math.max(0.0005, +$('dsPe').value / 100));
    if (!(lat >= H.BBOX.lat0 && lat <= H.BBOX.lat1 && lon >= H.BBOX.lon0 && lon <= H.BBOX.lon1)) { $('dsOut').innerHTML = '<p class="down">The location must lie within 5–40°N and 60–100°E, the area the hazard model covers.</p>'; return; }
    if (!ctx.buildings()) { $('dsOut').innerHTML = '<p class="down">Could not load the building curves (data/gem/buildings.json).</p>'; return; }
    const job = (designId += 1); let s = basisFor(eng, { lat, lon }, pa, pe);
    if (s.then) { $('dsOut').innerHTML = `<p class="muted">Simulating ${(2 * YEARS).toLocaleString()} years of earthquakes around ${esc(name)}…</p>`; try { s = await s; } catch (e) { $('dsOut').innerHTML = `<p class="down">The simulation failed (${esc(e.message || e)}).</p>`; return; } if (job !== designId) return; }
    const set = ctx.settings(), keys = Object.keys(R.TRIGGERS);
    const price = (k) => { const v = s.res[k]; const sp = set.multiple * v.el; return { sp, coupon: set.rf + sp, prem: sp * notional }; };
    const best = keys.reduce((a, k) => (s.res[k].he > s.res[a].he ? k : a), keys[0]);
    const rows = [
      ['Attaches → exhausts', (k) => `${fmtIdx(k, s.res[k].A)} → ${fmtIdx(k, s.res[k].E)}${k === 'box' ? `, ${s.res[k].radius} km` : ''}`],
      ['P(attach) a year', (k) => pct(s.res[k].pfl, 2)], ['Expected loss a year', (k) => pct(s.res[k].el, 2)],
      ['Spread', (k) => bp(price(k).sp)], ['Coupon', (k) => pct(price(k).coupon, 2)], ['Sponsor premium a year', (k) => money(price(k).prem)],
      ['Hedge effectiveness', (k) => pct(s.res[k].he, 0)], ['Loss years with no payout', (k) => pct(s.res[k].missShare, 0)],
    ];
    const id = 'X' + (seedOf(name + lat + lon) % 900 + 100);
    lastDesign = { def: { id, city: name, lat, lon, zone: '–', notional, pa, pe, custom: true } };
    const thin = s.events < 200, weak = s.Le < 0.002;
    $('dsOut').innerHTML = `<p class="verdict">${esc(name)}: ${esc(R.TRIGGERS[best].name)} hedges ${pct(Math.max(0, s.res[best].he), 0)} of the layer for ${bp(price(best).sp)}.</p>
      ${thin ? '<p class="small down">Few quakes reach this site, so these estimates are noisy.</p>' : ''}${weak ? `<p class="small down">Losses here are tiny: even a 1-in-${Math.round(1 / pe)}-year loss is ${pct(s.Le, 2)} of building value, so a bond at these probabilities would insure next to nothing.</p>` : ''}
      <div class="scroll"><table><thead><tr><th></th>${keys.map((k) => `<th class="n${k === best ? ' best' : ''}">${esc(R.TRIGGERS[k].name)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([l, f]) => `<tr><td>${l}</td>${keys.map((k) => `<td class="n">${f(k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="small muted">${s.events.toLocaleString()} quakes of M≥5.5 within 300 km in ${YEARS.toLocaleString()} test years. Spread: ${set.multiple}× expected loss, collateral yield ${pct(set.rf, 2)}. Prices are per dollar of layer; the loss layer runs from ${pct(s.La, 2)} to ${pct(s.Le, 2)} of building value.${weakLayer(s)}</p>
      <div class="btnrow"><button type="button" class="pri" id="dsAdd">Add to the live book (modelled-PGA trigger)</button></div>
      <p class="small muted">The live book values modelled-PGA triggers only, with a floor of 0.05 g; the other designs are priced here.</p>
      ${customList()}`;
  }
  const customList = () => { const c = ctx.customs(); return c.length ? `<h3>Your bonds in the live book</h3><ul class="scnlist">${c.map((b) => `<li><span>${esc(b.city)} · ${money(b.notional)}</span><button type="button" data-rm="${b.id}">Remove</button></li>`).join('')}</ul>` : ''; };
  function renderCustoms() { if (!lastDesign) { const c = customList(); if (c) $('dsOut').innerHTML = '<p class="muted">Set a location and press “Price the six triggers”.</p>' + c; } else design(); }

  // Research findings: the figures and tables of the paper, drawn from the published result files, one card per finding.
  let research = null;
  const REPLAYS = [['tested-etas', 'Best-tested models, fitted aftershocks', 'var(--s1)', ''], ['tested-rj', 'Best-tested models, generic aftershocks', 'var(--s1)', '5 4'], ['india-etas', 'Published Indian models, fitted aftershocks', 'var(--s2)', ''], ['india-rj', 'Published Indian models, generic aftershocks', 'var(--s2)', '5 4']];
  async function renderResearch() {
    if (research) return; const out = $('rsOut'); let D; research = true;
    try { D = await load(['gt', 'gc', 'bs', 'lt', 'et', 'bt', 'rs', 'tc', 'cc', 'dm', 'fr']); } catch (e) { research = null; out.innerHTML = '<p class="muted">The research results could not be loaded. Reload the page to try again.</p>'; return; }
    const { gt, gc, bs, lt, et, tc, cc, dm, fr } = D, one = local(dm).map((q) => q.active.real), inside = local(dm).map((q) => q.near.real), m9 = frontCase(fr, 'm9'), near = gt.sets.range, X = (m) => Math.exp(near.models[m].mean), av = (m) => gc.rows.reduce((a, r) => a + r.recorded[m].pReal, 0) / gc.rows.length, he = (c, k) => pct(bs.cases[c].avg[k].he, 0), rec = (c) => { const v = ['station', 'ml', 'shakemap', 'gbm', 'rf', 'nn', 'best_all'].map((k) => bs.cases[c].avg[k].he); return `${pct(Math.min(...v), 0)} to ${pct(Math.max(...v), 0)}`; }, share = (k, n) => pct(lt[k].variance.find((v) => v.name === n).share, 0), p5 = tc.models.tested.pooled.find((q) => q.p === 0.05), big = cc.seen.find((q) => q.m === 7.5);
    const table = (n, opt, label = 'Show the numbers') => `<details><summary>${label}</summary>${tableHtml(TABLES[n](D, opt))}</details>`;
    const card = (h, p, body = '') => `<section class="card finding"><h3>${h}</h3><p>${p}</p>${body}</section>`, fig = (n) => `<figure data-fig="${n}"></figure>`;
    out.innerHTML = '<div class="findings">' + [
      card('A trigger is only as good as its ground-motion model', `Within 100 km of M5–7 quakes the recorded shaking was ${pct(X('india'), 0)} of what the Himalayan model of Sharma et al. (2009) predicts on average and ${pct(X('tested'), 0)} of what Abrahamson et al. (2014) predict. From M${num(gt.headline.bySize.large.from, 1)} up the shares are ${pct(Math.exp(gt.headline.bySize.large.india.mean), 0)} and ${pct(Math.exp(gt.headline.bySize.large.tested.mean), 0)}: the misfit is worst for small quakes. For the new set of Indian records the <a href="https://github.com/Kaustubh3124/quakebond-live/blob/main/docs/protocol-indian-records.md">rules of the test</a> were published before the comparison. The records show which model to avoid; which of the better ones is best is not settled.`, fig('second') + table('second') + table('crustal', undefined, 'Show the ranking of thirteen models') + table('family', undefined, 'Show thirteen equations made from Himalayan and north-eastern records') + table('central', undefined, 'Show the earthquakes behind the percentages')),
      card('A bond set for a 2% chance with the published Indian models attaches half to three quarters as often', `If the trigger uses recorded shaking, an error in the design model moves the real chance of a payout: ${pct(av('india'), 1)} a year on average instead of 2%, and ${pct(av('alt'), 1)} with the second set of models. The data behind the Himalayan model are adequate only up to about 100 km. If the best-tested model takes over beyond that, the chance is ${pct(av('careful'), 1)} (open circles). In the five cities where such a bond makes sense (Guwahati, Imphal, Gangtok, Dehradun and Srinagar) the two values are ${pct(gc.summary.india.pRealCore, 1)} and ${pct(gc.summary.careful.pRealCore, 1)}; in the other four, 2% a year means shaking of 1% of g or less. With any of the twelve shallow models other than that of Sharma et al. as the truth, the Indian design attaches in ${num(Math.min(...others(gc).map((q) => q.india)) * 100, 1)}–${pct(Math.max(...others(gc).map((q) => q.india)), 1)} of years, or in ${num(Math.min(...others(gc).map((q) => q.careful)) * 100, 1)}–${pct(Math.max(...others(gc).map((q) => q.careful)), 1)} if its model is kept within the range. The Indian models predict strong shaking from small quakes: M5.5–6 supply ${pct(gc.bands.india[0], 0)} of their chance of reaching the trigger, against ${pct(gc.bands.tested[0], 0)} with the best-tested set.`, fig('delivered') + table('delivered') + table('truths', undefined, 'Show the result if another model is right') + table('bands', undefined, 'Show which quakes reach the trigger')),
      card(`One untested formula can turn a promised 2% into anything from ${pct(Math.min(...one), 1)} to ${pct(Math.max(...one), 1)}`, `Each dot is a bond on recorded shaking, set for 2% a year with a different model for shallow quakes. Used only up to 100 km, one local formula gives ${pct(Math.min(...inside), 1)} to ${pct(Math.max(...inside), 1)} (black ticks). The logic tree of the national hazard map, which averages four or five models for each kind of quake, comes to ${pct(designed(dm, 'national').active.real, 1)}. Test the formula, or use several.`, fig('designs') + table('designs')),
      card('A map of past quakes misses most of the strain under the Himalaya', `GPS shows how much strain the locked fault under the mountains collects. The quakes that our map puts there release about ${pct(fr.budget.map / fr.budget.gps, 0)} of it, and the map expects one of M ≥ 7.5 in ${fr.budget.mapEvery} years where ${fr.history.seen.length} came since 1900. If the front is a fault that releases two thirds of the strain, a bond set without it for 2% a year attaches in ${pct(m9.chance.tested.any, 1)} near the front. The live prices do not contain this fault.`, fig('front') + table('front') + table('frontCity', undefined, 'Show the cities')),
      card(`City stations remove ${rec('base')} of the loss variance; without recordings no design gets past about ${he('base', 'best_src')}`, `Triggers were designed on 20,000 simulated years and scored on 20,000 others. The numbers are averages of Guwahati, Imphal, Gangtok, Dehradun and Srinagar; in the other four cities the insured losses lie below the range of the damage curves. With the published Indian models in the design, the usual triggers without recordings add risk instead of removing it; those that use recordings still remove ${rec('wrong')}. If the Himalayan model is kept within its range, a computed loss index is about as good as no bond in the median city (${pct(median(cityHe(bs, 'careful', 'model')), 0)}), and recordings remove ${rec('careful')}. Tree models trained on simulations gain nothing over a map that blends the records with a ground-motion model (${he('base', 'rf')} against ${he('base', 'shakemap')}), in any city.`, fig('hedge') + table('triggers')),
      card('Aftershock rates fitted to the region forecast better than generic ones', `Fitted on 1975–2015 and tested on the ${et.test.etas.observed} quakes that followed. The gain over the generic rule is small but clear; most of the skill comes from modelling aftershocks at all.`, table('etasTest')),
      card('Focal depth drives the price of a modelled index; the ground-motion model drives a recorded one', `Over 2,187 combinations of assumptions, depth explains ${share('modelled', 'Depth of shallow earthquakes')} of the variance of the spread when the index is computed, because the same formula sets and settles the trigger and its errors cancel. For a recorded index the ground-motion model explains ${share('recorded', 'Ground-motion model')} of the variance of the real attachment probability.`, fig('tree') + table('drivers')),
      `<section class="card finding"><h3>Three past earthquakes would have triggered a payout</h3><p>Each replay issues the nearest city’s bond before the quake and revalues it daily with what was known at the time.</p><div class="ctl"><label for="rsReplay">Sequence</label><select id="rsReplay">${D.bt.replays.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}</select><span class="muted" id="rsFocus"></span></div><div class="fig short" id="rsChart"></div>${legendHtml(REPLAYS.map(([, name, color, dash]) => ({ name, color, dash })))}${table('backtest')}
        <p class="small muted" style="margin-top:10px">Prices for individual cat bonds are not public here, so the comparison with real markets is qualitative. After the 2011 Tōhoku earthquake, Moody’s cut the notes of Muteki Ltd to its lowest rating within weeks and the total loss was <a href="https://www.artemis.bm/blog/2011/05/07/muteki-ltd-catastrophe-bond-triggered-by-japan-earthquake-confirmed-as-total-loss/">confirmed in May</a>. After the 2017 Chiapas earthquake, Mexico’s bond was <a href="https://www.artemis.bm/blog/2017/09/12/private-ils-maybe-exposed-to-mexico-quake-fonden-cat-bond-loss-expected/">quoted near 5 cents within days</a>, and the full payout was <a href="https://www.artemis.bm/news/mexico-confirms-150m-cat-bond-payout-for-quake/">confirmed weeks later</a>. The model writes a bond down on the day; real prices moved over days as the index was confirmed.</p></section>`,
      card('Strengthening concrete frames rarely pays for itself', 'The dots show the highest retrofit cost that future losses avoided over 50 years would repay, lives included. The grey band is the range of costs reported for older concrete frames in California (Liel and Deierlein 2013).', fig('retro') + table('retro')),
      card('Where the model fails', `For triggers set at 5% a year, ${p5.observed} attachments were seen since 1990 in 72 cities where the model expected ${Math.round(p5.simMean)} (chance allows ${p5.lo} to ${p5.hi}), so it over-predicts how often weak shaking reaches cities. The 2% and 1% levels pass. Earthquakes of M ≥ 7.5 have been more frequent than the model says: ${num(big.observed)} a year against ${num(big.model)}.`, fig('attach') + table('attach')),
    ].join('') + '</div><p class="muted">Methods, limits and every result: <a href="paper.html">paper</a> and <a href="supplement.html">supplement</a>.</p>';
    const sel = $('rsReplay'), show = () => { const r = D.bt.replays.find((q) => q.id === sel.value), days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5; $('rsFocus').textContent = `Clean price per 100 of the ${D.gc.rows.find((q) => q.id === r.focus)?.city ?? r.focus} bond`; multiChart($('rsChart'), REPLAYS.map(([k, name, color, dash]) => ({ name, color, dash, pts: r.results[k].find((b) => b.id === r.focus).path })), { mark: r.mainshock ? days(r.start, r.mainshock.t) : null }); };
    sel.value = 'sikkim'; if (sel.selectedIndex < 0) sel.selectedIndex = 0; sel.onchange = show; show(); new ResizeObserver(show).observe($('rsChart'));
    drawFigures(out);
  }
  return { render, invalidate: () => { lastKey = ''; } };
}
