// Published ground-motion models for PGA and 5%-damped SA at 0.3, 0.6 and 1.0 s.
// Nothing in this file is fitted here. Coefficients are the published ones as tabulated in OpenQuake
// hazardlib, and tests/model.test.mjs checks every model against values computed by OpenQuake itself
// (tests/gmm_openquake.json). All functions return natural logs; motions are in g.
import * as AA from './aa13.js';
export const IMS = ['PGA', 'SA(0.3)', 'SA(0.6)', 'SA(1.0)'];

// ---------- Boore, Stewart, Seyhan & Atkinson (2014, Earthquake Spectra 30:1057): active crust ----------
// Columns: e0 e1 e2 e3 e4 e5 e6 Mh c1 c2 c3 h dc3(China/Turkey) c Vc f4 f5 R1 R2 DfR DfV phi1 phi2 tau1 tau2
const B = [
  [.4473, .4856, .2459, .4539, 1.431, .05053, -.1662, 5.5, -1.134, .1917, -.008088, 4.5, .002858, -.6, 1500, -.15, -.00701, 110, 270, .1, .07, .695, .495, .398, .348],
  [1.2217, 1.2401, 1.0246, 1.2653, .95676, -.1959, -.092855, 6.14, -1.0948, .13388, -.005475, 4.93, .002196, -.84165, 1308.47, -.21912, -.0067, 103.15, 268.59, .138, .05, .675, .561, .363, .229],
  [.84165, .86715, .63875, .87351, 1.1336, -.23128, .062667, 6.2, -1.1615, .11671, -.00261, 5.48, .002452, -1.0012, 1184.93, -.1583, -.00773, 105.83, 264.83, .106, .071, .605, .607, .424, .235],
  [.3932, .4218, .207, .4124, 1.5004, -.18983, .17895, 6.2, -1.193, .10248, -.00121, 5.74, .002921, -1.05, 1109.95, -.10521, -.00844, 116.39, 270, .098, .02, .553, .625, .498, .298],
];
// Fault mechanism from rake: strike-slip within 30 degrees of horizontal slip, else reverse / normal; null = unknown.
export const mechOf = (rake) => (rake == null ? 'u' : Math.abs(rake) <= 30 || 180 - Math.abs(rake) <= 30 ? 'ss' : rake > 0 ? 'rs' : 'ns');
const MECH = { u: 0, ss: 1, ns: 2, rs: 3 };
// Median on Vs30 = 760 m/s rock. region 'ct' applies the published China/Turkey anelastic adjustment, 'global' none.
export function bssaRock(M, rjb, { mech = 'u', region = 'ct', im = 0 } = {}) {
  const c = B[im], d = M - c[7], src = c[MECH[mech]] + (d <= 0 ? c[4] * d + c[5] * d * d : c[6] * d), r = Math.hypot(rjb, c[11]);
  return src + (c[8] + c[9] * (M - 4.5)) * Math.log(r) + (c[10] + (region === 'ct' ? c[12] : 0)) * (r - 1);
}
// Site amplification relative to 760 m/s, linear plus nonlinear. pgaRock: median rock PGA (g) of the same event and path.
export function bssaSite(vs30, pgaRock, im = 0) {
  if (vs30 === 760) return 0;
  const c = B[im];
  const f2 = c[15] * (Math.exp(c[16] * (Math.min(vs30, 760) - 360)) - Math.exp(c[16] * 400));
  return c[13] * Math.log(Math.min(vs30, c[14]) / 760) + f2 * Math.log((pgaRock + 0.1) / 0.1);
}
export function bssaSigma(M, rjb, im = 0, vs30 = 760) {
  const c = B[im], w = Math.min(1, Math.max(0, M - 4.5));
  let phi = c[21] + (c[22] - c[21]) * w;
  if (rjb > c[17]) phi += rjb > c[18] ? c[19] : c[19] * Math.log(rjb / c[17]) / Math.log(c[18] / c[17]);
  if (vs30 < 300) phi -= vs30 <= 225 ? c[20] : c[20] * Math.log(300 / vs30) / Math.log(300 / 225);
  const tau = c[23] + (c[24] - c[23]) * w;
  return { tau, phi, sigma: Math.hypot(tau, phi) };
}

// ---------- Abrahamson, Silva & Kamai (2014, Earthquake Spectra 30:1025), "ASK14": active crust ----------
// Columns: vlin b a1 a6 a8 a10 a15 a17 phi(M<4) phi(M>6). The 0.6 s row is interpolated between the published 0.5 and
// 0.75 s rows, as OpenQuake does. Constant at these periods: M1 6.75, a2 -.79, a3 .275, a4 -.1, a5 -.41, a12 -.1, c4 4.5.
const A = [
  [660, -1.47, .587, 2.154, -.015, 1.735, 1.1, -.0072, .754, .52],
  [430, -2.76, 1.712, 2.338, -.045, 3.25, 1.03, -.0064, .74, .58],
  [335.503, -3.68993, 1.44869, 2.61431, -.0784898, 4.5849, .768054, -.00288524, .655765, .606745],
  [330, -3.5, 1.043, 2.763, -.11, 4.3, .57, -.0025, .609, .63],
];
// Median on 760 m/s rock with average basin depth, off the hanging wall. ztor: depth to the top of the rupture, km.
export function askRock(M, rrup, ztor, { mech = 'u', im = 0 } = {}) {
  const c = A[im], m = Math.max(M, 5), d = m - 6.75, R = Math.hypot(rrup, M > 5 ? 4.5 : M < 4 ? 1 : 4.5 - 3.5 * (5 - M));
  const src = c[2] + (d >= 0 ? -.41 : -.1) * d + c[4] * (8.5 - m) ** 2 + (M < 5 ? c[3] * (M - 5) : 0) + (-.79 + .275 * d) * Math.log(R) + c[7] * rrup;
  return src - (mech === 'ns' ? .1 * Math.min(1, Math.max(0, M - 4)) : 0) + c[6] * Math.min(1, ztor / 20) + (c[5] + 1.5 * c[1]) * Math.log(760 / c[0]);
}
export function askSigma(M, im = 0) {
  const c = A[im], phi = c[8] + (c[9] - c[8]) * Math.min(1, Math.max(0, (M - 4) / 2)), tau = .47 - .11 * Math.min(1, Math.max(0, (M - 5) / 2));
  return { tau, phi, sigma: Math.hypot(tau, phi) };
}

// ---------- Parker, Stewart, Boore, Atkinson & Hassani (2022, Earthquake Spectra 38:456), "PSBAH": in-slab, global ----------
// Columns: c0 c1 c4 c5 c6 a0 m d tau phi1^2 phi2^2. The 0.6 s row is interpolated as above. Vs30 = 760 m/s is its reference.
const P = [
  [9.907, -2.543, 1.84, -.05, .4, -.00255, .0314, .3004, .48, .396, .565],
  [10.669, -2.528, 1.884, -.082, .565, -.00255, .0323, .2719, .492, .436, .584],
  [9.24535, -2.36332, 1.884, -.106745, .601745, -.00235215, .028196, .236734, .492, .436993, .492463],
  [8.067, -2.267, 1.884, -.134, .625, -.00187, .0231, .1969, .492, .43, .43],
];
export function parkerSlab(M, rrup, depth, { im = 0 } = {}) {
  const c = P[im], d = M - 7.6, h = 35 * 10 ** (Math.min(0, d) * Math.log10(35 / 3.12) / 3.6), R = Math.hypot(rrup, h);
  return c[0] + c[1] * Math.log(R) + .1 * M * Math.log(R / Math.hypot(1, h)) + c[5] * R + (d > 0 ? c[4] * d : c[2] * d + c[3] * d * d)
    + c[6] * (Math.min(67, Math.max(20, depth)) - 67) + c[7];
}
export function parkerSigma(rrup, im = 0) {
  const c = P[im], phi = Math.sqrt(c[9] + (c[10] - c[9]) * Math.min(1, Math.max(0, Math.log(rrup / 200) / Math.log(2.5))));
  return { tau: c[8], phi, sigma: Math.hypot(c[8], phi) };
}

// ---------- Abrahamson, Gregor & Addo (2016, Earthquake Spectra 32:23), "BC Hydro": in-slab, forearc ----------
// Columns: vlin b th1 th2 th6 th10 th11 th12 th13 th14
const S = [
  [865.1, -1.186, 4.2203, -1.35, -.0012, 3.12, .013, .98, -.0135, -.4],
  [587.1, -2.518, 4.7945, -1.28, -.0027, 2.59, .0128, 2.348, -.0183, -.28],
  [430.3, -2.599, 3.6055, -.99, -.005, 1.7, .0124, 2.273, -.0256, -.16],
  [400, -1.955, 2.7981, -.85, -.0062, 1.1, .0114, 1.47, -.0363, -.07],
];
const SK = { n: 1.18, c: 1.88, th3: .1, th4: .9, c4: 10, th9: .4, C1: 7.8, dC1: -.3 };
function slabBase(M, rhypo, depth, im) {
  const c = S[im], m0 = SK.C1 + SK.dC1;
  return c[2] + SK.th4 * SK.dC1 + (M > m0 ? 0 : SK.th4 * (M - m0)) + c[8] * (10 - M) ** 2
    + (c[3] + c[9] + SK.th3 * (M - SK.C1)) * Math.log(rhypo + SK.c4 * Math.exp((M - 6) * SK.th9)) + c[4] * rhypo + c[5]
    + c[6] * (Math.min(depth, 120) - 60);
}
export function slab(M, rhypo, depth, { vs30 = 760, im = 0 } = {}) {
  const c = S[im], p = S[0], base = slabBase(M, rhypo, depth, im), a = Math.min(vs30, 1000) / c[0];
  if (vs30 >= c[0]) return base + (c[7] + c[1] * SK.n) * Math.log(a);
  const p1000 = Math.exp((im ? slabBase(M, rhypo, depth, 0) : base) + (p[7] + p[1] * SK.n) * Math.log(1000 / p[0]));
  return base + c[7] * Math.log(a) - c[1] * Math.log(p1000 + SK.c) + c[1] * Math.log(p1000 + SK.c * a ** SK.n);
}
export const SLAB_SIGMA = { tau: .43, phi: .6, sigma: .74 };

// ---------- Raghukanth & Iyengar (2007, J. Earth Syst. Sci. 116:199): stable peninsula, NEHRP site class B ----------
const RI = {
  wc: [[1.7236, .9453, -.0725, .0064, .3439], [1.6827, 1.1852, -.1854, .0029, .2575], [1.0376, 1.4605, -.2848, .0017, .2398], [.4115, 1.701, -.3287, .001, .2215]],
  south: [[1.7816, .9205, -.0673, .0035, .3136], [1.6832, 1.183, -.1846, .0021, .2563], [1.0361, 1.4571, -.283, .0015, .2386], [.4087, 1.6955, -.3255, .0012, .2194]],
  koyna: [[1.7615, .9325, -.0706, .0086, .3292], [1.6781, 1.1848, -.1853, .0059, .2586], [1.0331, 1.4603, -.2845, .0048, .2407], [.4082, 1.701, -.3284, .0041, .2224]],
};
const RI_B = [[.49, .08], [.76, .02], [.69, .02], [.62, .11]]; // site class B: a2, sigma
export function peninsula(M, rhypo, region = 'wc', im = 0) {
  const c = RI[region][im], R = Math.max(1, rhypo), d = M - 6;
  return c[0] + c[1] * d + c[2] * d * d - Math.log(R) - c[3] * R + RI_B[im][0];
}
export const peninsulaSigma = (region, im = 0) => Math.hypot(RI[region][im][4], RI_B[im][1]);

// ---------- Atkinson & Adams (2013, Can. J. Civ. Eng. 40:988): stable crust, eastern Canada ----------
// Central branch of the 2015 Canadian hazard model, the average of five published models. It works with epicentral
// distance and has the average effect of a finite rupture built in. Read from a table, linear in magnitude and in
// ln(distance + 5 km).
const LD = AA.DIST.map((d) => Math.log(d + 5));
const between = (v, x) => { let i = 0; while (i < v.length - 2 && v[i + 1] <= x) i++; return [i, Math.min(1.5, Math.max(0, (x - v[i]) / (v[i + 1] - v[i])))]; };
export function atkinsonAdams(M, repi, { im = 0 } = {}) {
  const [i, u] = between(AA.MAGS, M), [j, w] = between(LD, Math.log(repi + 5)), n = LD.length, T = AA.LN[im], at = (a) => T[a * n + j] + (T[a * n + j + 1] - T[a * n + j]) * w;
  return at(i) + (at(i + 1) - at(i)) * u;
}
export const atkinsonAdamsSigma = (im = 0) => AA.SIGMA[im];

// ---------- Somerville et al. (2009, report to Geoscience Australia), non-cratonic Australia: stable crust ----------
// Columns: c1 c2 c3 c4 c5 c6 c7 c8 sigma. Written for Vs30 = 865 m/s; moved to 760 m/s with the BSSA14 linear site term.
const N = [
  [1.0378, -.0397, -.7943, .1445, -.00618, -.7254, -.0359, -.0973, .5685],
  [1.80526, -.268865, -.731861, .134816, -.00606218, -.664253, -.174088, -.143253, .570784],
  [1.98949, -.799003, -.718794, .113576, -.00537121, -.597517, -.49322, -.320732, .58006],
  [1.6038, -.478, -.8695, .0732, -.00569, -.4159, .0636, -.3373, .6269],
];
export function somerville(M, rjb, { im = 0 } = {}) {
  const c = N[im], d = M - 6.4, R = Math.hypot(rjb, 6), R1 = Math.hypot(50, 6);
  return c[0] + (d < 0 ? c[1] : c[6]) * d + c[3] * d * Math.log(R) + c[4] * rjb + c[7] * (8.5 - M) ** 2
    + (rjb < 50 ? c[2] * Math.log(R) : c[2] * Math.log(R1) + c[5] * Math.log(R / R1)) - B[im][13] * Math.log(865 / 760);
}
export const somervilleSigma = (im = 0) => N[im][8];

// ---------- Sharma, Douglas, Bungum & Kotadia (2009, J. Earthq. Eng. 13:1191): Himalaya and Zagros, active crust ----------
// Published for spectral accelerations from 0.04 to 2.5 s, without a row for PGA. PGA is taken as the value at 0.04 s, as in
// OpenQuake and as the authors do in their figures 11-13. b5 belongs to rock; without it the model describes soil.
export const SHARMA09 = { b1: 1.017, b2: .1046, b3: -1.007, b4: 15, b5: -.0735, b6: -.3068, sigma: .3227 };
// mech 'rs' = published reverse-faulting form; 'ss'/'ns' add b6 (other mechanisms); 'u' takes half of it.
export function sharma(M, rjb, mech = 'rs', rock = true) {
  const c = SHARMA09, k = mech === 'rs' ? 0 : mech === 'u' ? .5 : 1;
  return (c.b1 + c.b2 * M + c.b3 * Math.log10(Math.hypot(rjb, c.b4)) + (rock ? c.b5 : 0) + k * c.b6) * Math.LN10 - Math.log(9.80665);
}

// ---------- Gupta (2010, Soil Dyn. Earthq. Eng. 30:368): in-slab, Indo-Burma, PGA on rock (NEHRP class B) ----------
// The form and all terms but the constant are those of Atkinson & Boore (2003).
export const GUPTA10 = { c1: .4598, c2: .6909, c3: .0113, c4: -.00202, sigma: .347 };
export function gupta(M, rrup, depth) {
  const c = GUPTA10, m = Math.min(M, 8), R = Math.hypot(rrup, .00724 * 10 ** (.507 * m));
  return (c.c1 + c.c2 * m + c.c3 * Math.min(depth, 100) + c.c4 * R - 10 ** (.301 - .01 * m) * Math.log10(R)) * Math.LN10 - Math.log(980.665);
}

// ---------- PGA to felt intensity ----------
// Published conversions from y = log10(PGA in cm/s2) to intensity. The global one is used. On pairs of an Indian record and a
// felt report it is right on average, while the Californian one, used until 29 December 2026, is 0.6 units too low (`pairs` in
// scripts/gmpe_test.mjs).
const bend = (a1, b1, at, a2, b2) => (y) => (y <= at ? a1 + b1 * y : a2 + b2 * y);
export const GMICE = {
  global: { name: 'Caprio et al. 2015', region: 'global', f: bend(2.27, 1.647, 1.6, -1.361, 3.822) }, // BSSA 105:1476
  california: { name: 'Worden et al. 2012', region: 'California', f: (y) => (y <= .14 ? 1.71 + 2.08 * y : bend(1.78, 1.55, 1.57, -1.6, 3.7)(y)) }, // BSSA 102:204
  himalaya: { name: 'Panjamani et al. 2016', region: 'Himalaya', f: (y) => .142 + 3.233 * y }, // BSSA 106:1672
  china: { name: 'Tian et al. 2021', region: 'China', f: (y) => .554 + 2.906 * y }, // Shock and Vibration 2021:5530862
  iran: { name: 'Ahmadzadeh et al. 2020', region: 'Iran', f: (y) => -.58 + 3.47 * y }, // Pure Appl. Geophys. 177:5435
};
export const pgaToMmi = (lnPga, relation = 'global') => Math.min(10, Math.max(1, GMICE[relation].f(Math.log10(Math.exp(lnPga) * 980.665))));

// ---------- correlation of residuals ----------
// Between periods: Baker & Jayaram (2008, Earthquake Spectra 24:299); PGA is taken as T = 0.01 s.
export function rhoPeriod(t1, t2) {
  const a = Math.max(.01, Math.min(t1, t2)), b = Math.max(.01, t1, t2);
  if (b - a < 1e-10) return 1;
  const c1 = 1 - Math.cos(Math.PI / 2 - .366 * Math.log(b / Math.max(a, .109)));
  const c2 = b < .2 ? 1 - .105 * (1 - 1 / (1 + Math.exp(100 * b - 5))) * ((b - a) / (b - .0099)) : 0;
  const c3 = b < .109 ? c2 : c1, c4 = c1 + .5 * (Math.sqrt(c3) - c3) * (1 + Math.cos(Math.PI * a / .109));
  return b < .109 ? c2 : a > .109 ? c1 : b < .2 ? Math.min(c2, c4) : c4;
}
// Within-event, between sites h km apart: Jayaram & Baker (2009, EESD 38:1687). clustered: Vs30 values cluster in space.
export const spatialRange = (T, clustered = false) => (T >= 1 ? 22 + 3.7 * T : clustered ? 40.7 - 15 * T : 8.5 + 17.2 * T);
export const rhoSpace = (h, T = 0, clustered = false) => Math.exp(-3 * h / spatialRange(T, clustered));
