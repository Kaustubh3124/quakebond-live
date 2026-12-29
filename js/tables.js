// Every results table of the project, defined once. The app, the supplement, the web paper and the LaTeX manuscript all
// call these functions on the same data files, so their numbers cannot drift apart.
// A table is { title, head, align, rows, note }. A row is an array of cells, or { group: 'text' } for a sub-heading.
// Cells are plain text; **double stars** mark bold.
export const FILES = { gt: 'gmpe_test', gm: 'gmpe_models', gc: 'gmpe_compare', cc: 'catalogue_checks', tc: 'trigger_calibration', hb: 'hazard_benchmark', se: 'sensitivity', lt: 'logic_tree', bs: 'basis_study', rs: 'retrofit_study', et: 'etas_fit', er: 'etas_recovery', bt: 'backtest', mw: 'magnitudes', gem: 'gem/buildings', ex: 'worked_example', dm: 'design_models', sp: 'spectral_test', oq: 'openquake_check', fr: 'front_test', st: 'stress_test', sn: 'stations' };

// ---------- number formats ----------
const M = '−';
export const num = (v, d = 2) => (v == null ? '–' : (v < 0 && +v.toFixed(d) !== 0 ? M : '') + Math.abs(v).toFixed(d));
export const sgn = (v, d = 2) => (v == null ? '–' : (+v.toFixed(d) > 0 ? '+' : '') + num(v, d));
export const pct = (v, d = 0) => (v == null ? '–' : num(v * 100, d) + '%');
export const bp = (v) => String(Math.round(+(v * 1e4).toFixed(6))); // share to basis points; 0.00145 is 15, not 14.4999…
export const range = (o, d = 2) => `[${num(o.lo, d)}, ${num(o.hi, d)}]`;
export const ci = (o, d = 2) => (o ? `${num(o.mean, d)} ${range(o, d)}` : '–');
export const sci = (o, d = 2) => (o ? `${sgn(o.mean, d)} ${range(o, d)}` : '–');
export const big = (v) => Math.round(v).toLocaleString('en-US');
export const share = (o) => `${pct(Math.exp(o.mean))} [${num(Math.exp(o.lo) * 100, 0)}, ${num(Math.exp(o.hi) * 100, 0)}]`; // mean residual as recorded / predicted
export const tensorRun = (gt) => gt.second.sensitivity.find((q) => q.key === 'tensor'); // only earthquakes with a moment magnitude from the USGS
export const soilRuns = (gt) => ['noSite', 'rock'].map((k) => gt.second.sensitivity.find((q) => q.key === k)); // no soil correction; stations on rock
export const others = (gc) => gc.truths.filter((q) => !/^Sharma/.test(q.name)); // the possible truths other than the model under test
export const words = (n) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen'][n] ?? String(n);
export const design = (dm, k) => dm.designs.find((q) => q.key === k); // a bond designed with one model or set (scripts/design_models.mjs)
export const local = (dm) => dm.designs.slice(4).filter((q) => q.key !== 'gupta10'); // those with a single Himalayan or north-eastern equation
export const frontCase = (fr, k) => fr.cases.find((q) => q.key === k);
export const period = (sp, t) => sp.periods.find((q) => q.period === t);
export const factor = (ln, d = 1) => Math.exp(Math.abs(ln)).toFixed(d); // residual to a factor
const clean = (n) => n.replace('Gulerce', 'Gülerce').replace('Parker et al. 2020', 'Parker et al. 2022');
const CITY = (n) => n.replace(' NCR', '');
const BOND_CITY = { DEL: 'Delhi', GAU: 'Guwahati', IMF: 'Imphal', GTK: 'Gangtok', DDN: 'Dehradun', SXR: 'Srinagar', PAT: 'Patna', AMD: 'Ahmedabad', BOM: 'Mumbai' };
const SETS = { india: 'Published Indian', alt: 'Second set', tested: 'Best-tested set' };
export const TRIG = { box: 'Magnitude in a circle', point: 'Modelled PGA', model: 'Modelled loss', station: 'Station average', ml: 'Regression index', gbm: 'Boosted trees', rf: 'Random forest', nn: 'Neural network', shakemap: 'Station + model map', best_src: 'Learned payout, no recordings', best_all: 'Learned payout, all information' };
const MAIN = ['box', 'point', 'model', 'station', 'ml', 'shakemap'];
const best = (cells, vals, hi = true) => { const b = hi ? Math.max(...vals) : Math.min(...vals); return cells.map((c, i) => (vals[i] === b ? `**${c}**` : c)); };

// Trigger results by city: all values of `he` for one case and trigger, their median, and the average hedge effectiveness
// with the hedge ratio that turns out best in hindsight (the squared correlation).
export const cityHe = (bs, c, k) => Object.values(bs.cases[c].cities).map((q) => q.t[k].he).sort((a, b) => a - b);
export const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
export const hindsight = (bs, c, k) => { const v = Object.values(bs.cases[c].cities).map((q) => q.t[k].corr ** 2); return v.reduce((a, b) => a + b, 0) / v.length; };

export const TABLES = {
  // ---------- ground motion ----------
  crustal: ({ gt }) => { const c = gt.candidates.crustal; return {
    title: `Published models against shallow earthquakes`, align: 'lrrrrr',
    head: ['Model', 'Held-out score', 'Minus Abrahamson 2014', 'Bias, M5–7 ≤ 100 km', 'Felt reports: score', 'Felt reports: bias'],
    rows: c.list.filter((q) => !/2014, China$/.test(q.name)).map((q) => [clean(q.name), num(q.loeo), q.minusTested ? sci(q.minusTested) : 'reference', sci(q.near), num(q.felt.score), sci(q.felt.bias)]),
    note: `Scores are the average surprise per observation in bits, lower is better; each earthquake is predicted with a spread learned on the others. Instruments: ${c.n} records of ${c.events} earthquakes of M ≥ 5 within 300 km; bias: ${c.nRange} records of ${c.eventsRange} earthquakes, in natural-log units, negative when the model predicts too much shaking. Every model is given the style of faulting of the earthquake, and reverse faulting where it is not known. For Sharma et al. (2009) the bias is then ${num(c.list.find((q) => /^Sharma/.test(q.name)).near.mean)}. With reverse faulting throughout, as in the paper, it is ${num(gt.second.groups.both.models.india.mean)}, and with half of its faulting term where the style is not known ${num(gt.second.groups.both.models.indiaMech.mean)}. The version of Abrahamson et al. (2014) for China gives the same PGA as the global one and is not listed twice. Felt reports: ${c.nFelt} places, ${c.eventsFelt} earthquakes; bias in intensity units. Brackets are 95% ranges from resampling whole earthquakes.` }; },
  central: ({ gt }) => { const w = gt.headline.wellRecorded, R = gt.sets.range; return {
    title: `The ${R.events} earthquakes behind the central comparison`, align: 'llrrrrrr',
    head: ['Date', 'Epicentre', 'M', 'Records', 'Distance (km)', 'Published Indian', 'Second set', 'Best-tested set'],
    rows: [...gt.centralEvents.map((e) => [e.date + (e.set === 'new' ? ' *' : ''), e.place, num(e.mag, 1), e.n, e.n > 1 ? `${num(e.from, 0)}–${num(e.to, 0)}` : num(e.from, 0), sgn(e.india), sgn(e.alt), sgn(e.tested)]), ['', '**All records**', '', `**${R.n}**`, '', ...['india', 'alt', 'tested'].map((k) => `**${sgn(R.models[k].mean)}**`)], ['', '**Quakes with at least 4 records**', '', `**${w.n}**`, '', ...['india', 'alt', 'tested'].map((k) => `**${sgn(w[k].mean)}**`)]],
    note: `Average of ln(recorded) − ln(predicted) for each earthquake, negative when the model predicts too much shaking. The star marks the new set. The last two rows are averages over records. Their 95% ranges are ${range(R.models.india)}, ${range(R.models.alt)} and ${range(R.models.tested)} for all records, and ${range(w.india)}, ${range(w.alt)} and ${range(w.tested)} for the ${w.events} earthquakes with at least four. The records themselves, with their predictions, are in data/central_records.csv.` }; },
  candidates: ({ gm }) => ({
    title: 'The models tested and their names in OpenQuake', align: 'll', head: ['Model', 'OpenQuake class'],
    rows: [['crustal', 'Shallow active crust'], ['slab', 'Deeper than 50 km'], ['stable', 'Peninsula']].flatMap(([k, lab]) => [{ group: lab }, ...Object.entries(gm[k]).map(([cls, n]) => [clean(n), cls])]).concat([['Raghukanth & Iyengar 2007 (peninsular India)', 'RaghukanthIyengar2007…, one class for each of three regions'], ['Abrahamson et al. 2014 (active crust)', 'AbrahamsonEtAl2014']]),
    note: `${gm.engine}. The last two models were evaluated with our own code, which agrees with these classes. The model of Nath et al. (2012) is kept in the engine as two classes, for earthquakes above and below 25 km. The engine marks its class for Atkinson and Adams (2013) as not independently verified.` }),
  ranks: ({ gt }) => { const row = (q) => [clean(q.name), num(q.loeo), num(q.published), num(q.perEvent), num(q.range), num(q.ownSoil), num(q.felt.perEvent)], low = (L) => { const R = L.map(row); for (let j = 1; j < 7; j++) { const m = Math.min(...R.map((r) => +r[j])); for (const r of R) if (+r[j] === m) r[j] = `**${r[j]}**`; } return R; }; return {
    title: 'Does the ranking depend on how the score is made?', align: 'lrrrrrr',
    head: ['Model', 'Main score', 'Published spread', 'Each quake once', 'Near records only', 'Own soil term', 'Felt, each quake once'],
    rows: [{ group: 'Shallow active crust' }, ...low(gt.candidates.crustal.list.filter((q) => !/2014, China$/.test(q.name))), { group: 'Deeper than 50 km' }, ...low(gt.candidates.slab.list)],
    note: 'Bits, lower is better; the best model of each column is bold. Published spread: the model’s own σ in place of one learned on the other earthquakes. Each quake once: average over earthquakes, not records. Near records: M5–7 within 100 km for shallow earthquakes, within 200 km for deep ones. Own soil term: records left on their soil and compared with the model’s own prediction for that soil.' }; },
  slab: ({ gt }) => { const c = gt.candidates.slab; return {
    title: 'Published models against earthquakes deeper than 50 km', align: 'lrrrrr',
    head: ['Model', 'Held-out score', 'Minus Parker 2022', 'Bias, all records', 'Felt reports: score', 'Felt reports: bias'],
    rows: c.list.map((q) => [clean(q.name), num(q.loeo), q.minusTested ? sci(q.minusTested) : 'reference', sci(q.all), num(q.felt.score), sci(q.felt.bias)]),
    note: `Instruments: ${c.n} records of ${c.events} earthquakes of M ≥ 5 within 300 km. Felt reports: ${c.nFelt} places, ${c.eventsFelt} earthquakes. Units as in the table for shallow earthquakes. The two kinds of evidence disagree: instruments favour Parker et al. (2022), felt reports favour models that predict more shaking.` }; },
  stable: ({ gt }) => { const c = gt.candidates.stable; return {
    title: 'Published models against earthquakes of the peninsula', align: 'lrrrrr',
    head: ['Model', 'Bhuj 2001: bias', 'Felt ≤ 100 km: score', 'Minus Raghukanth & Iyengar', 'Felt ≤ 100 km: bias', 'Felt > 100 km: bias'],
    rows: c.list.map((q) => [clean(q.name), sgn(q.bhuj), num(q.felt.score), q.felt.minusRI ? sci(q.felt.minusRI) : 'reference', sci(q.felt.bias), sci(q.felt.far)]),
    note: `Bhuj 2001 is the only peninsular earthquake with instrumental records here (${c.n} records), so the models are ranked on felt reports within 100 km (${c.nFelt} places, ${c.eventsFelt} earthquakes) and the Bhuj residual (natural-log units) serves as a check. Beyond 100 km, ${c.nFar} places.` }; },
  sets: () => ({
    title: 'The three sets of ground-motion models', align: 'llll', head: ['Setting', 'Best-tested set', 'Second set', 'Published Indian set'],
    rows: [['Shallow active crust', 'Abrahamson et al. (2014)', 'Boore et al. (2014), China and Turkey version', 'Sharma et al. (2009)'],
      ['Deeper than 50 km', 'Parker et al. (2022), in-slab', 'Abrahamson et al. (2016), BC Hydro in-slab', 'Gupta (2010), Indo-Burma'],
      ['Peninsula', 'Atkinson and Adams (2013), eastern Canada', 'Somerville et al. (2009), non-cratonic Australia', 'Raghukanth and Iyengar (2007)']],
    note: 'Models without spectral accelerations borrow the spectral shape of the best-tested set.' }),
  settings: ({ gt }) => ({
    title: 'Average residual of the three model sets', align: 'lrrrr', // instruments: first and new set together
    head: ['Where', 'Number (quakes)', 'Published Indian', 'Second set', 'Best-tested set'],
    rows: [{ group: 'Instruments: ln(recorded) − ln(predicted)' }, ...Object.entries(gt.sets).map(([k, s]) => [{ range: 'Shallow, M5–7, ≤ 100 km', near: 'Shallow, all sizes, ≤ 100 km', far: 'Shallow, 100–400 km', slab: 'Deeper than 50 km', stable: 'Peninsula (Bhuj 2001)' }[k], `${s.n} (${s.events})`, ...['india', 'alt', 'tested'].map((m) => (s.events > 1 ? sci(s.models[m]) : sgn(s.models[m].mean)))]),
      { group: 'Felt reports: observed − predicted intensity' }, ...['range', 'assigned', 'online', 'smallI', 'midI', 'large', 'slabI', 'stableI'].map((k) => { const s = gt.intensity[k]; return [{ range: 'Shallow, M5–7, ≤ 100 km', assigned: '   assigned by experts', online: '   reported online', smallI: '   M5–5.7', midI: '   M5.8–7', large: 'Shallow, M > 7, ≤ 100 km', slabI: 'Deeper than 50 km', stableI: 'Peninsula, ≤ 100 km' }[k], `${s.n} (${s.events})`, ...['india', 'alt', 'tested'].map((m) => sci(s.models[m]))]; })],
    note: 'Negative means the models predict more shaking than was recorded or felt. Brackets are 95% ranges from resampling whole earthquakes. The second column gives the number of records or places and, in brackets, of earthquakes. For felt reports every earthquake counts equally.' }),
  second: ({ gt }) => { const S = gt.second, row = (label, g) => [label, `${g.n} (${g.events})`, ...['india', 'indiaMech', 'alt', 'tested'].map((m) => share(g.models[m]))], t = S.sensitivity.find((q) => q.key === 'tensor').both; return {
    title: 'Recorded shaking as a share of predicted shaking, shallow earthquakes of M5–7 within 100 km', align: 'lrrrrr',
    head: ['Records', 'Number (quakes)', 'Published Indian', 'the same, with faulting term', 'Second set', 'Best-tested set'],
    rows: [row('First set (USGS)', S.groups.first), row('New set (Indian networks)', S.groups.fresh), row('**Both sets**', S.groups.both).map((c, i) => (i ? `**${c}**` : c)),
      { group: 'Both sets, by size of the earthquake' }, row(`M${num(S.bySize.small.both.mag[0], 1)}–${num(S.bySize.small.both.mag[1], 1)}`, S.bySize.small.both), row(`M${num(S.bySize.large.both.mag[0], 1)}–${num(S.bySize.large.both.mag[1], 1)}`, S.bySize.large.both),
      { group: 'Kept apart' }, row('Kathmandu valley', S.groups.kathmandu)],
    note: `Geometric means; 100% means no bias. Brackets are 95% ranges from resampling whole earthquakes. The rules for the new set were fixed before any comparison. With only the ${t.events} earthquakes that have a moment magnitude in the USGS catalogue (${t.n} records), the first model stands at ${share(t.india)} and the last at ${share(t.tested)}.` }; },
  newRecords: ({ gt }) => { const S = gt.second, d = S.dropped, D = gt.data; return {
    title: 'From the published flat-file to the new set of records', align: 'lr', head: ['Step', 'Records'],
    rows: [['Listed in the flat-file', S.listed], ['Older records from COSMOS, 1986–1999 (already in the first set; apparent errors in peaks and coordinates)', `${M}${S.cosmos.records}`], ['Station code listed at two places 2–50 km apart: the less common place', `${M}${d['station listed at two places, less common place']}`], ['Two stations of one earthquake at the same place', `${M}${d['two stations at one place']}`], ['The same record listed twice', `${M}${d['listed twice']}`], ['The same peak at two places or in two earthquakes', `${M}${d['same peak at two places or in two earthquakes']}`],
      ['Earthquake not in the USGS catalogue', `${M}${d['earthquake not in the USGS catalogue']}`], ['Smaller than M4.5 in the USGS catalogue', `${M}${d['smaller than M4.5 in the USGS catalogue']}`], ['Farther than 400 km', `${M}${d['beyond 400 km']}`], ['Already in the first set', `${M}${d['already in the first set']}`], ['Merged with an instrument within 1 km', `${M}${d['merged with an instrument within 1 km']}`],
      ['Reported and computed peak differ by more than a factor of two', `${M}${D.doubtful}`], ['Kathmandu valley, kept apart', `${M}${D.kathmandu.records}`], ['**New set**', `**${D.fresh.records}**`]],
    note: `The new set holds ${D.fresh.records} records of ${D.fresh.events} earthquakes from PESMOS and the network of the National Centre for Seismology. After the screen for weak shaking ${D.fresh.used} records of ${D.fresh.usedEvents} earthquakes remain.` }; },
  sensitivity2: ({ gt }) => { const S = gt.second.sensitivity, row = (q) => [q.label, `${q.fresh.n} (${q.fresh.events})`, share(q.fresh.india), share(q.fresh.tested), `${q.both.n} (${q.both.events})`, share(q.both.india), share(q.both.tested), sci(q.sharmaMinusAsk)]; return {
    title: 'The second test under other choices', align: 'lrrrrrrr',
    head: ['Choice', 'New set: number (quakes)', 'Sharma 2009', 'Abrahamson 2014', 'Both sets: number (quakes)', 'Sharma 2009', 'Abrahamson 2014', 'Score on the new set: Sharma minus Abrahamson'],
    rows: [...S.filter((q) => !q.post).map(row), { group: 'Added after the comparison' }, ...S.filter((q) => q.post).map(row)],
    note: 'Recorded shaking as a share of predicted shaking, shallow earthquakes of M5–7 within 100 km. The last column is in bits per record, for shallow earthquakes of M ≥ 5 within 300 km, with the spread of each model learned on the first set; a positive value means that Abrahamson et al. (2014) predicts the new records better. Brackets are 95% ranges from resampling whole earthquakes. The first eight rows were listed in the protocol before the comparison.' }; },
  averages: ({ gt }) => { const S = gt.second, G = { first: ['First set', S.groups.first], fresh: ['New set', S.groups.fresh], both: ['Both sets', S.groups.both], small: ['Both, M5.0–5.7', S.bySize.small.both], large: ['Both, M5.8–6.9', S.bySize.large.both] }; return {
    title: 'The central comparison averaged in three ways', align: 'lrrrr',
    head: ['Records', 'Number (quakes)', 'Mean of the records', 'Mixed-effects mean', 'Mean of the earthquakes'],
    rows: [['india', 'Published Indian set: Sharma et al. (2009)'], ['alt', 'Second set: Boore et al. (2014), China/Turkey'], ['tested', 'Best-tested set: Abrahamson et al. (2014)']].flatMap(([m, t]) => [{ group: t }, ...Object.entries(G).map(([k, [lab, g]]) => [lab, `${g.n} (${g.events})`, share(g.models[m]), share(S.averages[k][m].mixed), share(S.averages[k][m].byEvent)])]),
    note: 'Recorded shaking as a share of predicted shaking, M5–7 within 100 km. First average, used in the paper: 95% range from resampling whole earthquakes. The other two give earthquakes with few records more weight and use Student intervals, with one degree of freedom fewer than earthquakes. This table was made after the comparison.' }; },
  ranking2: ({ gt }) => { const S = gt.second.scores, L = S.ranking.slice().sort((a, b) => a.first.rank - b.first.rank); return {
    title: 'The ranking of the shallow models does not repeat', align: 'lrrrrr',
    head: ['Model', 'First set: score', 'rank', 'New set: score', 'rank', 'New set: minus Abrahamson 2014'],
    rows: L.map((q) => [clean(q.name), num(q.first.score), q.first.rank, num(q.fresh.score), q.fresh.rank, /^Abrahamson/.test(q.name) ? 'reference' : sci(q.fresh.minusRef)]),
    note: `Bits per record, lower is better. First set: ${S.nFirst} records of ${S.eventsFirst} earthquakes, each predicted from the others. New set: ${S.n} records of ${S.events} earthquakes, predicted with the spread learned on the first set. Rank correlation ${num(S.spearman)}. The last two places repeat, the order above them does not.` }; },
  truths: ({ gc }) => { const f = (v) => pct(v, 2), c = gc.corrected, r = (o) => `${pct(o.pReal, 2)} [${num(o.lo * 100)}, ${num(o.hi * 100)}]`; return {
    title: 'Real chance of a payout when the ground follows another model', align: 'lrrrrr',
    head: ['Shallow earthquakes follow', '2% level ÷ that of the best-tested set', 'Bond set with: best-tested', 'second set', 'published Indian', 'published Indian, mixed faulting'],
    rows: [...gc.truths.map((q) => [clean(q.name), num(q.ratio), f(q.tested), f(q.alt), f(q.india), f(q.mixed)]), { group: 'The model we use, corrected for its own error' }, ['Abrahamson et al. 2014, corrected', '–', r(c.tested), r(c.alt), r(c.india), r(c.mixed)]],
    note: 'Chance a year that a bond on recorded shaking attaches, average of nine cities. Every bond was set for 2% with the models named in the head of its column. Deep and peninsular earthquakes follow the best-tested set in every row. This table was made after the second test. The correction in the last row is a line in magnitude fitted to the residuals of shallow earthquakes of M5–7 within 100 km; its brackets are 95% ranges from resampling whole earthquakes.' }; },
  family: ({ gt, dm }) => { const F = gt.family, c = (o) => num(Math.exp(o.mean) * 100, 0); return {
    title: 'Thirteen equations fitted to Himalayan and north-eastern records', align: 'llrrrrrrr',
    head: ['Equation', 'Region of the data', 'Records (quakes)', 'Score minus Abrahamson 2014', 'Recorded / predicted (%): rock', 'as recorded', 'M5.0–5.7, rock', 'M5.8–6.9, rock', 'Bond set with it: real chance a year'],
    rows: F.list.map((q) => [q.name + (q.reading ? ' *' : ''), q.region, `${q.records}${q.quakes ? ` (${q.quakes})` : ''}`, sci(q.minusTested[q.best]), c(q.central.rock), c(q.central.site), c(q.small.rock), c(q.large.rock), pct(design(dm, q.key).active.real, 1)]),
    note: `Test on ${F.n} records of ${F.events} shallow earthquakes of M ≥ 5 within 300 km. Score in bits per record; a positive value means that Abrahamson et al. (2014) predicts better. The next four columns are for M5–7 within 100 km (${F.nCentral} records, ${F.eventsCentral} earthquakes). Most equations do not say for which ground they hold. They are therefore compared with the records corrected to rock and with the records as they are, and the score is the better of the two. Last column: average of the six cities of the active belt. Twelve equations are taken from the compendium of Douglas (2024), not from the original papers; the star marks one that is misprinted there and used in our own reading. Several were fitted to some of the same records, which favours them.` }; },
  designs: ({ dm }) => { const r = (q, k) => [num(q[k].ratio, 1), num(q[k].real * 100), `${num(q[k].pairs[0] * 100)}–${num(q[k].pairs[1] * 100)}`], g = (keys) => dm.designs.filter((q) => keys(q)).map((q) => [q.name, ...r(q, 'active'), ...r(q, 'all')]), sets = ['tested', 'alt', 'national', 'india']; return {
    title: 'Real chance of a payout, promised at 2% a year, by the model used in the design', align: 'lrrrrrr',
    head: ['Bond set with', 'Six cities of the belt: level ratio', 'real chance (%)', 'range (%)', 'All nine cities: level ratio', 'real chance (%)', 'range (%)'],
    rows: [{ group: 'Sets of models' }, ...sets.flatMap((k) => g((q) => q.key === k)), { group: 'Best-tested set with one model replaced' }, ...g((q) => !sets.includes(q.key))],
    note: `Level ratio: 2% level divided by that of the best-tested set, geometric mean of the cities. Real chance: if the best-tested set is right. Range: over ${dm.nShallow * dm.nDeep} other pairs of models in the role of the truth, ${dm.nShallow} for shallow and ${dm.nDeep} for deep earthquakes. The logic tree of the national map gives equal weights to four or five models in each setting (Nath and Thingbaijam 2012); models for hard rock were moved to rock of 760 m/s. In the lower part one equation replaces the model for shallow earthquakes, and Gupta (2010) that for deep ones.` }; },
  spectral: ({ sp }) => ({
    title: 'The central comparison on spectral accelerations', align: 'lrrrrr',
    head: ['Period (s)', 'New set: records (quakes)', 'Sharma 2009', 'Abrahamson 2014', 'First set: Sharma 2009', 'Abrahamson 2014'],
    rows: sp.periods.map((q) => [String(q.period), `${q.fresh.sharma.n} (${q.fresh.sharma.events})`, share(q.fresh.sharma), share(q.fresh.ask), ...(q.first ? [share(q.first.sharma), share(q.first.ask)] : ['–', '–'])]),
    note: `Recorded shaking as a share of predicted shaking, 5% damping, shallow earthquakes of M5–7 within 100 km. The model of Sharma et al. (2009) was published for these periods and not for PGA. Spectra of the new set were computed by the authors of the flat-file. Their shape is unusual, low between 0.2 and 0.5 s and high at long periods, where noise may dominate, so only the shortest periods are a fair test. The first set has spectra at 0.3 and 1.0 s for ${sp.periods.find((q) => q.first).first.sharma.n} records.` }),
  refits: ({ gt }) => ({
    title: 'Does fitting a model to the regional records help?', align: 'lrrr',
    head: ['Model', 'Held-out score', 'Minus the unchanged model', 'Root mean square error'],
    rows: ['crustal', 'slab'].flatMap((g) => { const L = gt.llh[g], ref = g === 'crustal' ? 'Abrahamson et al. 2014' : 'Parker et al. 2022'; return [{ group: `${g === 'crustal' ? 'Shallow' : 'Deeper than 50 km'} (${L.n} records, ${L.events} earthquakes)` }, ...Object.entries(L.scores).sort((a, b) => a[1].loeo - b[1].loeo).map(([n, s]) => [n, num(s.loeo), n === ref ? 'reference' : sci(L.minusTested[n]), num(s.rms)])]; }),
    note: 'Offsets, magnitude and distance terms were fitted by mixed-effects regression on all earthquakes except the one being predicted.' }),
  mixed: ({ gt }) => ({
    title: 'Mixed-effects bias and scatter', align: 'lrrrr', head: ['Model', 'Bias ± standard error', 'Between-event τ', 'Within-event φ', 'Total σ'],
    rows: Object.entries({ near: 'Shallow, within 100 km', crustal: 'Shallow, all', slab: 'Deeper than 50 km' }).flatMap(([k, lab]) => [{ group: `${lab} (${gt.mixed[k].tested.n} records, ${gt.mixed[k].tested.events} earthquakes)` }, ...['india', 'indiaMech', 'alt', 'tested'].map((m) => { const q = gt.mixed[k][m]; return [m === 'indiaMech' ? 'Published Indian, faulting term' : SETS[m], `${sgn(q.bias)} ± ${num(q.se)}`, num(q.tau), num(q.phi), num(q.sigma)]; })]),
    note: 'Natural-log units. Maximum-likelihood fit of a constant, a term for each earthquake and a term for each record.' }),
  bins: ({ gt }) => ({
    title: 'Average residual by distance, magnitude and depth, shallow earthquakes', align: 'lrrrrr', head: ['Bin', 'Records', 'Quakes', 'Published Indian', 'Second set', 'Best-tested set'],
    rows: Object.entries({ rjb: ['Distance (km)', 0], mag: ['Magnitude', 1], depth: ['Focal depth (km)', 0] }).flatMap(([k, [lab, d]]) => [{ group: lab }, ...gt.bins[k].filter((b) => b.models).map((b) => [`${b.from.toFixed(b.from % 1 ? 1 : d)}–${(k === 'mag' ? ({ 5: 5.5, 6: 6.5, 7: 7.5, 8: 8.5 }[b.to] ?? b.to) : b.to).toFixed(d)}`, b.n, b.events, ...['india', 'alt', 'tested'].map((m) => (b.events < 5 ? sgn(b.models[m].mean) : sci(b.models[m])))])]),
    note: 'Natural-log units; negative means too much predicted shaking. Brackets are 95% ranges from resampling whole earthquakes, given for groups of five or more.' }),
  // ---------- hazard ----------
  recurrence: ({ cc }) => ({
    title: 'Earthquakes counted and modelled', align: 'lrrrr', head: ['Moment magnitude', 'Counted since', 'Mainshocks', 'Observed per year', 'Modelled per year'],
    rows: cc.seen.map((s) => [`≥ ${s.m.toFixed(1)}`, s.since, s.n, num(s.observed, s.observed < 1 ? 3 : 2), `${num(s.model, s.model < 1 ? 3 : 2)}${Math.abs(s.z) > 1.96 ? ' *' : ''}`]),
    note: `One line is fitted to all sizes: b = ${num(cc.fit.b)} ± ${num(cc.fit.se)} (${cc.fit.n} mainshocks). The star marks a difference that chance would produce less than one time in twenty: quakes of M ≥ 7.5 have been more frequent than the line says.` }),
  bcut: ({ cc }) => ({
    title: 'The b-value depends on where the fit starts', align: 'lrrr', head: ['Smallest magnitude', 'Mainshocks', 'b-value', 'M ≥ 7 per year implied'],
    rows: cc.scan.map((s) => [s.mc.toFixed(1) + (s.mc === 5.5 ? ' (used)' : ''), big(s.n), `${num(s.b)} ± ${num(s.se)}`, num(s.rateM7, 3)]),
    note: `Observed: ${num(cc.seen.find((s) => s.m === 7).observed, 3)} mainshocks of M ≥ 7 per year since 1900. Fits that start at M5.0 or M5.2 miss a large part of them.` }),
  local: ({ cc }) => ({
    title: 'Sources around the nine cities', align: 'lrrrr', head: ['City', 'Typical depth of shallow quakes (km)', 'Share of quakes deeper than 50 km', 'M ≥ 7 since 1900: expected', 'seen'],
    rows: cc.local.map((l) => [CITY(l.city), num(l.depth, 0), pct(l.deepShare), num(l.expectedM7, 1), l.seenM7]).concat([['**All nine**', '', '', `**${num(cc.localTotal.expected, 1)}**`, `**${cc.localTotal.seen}**`]]),
    note: 'Mainshocks within 300 km of each city. The share of deep earthquakes counts M ≥ 5. Expected numbers follow from the modelled rates. The circles of neighbouring cities overlap, so some earthquakes count more than once in the total.' }),
  maps: ({ cc }) => ({
    title: 'Which epicentre map best foresees later earthquakes?', align: 'lrrr', head: ['Map', 'Score, M ≥ 5.5', 'Score, M ≥ 6', 'Quakes near cities: seen / expected'],
    rows: cc.maps.map((m) => [m.name, num(m.m55, 3), num(m.m6, 3), m.near200.join(' / ')]),
    note: 'Six forecasts, built from the earthquakes known at the start of 1985, 1990, 1995, 2000, 2005 and 2010 and scored on the mainshocks of the next 15 years. Score: average logarithm of the forecast density at the later epicentres, higher is better. Last column: M ≥ 5.5 mainshocks within 200 km of 72 Indian cities, summed over the six forecasts, which overlap.' }),
  benchmark: ({ hb }) => ({
    title: 'Ground shaking with a 10% chance in 50 years, compared with published values (g, rock)', align: 'lrrrrrrrr', head: ['City', 'Best-tested', 'with the front', 'Second set', 'Published Indian', 'Nath & Thingbaijam 2012', 'GSHAP 1999', 'Ackerley 2016', 'Code, Z/2'],
    rows: hb.rows.map((r) => [CITY(r.city), num(r.tested), num(r.front), num(r.alt), num(r.india), num(r.nt2012), num(r.gshap), num(r.ackerley), num(r.code)]),
    note: 'With the front: best-tested models and the Himalayan front as a fault that releases two thirds of the strain measured by GPS, up to M9.0. Code: half the zone factor of IS 1893 (Part 1):2016, the design-basis level. The three published studies differ among themselves by up to a factor of two or more. The values of Nath and Thingbaijam come from a file that Ackerley (2016) considers partly wrong; those shown here equal the values printed in their paper, except Gangtok, which is not printed there.' }),
  engine: ({ oq }) => { const d = (a, b) => sgn((b / a - 1) * 100, 1); return {
    title: 'Our hazard code against the OpenQuake engine', align: 'lrrrrrrrr',
    head: ['City', '2% level, ours (g)', 'OpenQuake, same ruptures (%)', 'usual settings (%)', '0.5% level, ours (g)', 'OpenQuake, same ruptures (%)', 'usual settings (%)', 'Second set, same ruptures: 2% level (%)', '0.5% level (%)'],
    rows: oq.rows.map((r) => [CITY(r.city), num(r.tested.A, 3), d(r.tested.A, r.tested_like.A), d(r.tested.A, r.tested_standard.A), num(r.tested.E, 3), d(r.tested.E, r.tested_like.E), d(r.tested.E, r.tested_standard.E), d(r.alt.A, r.alt_like.A), d(r.alt.E, r.alt_like.E)]),
    note: `Classical hazard calculation by ${oq.source} with the same sources and ground-motion models; differences in per cent of our value. Same ruptures: shape, dip and depth range of the ruptures as in our code. Usual settings: ruptures of ordinary shape, with the stronger shaking above a dipping fault. A bond set at our 2% level then attaches in ${pct(Math.min(...oq.rows.map((r) => r.tested_standard.chance)), 2)}–${pct(Math.max(...oq.rows.map((r) => r.tested_standard.chance)), 2)} of years.` }; },
  front: ({ fr }) => { const L = { m9: 'Two thirds of the strain, up to M9.0', m9hw: 'the same, with stronger shaking above the fault', m86: 'Two thirds of the strain, up to M8.6', m9all: 'All of the strain, up to M9.0' }, B = fr.budget, H1 = fr.history, row = (lab, k, rate, every, h) => { const c = frontCase(fr, k); return [lab, rate, every, h, num(c.level.tested.A), num(c.level.tested.E), pct(c.chance.tested.any, 2), pct(c.chance.tested.all, 2), pct(c.chance.india.any, 2)]; }; return {
    title: 'The Himalayan front as a fault', align: 'lrrrrrrrr',
    head: ['Case', 'M ≥ 7.5 above the fault: a year', 'one in … years', `Expected since 1900 (seen: ${H1.seen.length})`, '2% level ÷ map', '0.5% level ÷ map', 'Bond set without the fault: any payout', 'full payout', 'Published Indian design: any payout'],
    rows: [row('Map of past earthquakes, as in the paper', 'base', num(B.rate75, 4), big(B.mapEvery), num(H1.expect.map.mean, 1)), ...B.cases.map((c) => row(L[c.key], c.key, num(c.rate75, 3), big(c.every), num(H1.expect[c.key].mean, 1))), { group: 'For comparison: a smaller smallest earthquake' }, row('Map, with earthquakes of M5.0–5.5 as well', 'five', '–', '–', '–')],
    note: `Average of the ${words(fr.cities.length)} cities within 250 km of the front that its earthquakes can shake: ${fr.cities.map(CITY).join(', ')}. Levels are for recorded shaking and the best-tested models. The fault dips at ${fr.dip}° over ${fr.width} km and is ${big(fr.lengthKm)} km long. GPS shows that it collects ${num(fr.budget.gps, 1)} × 10^19 N m a year; the earthquakes of our map above it release ${num(B.map, 1)}. Its ruptures of M ≥ 7.5 take the place of those of the map. Payout chances are for bonds set at 2% (any) and 0.5% (full) with the map alone.`.replace('10^19', '10¹⁹') }; },
  frontCity: ({ fr }) => ({
    title: 'The Himalayan front city by city', align: 'lrrrrrrrr',
    head: ['City', 'Distance from the front (km)', '2% level: map (g)', 'with the front', '0.5% level: map (g)', 'with the front', 'Any payout, promised at 2%', 'Retrofit repays: map', 'with the front'],
    rows: fr.rows.map((r) => [CITY(r.city), r.front > 0 ? `${r.front} above` : big(-r.front), num(r.models.tested.base.A, 3), num(r.models.tested.m9.A, 3), num(r.models.tested.base.E, 3), num(r.models.tested.m9.E, 3), pct(r.chance.m9.tested.any, 2), pct(r.retrofit.base[1], 2), pct(r.retrofit.front[1], 2)]),
    note: `First case of the table before (two thirds of the strain, up to M9.0), best-tested models. “Above”: the city lies on the mountain side, over the fault. Retrofit: break-even cost of strengthening concrete frames, 50 years at 8%, damage and lives. If the bonds of the paper, whose index is modelled, kept their terms, the front would raise their fair average spread from ${num(fr.issued.spread, 0)} to ${num(fr.issued.withFront, 0)} bp.` }),
  attach: ({ tc }) => ({
    title: 'Were the promised attachment probabilities right?', align: 'lrrrrr', head: ['Promised chance a year', 'Expected', '95% range', 'Seen', 'Himalaya and plains: seen / expected', 'Peninsula: seen / expected'],
    rows: tc.models.tested.pooled.map((q) => [pct(q.p), num(q.simMean, 0), `${q.lo}–${q.hi}`, `**${q.observed}**`, `${q.zones.active.observed} / ${num(q.zones.active.simMean, 0)}`, `${q.zones.stable.observed} / ${num(q.zones.stable.simMean, 0)}`]),
    note: `City-years in which the index reached the level, ${tc.cities} Indian cities, 1990 to 2026. The model was built only from earthquakes known at the start of 1990, 2000 and 2010. The range comes from ${big(tc.sims)} simulated histories of the same length and allows for one earthquake hitting many cities.` }),
  why: ({ tc }) => { const w = tc.models.tested.why, r = (q) => [q.label, num(q.expected, 0), '–', q.seen]; return {
    title: 'Where the 5% level fails', align: 'lrrr', head: ['City-years above the 5% level', 'Expected', '95% range', 'Seen'],
    rows: [{ group: 'By magnitude of the earthquake' }, ...w.magnitude.map(r), { group: 'By its distance from the city' }, ...w.distance.map(r), { group: 'By how active the surroundings of the city are' }, ...w.cities.map((c) => [`${c.label} of the cities (mean level ${num(c.level, c.level < 0.01 ? 3 : 2)} g)`, num(c.byLevel[0].simMean, 0), `${c.byLevel[0].lo}–${c.byLevel[0].hi}`, `**${c.byLevel[0].observed}**`]), { group: 'City-years with any earthquake of M ≥ 5.5 within 400 km' }, ...w.cities.map((c) => [`${c.label} of the cities`, num(c.reach[1].simMean, 0), `${c.reach[1].lo}–${c.reach[1].hi}`, c.reach[1].observed < c.reach[1].lo ? `**${c.reach[1].observed}**` : c.reach[1].observed])],
    note: 'Best-tested models. Cities are ranked by the expected number of earthquakes of M ≥ 5.5 within 100 km. Ranges come from the simulated histories.' }; },
  // ---------- bonds ----------
  book: ({ se, gc }) => { const F = se.factors.find((f) => f.name === 'Ground-motion model'), S = [se.baseline, F.low, F.high]; return {
    title: 'Trigger levels and spreads of the nine example bonds', align: 'lrrrrrrrr', head: ['City', 'Attaches at (g)', 'Exhausts at (g)', 'Chance a year', 'Spread (bp)', 'Second set: level', 'spread', 'Published Indian: level', 'spread'],
    rows: gc.rows.map((r) => { const [a, b, c] = S.map((x) => x.bonds[r.id]); return [CITY(r.city), num(a.A, 3), num(a.E, 3), pct(a.pfl, 2), num(a.spread, 0), num(b.A, 3), num(b.spread, 0), num(c.A, 3), num(c.spread, 0)]; }).concat([['**All nine**', '', '', '', `**${num(S[0].book, 0)}**`, '', `**${num(S[1].book, 0)}**`, '', `**${num(S[2].book, 0)}**`]]),
    note: 'Modelled-PGA trigger, long-run spread at three times the expected loss, without aftershock effects. A trigger never attaches below 0.05 g, so bonds shown at 0.050 g attach less often than 2% a year. The last row weights bonds by size.' }; },
  delivered: ({ gc }) => ({
    title: 'What a bond promised at 2% a year delivers if the best-tested models are right', align: 'lrrrrrr', head: ['City', 'Level, best-tested (g)', 'Level, Indian (g)', 'Real chance a year', 'Level, second set (g)', 'Real chance a year', 'Price paid / expected loss, Indian'],
    rows: gc.rows.map((r) => { const q = r.recorded; return [CITY(r.city), num(q.tested.A, 3), num(q.india.A, 3), `**${pct(q.india.pReal, 2)}**`, num(q.alt.A, 3), pct(q.alt.pReal, 2), num(q.india.multiple, 1) + '×']; }),
    note: 'Trigger on recorded shaking at the city centre, on rock, without the 0.05 g floor, set to attach with a 2% chance a year according to each model set. Three times the expected loss is the intended price.' }),
  bands: ({ gc }) => ({
    title: 'Which earthquakes reach a trigger set for 2% a year', align: 'lrrrrrrrr', head: ['City', 'Best-tested: M5.5–6', '6–6.5', '6.5–7', '≥ 7', 'Indian: M5.5–6', '6–6.5', '6.5–7', '≥ 7'],
    rows: [...gc.rows.map((r) => [CITY(r.city), ...['tested', 'india'].flatMap((k) => r.bands[k].map((v) => pct(v)))]), ['**Average**', ...['tested', 'india'].flatMap((k) => gc.bands[k].map((v) => `**${pct(v)}**`))]],
    note: 'Share of the yearly rate at which recorded shaking passes the 2% level, by magnitude of the earthquake. Each level is set and evaluated with the same model set.' }),
  drivers: ({ lt }) => { const mod = Object.fromEntries(lt.modelled.variance.map((v) => [v.name, v])), rec = Object.fromEntries(lt.recorded.variance.map((v) => [v.name, v])); return {
    title: 'What drives the uncertainty?', align: 'llrr', head: ['Assumption', 'Options (weights)', 'Modelled index: share of spread variance', 'Recorded index: share of attachment variance'],
    rows: [...new Set([...Object.keys(mod), ...Object.keys(rec)])].map((n) => [n, (mod[n] || rec[n]).options.map((o) => `${o.label} (${num(o.w)})`).join(', '), mod[n] ? pct(mod[n].share) : 'not varied', rec[n] ? pct(rec[n].share) : 'not varied', Math.max(mod[n]?.share ?? 0, rec[n]?.share ?? 0)]).sort((a, b) => b[4] - a[4]).map((r) => r.slice(0, 4)),
    note: `Two logic trees of ${big(lt.branches[0])} branches each, with the contract terms held fixed. For the modelled index the outcome is the fair spread of the book; for the recorded index it is the average chance that a trigger set for 2% a year is reached. Shares are first-order.` }; },
  treeBonds: ({ lt }) => ({
    title: 'Fair spread of each bond over the logic tree (bp)', align: 'lrrrr', head: ['City', 'At issue', 'Mean', '5–95% range', 'Chance the issue spread is too low'],
    rows: lt.modelled.bonds.map((b) => [CITY(b.city), bp(b.base.spread), bp(b.spread.mean), `${bp(b.spread.p5)}–${bp(b.spread.p95)}`, pct(b.pLow)]).concat([['**All nine**', `**${bp(lt.modelled.book.base)}**`, `**${bp(lt.modelled.book.mean)}**`, `**${bp(lt.modelled.book.p5)}–${bp(lt.modelled.book.p95)}**`, '']]),
    note: 'Modelled-PGA trigger, contract terms fixed at issue. The ground-motion model is not varied here: the same formula sets the trigger and settles the bond, so an error in it changes which quakes pay, not how often.' }),
  treeRecorded: ({ lt }) => ({
    title: 'Real attachment probability of recorded-shaking triggers set for 2% a year', align: 'lrrr', head: ['City', 'Level (g)', 'Mean', '5–95% range'],
    rows: lt.recorded.bonds.map((b) => [CITY(b.city), num(b.A, 3), pct(b.pfl.mean, 2), `${pct(b.pfl.p5, 2)}–${pct(b.pfl.p95, 2)}`]).concat([['**Average**', '', `**${pct(lt.recorded.book.mean, 2)}**`, `**${pct(lt.recorded.book.p5, 2)}–${pct(lt.recorded.book.p95, 2)}**`]]),
    note: 'Levels set with the best-tested models; the branches change the ground-motion models, the maps, the catalogue, depths, b-value and largest magnitude.' }),
  sensitivity: ({ se }) => ({
    title: 'One assumption at a time (spread, bp)', align: 'lrrrr', head: ['Assumption', 'All nine', 'Guwahati', 'Delhi', 'Mumbai'],
    rows: [['**Base case**', ...[se.baseline.book, se.baseline.bonds.GAU.spread, se.baseline.bonds.DEL.spread, se.baseline.bonds.BOM.spread].map((v) => `**${num(v, 0)}**`)], ...se.factors.flatMap((f) => [f.low, f.high].filter(Boolean).map((s) => [`${f.name}: ${s.label}`, num(s.book, 0), num(s.bonds.GAU.spread, 0), num(s.bonds.DEL.spread, 0), num(s.bonds.BOM.spread, 0)]))],
    note: 'Triggers are set again for every row, so the attachment probability stays at 2% wherever the 0.05 g floor does not bind.' }),
  // ---------- triggers ----------
  hedge: ({ bs }, { cases = ['base', 'slight', 'wrongtrig', 'wrong', 'n1', 'n2', 'n8', 'n16', 'outage', 'patchy', 'mapwrong', 'struct', 'nonstruct', 'remote'] } = {}) => ({
    title: 'Hedge effectiveness of six trigger designs, average of nine cities', align: 'l' + 'r'.repeat(6), head: ['Case', ...MAIN.map((k) => TRIG[k])],
    rows: cases.map((c) => { const a = bs.cases[c].avg; return [bs.cases[c].label, ...best(MAIN.map((k) => pct(a[k].he)), MAIN.map((k) => a[k].he))]; }),
    note: `Share of the variance of the sponsor’s annual layer loss that the payouts remove; below zero the bond adds risk. Triggers were designed on ${big(bs.years)} simulated years and scored on ${big(bs.years)} others. The first four rows average ${bs.cases.base.seeds} random seeds, the others ${bs.cases.n1.seeds}; standard errors are at most ${pct(Math.max(...cases.flatMap((c) => MAIN.map((k) => (bs.cases[c].avg[k].he > -0.5 ? bs.cases[c].avg[k].se || 0 : 0)))), 1)} where the value is above −50%.` }),
  stress: ({ st }) => ({
    title: 'What the trigger study takes for granted', align: 'l' + 'r'.repeat(6), head: ['Case', ...MAIN.map((k) => TRIG[k])],
    rows: [...Object.entries(st.cases).filter(([k]) => !/ront|blind/.test(k)).map(([, c]) => [c.label, ...MAIN.map((k) => `${pct(c.avg[k].he)} / ${pct(c.avg[k].es)}`)]), { group: 'The Himalayan front as a fault' }, ...Object.entries(st.cases).filter(([k]) => /ront|blind/.test(k)).map(([, c]) => [c.label, ...MAIN.map((k) => `${pct(c.avg[k].he)} / ${pct(c.avg[k].es)}`)])],
    note: `First number: share of the variance of the sponsor’s annual layer loss that the payouts remove. Second number: by how much they lower the average net loss of the worst 1% of years. ${big(st.years)} design years, ${big(st.years)} other years for the score, ${st.seeds} random seeds, average of nine cities (six near the Himalayan front in the lower part). Regression index, no other learned triggers.` }),
  stationCount: ({ sn }) => ({
    title: 'Strong-motion stations that have published recordings', align: 'lrrrlr', head: ['City', 'Within 10 km', 'Within 25 km', 'Within 50 km', 'Nearest station', 'Distance (km)'],
    rows: sn.rows.map((r) => [CITY(r.city), r.within10, r.within25, r.within50, r.nearest ? r.nearest[0].replace(/^G\.(\D+)\d*$/, '$1 (1986–2001 arrays)').replace('IITR.PTN', 'IITR Patna').replace('Guwhati', 'Guwahati').replace(/Dehra$/, 'Dehra, place uncertain') : 'none within 50 km', r.nearest ? num(r.nearest[1], 1) : '–']),
    note: `Counted from the ${big(sn.stations)} stations with at least one record in the flat-file of Sharma, Mannu and Bora (2025) or in the station lists of the USGS; stations within 1 km of each other count once. Networks may run more stations than have published records, and some of these may have closed. The flat-file lists the station Dehra at Dehradun and once in Himachal Pradesh, 230 km away.` }),
  hedgeCity: ({ bs }, { which = 'base' } = {}) => ({
    title: `Hedge effectiveness by city: ${bs.cases[which].label.toLowerCase().replace('indian', 'Indian')}`, align: 'l' + 'r'.repeat(6), head: ['City', ...MAIN.map((k) => TRIG[k])],
    rows: Object.values(bs.cases[which].cities).map((c) => [CITY(c.city), ...best(MAIN.map((k) => `${pct(c.t[k].he)} ± ${num(c.t[k].heSd * 100, 0)}`), MAIN.map((k) => c.t[k].he))]),
    note: `Mean and standard deviation over ${bs.cases[which].seeds} random seeds.` }),
  mistakes: ({ bs }) => ({
    title: 'Missed and false payouts', align: 'l' + 'r'.repeat(6), head: ['Share of', ...MAIN.map((k) => TRIG[k])],
    rows: ['base', 'wrongtrig', 'wrong'].flatMap((c) => [{ group: bs.cases[c].label }, ...[['loss years with no payout', 'missShare'], ['payout years with no loss', 'falseShare'], ['all years: with a payout', 'pfl']].map(([lab, f]) => [lab, ...MAIN.map((k) => pct(bs.cases[c].avg[k][f], f === 'pfl' ? 1 : 0))])]),
    note: `Average of nine cities. The loss layer is reached in ${pct(bs.cases.base.lossP, 1)} of years.` }),
  triggers: ({ bs }) => { const C = ['base', 'slight', 'wrongtrig', 'wrong'], row = (k) => [TRIG[k], ...C.map((c) => pct(bs.cases[c].avg[k].he)), pct(bs.cases.base.avg[k].missShare), pct(bs.cases.base.avg[k].falseShare)]; return {
    title: 'What each trigger is worth, with the right and with wrong models in the design', align: 'l' + 'r'.repeat(6),
    head: ['Trigger', 'Right model', 'Second set', 'Published Indian, trigger only', 'Published Indian, trigger and layer', 'Losses missed', 'False payouts'],
    rows: [{ group: 'From magnitude, location and depth alone' }, ...['box', 'point', 'model', 'best_src'].map(row), { group: 'With four strong-motion stations in the city' }, ...['station', 'ml', 'gbm', 'rf', 'nn', 'shakemap', 'best_all'].map(row)],
    note: `First four columns: share of the variance of the sponsor’s annual layer loss that the payouts remove (below zero the bond adds risk), average of nine cities and ${bs.cases.base.seeds} random seeds; standard errors are ${pct(Math.min(...C.flatMap((c) => Object.values(bs.cases[c].avg).filter((q) => q.he > -0.5).map((q) => q.se))), 1)} to ${pct(Math.max(...C.flatMap((c) => Object.values(bs.cases[c].avg).filter((q) => q.he > -0.5).map((q) => q.se))), 1)} for values above −50%. Last two columns, right model: share of loss years without a payout and of payout years without a loss. The learned payouts have no fixed shape: they estimate the best that any design can do with the same information.` }; },
  hindsightHe: ({ bs }) => { const C = ['base', 'slight', 'wrongtrig', 'wrong']; return {
    title: 'Hedge effectiveness with the best hedge ratio known in hindsight', align: 'l' + 'r'.repeat(4), head: ['Trigger', 'Right model', 'Second set', 'Published Indian, trigger only', 'Published Indian, trigger and layer'],
    rows: ['box', 'point', 'model', 'best_src', 'station', 'ml', 'gbm', 'rf', 'nn', 'shakemap', 'best_all'].map((k) => [TRIG[k], ...C.map((c) => pct(hindsight(bs, c, k)))]),
    note: 'Squared correlation of annual payout and annual layer loss, average of nine cities. It is the share of the variance removed if the size of the bond could be chosen after the event, so it never falls below zero.' }; },
  mlModels: ({ bs }) => { const keys = ['model', 'best_src', 'station', 'ml', 'gbm', 'rf', 'nn', 'shakemap', 'best_all'], a = bs.cases.base.avg; return {
    title: 'Learned and physical triggers by city, right model', align: 'l' + 'r'.repeat(keys.length), head: ['', ...keys.map((k) => TRIG[k])],
    rows: [...Object.values(bs.cases.base.cities).map((c) => [CITY(c.city), ...best(keys.map((k) => pct(c.t[k].he)), keys.map((k) => c.t[k].he))]), ['**Average**', ...best(keys.map((k) => pct(a[k].he)), keys.map((k) => a[k].he))]],
    note: `Hedge effectiveness, average of ${bs.cases.base.seeds} random seeds. The learned triggers use the four records, magnitude, distance, depth and the modelled PGA, and were fitted only on the design years (scikit-learn ${bs.ml.sklearn}; settings chosen once by cross-validation on a separate simulation). “No recordings” uses magnitude, distance and depth alone.` }; },
  // ---------- retrofit ----------
  retro: ({ rs }) => ({
    title: 'What strengthening concrete frames is worth', align: 'lrrrrrr', head: ['City', 'Annual loss (‰)', 'Deaths per million a year', 'Break-even cost, damage only', 'with lives', 'Published Indian: damage only', 'with lives'],
    rows: rs.models.tested.map((c, i) => { const b = c.levels.high.breakEven['0.08'], q = rs.models.india[i].levels.high.breakEven['0.08']; return [CITY(c.city), num(c.eal * 1e3, c.eal * 1e3 < 0.1 ? 3 : 2), num(c.deathsPerMillion), pct(b[0], 2), pct(b[1], 2), pct(q[0], 2), pct(q[1], 2)]; }),
    note: `Break-even cost: the most a retrofit from low to high ductility can cost, as a share of the building’s replacement value, and still pay for itself over ${rs.horizon} years at 8%. Average over height classes and soils. Lives are valued at US$${big(rs.vsl)}, with ${pct(rs.present)} of residents at home.` }),
  retroCells: ({ rs }) => ({
    title: 'The buildings where a retrofit comes closest to paying', align: 'llrrr', head: ['City', 'Building', 'Vs30 (m/s)', 'Break-even, damage only', 'with lives'],
    rows: rs.cells.top.map((c) => [CITY(c.city), c.label, c.vs30, pct(c.damage, 1), pct(c.withLives, 1)]),
    note: `The best of ${rs.cells.n} combinations of city, height class and soil, high ductility, 8%. ${pct(rs.cells.livesOver5, 1)} of all combinations exceed 5% with lives included and none exceeds 15%.` }),
  retroBond: ({ rs }) => ({
    title: 'Retrofitting every concrete frame changes the risk to be insured', align: 'lrrrr', head: ['City', '1-in-250 loss: as built', 'retrofitted', 'Cut in the layer’s expected loss', 'Premium saved over 50 years'],
    rows: rs.bond.map((b) => [CITY(b.city), pct(b.asBuilt.loss250, 2), pct(b.high.loss250, 2), pct(b.layerCut.high), pct(b.premiumPV8.high, 2)]),
    note: 'Share of total building value. The layer keeps the attachment and exhaustion points it had for the buildings as built; the premium is three times its expected loss, discounted at 8%.' }),
  // ---------- aftershocks ----------
  etasTest: ({ et }) => { const t = et.test, c = et.compared, G = { poisson: null, rj: c.rj_poisson, etas: c.etas_poisson }; return {
    title: 'Aftershock forecasts for earthquakes the models had not seen', align: 'lrrrr', head: ['Model', 'Fitted parameters', `Expected number (seen: ${et.data.nTest})`, 'Number test', 'Gain per quake over Poisson'],
    rows: [['Poisson, no aftershocks', 'poisson', 1], ['Reasenberg–Jones, generic', 'rj', 1], ['Reasenberg–Jones, regional productivity', 'rjFit', 2], ['**ETAS**', 'etas', 5]].map(([n, k, p]) => [n, p, big(t[k].expected), Math.min(t[k].pLow, t[k].pHigh) < 0.025 ? 'fails' : 'passes', k === 'poisson' ? '0' : k === 'rjFit' ? num(c.etas_poisson.gain - c.etas_rjFit.gain) : ci({ mean: G[k].gain, ...G[k] })]),
    note: `Fitted to ${big(et.data.nTrain)} earthquakes of M ≥ 5 from 1975 to 2015, tested on ${et.data.nTest} from 2016 on. Gain: average increase in the logarithm of the forecast rate, in natural-log units, with a 95% range from resampling 60-day blocks. ETAS beats the generic model by ${ci({ mean: c.etas_rj.gain, ...c.etas_rj })} and the regional one by ${ci({ mean: c.etas_rjFit.gain, ...c.etas_rjFit })}.` }; },
  etasParams: ({ et }) => { const e = et.etas, f = (k, d) => `${num(e[k], d)} ± ${num(e.se[k], d)}`; return {
    title: 'Aftershock parameters', align: 'lrrr', head: ['Parameter', 'Generic', 'Regional productivity', 'ETAS ± standard error'],
    rows: [['Productivity K (per day)', num(et.rj.K, 4), num(et.rjFit.K, 4), f('K', 4)], ['Growth with magnitude α', num(et.rj.alpha), num(et.rjFit.alpha), f('alpha', 2)], ['c (days)', num(et.rj.c, 3), num(et.rjFit.c, 3), f('c', 4)], ['p', num(et.rj.p, 2), num(et.rjFit.p, 2), f('p', 3)], ['Background M ≥ 5 per year', num(et.rj.nuPerYear, 1), num(et.rjFit.nuPerYear, 1), num(e.nuPerYear, 1)], ['AIC, training years', num(et.aic.rj, 0), num(et.aic.rjFit, 0), num(et.aic.etas, 0)]],
    note: `ETAS branching ratio ${num(e.branching)}: on average each quake of M ≥ 5 directly triggers ${num(e.branching)} others of that size.` }; },
  recovery: ({ er }) => ({
    title: 'Can the fitting method find known parameters?', align: 'llrrrr', head: ['Scenario', 'Parameter', 'True', 'Mean estimate', 'Bias', '95% intervals that contain the truth'],
    rows: Object.entries(er.scenarios).flatMap(([n, s]) => Object.entries(s.summary).map(([k, v], i) => [i ? '' : n === 'fitted' ? 'As fitted' : 'α = 1.8', { nu: 'ν (per day)', alpha: 'α' }[k] || k, String(v.true), String(v.mean), sgn(v.biasPct, 1) + '%', pct(v.coverage95)])),
    note: `${er.replicates} simulated catalogues per scenario, about ${big(er.scenarios.fitted.meanEvents)} earthquakes each.` }),
  backtest: ({ bt }) => { const C = [['tested-etas', 'Best-tested, ETAS'], ['tested-rj', 'Best-tested, generic'], ['india-etas', 'Published Indian, ETAS']]; return {
    title: 'Replaying seven real sequences', align: 'lrrrrrr', head: ['Models', 'Highest index / attachment', 'Day before', 'Day after', '7 days after', 'End', 'Written down'],
    rows: bt.replays.flatMap((p) => [{ group: `${p.name}, ${BOND_CITY[p.focus]} bond` }, ...C.map(([k, n]) => { const b = p.results[k].find((x) => x.id === p.focus); return [n, num(b.index), num(b.pre, 1), num(b.day1, 1), num(b.day7, 1), num(b.end, 1), pct(b.writedown)]; })]),
    note: `Clean price per 100 of the bond nearest to each sequence. The book is issued about a week before the sequence, from earthquakes known by then. ETAS was fitted to earthquakes up to 2015, so only the sequences from 2016 on are out of sample for it.` }; },
  conversions: ({ mw }) => ({
    title: 'Converting body-wave magnitude (mb) to moment magnitude (Mw)', align: 'lrrrr', head: ['Pairs used', 'Number', 'Slope', 'Intercept', 'Mw at mb 5.5'],
    rows: Object.entries({ all: 'All pairs', symmetric: 'mb + Mw ≥ 10.2 (used)', symmetric_strict: 'mb + Mw ≥ 10.6', before2001: 'As used, 1976–2000', after2000: 'As used, 2001 on', measured: 'As used, measured moment magnitudes only' }).map(([k, n]) => { const f = mw.fits[k]; return [n, f.n, num(f.slope, 3), num(f.intercept, 3), num(f.at55, 2)]; }).concat([['Scordilis (2006), global', '–', '0.850', '1.030', num(0.85 * 5.5 + 1.03, 2)]]),
    note: `Orthogonal regression. Small quakes get an Mw only when they are large for their mb; a cut on the sum of both treats the two sides alike and removes that bias. Measured: from the waveforms, not taken from the ISC-GEM catalogue. The global relation of Scordilis (2006) is off by ${sgn(mw.meanResidual.scordilis2006)} on average here.` }),
  buildings: ({ gem }) => ({
    title: 'Building classes', align: 'lrrrr', head: ['Class', 'Share of residential value', 'Share of the portfolio', 'Value (US$/m²)', 'Shaking measure'],
    rows: gem.classes.map((c) => [c.label, pct(c.costShare, 1), pct(c.costShare / gem.coveredShare, 1), big(c.costPerM2), ['PGA', 'SA(0.3 s)', 'SA(0.6 s)', 'SA(1.0 s)'][c.curve.im]]),
    note: `Global Earthquake Model Foundation, exposure and vulnerability models v2026.0.0 (CC BY-NC-SA 4.0). The twelve classes hold ${pct(gem.coveredShare, 1)} of India’s residential building value; adobe, field stone, timber and informal housing are left out.` }),
};

// ---------- output ----------
const E = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const htmlCell = (s) => E(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^ +/, (m) => '&emsp;'.repeat(Math.ceil(m.length / 3)));
export function tableHtml(t) {
  const c = (i) => (t.align[i] === 'r' ? ' class="n"' : ''), k = t.head.length;
  return `<div class="tbl scroll"><table><thead><tr>${t.head.map((h, i) => `<th${c(i)}>${htmlCell(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => (r.group ? `<tr class="grp"><td colspan="${k}">${htmlCell(r.group)}</td></tr>` : `<tr>${r.map((v, i) => `<td${c(i)}>${htmlCell(v)}</td>`).join('')}</tr>`)).join('')}</tbody></table></div>`;
}
// LaTeX: escape, then map the few symbols the tables use.
const SYM = { '¹': '\\textsuperscript{1}', '⁹': '\\textsuperscript{9}', '°': '\\textdegree{}', '÷': '$\\div$', '“': '``', '”': "''", '…': '\\ldots{}', '−': '$-$', '–': '--', '±': '$\\pm$', '≥': '$\\geq$', '≤': '$\\leq$', '×': '$\\times$', '→': '$\\to$', 'α': '$\\alpha$', 'ν': '$\\nu$', 'σ': '$\\sigma$', 'τ': '$\\tau$', 'φ': '$\\phi$', '‰': '\\textperthousand{}', '·': '$\\cdot$', '²': '\\textsuperscript{2}', '’': "'", '\u00a0': '~' };
export const texEscape = (s) => String(s).replace(/[&%$#_{}]/g, (c) => '\\' + c).replace(/[<>]/g, (c) => `$${c}$`).replace(/^ +/, '\\hspace*{1em}').replace(/[¹⁹°÷“”…−–±≥≤×→αντσφ‰·²’\u00a0]/g, (c) => SYM[c]).replace(/\*\*(.+?)\*\*/g, '\\textbf{$1}');
export function tableTex(t, { size = '\\footnotesize', wrap = {}, sep = '3.5pt' } = {}) {
  const k = t.head.length, spec = [...t.align].map((a, i) => (wrap[i] ? `>{\\raggedright\\arraybackslash}p{${wrap[i]}}` : a)).join('');
  const head = t.head.map((h, i) => (t.align[i] === 'r' && h.length > 12 ? `\\multicolumn{1}{r}{\\shortstack[r]{${split(h).map(texEscape).join(' \\\\ ')}}}` : texEscape(h))).join(' & ');
  const body = t.rows.map((r, i) => (r.group ? `${i ? '\\addlinespace\n' : ''}\\multicolumn{${k}}{l}{\\emph{${texEscape(r.group)}}} \\\\` : r.map(texEscape).join(' & ') + ' \\\\')).join('\n');
  return `{${size}\\setlength{\\tabcolsep}{${sep}}\n\\begin{tabular}{@{}${spec}@{}}\n\\toprule\n${head} \\\\\n\\midrule\n${body}\n\\bottomrule\n\\end{tabular}}`;
}
// Break a long column heading into lines of roughly equal length.
function split(h, max = 13) { const out = []; for (const w of h.split(' ')) { if (out.length && (out[out.length - 1] + ' ' + w).length <= max) out[out.length - 1] += ' ' + w; else out.push(w); } return out; }
