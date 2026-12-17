// Renders report.html to report.pdf with headless Chromium (Playwright).
// Usage: python3 -m http.server 8765 & node scripts/make_pdf.cjs [url]
const { chromium } = require('playwright');
(async () => {
  const url = process.argv[2] || 'http://localhost:8765/report.html';
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 672, height: 1000 } /* A4 width minus margins: figures drawn at print size */ });
  await p.emulateMedia({ media: 'print', colorScheme: 'light' });
  await p.goto(url); await p.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 30000 }); await p.waitForTimeout(800);
  await p.pdf({ path: 'report.pdf', format: 'A4', margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' }, printBackground: true,
    displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#666">QuakeBond research report · <span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
  await b.close();
})();
