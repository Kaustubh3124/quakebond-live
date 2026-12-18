// Exports the paper's figures to latex/figures/*.png (3x resolution, light theme), drawn by the
// same chart code as the website. Usage: python3 -m http.server 8765 & node scripts/latex_figs.cjs
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  fs.mkdirSync('latex/figures', { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 760, height: 1000 }, deviceScaleFactor: 3, colorScheme: 'light' });
  await p.goto((process.argv[2] || 'http://localhost:8765/') + 'paper.html');
  await p.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 30000 }); await p.waitForTimeout(800);
  const boxes = await p.evaluate(() => [...document.querySelectorAll('[data-fig]')].map((el) => {
    // The figure plus the legend rows drawn after it.
    let r = el.getBoundingClientRect(), top = r.top + scrollY, bottom = r.bottom + scrollY, n = el.nextElementSibling;
    while (n && n.classList.contains('legend')) { bottom = n.getBoundingClientRect().bottom + scrollY; n = n.nextElementSibling; }
    return { name: el.dataset.fig, x: r.left - 4, y: top - 4, width: r.width + 8, height: bottom - top + 8 };
  }));
  for (const { name, ...clip } of boxes) { await p.screenshot({ path: `latex/figures/${name}.png`, clip, fullPage: true }); console.log('figure', name); }
  await b.close();
})();
