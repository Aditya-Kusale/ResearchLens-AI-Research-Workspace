// Compare the bundled sample text with the same PDF.js extraction used for imports.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const directory = path.resolve(__dirname, '../assets/samples');
const url = process.env.RESEARCHLENS_URL || 'http://127.0.0.1:8000/';

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
  try {
    const page = await browser.newPage();
    // Start a same-origin page without triggering the library's own startup.
    await page.route(url, route => route.fulfill({contentType: 'text/html', body: '<!doctype html>'}));
    await page.goto(url);
    const names = (await fs.readdir(directory)).filter(name => name.endsWith('.pdf')).sort();
    const samples = {};
    for (const name of names) {
      samples[name] = await page.evaluate(async name => {
        const {extractPdf} = await import('./papers.js');
        const response = await fetch('./assets/samples/' + name);
        if (!response.ok) throw Error('Missing sample ' + name);
        const file = new File([await response.blob()], name, {type: 'application/pdf'});
        const {title, pages, fileBuffer} = await extractPdf(file, null, 'sample');
        const digest = await crypto.subtle.digest('SHA-256', fileBuffer);
        const sha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
        return {sha256, title, pages: pages.map(page => page.text)};
      }, name);
    }
    const target = path.join(directory, 'text.json');
    if (process.argv.includes('--write')) await fs.writeFile(target, JSON.stringify(samples, null, 2) + '\n');
    else assert.deepEqual(JSON.parse(await fs.readFile(target, 'utf8')), samples);
    console.log('Verified sample text for', names.length, 'PDFs');
  } finally {
    await browser.close();
  }
})();
