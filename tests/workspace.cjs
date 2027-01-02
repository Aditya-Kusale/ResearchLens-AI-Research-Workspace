const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path').resolve(__dirname,'../assets/samples')+'/';
const url=process.env.RESEARCHLENS_URL || 'http://127.0.0.1:8000/';
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const page=await browser.newPage({viewport:{width:1366,height:880}});
page.setDefaultTimeout(12000);
const errors=[];
const requests=[];
page.on('request',req=>{ if (!req.url().startsWith(url)&&!req.url().startsWith('blob:')) requests.push(req.url()); });
page.on('console',msg=>console.log(msg.type(),msg.text().slice(0,300)));
page.on('pageerror',err=>{errors.push(err.message);console.log('ERROR',err.message);});
// Hold the sample requests until the visitor has chosen a different view.
let release;
const gate = new Promise(resolve => { release = resolve; });
const samples = '**/assets/samples/*.pdf';
await page.route(samples, async route => { await gate; await route.continue(); });
await page.goto(url, {waitUntil:'domcontentloaded'});
await page.waitForSelector('#library[aria-busy=true]',{state:'attached'});
await page.click('nav a[href="#insights"]');
release();
await page.waitForSelector('.mention');
assert.equal(new URL(page.url()).hash,'#insights');
await page.unroute(samples);
await page.click('nav a[href="#library"]');
const $=(selector)=>page.locator(selector);
const click=async selector=>$(selector).first().click();
const wait=async selector=>$(selector).first().waitFor();

const n=async selector=>$(selector).count();
const text=async selector=>$(selector).first().textContent();
await wait('.paper');
assert.equal(await n('.paper'),3);
const requestedPdfJs = () => page.evaluate(() =>
  performance.getEntriesByType('resource').some(entry => entry.name.includes('/vendor/pdfjs/')));
assert.equal(await requestedPdfJs(), false, 'Sample search should not start PDF.js');
await click('#help'); await wait('#helpDialog[open]'); await page.keyboard.press('Escape');
await click('.paper h3 button'); await wait('#readerCanvas');
assert.equal(await requestedPdfJs(), true, 'The reader should still render the original PDF');
assert(await $('#prevPage').isDisabled());
await $('#nextPage').press('Enter');await wait('#readerCanvas');assert.equal(await text('#readerPageLabel'),'2 / 2');assert(await $('#nextPage').isDisabled());
assert(await $('#prevPage').evaluate(el=>el.matches(':focus')), 'Keep focus on the available page control');
await page.keyboard.press('Enter'); await wait('#readerCanvas');
assert.equal(await text('#readerPageLabel'),'1 / 2');
assert(await $('#nextPage').evaluate(el=>el.matches(':focus')));
await page.keyboard.press('Enter'); await wait('#readerCanvas');

async function checkZoomPan() {
  const original = await text('#readerPageLabel');
  await $('#zoom').press('Enter');
  assert(await $('#readerCanvas').evaluate(c=>c.classList.contains('large')));
  await page.keyboard.press('Tab');
  await wait('.reader-body:focus');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('.reader-body').scrollLeft > 0);
  assert.equal(await text('#readerPageLabel'), original, 'Panning should keep the current page');
  await page.keyboard.press('Shift+Tab');
  await wait('#zoom:focus');
}
await checkZoomPan();
await page.keyboard.press('ArrowLeft');await wait('#readerCanvas'); assert.equal(await text('#readerPageLabel'),'1 / 2');
await click('#summaryView');await wait('#summary .link');
await $('#summary .link').first().press('Enter'); await wait('#readerCanvas');
assert(await $('#pdfView').evaluate(el=>el.matches(':focus')), 'Focus PDF after following a summary citation');
// Reopen before the browser dispatches the first dialog's queued close event.
await page.evaluate(() => {
  document.querySelector('#readerDialog').close();
  document.querySelectorAll('.paper h3 button')[1].click();
});
await wait('#readerCanvas');
assert.equal(await text('#readerTitle'), await $('.paper h3 button').nth(1).textContent());
await click('#summaryView');
await wait('#summary .link');
await page.keyboard.press('Escape');
console.log("Reader, rapid switching, preview, citations and summary work.");
await $('#question').fill('snow temperature elevation cover record ground summer slope cold trees valley glaciers');
await page.keyboard.press('Enter');
async function checkPageNames(selector, titleSelector) {
  const rows = page.locator(selector).filter({has: page.locator('button[data-page]')});
  assert(await rows.count() > 0);
  for (const row of await rows.all()) {
    const number = await row.locator('button[data-page]').getAttribute('data-page');
    const title = await row.locator(titleSelector).innerText();
    const name = `Page ${number} of ${title}`;
    assert.equal(await row.getByRole('button', {name, exact:true}).count(), 1, name);
  }
}
await wait('#later');
await checkPageNames('.results article', 'h3');
await click('#later');
await wait('#earlier:enabled');
await click('#earlier');
await click('#back');
await click('#suggestions button'); await wait('.results');
const downloading = page.waitForEvent('download');
await click('#evidence');
const notes = require('node:fs').readFileSync(await (await downloading).path(), 'utf8');
assert(notes.includes(await text('.results h3')));
assert(notes.includes(await text('.results p')));
assert.match(notes,/Page [12]/);
await click('.results .link');await wait('#readerCanvas');await page.keyboard.press('Escape');
await $('#question').fill('zzzzz'); await page.keyboard.press('Enter'); assert.equal(await text('.empty h3'),'No matching passages');
await click('#back');await click('.bookmark'); await click('nav a[href="#saved"]');assert.equal(await n('.paper'),1);
await page.reload();await wait('#paperList');assert.equal(await n('.paper'),1);
await click('.bookmark');await wait('.empty');assert.equal(await n('.paper'),0);
await click('nav a[href="#insights"]');await wait('.topics');
assert.equal(await n('.mention'), 3);
await click('[data-compare="temperature"]');
assert.equal(await text('[data-compare][aria-pressed="true"]'), 'temperature');
assert(await n('.mention button') >= 2);
await checkPageNames('.mention', '.mention-title');
await click('.mention button'); await wait('#readerCanvas'); await page.keyboard.press('Escape');
async function checkTopicFocus() {
  await page.goto(new URL('#library', url).href);
  await wait('.paper');
  await click('nav a[href="#insights"]');
  await click('.mention button');
  await wait('#readerCanvas');
  await page.goBack();
  await wait('#pageTitle:focus');
  assert.equal(await n('dialog[open]'), 0, 'Back should reveal the library');
  await click('#help');
  await wait('#helpDialog[open]');
  await page.goForward();
  await wait('#sectionTitle:focus');
  assert.equal(await n('dialog[open]'), 0, 'Forward should reveal Compare');
  assert.equal(await text('#sectionTitle'), 'Compare papers');
  // Switching views also removes focused controls when no dialog is open.
  await $('[data-compare]').first().focus();
  await page.goBack();
  await wait('#pageTitle:focus');
  await $('.bookmark').first().focus();
  await page.goForward();
  await wait('#sectionTitle:focus');
  await $('.topics [data-term]').first().press('Enter');
  await wait('.results');
  assert.equal(await n('#sectionTitle:focus'), 1, 'Move from the removed topic to the results heading');
  await $('#back').press('Enter');
  assert.equal(await n('#pageTitle:focus'), 1, 'Return to the library heading');
}
await checkTopicFocus();
await click('#list');await wait('.list .paper');await $('#sort').selectOption('oldest'); assert.match(await text('.paper h3'),/cold air/);

console.log('Search, bookmarks, sorting and compare work.');
await $('#fileInput').setInputFiles([path+'glacier.pdf',path+'forest.pdf']);
await wait('.remove');assert.equal(await n('.paper'),2);assert.equal(await text('#sectionTitle'),'My papers');
await click('#grid');
await page.reload();await wait('.remove');assert.equal(await n('.paper'),2);console.log('scroll after refresh',await page.evaluate(()=>window.scrollY));
await $('#question').fill('seasonal snow');await page.keyboard.press('Enter'); await wait('.results mark'); await click('#back');
await $('.remove').first().press('Enter');
await click('[value="cancel"]');
assert.equal(await n('.paper'),2);
assert(await $('.remove').first().evaluate(el => el.matches(':focus')));
await page.keyboard.press('Enter');
await click('[value="remove"]');
await page.waitForFunction(()=>document.querySelectorAll('.paper').length===1);
await wait('.paper h3 button:focus');
await click('nav a[href="#insights"]');assert.equal(await text('.empty h3'),'Compare two or more papers');
await click('nav a[href="#library"]');await click('.remove');await click('[value="remove"]');await wait('.empty');
await wait('#dropzone:focus');
await $('#fileInput').setInputFiles([{name:'notpdf.txt',mimeType:'text/plain',buffer:Buffer.from('This is a test.')}]);await wait('#toast.error');
assert.match(await text('#toast'),/Choose a PDF/);
await $('#fileInput').setInputFiles([{name:'empty.pdf',mimeType:'application/pdf',buffer:Buffer.from('')}]);await page.waitForFunction(()=>document.querySelector('#toast').innerText.includes('empty'));
await page.evaluate(async()=>{
 const files = new DataTransfer();files.items.add(new File([await (await fetch('./assets/samples/forest.pdf')).blob()], 'forest.pdf',{type:'application/pdf'}));
 document.dispatchEvent(new DragEvent('dragover',{dataTransfer:files}));
 document.dispatchEvent(new DragEvent('drop',{dataTransfer:files}));
});
await wait('.remove');assert.equal(await n('.paper'),1);
await $('#librarySelect').selectOption('samples');await page.waitForFunction(()=>document.querySelectorAll('.paper').length===3);
await $('#librarySelect').selectOption('personal');await wait('.remove'); assert.equal(await n('.paper'),1);
console.log('Imports, drag and drop, isolation, persistence, input errors, removal work.');
await page.setViewportSize({width:390,height:844});
await click('.paper-actions button');await wait('#summary .link');
await click('#summary .link');await wait('#readerCanvas');
await checkZoomPan();
await click('[aria-label="Close reader"]');await click('#list');
await click('.bookmark');await click('nav a[href="#saved"]');assert.equal(await n('.paper'),1);
await click('.remove');
await wait('#removeDialog[open]');
await page.goBack();
await wait('#pageTitle:focus');
assert.equal(await n('dialog[open]'), 0);
await click('nav a[href="#saved"]');
await wait('.remove');
assert.equal(await n('.paper'), 1, 'Back cancels removal and keeps the paper saved');
await click('.remove');await click('[value="remove"]');await wait('.empty');
await wait('#back:focus');
await page.reload();await wait('#library[aria-busy="false"]');
await click('nav a[href="#library"]');assert.equal(await n('.paper'),3);
await click('nav a[href="#insights"]');await wait('.topics');
await checkTopicFocus();
await click('nav a[href="#insights"]');await wait('.topics');
for(const width of [320,390,440,675,700,768,815,940,1024,1280,1440]){
 await page.setViewportSize({width,height:750});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
}
// PDF metadata can give different files identical titles.
await click('nav a[href="#library"]');
const pdf = require('node:fs').readFileSync(path+'glacier.pdf');
await $('#fileInput').setInputFiles(['draft.pdf', 'final.pdf'].map(name =>
  ({name, mimeType:'application/pdf', buffer:pdf})));
await wait('.paper:nth-child(2) .remove');
assert.equal(new Set(await $('.paper h3').allTextContents()).size, 1);
await click('nav a[href="#insights"]');
await wait('.mention');
for (const name of ['draft.pdf', 'final.pdf']) {
  assert.equal(await $('.mention-title').filter({hasText:name}).count(), 1);
}
await $('#question').fill('glaciers snow');
await page.keyboard.press('Enter');
await wait('.results');
await checkPageNames('.results article', 'h3');
const saving = page.waitForEvent('download');
await click('#evidence');
const citations = require('node:fs').readFileSync(await (await saving).path(), 'utf8');
for (const name of ['draft.pdf', 'final.pdf']) {
  assert(citations.includes('(' + name + ') · Page 1'));
  await $('.results article').filter({hasText:name}).first().locator('button').click();
  await wait('#readerCanvas');
  assert((await text('#readerTitle')).includes(name));
  await page.keyboard.press('Escape');
}
await click('#back');
for (const width of [1440,320]) {
  await page.setViewportSize({width,height:800});
  const draft = $('.paper').filter({hasText:'draft.pdf'});
  await draft.getByRole('button', {name:/Remove .*draft\.pdf/}).press('Enter');
  await wait('#removeDialog[open]');
  assert.match(await text('#removeName'), /draft\.pdf/);
  assert(await $('#removeDialog').evaluate(el => el.scrollWidth <= el.clientWidth));
  if (width === 1440) await page.keyboard.press('Escape');
}
await click('[value="remove"]');
await page.waitForFunction(()=>document.querySelectorAll('.paper').length===1);
assert.equal(await text('.filename'), 'final.pdf');
await $('#question').fill('glaciers snow');
await page.keyboard.press('Enter');
await wait('.results');
assert.equal(await text('.results h3'), 'How glaciers shape river flow');
assert.equal(errors.length,0);assert.equal(requests.length,0);
console.log('Mobile and viewport sweep passed. No remote requests, no console errors.');
const restricted=await browser.newPage();
await restricted.addInitScript(()=>{
 Object.defineProperty(window, 'indexedDB',{value:undefined});
 Object.defineProperty(window,'localStorage',{value:undefined});
});
// Missing prepared text must fall back to extracting the sample PDFs.
await restricted.route('**/assets/samples/text.json', route => route.fulfill({status:404}));
await restricted.goto(url);
await restricted.locator('.paper').first().waitFor();
assert.equal(await restricted.locator('.paper').count(), 3);
assert.match(await restricted.locator('#privacy').textContent(),/Temporary/);
await restricted.locator('#fileInput').setInputFiles(path+'glacier.pdf');
await restricted.locator('.remove').waitFor();assert.equal(await restricted.locator('.paper').count(),1);
console.log('Temporary session works.');
await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
