// Draws the figures of the paper and the supplement as vector PDF (latex/figures/*.pdf), with the same code as the website.
// Run: node scripts/figures.mjs [names…]   (without names: every figure used in docs/src/*.tex)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FIGS, NEEDS } from '../js/figures.js';
import { FILES } from '../js/tables.js';

const { chromium } = createRequire(import.meta.url)('playwright'), root = path.resolve(new URL('..', import.meta.url).pathname), out = path.join(root, 'latex/figures'), FULL = 605, WIDTH = { map: 400 }; // pixels at 96 dpi: 605 = 160 mm, the text width of the manuscript
const used = fs.readdirSync(path.join(root, 'docs/src')).filter((f) => f.endsWith('.tex')).flatMap((f) => [...fs.readFileSync(path.join(root, 'docs/src', f), 'utf8').matchAll(/figures\/(\w+)/g)].map((m) => m[1]));
const names = process.argv.length > 2 ? process.argv.slice(2) : [...new Set(used)], css = fs.readFileSync(path.join(root, 'css/article.css'), 'utf8');
const data = (keys) => Object.fromEntries(keys.map((k) => [k, JSON.parse(fs.readFileSync(path.join(root, `data/${FILES[k] || k}.json`)))]));
fs.mkdirSync(out, { recursive: true });
if (process.argv.length === 2) for (const f of fs.readdirSync(out)) if (!names.includes(f.replace(/\.pdf$/, ''))) fs.unlinkSync(path.join(out, f)); // figures no longer used
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: FULL, height: 800 } });
for (const n of names) {
  const W = WIDTH[n] || FULL, r = FIGS[n](data(NEEDS[n]), W);
  await p.setContent(`<!doctype html><html data-theme="light"><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600&display=swap" rel="stylesheet"><style>${css} @page{margin:0} html,body{margin:0;padding:0;background:#fff} body{font-size:12px;line-height:1.3} .plot .legend{margin:0 0 6px;font-size:12px}</style><body><div class="plot" style="width:${W}px">${r.legend}${r.svg}</div>`, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready); const h = Math.ceil(await p.$eval('.plot', (e) => e.getBoundingClientRect().height)) + 1;
  await p.pdf({ path: path.join(out, `${n}.pdf`), width: `${W}px`, height: `${h}px`, printBackground: true, pageRanges: '1' }); console.log('figure', n, `${W}×${h}`);
}
await b.close();
