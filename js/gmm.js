// Published ground-motion models for PGA and 5%-damped SA at 0.3, 0.6 and 1.0 s.
// Nothing in this file is fitted here. Coefficients are the published ones as tabulated in OpenQuake
// hazardlib, and tests/model.test.mjs checks every model against values computed by OpenQuake itself
// (tests/gmm_openquake.json). All functions return natural logs; motions are in g.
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

// ---------- Sharma, Douglas, Bungum & Kotadia (2009, J. Earthq. Eng. 13:1191): Himalaya and Zagros, PGA ----------
export const SHARMA09 = { b1: 1.017, b2: .1046, b3: -1.007, b4: 15, b6: -.3068, sigma: .3227 };
// mech 'rs' = published reverse-faulting form; 'ss'/'ns' add b6 (other mechanisms); 'u' takes half of it.
export function sharma(M, rjb, mech = 'rs') {
  const c = SHARMA09, k = mech === 'rs' ? 0 : mech === 'u' ? .5 : 1;
  return (c.b1 + c.b2 * M + c.b3 * Math.log10(Math.hypot(rjb, c.b4)) + k * c.b6) * Math.LN10 - Math.log(9.80665);
}

// ---------- PGA to felt intensity: Worden, Gerstenberger, Rhoades & Wald (2012, BSSA 102:204) ----------
export function pgaToMmi(lnPga, M, R) {
  const y = Math.log10(Math.exp(lnPga) * 980.665), b = y <= .14 ? 1.71 + 2.08 * y : y <= 1.57 ? 1.78 + 1.55 * y : -1.6 + 3.7 * y;
  const adj = M == null ? 0 : -.91 + 1.02 * Math.log10(Math.min(300, Math.max(10, R))) - .17 * Math.min(7.3, Math.max(3, M));
  return Math.min(10, Math.max(1, b + adj));
}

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
