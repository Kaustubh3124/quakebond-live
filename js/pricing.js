// Cat bond structuring and mark-to-market valuation. Pure functions.
import { DAY, YEAR, MC, MMIN, rjCount, rjRate, levelForRate, backgroundRates, clamp01 } from './hazard.js';

// Lane (2000): spread = 0.55 * PFL^0.49 * CEL^0.57, with PFL and CEL in percent.
export const laneSpread = (pfl, cel) => (pfl > 0 && cel > 0 ? (0.55 * (pfl * 100) ** 0.49 * (cel * 100) ** 0.57) / 100 : 0);
export const rateToProb = (r) => 1 - Math.exp(-r);
export const probToRate = (p) => -Math.log(1 - p);

// Calibrate the parametric trigger and price the bond at issue from background hazard. The bond attaches at the index
// level reached with annual probability pa, but never below `floor` (0.05 g), where the building curves show no damage.
// pricing: { model: 'lane' | 'multiple', multiple, rf }
export function structure(bond, sources, pricing) {
  const A = Math.max(pricing.floor ?? 0.05, levelForRate(sources, probToRate(bond.pa)));
  const E = Math.max(2 * A, levelForRate(sources, probToRate(bond.pe)));
  const bg = backgroundRates(sources, A, E);
  const el = rateToProb(bg.f), pfl = rateToProb(bg.pa), cel = pfl > 0 ? el / pfl : 0;
  const spread = pricing.model === 'lane' ? laneSpread(pfl, cel) : pricing.multiple * bg.f;
  const theta = bg.f > 0 ? spread / bg.f : 1; // risk-neutral loading on the payout intensity
  return { A, E, bg, el, pfl, cel, spread, theta, coupon: pricing.rf + spread, rf: pricing.rf };
}

// Cumulative expected payout (and attachment) intensity between times t0 and t1 (ms).
// clusters: [{ t, mag, G: { f, pa } }] with G the expected payout per M >= MC aftershock.
export function cumIntensity(terms, clusters, t0, t1) {
  const yrs = (t1 - t0) / YEAR;
  let f = terms.bg.f * yrs, pa = terms.bg.pa * yrs;
  for (const c of clusters) {
    if (c.t >= t1 || (!c.G.f && !c.G.pa)) continue;
    const n = rjCount(c.mag, MC, (t0 - c.t) / DAY, (t1 - c.t) / DAY);
    f += n * c.G.f; pa += n * c.G.pa;
  }
  return { f, pa };
}
// Instantaneous annual payout intensity at time t, split into background and clustering.
export function intensityAt(terms, clusters, t) {
  let cl = 0;
  for (const c of clusters) if (c.t < t && c.G.f) cl += rjRate(c.mag, MC, (t - c.t) / DAY) * 365.25 * c.G.f;
  return { bg: terms.bg.f, cl };
}

// Coupon dates (quarterly) strictly after `now`, up to maturity.
export function couponDates(bond, now) {
  const out = []; const d = new Date(bond.issue);
  for (let k = 1; ; k++) {
    const u = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 3 * k, d.getUTCDate());
    if (u > bond.maturity + DAY) break;
    if (u > now) out.push(Math.min(u, bond.maturity));
  }
  return out;
}

// Mark-to-market at time `now`. writedown: principal already lost (0..1).
export function value(bond, terms, clusters, now, writedown = 0) {
  if (now >= bond.maturity) return { clean: 100 * (1 - writedown), dirty: 100 * (1 - writedown), matured: true, fair: 0, elTerm: 0, paTerm: 0, lam: intensityAt(terms, [], now) };
  const live = clusters.filter((c) => c.t < now);
  const out = 1 - writedown, rf = terms.rf, q = terms.coupon / 4;
  const dates = couponDates(bond, now);
  let dirty = 0;
  for (const u of dates) {
    const tau = (u - now) / YEAR, lam = cumIntensity(terms, live, now, u).f;
    const Q = Math.exp(-terms.theta * lam), D = Math.exp(-rf * tau);
    dirty += q * 100 * D * Q;
    if (u === dates[dates.length - 1]) dirty += 100 * D * Q;
  }
  dirty *= out;
  const prev = dates.length ? Date.UTC(new Date(dates[0]).getUTCFullYear(), new Date(dates[0]).getUTCMonth() - 3, new Date(dates[0]).getUTCDate()) : now;
  const accrued = out * terms.coupon * 100 * Math.max(0, now - Math.max(prev, bond.issue)) / YEAR;
  const term = cumIntensity(terms, live, now, bond.maturity), years = (bond.maturity - now) / YEAR;
  return {
    dirty, clean: dirty - accrued, accrued,
    fair: (terms.theta * term.f) / years, // annualised risk-neutral spread for the remaining term
    elTerm: out * rateToProb(term.f), paTerm: out > 0 ? rateToProb(term.pa) : 0,
    lam: intensityAt(terms, live, now), matured: false,
  };
}

// Realised payouts: events after issue whose modelled index crosses the attachment.
// Only M >= MMIN (5.5) events qualify, matching the sources the trigger was calibrated on;
// real parametric bonds state a minimum magnitude too.
export function realised(bond, terms, events, now, indexFn) {
  let w = 0; const hits = [];
  for (const e of events) {
    if (e.t <= bond.issue || e.t > now || e.t > bond.maturity || e.mag < MMIN) continue;
    const x = indexFn(e, bond);
    const f = clamp01((x - terms.A) / (terms.E - terms.A));
    if (f > 0) { hits.push({ e, x, f: Math.min(f, 1 - w) }); w = Math.min(1, w + f); }
  }
  return { w, hits };
}
