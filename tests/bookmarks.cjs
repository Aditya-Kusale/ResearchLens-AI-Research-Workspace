// Run with a local server. The test uses a disposable browser profile.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const url = process.env.RESEARCHLENS_URL || 'http://127.0.0.1:8000/';
const key = 'researchlens-bookmarks';

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {
    const context = await browser.newContext();
    context.setDefaultTimeout(10000);
    const open = async width => {
      const page = await context.newPage();
      await page.setViewportSize({width, height:850});
      await page.goto(url);
      // Both tabs load three sample papers at startup. Keep interaction timeouts short.
      await page.waitForSelector('.paper, #toast.error', {timeout: 30000});
      assert.equal(await page.locator('.paper').count(), 3, 'Load all sample PDFs before bookmarking');
      return page;
    };
    const [desktop, phone] = await Promise.all([open(1366), open(390)]);
    const saved = page => page.evaluate(k => Object.keys(localStorage)
      .filter(name => name.startsWith(k + ':') && localStorage.getItem(name) === '1')
      .map(name => name.slice(k.length + 1)), key);
    const mark = (page, i) => page.locator('.bookmark').nth(i).press('Enter');
    await mark(desktop, 0);
    await phone.waitForSelector('.bookmark[aria-pressed=true]');
    await mark(phone, 1);
    await phone.evaluate(k => navigator.locks.request(k, () => {}), key);
    assert.equal((await saved(phone)).length, 2, 'Saving in another tab must preserve the first bookmark');
    await desktop.click('nav a[href="#saved"]');
    await desktop.waitForSelector('.paper:nth-child(2)');
    // A bookmark change in the other tab must not orphan the reader's opener.
    await desktop.locator('.paper-actions [data-action="read"]').nth(1).press('Enter');
    await desktop.waitForSelector('#readerCanvas');
    await desktop.evaluate(() => {
      window.addEventListener('storage', () => { window.bookmarkChanged = true; }, {once:true});
    });
    await mark(phone, 2);
    await desktop.waitForFunction(() => window.bookmarkChanged);
    await desktop.keyboard.press('Escape');
    await desktop.waitForSelector('.paper:nth-child(3)');
    assert(await desktop.locator('.paper-actions [data-action="read"]').nth(1).evaluate(
      button => button.matches(':focus')), 'Return to Read after another tab saves a paper');
    await mark(phone, 2);
    await desktop.waitForFunction(()=>document.querySelectorAll('.paper').length===2);

    await desktop.locator('.bookmark').first().focus();
    await mark(phone, 0);
    await desktop.waitForFunction(()=>document.querySelectorAll('.paper').length===1);
    await desktop.waitForSelector('.bookmark:focus');
    await desktop.keyboard.press('Enter');
    await desktop.waitForSelector('#back:focus');
    await phone.waitForFunction(()=>!document.querySelector('.bookmark[aria-pressed=true]'));
    assert.deepEqual(await saved(phone), []);
    // When the last bookmark disappears, the focused sort control disappears too.
    await mark(phone, 0);
    await desktop.waitForSelector('#sort');
    await desktop.focus('#sort');
    await mark(phone, 0);
    await desktop.waitForSelector('#back:focus');
    await desktop.click('#back');
    await desktop.waitForSelector('.paper');
    // Queue actual writes behind a lock instead of relying on keyboard event timing.
    const holdWrites = () => desktop.evaluate(k => new Promise(ready => {
      navigator.locks.request(k, () => new Promise(release => {
        window.releaseBookmarkLock = release;
        ready();
      }));
    }), key);
    const releaseWrites = async () => {
      await desktop.evaluate(() => window.releaseBookmarkLock());
      await phone.evaluate(k => navigator.locks.request(k, () => {}), key);
    };
    await holdWrites();
    await mark(phone, 1);
    const forest = phone.locator('.bookmark').nth(1);
    assert.equal(await forest.getAttribute('aria-pressed'), 'true');
    await mark(phone, 1);
    assert.equal(await forest.getAttribute('aria-pressed'), 'false');
    await releaseWrites();
    assert.deepEqual(await saved(phone), [], 'Undo while the first save is queued');
    // Web Locks can release before another tab receives its storage event.
    // Exercise simultaneous saves and removals, checking both tabs after propagation.
    for (let round = 0; round < 9; round++) {
      const both = ['sample-atmosphere', 'sample-glacier'];
      const before = round % 2 ? both : [];
      const after = round % 2 ? [] : both;
      await holdWrites();
      await Promise.all([mark(desktop, 0), mark(phone, 2)]);
      assert.deepEqual((await saved(phone)).sort(), before, 'Neither write should bypass the lock');
      await releaseWrites();
      for (const page of [desktop, phone]) {
        await page.waitForFunction(count =>
          document.querySelectorAll('.bookmark[aria-pressed=true]').length === count, after.length);
        assert.deepEqual((await saved(page)).sort(), after);
      }
    }
    await desktop.reload();
    await desktop.waitForSelector('.paper');
    assert.equal(await desktop.locator('.bookmark[aria-pressed=true]').count(), 2);
    assert.equal(await desktop.locator('.bookmark').nth(1).getAttribute('aria-pressed'), 'false');
    await desktop.setInputFiles('#fileInput', require('node:path').join(__dirname, '../assets/samples/glacier.pdf'));
    await desktop.waitForSelector('.remove');
    await phone.selectOption('#librarySelect','personal');
    await phone.waitForSelector('.remove');
    await mark(phone, 0);
    await desktop.waitForSelector('.bookmark[aria-pressed=true]');
    // Removing a bookmark elsewhere must not detach an open confirmation's opener.
    await desktop.click('nav a[href="#saved"]');
    await desktop.locator('.remove').press('Enter');
    await desktop.waitForSelector('#removeDialog[open]');
    await desktop.evaluate(() => {
      window.bookmarkChanged = false;
      window.addEventListener('storage', () => { window.bookmarkChanged = true; }, {once:true});
    });
    await mark(phone, 0);
    await desktop.waitForFunction(() => window.bookmarkChanged);
    assert.equal(await desktop.locator('.remove').count(), 1, 'Keep the opener until cancellation');
    await desktop.keyboard.press('Escape');
    await desktop.waitForSelector('#back:focus');
    await mark(phone, 0);
    await desktop.waitForSelector('.remove');
    await desktop.click('nav a[href="#library"]');
    await desktop.waitForSelector('.bookmark[aria-pressed=true]');
    await holdWrites();
    await desktop.click('.remove');
    await desktop.click('[value=remove]');
    await desktop.waitForSelector('.empty');
    await desktop.waitForSelector('#dropzone:focus');
    await desktop.selectOption('#librarySelect', 'samples');
    await releaseWrites();
    assert.equal(await desktop.inputValue('#librarySelect'), 'samples');
    await phone.waitForFunction(() => !document.querySelector('.bookmark[aria-pressed=true]'));
    assert.deepEqual((await saved(phone)).sort(), ['sample-atmosphere', 'sample-glacier']);
    await phone.selectOption('#librarySelect','samples');
    await phone.waitForSelector('.paper:nth-child(3)');
    assert.equal(await phone.locator('.bookmark[aria-pressed=true]').count(), 2);
    await phone.selectOption('#librarySelect','personal');
    await phone.waitForSelector('.empty');
    // An existing bookmark can be removed without rewriting the legacy list.
    await phone.evaluate(k => localStorage.setItem(k, '["sample-forest"]'), key);
    await phone.reload();
    await phone.waitForSelector('.paper:nth-child(3)');
    assert.equal(await phone.locator('.bookmark[aria-pressed=true]').count(), 3);
    await mark(phone, 1);
    await phone.evaluate(k => navigator.locks.request(k, () => {}), key);
    await phone.reload();
    await phone.waitForSelector('.paper:nth-child(3)');
    assert.equal(await phone.locator('.bookmark[aria-pressed=true]').count(), 2);
    assert.equal(await phone.evaluate(k => localStorage.getItem(k), key), '["sample-forest"]');
    await phone.evaluate(k=>localStorage.setItem(k,'damaged'),key);
    await phone.selectOption('#librarySelect','samples');
    await phone.waitForSelector('.paper');
    await mark(phone, 1);
    await phone.waitForSelector('#toast.error');
    assert.equal(await phone.evaluate(k=>localStorage.getItem(k),key),'damaged');
    assert.equal(await phone.locator('.bookmark').nth(1).getAttribute('aria-pressed'),'true');
    console.log('Two-tab bookmarks, library switching and PDF removal passed');
  } finally {
    await browser.close();
  }
})();
