// Every published ground-motion model in js/gmm.js against values computed by the OpenQuake engine
// (tests/gmm_openquake.json, written by scripts/gmm_reference.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as G from '../js/gmm.js';

const D = JSON.parse(fs.readFileSync(new URL('./gmm_openquake.json', import.meta.url)));
// Largest absolute difference (ln units) over every row and intensity measure.
const worst = (key, f) => Math.max(...D[key].flatMap((r) => r.im.map((s, i) => { const [ln, sig] = f(r, G.IMS.indexOf(s)); return Math.max(Math.abs(ln - r.ln[i]), sig == null ? 0 : Math.abs(sig - r.sig[i])); })));
const ok = (key, tol, f) => test(`${key} agrees with OpenQuake to ${tol} ln units`, () => { const w = worst(key, f); assert.ok(w <= tol, `largest difference ${w}`); });

ok('ask14', 2e-3, (r, im) => [G.askRock(r.mag, r.rrup, r.ztor, { mech: G.mechOf(r.rake), im }), G.askSigma(r.mag, im).sigma]);
ok('parker20_slab', 2e-3, (r, im) => [G.parkerSlab(r.mag, r.rrup, r.hypo_depth, { im }), G.parkerSigma(r.rrup, im).sigma]);
for (const [key, region] of [['bssa14', 'global'], ['bssa14_china_turkey', 'ct']]) {
  ok(key, 1e-2, (r, im) => { const o = { mech: G.mechOf(r.rake), region }; return [G.bssaRock(r.mag, r.rjb, { ...o, im }) + G.bssaSite(r.vs30, Math.exp(G.bssaRock(r.mag, r.rjb, o)), im), G.bssaSigma(r.mag, r.rjb, im, r.vs30).sigma]; });
}
ok('bchydro_slab', 1e-3, (r, im) => [G.slab(r.mag, r.rhypo, r.hypo_depth, { vs30: r.vs30, im }), G.SLAB_SIGMA.sigma]);
for (const q of ['wc', 'south', 'koyna']) ok(`ri07_${q}`, 1e-2, (r, im) => [G.peninsula(r.mag, r.rhypo, q, im), im ? null : G.peninsulaSigma(q)]);
ok('aa13', 1.5e-2, (r, im) => [G.atkinsonAdams(r.mag, r.repi, { im }), G.atkinsonAdamsSigma(im)]);
ok('somerville09', 2e-3, (r, im) => [G.somerville(r.mag, r.rjb, { im }), G.somervilleSigma(im)]);
ok('sharma09', 1e-3, (r) => [G.sharma(r.mag, r.rjb, G.mechOf(r.rake), r.vs30 > 760), G.SHARMA09.sigma * Math.LN10]);
ok('gupta10', 1e-3, (r) => [G.gupta(r.mag, r.rrup, r.hypo_depth), G.GUPTA10.sigma * Math.LN10]);

// The engine could be wrong as well, so this model is also compared with the figure of its own authors.
test('sharma09 agrees with the curves printed in the original paper to 0.5%', () => {
  const { points } = JSON.parse(fs.readFileSync(new URL('./sharma2009_fig6.json', import.meta.url))), off = points.map(([rock, ss, m, rjb, a]) => Math.abs((Math.exp(G.sharma(m, rjb, ss ? 'ss' : 'rs', !!rock)) * 9.80665) / a - 1)).sort((x, y) => x - y);
  assert.equal(points.length, 72); assert.ok(off.at(-1) < 0.005, `largest difference ${off.at(-1)}`); assert.ok(off[36] < 0.0015, `median difference ${off[36]}`);
});
