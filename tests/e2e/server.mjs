// Serves the repository on a free port and opens pages in Chromium for the browser tests.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(new URL('../..', import.meta.url).pathname);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv', '.svg': 'image/svg+xml', '.pdf': 'application/pdf' };

export async function start() {
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), f = path.join(root, u.endsWith('/') ? u + 'index.html' : u);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`, browser = await chromium.launch();
  return {
    base, stop: async () => { await browser.close(); server.close(); },
    // Opens a page and records script errors. Failed requests to USGS are allowed: the tests must pass offline.
    open: async (url = '', viewport = { width: 1440, height: 1000 }) => {
      const p = await browser.newPage({ viewport }), errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::|fetch/i.test(m.text())) errs.push(m.text()); });
      const r = await p.goto(base + url); if (r.status() !== 200) throw new Error(`${url}: ${r.status()}`); return { p, errs };
    },
  };
}
export const ready = (p) => p.waitForFunction(() => !document.querySelector('.loading'), null, { timeout: 90000 });
