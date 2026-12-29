// Published equations for horizontal peak ground acceleration that were fitted to strong-motion records of the Himalaya and
// north-east India. Selection rule: shallow active belt, recorded (not simulated) data that reach at least M6, all coefficients
// printed. They are read from the compendium of Douglas (2024, version 1, doi 10.6084/m9.figshare.26827750), sections given as
// `sec`. `checked` says what of the original papers could be read: 'paper' (the whole text), 'abstract' (its formula) or 'form' (the
// abstract describes the form). Sharma et al. (2009) belongs to the same family and is in gmm.js; its paper was read too.
// Corrected on 29 December 2026: the compendium prints the near-distance term of Kumar et al. (2017) and (2021) as e^c3. The papers
// have e^(c3 M). `asPrinted` keeps the version of the compendium, which we had used before.
// Left out by the rule: Jain et al. (2000) for north-east India (data end at M5.9), Nath et al. (2005), Baruah et al. (2009) and
// Joshi et al. (2011, 2012, 2013) (largest earthquake below M6), Sharma (2000) (vertical motion), Saini et al. (2002) (nothing
// known about the data) and the equations for Gujarat and Koyna (peninsula).
// ln(m, rhypo, repi): ln median PGA in g; sigma(m): total scatter in ln units, null if none is published.
const T = Math.LN10, G = Math.log(980.665), lg = Math.log10, { exp, log } = Math, one = (d) => Math.max(1, d);
const form = (c1, c2, b, near) => (m, h) => (c1 + c2 * m - b * lg(h + near(m))) * T; // log10 PGA[g] = c1 + c2 M - b log10(R + near)
export const INDIAN = [
  { key: 'aman95', name: 'Aman et al. 1995', region: 'Himalaya', sec: '2.127', records: 84, quakes: 5, mag: [5.7, 7.2], scale: 'MB', dist: 'repi', ln: (m, h, e) => m * (0.433 - 0.073 * lg(one(e))) * T - G, sigma: (m) => 0.037 * m * T },
  { key: 'singh96', name: 'Singh et al. 1996', region: 'Himalaya', sec: '2.144', records: 86, quakes: 5, mag: [5.7, 7.2], scale: 'mb', dist: 'rhypo', ln: (m, h) => (1.14 + 0.31 * m - 0.615 * lg(h)) * T - G, sigma: null },
  { key: 'sharma98', name: 'Sharma 1998', region: 'Himalaya', sec: '2.163', records: 66, quakes: 5, mag: [5.5, 6.6], scale: '', dist: 'rhypo', larger: true, checked: 'abstract', ln: form(-1.072, 0.3903, 1.21, (m) => exp(0.5873 * m)), sigma: () => 0.14 * T },
  { key: 'jain00', name: 'Jain et al. 2000', region: 'central Himalaya', sec: '2.180', records: 149, quakes: 3, mag: [5.5, 7.0], scale: '', dist: 'repi', ln: (m, h, e) => -4.135 + 0.647 * m - 0.00142 * e - 0.753 * log(one(e)), sigma: () => 0.59 },
  { key: 'iyengar04', name: 'Iyengar & Ghosh 2004', region: 'north India, rock', sec: '2.224', records: 61, quakes: 5, mag: [5.5, 6.6], scale: '', dist: 'rhypo', larger: true, ln: form(-1.5232, 0.3677, 1.0047, (m) => exp(0.41 * m)), sigma: () => 0.2632 * T },
  // the version for rock, M > 4 and focal depths below 70 km
  { key: 'ansary14', name: 'Ansary 2014', region: 'Himalaya, rock', sec: '2.382', records: 160, quakes: null, mag: [4, 7.8], scale: '', dist: 'rhypo', ln: (m, h) => (0.43375 - 5.97479e-4 * h + 0.2742 * m - 0.40632 * lg(h)) * T - G, sigma: () => 0.35759 * T },
  { key: 'kumar17', name: 'Kumar et al. 2017', region: 'north-east India', checked: 'paper', sec: '2.433', records: 216, quakes: 24, mag: [4.0, 6.8], scale: '', dist: 'rhypo', ln: form(-1.497, 0.3882, 1.19, (m) => exp(0.2876 * m)), asPrinted: form(-1.497, 0.3882, 1.19, () => exp(0.2876)), sigma: () => 0.1451 * T },
  // Printed with a bracket missing and with PGA in g, which would give several hundred g. Read here as (a4 + a5 (M - 6.5)) ln R with PGA in cm/s2.
  { key: 'bajaj18', name: 'Bajaj & Anbazhagan 2018', region: 'Himalaya', sec: '2.443', records: 512, quakes: 66, mag: [4.0, 7.8], scale: 'Mw', dist: 'rhypo', reading: true, checked: 'form', ln: (m, h) => 5.391 + 0.121 * (m - 6.5) ** 2 + (m >= 6.5 ? 0.356 * (8 - m) : 0) + (-0.465 + 0.056 * (m - 6.5)) * log(h) - 0.007 * h - (h >= 300 ? 0.013 * log(h + 300) : 0) - G, sigma: () => 0.81 },
  { key: 'ramkrishnan21', name: 'Ramkrishnan et al. 2021', region: 'north and central Himalaya', sec: '2.491', records: 278, quakes: 33, mag: [4.1, 7.8], scale: 'Mw', dist: 'rhypo', ln: form(-2.135, 0.437, 1.099, (m) => exp(-0.08 * m)), sigma: () => 0.549 * T },
  { key: 'kumar21', name: 'Kumar et al. 2021', region: 'Uttarakhand', checked: 'abstract', sec: '2.489', records: 116, quakes: 9, mag: [5.0, 6.8], scale: 'Mw', dist: 'rhypo', larger: true, ln: form(-1.091, 0.3245, 1.0632, (m) => exp(0.4561 * m)), asPrinted: form(-1.091, 0.3245, 1.0632, () => exp(0.4561)), sigma: () => 0.281 * T },
  { key: 'ramkrishnan22', name: 'Ramkrishnan et al. 2022', region: 'north-east India', sec: '2.482', records: 204, quakes: 24, mag: [4.2, 6.9], scale: 'Mw', dist: 'rhypo', larger: true, ln: form(-2.607, 0.58, 1.004, (m) => exp(-1.332 * m)), sigma: () => 0.477 * T },
  { key: 'gogoi23', name: 'Gogoi et al. 2023', region: 'north-east India', sec: '2.503', records: 113, quakes: 24, mag: [4.4, 6.8], scale: 'Mw', dist: 'repi', ln: (m, h, e) => (-1.61 + 0.253 * m - 0.836 * lg(one(e))) * T, sigma: () => 0.395 * T },
];
// Some equations predict the larger of the two horizontal components; the records are compared as geometric means, which are
// about a tenth lower (the same factor as for records with one component in scripts/gmpe_test.mjs).
export const LARGER = Math.log(1.1);
export const lnMean = (q, m, rhypo, repi) => q.ln(m, rhypo, repi) - (q.larger ? LARGER : 0);
