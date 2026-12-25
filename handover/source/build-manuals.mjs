// Writes the two Bangla user manuals as PDFs. From the repo root: node handover/source/build-manuals.mjs
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import inventory from './manual-inventory.mjs';
import engineering from './manual-engineering.mjs';
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(resolve(here, '../../inventory/client/package.json'))('@playwright/test');
const bn = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const t = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*(.+?)\*\*/g, '<b class="ui">$1</b>');
const css = `@page{size:A4;margin:15mm 15mm 17mm}*{box-sizing:border-box}body{margin:0;color:#1a1a1a;font:11pt/1.65 'Noto Sans Bengali','Nirmala UI',sans-serif}
.cover{height:262mm;display:flex;flex-direction:column;justify-content:center;break-after:page}.cover small{font-size:13pt;color:#555}.cover h1{font-size:34pt;line-height:1.25;margin:8px 0}.cover p{font-size:14pt;color:#444;margin:0 0 26px}.cover img{width:100%;border:1px solid #999;border-radius:6px}
h2{font-size:18pt;margin:0 0 10px;padding-bottom:4px;border-bottom:2px solid #1a1a1a;break-after:avoid}section{break-before:page}section.first{break-before:auto}
.task{break-inside:avoid;margin:0 0 16px}h3{font-size:13pt;margin:0 0 4px}ol{margin:4px 0 8px;padding-left:24px;list-style:bengali}.task img{display:block;max-width:100%;max-height:82mm;border:1px solid #999;border-radius:4px}.task img.phone{width:auto;max-height:98mm}
.ui{font-weight:700;white-space:nowrap}.note{margin:6px 0 8px;padding:6px 12px;background:#fff4d6;border-radius:4px}table{width:100%;border-collapse:collapse;margin:8px 0 18px}th,td{padding:4px 9px;border:1px solid #bbb;text-align:left;vertical-align:top}th{background:#eee}
.toc{columns:2;column-gap:28px;margin:4px 0 8px;font-size:10pt;line-height:1.45}.toc div{break-inside:avoid;margin-bottom:5px}.toc b{display:block}.toc span{display:block;color:#444;padding-left:14px}`;
const browser = await chromium.launch();
for (const m of [inventory, engineering]) {
  const img = (n) => { const f = resolve(here, 'shots', `${m.app}-${n}.png`); if (!existsSync(f)) throw new Error(`missing picture ${f}`); return `<img class="${n.endsWith('phone') ? 'phone' : ''}" src="data:image/png;base64,${readFileSync(f).toString('base64')}">`; };
  const num = (i, j) => `${bn(i + 1)}.${bn(j + 1)}`;
  const html = `<!doctype html><html lang="bn"><meta charset="utf-8"><title>${m.name} user manual</title><style>${css}</style>
<div class="cover"><small>বিসমিল্লাহ ইঞ্জিনিয়ারিং কর্পোরেশন</small><h1>${m.name} অ্যাপ<br>ব্যবহারের গাইড</h1><p>${m.sub}</p>${img('dashboard')}</div>
<h2>এক নজরে</h2>${m.overview.map((p) => `<p>${t(p)}</p>`).join('')}
<h3>কে কী করতে পারেন</h3><table>${m.roles.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${c}</td>` : `<th>${c}</th>`)).join('')}</tr>`).join('')}</table>
<h3>এই গাইডে যা আছে</h3><div class="toc">${m.parts.map(([h, ts], i) => `<div><b>${bn(i + 1)}. ${h}</b>${ts.map((x, j) => `<span>${num(i, j)} ${x[0]}</span>`).join('')}</div>`).join('')}<div><b>${bn(m.parts.length + 1)}. আটকে গেলে</b></div></div>
<p>ছবির নাম, ফোন নম্বর আর টাকার অঙ্ক সব নমুনা। গাইডে <b class="ui">মোটা ইংরেজি</b> লেখাগুলো অ্যাপের বোতাম, মেনু বা ঘরের নাম।</p>
${m.parts.map(([h, ts], i) => `<section><h2>${bn(i + 1)}. ${h}</h2>${ts.map(([a, pic, steps, note], j) => `<div class="task"><h3>${num(i, j)} ${a}</h3><ol>${steps.map((s) => `<li>${t(s)}</li>`).join('')}</ol>${note ? `<div class="note">${t(note)}</div>` : ''}${pic ? img(pic) : ''}</div>`).join('')}</section>`).join('')}
<section><h2>${bn(m.parts.length + 1)}. আটকে গেলে</h2><table><tr><th>কী হয়েছে</th><th>কী করবেন</th></tr>${m.help.map(([q, a]) => `<tr><td>${t(q)}</td><td>${t(a)}</td></tr>`).join('')}</table></section></html>`;
  const page = await browser.newPage(); await page.setContent(html, { waitUntil: 'load' });
  if (process.env.PREVIEW) { await page.setViewportSize({ width: 680, height: 900 }); await page.screenshot({ path: `${process.env.PREVIEW}/manual-${m.app}.png`, clip: { x: 0, y: 1700, width: 680, height: 2300 }, fullPage: true }); }
  await page.pdf({ path: resolve(here, `../${m.name}-user-manual.pdf`), preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;font-size:8px;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
  console.log(`handover/${m.name}-user-manual.pdf`);
}
await browser.close();
