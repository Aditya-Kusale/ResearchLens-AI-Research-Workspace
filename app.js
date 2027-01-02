import { icon } from './icons.js';
import { openReader } from './reader.js';
import {
  MAX_FILE_BYTES, escapeHtml, openDatabase, transact, extractPdf, sampleText,
  buildIndex, searchIndex, getCollectionAnalysis, words,
} from './papers.js';

const $ = (selector) => document.querySelector(selector);
const content = $('#content');
const librarySelect = $('#librarySelect');
const question = $('#question');
const fileInput = $('#fileInput');
const storageKey = 'researchlens-bookmarks';
const bookmarkPrefix = storageKey + ':';
let saved = new Set();
const pendingBookmarks = new Map();
let temporaryBookmarks = false;
const covers = ['glacier', 'forest', 'atmosphere'];
let db;
let personal = [];
let samples;
let papers = [];
let index = buildIndex([]);
let query = '';
let resultPage = 0;
let matches = [];
const pageSize = 5;
let view = 'library';
let importing = false;
let toastTimer;

function toast(message, error = false, persistent = false) {
  clearTimeout(toastTimer);
  const region = $('#toast');
  region.textContent = message;
  region.classList.toggle('error', error);
  region.classList.add('show');
  if (!persistent) toastTimer = setTimeout(() => region.classList.remove('show'), error ? 6800 : 3200);
}

function legacyBookmarks() {
  const ids = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) {
    throw new Error('Invalid bookmark list');
  }
  return new Set(ids);
}

function readBookmarks() {
  const ids = legacyBookmarks();
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(bookmarkPrefix)) continue;
    const id = key.slice(bookmarkPrefix.length);
    if (localStorage.getItem(key) === '1') ids.add(id);
    else ids.delete(id);
  }
  return ids;
}

function refreshAfterDialog(event) {
  // Confirmed removal refreshes the library after the IndexedDB transaction.
  if (event.target.id === 'removeDialog' && event.target.returnValue === 'remove') return;
  refreshBookmarks();
}

function refreshBookmarks() {
  // Keep this tab's latest choices visible while another tab holds the lock.
  for (const apply of pendingBookmarks.values()) apply(saved);
  if (view === 'library') {
    for (const button of content.querySelectorAll('.bookmark')) {
      button.setAttribute('aria-pressed', saved.has(button.closest('[data-id]').dataset.id));
    }
  } else if (view === 'saved') {
    // Keep the opener attached until the dialog restores keyboard focus.
    const dialog = $('#readerDialog[open], #removeDialog[open]');
    if (dialog) {
      dialog.addEventListener('close', refreshAfterDialog, { once: true });
      return;
    }
    const active = document.activeElement;
    const card = active.closest('.paper');
    const position = [...content.querySelectorAll('.paper')].indexOf(card);
    render();
    if (position < 0) {
      if ($('#viewControls').hidden && $('#viewControls').contains(active)) $('#back').focus();
      return;
    }
    const cards = [...content.querySelectorAll('.paper')];
    const same = cards.find(item => item.dataset.id === card.dataset.id);
    const next = cards[Math.min(position, cards.length - 1)];
    const control = same && [...same.querySelectorAll('button')].find(
      item => item.getAttribute('aria-label') === active.getAttribute('aria-label')
    );
    (control || next?.querySelector('.bookmark') || $('#back')).focus();
  }
}

async function updateBookmark(id, selected) {
  const apply = list => {
    if (selected) list.add(id);
    else list.delete(id);
  };
  // A different tab's storage snapshot can lag behind a Web Lock release.
  // Write only this paper, leaving the original list intact for existing users.
  const write = () => {
    const key = bookmarkPrefix + id;
    if (legacyBookmarks().has(id) === selected) localStorage.removeItem(key);
    else localStorage.setItem(key, selected ? '1' : '0');
    apply(saved);
  };
  try {
    if (temporaryBookmarks) apply(saved);
    else if (navigator.locks) {
      pendingBookmarks.set(id, apply);
      refreshBookmarks();
      await navigator.locks.request(storageKey, () => {
        if (pendingBookmarks.get(id) === apply) write();
      });
    } else write();
  } catch {
    temporaryBookmarks = true;
    apply(saved);
    toast('Bookmarks will only last until you leave this page.', true);
  } finally {
    if (pendingBookmarks.get(id) === apply) pendingBookmarks.delete(id);
  }
  refreshBookmarks();
}

window.addEventListener('storage', event => {
  if (temporaryBookmarks) return;
  if (event.key !== null && event.key !== storageKey && !event.key.startsWith(bookmarkPrefix)) return;
  try {
    saved = readBookmarks();
  } catch {
    return;
  }
  refreshBookmarks();
});

async function loadSamples() {
  // These are local example PDFs. They never enter the user's IndexedDB collection.
  const prepared = fetch('./assets/samples/text.json')
    .then(response => response.ok ? response.json() : null)
    .catch(() => null);
  return Promise.all(covers.map(async (cover, position) => {
    const name = cover + '.pdf';
    const response = await fetch('./assets/samples/' + name);
    if (!response.ok) throw new Error('Sample paper missing');
    const fileBuffer = await response.arrayBuffer();
    const id = 'sample-' + cover;
    const text = await sampleText(fileBuffer, (await prepared)?.[name]);
    const paper = text
      ? { ...text, id, name, fileBuffer, size: fileBuffer.byteLength }
      : await extractPdf(new File([fileBuffer], name, { type: 'application/pdf' }), null, id);
    return { ...paper, sample: true, cover, uploadedAt: String(covers.length - position) };
  }));
}

async function chooseLibrary(name, route = 'library', refresh = false) {
  librarySelect.value = name;
  librarySelect.disabled = true;
  document.querySelectorAll('[data-import]').forEach((button) => button.disabled = true);
  $('#library').setAttribute('aria-busy', true);
  if (refresh && db && name === 'personal') {
    try {
      personal = await transact(db, 'readonly', store => store.getAll());
    } catch {
      toast('Could not refresh My papers. Showing the last loaded collection.', true);
    }
  }
  if (name === 'samples') {
    try {
      samples ??= await loadSamples();
    } catch {
      toast('Could not load the sample PDFs. You can still add your own papers.', true);
      librarySelect.value = 'personal';
    }
  }
  const collection = librarySelect.value === 'samples' ? samples : personal;
  // Recompute labels when the library changes, without editing stored PDF metadata.
  const counts = new Map();
  for (const {title} of collection) counts.set(title, (counts.get(title) || 0) + 1);
  papers = collection.map(paper => ({
    ...paper,
    citationTitle: counts.get(paper.title) > 1 ? paper.title + ' (' + paper.name + ')' : paper.title,
  }));
  index = buildIndex(papers);
  librarySelect.disabled = false;
  document.querySelectorAll('[data-import]').forEach((button) => button.disabled = false);
  $('#library').setAttribute('aria-busy', false);
  renderSuggestions();
  // A visitor can switch tabs while the sample PDFs are loading.
  navigate(route ?? location.hash.slice(1));
}

function navigate(route) {
  view = ['saved', 'insights'].includes(route) ? route : 'library';
  matches = [];
  query = question.value = '';
  if (location.hash !== '#' + view && (location.hash || view !== 'library')) {
    history.replaceState(null, '', '#' + view);
  }
  render();
}

function search(value) {
  const trimmed = value.trim();
  if (!trimmed) return question.focus();
  if (!papers.length) return toast('Add a PDF or switch to the sample papers to search.', true);
  query = question.value = trimmed;
  resultPage = 0;
  matches = searchIndex(query, index, index.docs.length);
  view = 'search';
  render();
  const top = $('#library').getBoundingClientRect().top;
  if (top < 0 || top > innerHeight * .55) $('#askForm').scrollIntoView({ block: 'start' });
}

function renderSuggestions() {
  const suggestions = $('#suggestions');
  if (!papers.length) {
    suggestions.textContent = 'Add a text-based PDF to start searching.';
    return;
  }
  const terms = librarySelect.value === 'samples'
    ? ['River flow', 'Tree line', 'Air temperature']
    : [...index.df].filter(([term]) => term.length <= 20 && term.length > 3)
        .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([term]) => term);
  suggestions.innerHTML = terms.length
    ? '<span>Try</span>' + terms.map((term) => `<button data-term="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join('')
    : '';
}

function plural(count, noun) {
  return count.toLocaleString() + ' ' + noun + (count === 1 ? '' : 's');
}

function paperCard(paper) {
  const title = escapeHtml(paper.title);
  const id = escapeHtml(paper.id);
  const cover = paper.sample ? paper.cover : covers[paper.id.charCodeAt(0) % covers.length];
  return `
    <article class="paper" data-id="${id}">
      <div class="cover ${cover}"></div>
      <div class="copy">
        <h3><button data-action="read" title="${title}">${title}</button></h3>
        ${paper.sample ? '' : `<small class="filename" dir="auto">${escapeHtml(paper.name)}</small>`}
        <p>${icon('file')}${plural(paper.pageCount, 'page')} <span>·</span> ${plural(paper.passages.length, 'passage')}</p>
      </div>
      <button class="bookmark icon" aria-label="Bookmark ${title}" title="Bookmark paper" aria-pressed="${saved.has(paper.id)}" data-action="save">${icon('bookmark')}</button>
      <div class="paper-actions">
        <button class="link" data-action="summary" aria-label="Summary of ${title}">${icon('summary')}Summary</button>
        ${paper.sample ? '' : `<button class="icon remove" data-action="remove" title="Remove paper" aria-label="Remove ${title} (${escapeHtml(paper.name)})">${icon('trash')}</button>`}
        <button class="link" data-action="read" aria-label="Read ${title}">Read ${icon('arrow')}</button>
      </div>
    </article>`;
}

function empty(iconName, title, message) {
  return `<div class="empty">${icon(iconName)}<h3>${title}</h3><p>${message}</p></div>`;
}

function renderLibrary() {
  const visible = view === 'saved' ? papers.filter(({ id }) => saved.has(id)) : [...papers];
  const sort = $('#sort').value;
  visible.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title);
    if (sort === 'pages') return b.pageCount - a.pageCount;
    return (sort === 'oldest' ? 1 : -1) * a.uploadedAt.localeCompare(b.uploadedAt);
  });
  $('#paperCount').textContent = visible.length;
  if (visible.length) return `<div id="paperList">${visible.map(paperCard).join('')}</div>`;
  return view === 'saved'
    ? empty('bookmark', 'No saved papers yet', 'Bookmark a paper in this library to find it here.')
    : empty('library', 'Your library is empty', 'Add a PDF to read, summarize and search its text.');
}

function renderSearch() {
  const start = resultPage * pageSize;
  const results = matches.slice(start, start + pageSize);
  const terms = new Set(words(query));
  const highlight = (text) => text.split(/([\p{L}\d][\p{L}\p{M}\d'-]+)/gu).map((part) =>
    terms.has(part.toLowerCase()) ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)
  ).join('');
  $('#paperCount').textContent = matches.length;
  if (!results.length) return empty('search', 'No matching passages', 'Try a word or phrase from the paper.');
  return `<div class="result-tools">
    <button id="evidence">Download all passages (.txt)</button>
    ${matches.length > pageSize ? `<div>
      <button id="earlier" ${start ? '' : 'disabled'}>Previous</button>
      <span role="status">${start+1}–${start+results.length} of ${matches.length}</span>
      <button id="later" ${start+results.length >= matches.length ? 'disabled' : ''}>Next</button>
    </div>` : ''}
  </div><div class="results">${results.map((result) => `
    <article data-id="${escapeHtml(result.paperId)}">
      <h3>${escapeHtml(result.paperTitle)}</h3>
      <p>${highlight(result.text)}</p>
      <button class="link" data-action="read" data-page="${result.page}" aria-label="Page ${result.page} of ${escapeHtml(result.paperTitle)}">${icon('file')}Page ${result.page} ${icon('arrow')}</button>
    </article>`).join('')}</div>`;
}

// Count original page text once, since search passages overlap.
function termRows(term) {
  const rows = papers.map(paper => {
    let count = 0;
    let page;
    for (const section of paper.pages) {
      for (const token of words(section.text)) {
        if (token !== term) continue;
        page ??= section.number;
        count++;
      }
    }
    return { paper, count, page };
  });
  const max = rows.reduce((n, row) => Math.max(n, row.count), 1);
  return rows.map(({ paper, count, page }) => {
    const cover = paper.sample ? paper.cover : covers[paper.id.charCodeAt(0) % covers.length];
    return `<div class="mention" data-id="${escapeHtml(paper.id)}">
      <span class="mini-cover ${cover}" aria-hidden="true"></span>
      <span class="mention-title">${escapeHtml(paper.citationTitle)}</span>
      <span class="meter" aria-hidden="true"><span style="width:${100 * count / max}%"></span></span>
      <strong>${plural(count, 'mention')}</strong>
      ${page ? `<button class="link" data-action="read" data-page="${page}" aria-label="Page ${page} of ${escapeHtml(paper.citationTitle)}">Page ${page} ${icon('arrow')}</button>` : '<span class="absent">No match</span>'}
    </div>`;
  }).join('');
}

function termPanel(terms) {
  if (!terms.length) return '';
  return `<article class="frequency">
    <h3>Mentions by paper</h3>
    <p>Choose a term to compare counts. Open the first page that mentions it.</p>
    <div class="topics" role="group" aria-label="Compare mentions">${terms.map(({ term }, i) =>
      `<button data-compare="${escapeHtml(term)}" aria-pressed="${i === 0}">${escapeHtml(term)}</button>`).join('')}</div>
    <div id="mentions" aria-live="polite">${termRows(terms[0].term)}</div>
  </article>`;
}

function renderInsights() {
  if (papers.length < 2) return empty('compare', 'Compare two or more papers', 'Add another PDF to find shared vocabulary and differences.');
  const { themes, distinct, gaps } = getCollectionAnalysis(papers);
  function tags(items) {
    return items.length ? `<div class="topics">${items.map(({ term }) => `<button data-term="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join('')}</div>` : '<p>No terms stood out.</p>';
  }
  return `
    <div class="analysis">
      ${termPanel([...themes, ...distinct].slice(0, 8))}
      <article><h3>Shared terms</h3><p>Prominent in at least two papers. Choose a word to see its context.</p>${tags(themes)}</article>
      <article><h3>Distinct terms</h3><p>Prominent in just one paper. Check the passages to see how each term is used.</p>${tags(distinct)}</article>
      <article><h3>Differences in coverage</h3><p>These terms appear less often in the named paper than in others.</p>
        ${gaps.map(({ paper, absent }) => `<div data-id="${escapeHtml(paper.id)}">
          <button class="link" data-action="read">${escapeHtml(paper.citationTitle)} ${icon('arrow')}</button>${tags(absent)}</div>`).join('') || '<p>No differences stood out.</p>'}
      </article>
    </div>`;
}

function render() {
  const names = { library: librarySelect.selectedOptions[0].textContent, saved: 'Saved papers', insights: 'Compare papers', search: 'Matching passages' };
  const library = view === 'library';
  $('#workspace').classList.toggle('compact', !library);
  const cards = library || view === 'saved';
  document.querySelectorAll('nav a').forEach((link) => {
    if (link.hash === '#' + view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  $('#sectionTitle').textContent = names[view];
  $('#paperCount').hidden = view === 'insights';
  $('#back').hidden = library;
  $('.collection').classList.toggle('choose', library);
  librarySelect.hidden = !library;
  $('#libraryStats').hidden = library;
  $('#libraryStats').textContent = `${names.library} · ${plural(papers.length, 'paper')} · ${plural(papers.reduce((n, p) => n + p.pageCount, 0), 'page')} · ${plural(index.docs.length, 'passage')}`;
  document.title = names[view] + ' — ResearchLens AI';
  content.innerHTML = cards ? renderLibrary() : view === 'search' ? renderSearch() : renderInsights();
  // On mobile the sort controls share their space with the Library link.
  $('#viewControls').hidden = !cards || !content.querySelector('.paper');
}

function changeLayout(list) {
  content.classList.toggle('list', list);
  $('#grid').setAttribute('aria-pressed', !list);
  $('#list').setAttribute('aria-pressed', list);
}

async function addFiles(fileList) {
  const files = [...fileList];
  fileInput.value = '';
  if (importing || librarySelect.disabled) return toast('Please wait for indexing to finish.');
  if (!files.length) return;
  importing = true;
  const failures = [];
  let added = 0;
  for (const file of files) {
    try {
      if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) throw new Error('Choose a PDF file.');
      if (file.size > MAX_FILE_BYTES) throw new Error('The limit is 25 MB per file.');
      if (!file.size) throw new Error('This file is empty.');
      toast('Opening ' + file.name + '…', false, true);
      const paper = await extractPdf(file, (page, total) => toast(`Indexing ${file.name} · ${page} / ${total}`, false, true));
      if (db) await transact(db, 'readwrite', (store) => store.put(paper));
      personal.push(paper);
      added++;
    } catch (error) {
      failures.push(`${file.name} — ${error.message || 'Could not read this PDF.'}`);
    }
  }
  importing = false;
  if (added) await chooseLibrary('personal');
  const success = added ? `Added ${plural(added, 'paper')}. ` : '';
  const extra = failures.length > 2 ? ` Plus ${failures.length - 2} other files.` : '';
  toast(success + failures.slice(0, 2).join(' ') + extra, failures.length > 0);
}

function removePaper(paper, opener) {
  if (paper.sample) return;
  const position = [...content.querySelectorAll('.remove')].indexOf(opener);
  const dialog = $('#removeDialog');
  $('#removeName').textContent = paper.title + ' (' + paper.name + ')';
  dialog.returnValue = '';
  dialog.onclose = async () => {
    if (dialog.returnValue !== 'remove') return;
    try {
      if (db) await transact(db, 'readwrite', (store) => store.delete(paper.id));
      personal = personal.filter((item) => item.id !== paper.id);
      // The PDF is already deleted. A queued bookmark write must not delay the
      // library update or switch the user back after they choose another library.
      const restoreFocus = document.activeElement === opener || document.activeElement === document.body;
      if (librarySelect.value === 'personal') {
        await chooseLibrary('personal', view);
        if (restoreFocus && (view === 'library' || view === 'saved')) {
          const titles = content.querySelectorAll('.paper h3 button');
          const next = titles[Math.min(position, titles.length - 1)];
          (next || $(view === 'saved' ? '#back' : '#dropzone')).focus();
        }
      }
      toast('Removed ' + paper.title + '.');
      await updateBookmark(paper.id, false);
    } catch {
      refreshBookmarks();
      toast('Could not remove the paper. Please try again.', true);
    }
  };
  dialog.showModal();
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('button, a');
  if (!target) return;
  if (target.id === 'evidence') {
    const notes = matches.map((hit, i) =>
      `[${i+1}] ${hit.paperTitle} · Page ${hit.page}\n${hit.text}`);
    const file = new Blob([['ResearchLens · ' + query, ...notes].join('\n\n')], {type:'text/plain;charset=utf-8'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'researchlens-passages.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    return;
  }
  if (target.id === 'earlier' || target.id === 'later') {
    resultPage += target.id === 'later' ? 1 : -1;
    render();
    const current = $('#' + target.id);
    (current.disabled ? $('.result-tools button:not(#evidence):enabled') : current).focus();
    return;
  }
  if (target.matches('nav a, .brand, #back')) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== target.hash) history.pushState(null, '', target.hash);
    navigate(target.hash.slice(1));
    if (target.id === 'back') $('#pageTitle').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  if (target.hasAttribute('data-import')) fileInput.click();
  if (target.hasAttribute('data-close')) target.closest('dialog').close();
  if (target.dataset.compare) {
    for (const option of document.querySelectorAll('[data-compare]')) {
      option.setAttribute('aria-pressed', option === target);
    }
    $('#mentions').innerHTML = termRows(target.dataset.compare);
    return;
  }
  if (target.dataset.term) {
    search(target.dataset.term);
    if (view === 'search') $('#sectionTitle').focus();
    return;
  }
  if (!target.dataset.action) return;
  const paper = papers.find(({ id }) => id === target.closest('[data-id]').dataset.id);
  if (!paper) return;
  switch (target.dataset.action) {
    case 'save': updateBookmark(paper.id, !saved.has(paper.id)); break;
    case 'remove': removePaper(paper, target); break;
    case 'read': openReader(paper, Number(target.dataset.page || 1)); break;
    case 'summary': openReader(paper, 1, true); break;
  }
});

window.onpopstate = () => {
  const dialog = $('dialog[open]');
  // A dialog belongs to the view being left. Never confirm removal on Back.
  dialog?.close('cancel');
  const previous = view;
  navigate(location.hash.slice(1));
  if (dialog || view !== previous) {
    // Let browser fragment navigation finish before placing focus.
    const heading = $(view === 'library' ? '#pageTitle' : '#sectionTitle');
    requestAnimationFrame(() => heading.focus());
  }
};
$('#help').onclick = () => $('#helpDialog').showModal();
$('#askForm').onsubmit = (event) => {
  event.preventDefault();
  search(question.value);
};
question.oninput = () => {
  if (view === 'search' && !question.value) navigate('library');
};
$('#grid').onclick = () => changeLayout(false);
$('#list').onclick = () => changeLayout(true);
$('#sort').onchange = render;
librarySelect.onchange = () => chooseLibrary(librarySelect.value, 'library', true);
fileInput.onchange = () => addFiles(fileInput.files);

const overlay = $('#fileOverlay');
document.addEventListener('dragover', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  if (!$('dialog[open]')) overlay.hidden = false;
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) overlay.hidden = true;
});
document.addEventListener('drop', (event) => {
  event.preventDefault();
  overlay.hidden = true;
  if (!$('dialog[open]')) addFiles(event.dataTransfer.files);
});

try {
  saved = readBookmarks();
} catch { /* Bookmarks still work in this tab when storage is blocked. */ }
try {
  db = await openDatabase();
  personal = await transact(db, 'readonly', (store) => store.getAll());
} catch {
  db = null;
  $('#privacy').textContent = 'Temporary session. Imports will be lost on refresh.';
  toast('Browser storage is unavailable. Your papers will only last until you leave this page.', true);
}
await chooseLibrary(personal.length ? 'personal' : 'samples', null);
