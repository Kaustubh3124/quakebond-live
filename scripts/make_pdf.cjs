// Renders the articles to PDF with headless Chromium (Playwright).
// Usage: python3 -m http.server 8765 & node scripts/make_pdf.cjs [base-url]
// Writes paper.pdf (from paper.html) and report.pdf (from report.html).
const { chromium } = require('playwright');
const DOCS = [['paper', 'QuakeBond research paper'], ['report', 'QuakeBond technical report']];
(async () => {
  const base = process.argv[2] || 'http://localhost:8765/';
  const b = await chromium.launch();
  for (const [name, label] of DOCS) {
    const p = await b.newPage({ viewport: { width: 672, height: 1000 } /* A4 width minus margins: figures drawn at print size */ });
    await p.emulateMedia({ media: 'print', colorScheme: 'light' });
    await p.goto(base + name + '.html'); await p.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 30000 }); await p.waitForTimeout(800);
    await p.pdf({ path: name + '.pdf', format: 'A4', margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' }, printBackground: true,
      displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#666">${label} · <span class="pageNumber"></span> / <span class="totalPages"></span></div>` });
    await p.close();
    console.log('wrote', name + '.pdf');
  }
  await b.close();
})();
