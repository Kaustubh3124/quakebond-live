// Browser tests of the app: every view renders, reacts and logs no script error. Run with: npm run e2e
import test from 'node:test';
import assert from 'node:assert/strict';
import { start, ready } from './server.mjs';

let S; test.before(async () => { S = await start(); }); test.after(() => S?.stop());
const app = async (viewport) => { const q = await S.open('', viewport); await ready(q.p); return q; };
const text = (p, sel) => p.$eval(sel, (e) => e.innerText);

test('live view structures and prices the nine bonds', async () => {
  const { p, errs } = await app();
  assert.equal(await p.$$eval('#bookTab tbody tr', (r) => r.filter((x) => x.textContent.includes('US$')).length), 9);
  const stats = await text(p, '#statTab'); assert.match(stats, /Abrahamson/); assert.match(stats, /ETAS/);
  const prices = await p.$$eval('#bookTab tbody tr', (r) => r.map((x) => parseFloat(x.cells[1]?.textContent)).filter(Number.isFinite));
  assert.ok(prices.length === 9 && prices.every((v) => v >= 0 && v <= 105), prices.join()); assert.deepEqual(errs, []); await p.close();
});

test('settings switch the ground-motion and aftershock models', async () => {
  const { p, errs } = await app(), use = async (g, c) => { await p.evaluate(() => { document.querySelector('.settings').open = true; }); await p.selectOption('#stGmpe', g); await p.selectOption('#stClust', c); await p.click('#stApply'); await p.waitForTimeout(300); await ready(p); return text(p, '#statTab'); };
  const spread = async () => p.$$eval('#bookTab tbody tr', (r) => r.map((x) => x.innerText).join('\n')), before = await spread();
  assert.match(await use('india', 'rj'), /Sharma[\s\S]*Reasenberg/); assert.notEqual(await spread(), before);
  assert.match(await use('careful', 'etas'), /Sharma[^\n]*within 100 km/); assert.match(await use('alt', 'etas'), /Boore/); await p.evaluate(() => localStorage.clear()); assert.deepEqual(errs, []); await p.close();
});

test('replay: the 2011 Sikkim earthquake writes the Gangtok bond down', async () => {
  const { p, errs } = await app(); await p.click('#mReplay'); await p.selectOption('#rpPreset', 'sikkim'); await p.waitForTimeout(300); await ready(p);
  await p.$eval('#rpScrub', (e) => { e.value = 1000; e.dispatchEvent(new Event('input')); }); await p.waitForTimeout(500);
  const t = await text(p, '#pxTitle'); assert.match(t, /Gangtok/); assert.ok(parseFloat(t.split(':')[1]) < 50, t); assert.deepEqual(errs, []); await p.close();
});

test('risk lab: triggers under the right and a wrong model, book risk, designer', async () => {
  const { p, errs } = await app(), done = () => p.waitForFunction(() => document.querySelectorAll('#brTab tbody tr').length >= 9, null, { timeout: 90000 });
  await done(); const right = await text(p, '#brTab'); assert.match(right, /Station \+ model map/);
  await p.selectOption('#brWorld', 'india'); await p.waitForFunction((t) => { const e = document.getElementById('brTab'); return e.innerText !== t && e.querySelectorAll('tbody tr').length >= 9; }, right, { timeout: 90000 });
  assert.match(await text(p, '#brNote'), /Published Indian|Indian/);
  await p.click('#t-book'); assert.match(await text(p, '#rkKpis'), /VaR 99%/);
  await p.click('#t-design'); await p.click('#dsForm button[type=submit]'); await p.waitForSelector('#dsOut .verdict', { timeout: 90000 }); assert.deepEqual(errs, []); await p.close();
});

test('research tab draws every figure and table, and switches replay', async () => {
  const { p, errs } = await app(); await p.click('#t-research'); await p.waitForFunction(() => { const f = [...document.querySelectorAll('#rsOut figure')]; return f.length >= 6 && f.every((e) => e.querySelector('.plot svg[role=img]')); }, null, { timeout: 30000 });
  assert.ok((await p.$$('#rsOut table')).length >= 8); assert.doesNotMatch(await text(p, '#rsOut'), /undefined|NaN/);
  const a = await p.$eval('#rsChart', (e) => e.innerHTML); await p.selectOption('#rsReplay', 'kashmir'); await p.waitForTimeout(200); assert.notEqual(await p.$eval('#rsChart', (e) => e.innerHTML), a); assert.deepEqual(errs, []); await p.close();
});

test('phone layout does not scroll sideways', async () => {
  const { p } = await app({ width: 390, height: 844 }); await p.click('#t-research'); await p.waitForTimeout(1500); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390); await p.close();
});
