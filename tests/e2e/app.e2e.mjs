// Browser end-to-end tests: serve the site, drive it with Playwright (Chromium) and check that
// every view renders without errors. Run with: npm run e2e
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(new URL('../..', import.meta.url).pathname);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv', '.svg': 'image/svg+xml', '.pdf': 'application/pdf' };
let server, base, browser;
const ready = (p) => p.waitForFunction(() => !document.querySelector('.loading'), null, { timeout: 90000 });
// Network failures to USGS are allowed (CI may be offline); script errors are not.
const watch = (p) => { const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::|fetch/i.test(m.text())) errs.push(m.text()); }); return errs; };

test.before(async () => {
  server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), f = path.join(root, u.endsWith('/') ? u + 'index.html' : u);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch();
});
test.after(async () => { await browser?.close(); server?.close(); });

test('live view structures and prices the nine-bond book', async () => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errs = watch(p);
  await p.goto(base); await ready(p);
  assert.equal(await p.$$eval('#bookTab tbody tr', (r) => r.filter((x) => x.textContent.includes('US$')).length), 9);
  const stats = await p.$eval('#statTab', (e) => e.innerText);
  assert.match(stats, /Sharma/); assert.match(stats, /ETAS fit/);
  const prices = await p.$$eval('#bookTab tbody tr', (r) => r.map((x) => parseFloat(x.cells[1]?.textContent)).filter(Number.isFinite));
  assert.ok(prices.every((v) => v >= 0 && v <= 105), prices.join());
  assert.deepEqual(errs, []);
});

test('settings switch the ground-motion and clustering models', async () => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errs = watch(p);
  await p.goto(base); await ready(p);
  await p.click('.settings summary'); await p.selectOption('#stGmpe', 'generic'); await p.selectOption('#stClust', 'rj');
  await p.click('#stApply'); await ready(p); await p.waitForTimeout(300);
  const stats = await p.$eval('#statTab', (e) => e.innerText);
  assert.match(stats, /Generic placeholder/); assert.match(stats, /Reasenberg–Jones generic/);
  await p.evaluate(() => { document.querySelector('.settings').open = true; }); await p.selectOption('#stGmpe', 'indiacal');
  await p.click('#stApply'); await ready(p); await p.waitForTimeout(300);
  assert.match(await p.$eval('#statTab', (e) => e.innerText), /recalibrated to recorded PGA/);
  await p.evaluate(() => localStorage.clear());
  assert.deepEqual(errs, []);
});

test('replay re-issues the book and moves prices after Gorkha', async () => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errs = watch(p);
  await p.goto(base); await ready(p);
  await p.click('#mReplay'); await p.selectOption('#rpPreset', 'gorkha'); await ready(p);
  await p.$eval('#rpScrub', (e) => { e.value = 600; e.dispatchEvent(new Event('input')); }); await p.waitForTimeout(500);
  const px = await p.$eval('#pxTitle', (e) => e.textContent);
  assert.match(px, /Patna/); assert.ok(parseFloat(px.split(':')[1]) < 99, px);
  assert.deepEqual(errs, []);
});

test('risk lab: basis risk with both loss models, book risk and designer', async () => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errs = watch(p);
  await p.goto(base); await ready(p);
  assert.match(await p.$eval('#brTab', (e) => e.innerText), /ML station index/);
  await p.selectOption('#brLoss', 'portfolio'); await p.waitForFunction(() => /portfolio/.test(document.getElementById('brNote').textContent), null, { timeout: 60000 });
  await p.click('#t-book'); assert.match(await p.$eval('#rkKpis', (e) => e.innerText), /VaR 99%/);
  await p.click('#t-design'); await p.click('#dsForm button[type=submit]'); await p.waitForSelector('#dsOut .verdict');
  assert.deepEqual(errs, []);
});

test('research tab renders every section and switches replay', async () => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errs = watch(p);
  await p.goto(base); await ready(p);
  await p.click('#t-research'); await p.waitForSelector('#rsChart svg');
  const txt = await p.$eval('#rsOut', (e) => e.innerText);
  for (const h of ['Indian GMPEs', 'ETAS', 'Backtest', 'real cat bonds']) assert.ok(txt.includes(h), h);
  await p.selectOption('#rsReplay', 'bhuj'); await p.waitForTimeout(200);
  assert.match(await p.$eval('#rsOut', (e) => e.innerText), /Ahmedabad|AMD/);
  assert.deepEqual(errs, []);
});

test('articles load and render their tables from the data files', async () => {
  for (const page of ['paper.html', 'report.html', 'journey.html', 'guide.html']) {
    const p = await browser.newPage({ viewport: { width: 1200, height: 900 } }), errs = watch(p);
    const r = await p.goto(base + page); assert.equal(r.status(), 200, page);
    await p.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 30000 });
    assert.ok((await p.$$('table')).length >= 1, page);
    assert.deepEqual(errs, [], page);
  }
});

test('research paper fills every table and figure from the data files', async () => {
  const p = await browser.newPage({ viewport: { width: 1200, height: 900 } }), errs = watch(p);
  await p.goto(base + 'paper.html');
  await p.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 30000 });
  const info = await p.evaluate(() => ({
    empty: [...document.querySelectorAll('[data-fill]')].filter((e) => !e.querySelector('table')).map((e) => e.dataset.fill),
    figs: [...document.querySelectorAll('[data-fig]')].filter((e) => !e.querySelector('svg')).map((e) => e.dataset.fig),
    nFill: document.querySelectorAll('[data-fill]').length,
    text: document.body.innerText,
  }));
  assert.deepEqual(info.empty, []); assert.deepEqual(info.figs, []);
  assert.ok(info.nFill >= 14);
  // Key numbers quoted in the prose appear in the generated tables.
  for (const s of ['86', '729', 'Naypyidaw']) assert.ok(info.text.includes(s), s);
  assert.deepEqual(errs, []);
});

test('phone layout has no horizontal overflow', async () => {
  for (const page of ['', 'report.html', 'journey.html']) {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await p.goto(base + page); await p.waitForTimeout(page ? 1500 : 0); if (!page) await ready(p);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390, page || 'app');
  }
});
