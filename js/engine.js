// Engine: builds the hazard model from the catalogue, structures the book,
// and values every bond at any moment from the events known by then.
import * as H from './hazard.js';
import * as Pr from './pricing.js';

// Hypothetical book of parametric earthquake cat bonds (notional in US$ m).
// pa / pe: target annual probabilities of attachment and exhaustion at issue.
export const BOOK = [
  { id: 'DEL', city: 'Delhi NCR', lat: 28.61, lon: 77.21, zone: 'IV', notional: 150, pa: 0.02, pe: 0.005 },
  { id: 'GAU', city: 'Guwahati', lat: 26.14, lon: 91.74, zone: 'V', notional: 100, pa: 0.02, pe: 0.005 },
  { id: 'IMF', city: 'Imphal', lat: 24.82, lon: 93.94, zone: 'V', notional: 60, pa: 0.02, pe: 0.005 },
  { id: 'GTK', city: 'Gangtok', lat: 27.33, lon: 88.61, zone: 'IV', notional: 50, pa: 0.02, pe: 0.005 },
  { id: 'DDN', city: 'Dehradun', lat: 30.32, lon: 78.03, zone: 'IV', notional: 75, pa: 0.02, pe: 0.005 },
  { id: 'SXR', city: 'Srinagar', lat: 34.08, lon: 74.8, zone: 'V', notional: 75, pa: 0.02, pe: 0.005 },
  { id: 'PAT', city: 'Patna', lat: 25.59, lon: 85.14, zone: 'IV', notional: 100, pa: 0.02, pe: 0.005 },
  { id: 'AMD', city: 'Ahmedabad', lat: 23.02, lon: 72.57, zone: 'III', notional: 100, pa: 0.02, pe: 0.005 },
  { id: 'BOM', city: 'Mumbai', lat: 19.08, lon: 72.88, zone: 'III', notional: 200, pa: 0.02, pe: 0.005 },
];
export const DEFAULTS = { rf: 0.0425, multiple: 3, issue: Date.UTC(2025, 6, 1), years: 3, memoryYears: 5, gmpe: 'tested', clustering: 'rj', etas: null,
  // Assumptions varied by the sensitivity study (scripts/sensitivity.mjs).
  smooth: 1, bigShare: 0.5, bgFloor: 0.05, bShift: 0, mmaxShift: 0, indexSigma: 0.25, triggerFloor: 0.05, histStart: null, shallowKm: null, decluster: 'gk' };
const addYears = (t, y) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear() + y, d.getUTCMonth(), d.getUTCDate()); };

export class Engine {
  constructor(events, opts = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    this.events = events.slice().sort((a, b) => a.t - b.t);
    this.scenarios = [];
  }
  get all() { return this.scenarios.length ? this.events.concat(this.scenarios).sort((a, b) => a.t - b.t) : this.events; }

  // Build background hazard from events before the issue date and structure the book.
  build(issue = this.opts.issue) {
    const t0 = performance.now();
    // Ground-motion and clustering models are module state shared by hazard, pricing and risk code.
    H.setGMPE(this.opts.gmpe); H.setClustering(this.opts.clustering, this.opts.etas);
    H.setAssumptions({ indexSigma: this.opts.indexSigma, mmaxShift: this.opts.mmaxShift });
    // Large events count from 1900 on, smaller ones only from when the catalogue became complete for them.
    const windows = this.opts.histStart == null ? H.WINDOWS : [[H.MMIN, new Date(this.opts.histStart).getUTCFullYear()]];
    const hist = this.events.filter((e) => e.t < issue && H.usable(e, windows));
    this.main = H.decluster(hist, H.CLUSTER_WINDOWS[this.opts.decluster]);
    this.b = H.recurrence(this.main, issue, { windows });
    if (this.opts.bShift) this.b = { ...this.b, b: this.b.b + this.opts.bShift };
    this.grid = H.hazardGrid(this.main, this.b, { windows, until: issue, scale: this.opts.smooth, bigShare: this.opts.bigShare, floor: this.opts.bgFloor, shallowKm: this.opts.shallowKm });
    const from5 = Date.UTC(1975, 0, 1), n5 = this.events.filter((e) => e.t >= from5 && e.t < issue && e.mag >= H.MC).length;
    this.hist = { n: hist.length, nMain: this.main.length, years: (issue - hist[0].t) / H.YEAR, start: hist[0].t, n5, perYear5: n5 / ((issue - from5) / H.YEAR) };
    this.issue = issue;
    const pricing = { model: this.opts.model, multiple: this.opts.multiple, rf: this.opts.rf, floor: this.opts.triggerFloor };
    this.book = BOOK.concat(this.opts.extra || []).map((b) => {
      const bond = { ...b, issue, maturity: addYears(issue, this.opts.years) };
      const src = H.siteSources(this.grid, b.lat, b.lon, this.b.b);
      const terms = Pr.structure(bond, src, pricing);
      const x = { bond, terms, G: new Map() };
      // Price at par on issue: the issue spread also carries clustering live at issue.
      const v = Pr.value(bond, terms, this.clusters(x, issue), issue);
      terms.longRunSpread = terms.spread; terms.spread = v.fair; terms.coupon = terms.rf + v.fair;
      return x;
    });
    this.buildMs = performance.now() - t0;
    return this;
  }

  G(x, e) {
    let g = x.G.get(e.id);
    if (!g) { g = H.clusterFactor(e, x.bond, x.terms.A, x.terms.E); x.G.set(e.id, g); }
    return g;
  }
  // Events that still drive clustering at time t (M >= MC within memoryYears).
  clusters(x, t, exclude) {
    const lo = t - this.opts.memoryYears * H.YEAR, out = [];
    for (const e of this.all) {
      if (e.t >= t) break;
      if (e.t < lo || e.mag < H.MC || e === exclude) continue;
      const G = this.G(x, e);
      if (G.f > 1e-9 || G.pa > 1e-9) out.push({ t: e.t, mag: e.mag, G, e });
    }
    return out;
  }
  valueAt(x, t, exclude) {
    const evs = exclude ? this.all.filter((e) => e !== exclude) : this.all;
    const r = Pr.realised(x.bond, x.terms, evs, t, H.indexPGA);
    const v = Pr.value(x.bond, x.terms, this.clusters(x, t, exclude), t, r.w);
    return { ...v, writedown: r.w, hits: r.hits };
  }
  // Daily clean-price history for one bond from `from` to `to`.
  history(x, from, to, stepDays = 1) {
    const out = [];
    for (let t = Math.max(from, x.bond.issue); t <= to; t += stepDays * H.DAY) out.push([t, this.valueAt(x, t).clean]);
    out.push([to, this.valueAt(x, to).clean]);
    return out;
  }
  // Clustering's addition to expected payouts over the next `days`, relative to background.
  uplift(x, t, days = 30) {
    const c = Pr.cumIntensity(x.terms, this.clusters(x, t), t, t + days * H.DAY), bg = (x.terms.bg.f * days * H.DAY) / H.YEAR;
    return bg > 0 ? c.f / bg - 1 : 0;
  }
  // Forecast of annual payout intensity for the next `days` days.
  forecast(x, t, days = 365, step = 3) {
    const cl = this.clusters(x, t), out = [];
    for (let d = 0; d <= days; d += step) out.push([d, Pr.intensityAt(x.terms, cl, t + d * H.DAY)]);
    return out;
  }
  addScenario(lat, lon, mag, depth, t) {
    const e = { id: 'scn-' + Math.random().toString(36).slice(2, 8), t, lat, lon, mag, depth, place: 'Scenario event', scenario: true };
    this.scenarios.push(e); return e;
  }
  clearScenarios() { for (const x of this.book) for (const s of this.scenarios) x.G.delete(s.id); this.scenarios = []; }
  removeScenario(id) { this.scenarios = this.scenarios.filter((s) => s.id !== id); }
  merge(incoming) {
    const byId = new Map(this.events.map((e) => [e.id, e])); const added = [], updated = [];
    for (const e of incoming) {
      const old = byId.get(e.id);
      if (!old) { byId.set(e.id, e); added.push(e); }
      else if (old.mag !== e.mag || old.lat !== e.lat || old.lon !== e.lon) { Object.assign(old, e); updated.push(old); for (const x of this.book || []) x.G.delete(e.id); }
    }
    if (added.length) this.events = [...byId.values()].sort((a, b) => a.t - b.t);
    return { added, updated };
  }
}
