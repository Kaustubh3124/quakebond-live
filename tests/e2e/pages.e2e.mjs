// Browser tests of the written pages: figures drawn, links alive, nothing cut off on a phone. Run with: npm run e2e
import test from 'node:test';
import assert from 'node:assert/strict';
import { start } from './server.mjs';

let S; test.before(async () => { S = await start(); }); test.after(() => S?.stop());
const FIGURES = { paper: 10, supplement: 6, guide: 10, journey: 0 }, DESKTOP = { width: 1280, height: 900 }, PHONE = { width: 390, height: 844 };
const drawn = (p) => p.waitForFunction(() => [...document.querySelectorAll('figure[data-fig]')].every((f) => f.querySelector('.plot svg[role=img]')), null, { timeout: 30000 });

for (const [name, n] of Object.entries(FIGURES)) test(`${name}: complete on a desktop and on a phone`, async () => {
  for (const vp of [DESKTOP, PHONE]) {
    const { p, errs } = await S.open(`${name}.html`, vp); await drawn(p);
    const r = await p.evaluate(() => ({
      figures: document.querySelectorAll('figure[data-fig]').length, h1: document.querySelectorAll('h1').length, wide: document.documentElement.scrollWidth - innerWidth, current: document.querySelector('nav a[aria-current], header a[aria-current]')?.getAttribute('href'),
      dead: [...document.querySelectorAll('a[href^="#"]')].filter((a) => !document.getElementById(decodeURIComponent(a.hash.slice(1)))).map((a) => a.hash), text: document.body.innerText,
      // wide tables scroll inside their own box; nothing else may reach past the window or be clipped
      cut: [...document.querySelectorAll('main *')].filter((e) => { const o = getComputedStyle(e).overflowX, b = e.getBoundingClientRect(); return b.width && ((/hidden|clip/.test(o) && !e.closest('svg') && e.scrollWidth > e.clientWidth + 1) || (b.right > innerWidth + 1 && !e.parentElement.closest('.tbl, pre, .eq, svg, math'))); }).map((e) => `${e.tagName}.${e.className}`).slice(0, 5),
    }));
    assert.equal(r.figures, n, 'figures'); assert.equal(r.h1, 1); assert.ok(r.wide <= 0, `${vp.width}px: ${r.wide}px too wide`); assert.equal(r.current, `${name}.html`); assert.deepEqual(r.dead, []); assert.deepEqual(r.cut, [], 'content cut off');
    assert.doesNotMatch(r.text, /undefined|NaN|<<|>>|\\ref|\\cite|QB(START|END)/); assert.deepEqual(errs, []); await p.close();
  }
});

test('files offered for download exist, and the old report leads to the paper', async () => {
  const { p } = await S.open('paper.html'); const files = await p.$$eval('a[href$=".pdf"], a[href$=".zip"]', (a) => [...new Set(a.map((e) => e.getAttribute('href')))].filter((h) => !/^https?:/.test(h))); assert.ok(files.length >= 2);
  for (const f of files) { const r = await fetch(S.base + f); assert.equal(r.status, 200, f); assert.ok((await r.arrayBuffer()).byteLength > 1e5, f); }
  await p.goto(S.base + 'report.html'); await p.waitForURL(/paper\.html$/, { timeout: 10000 }); await p.close();
});
