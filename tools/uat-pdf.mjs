// Prints the client's trial scripts (docs/uat/*.html) to A4 PDFs next to them.
// Usage, from the repo root: node tools/uat-pdf.mjs
// Uses the Chromium that Inventory's Playwright installed. The computer needs a Bangla font (Windows has Nirmala UI).
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const { chromium } = createRequire(resolve(root, 'inventory/client/package.json'))('@playwright/test');

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const app of ['inventory', 'engineering']) {
    const file = resolve(root, 'docs/uat', app);
    await page.goto(pathToFileURL(`${file}.html`).href);
    await page.pdf({
      path: `${file}.pdf`,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;font-size:8px;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
    console.log(`docs/uat/${app}.pdf`);
  }
} finally {
  await browser.close();
}
