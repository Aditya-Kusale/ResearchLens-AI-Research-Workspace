import { escapeHtml, readPdf, summarize } from './papers.js';
import { icon } from './icons.js';

const dialog = document.querySelector('#readerDialog');
const canvas = dialog.querySelector('canvas');
const readerBody = dialog.querySelector('.reader-body');
const message = dialog.querySelector('#readerMessage');
const label = dialog.querySelector('#readerPageLabel');
const summary = dialog.querySelector('#summary');
const pdfView = dialog.querySelector('#pdfView');
const summaryView = dialog.querySelector('#summaryView');
const next = dialog.querySelector('#nextPage');
const prev = dialog.querySelector('#prevPage');
const zoom = dialog.querySelector('#zoom');
let current;

export function openReader(paper, page = 1, asSummary = false) {
  // The previous dialog's close event may still be queued.
  if (current) releaseReader();
  current = { paper, page };
  dialog.querySelector('h2').textContent = paper.citationTitle;
  dialog.showModal();
  setZoom(false);
  if (asSummary) showSummary();
  else showPage(page);
}

function selectView(asSummary) {
  pdfView.setAttribute('aria-pressed', !asSummary);
  summaryView.setAttribute('aria-pressed', asSummary);
  dialog.querySelector('.reader-controls').hidden = asSummary;
  summary.hidden = !asSummary;
  canvas.hidden = true;
  message.textContent = '';
  readerBody.scrollTo(0, 0);
}

function showSummary() {
  const sentences = summarize(current.paper);
  selectView(true);
  summary.innerHTML = sentences.length ? `
    <h3>Key sentences from this paper</h3>
    ${sentences.map(({ sentence, page }) => `<p>${escapeHtml(sentence)}
      <button class="link" data-page="${page}">Page ${page} ${icon('arrow')}</button></p>`).join('')}`
    : '<p>This paper has too few full sentences to summarize. Open the PDF to read the original.</p>';
}

async function showPage(number) {
  const session = current;
  const count = session.paper.pageCount;
  if (session.busy || number < 1 || number > count) return;
  session.page = number;
  session.busy = true;
  // A citation is about to be hidden and page controls temporarily disabled.
  // Keep a keyboard target inside the dialog while the PDF renders.
  const origin = document.activeElement;
  const paging = origin === next || origin === prev;
  if (paging || origin === summaryView || summary.contains(origin)) pdfView.focus();
  selectView(false);
  label.textContent = `${number} / ${count}`;
  next.disabled = prev.disabled = summaryView.disabled = true;
  message.textContent = 'Opening page…';
  try {
    session.pdf ??= await readPdf(session.paper.fileBuffer);
    if (session !== current) return;
    const page = await session.pdf.getPage(number);
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(1650 / width, 3200 / height) });
    const buffer = document.createElement('canvas');
    buffer.width = viewport.width;
    buffer.height = viewport.height;
    await page.render({ canvasContext: buffer.getContext('2d'), viewport }).promise;
    if (session !== current) return;
    canvas.width = buffer.width;
    canvas.height = buffer.height;
    canvas.getContext('2d').drawImage(buffer, 0, 0);
    canvas.setAttribute('aria-label', session.paper.pages[number - 1].text || `Page ${number}`);
    canvas.hidden = false;
    message.textContent = '';
  } catch {
    if (session === current) message.textContent = 'This page could not be displayed. Try the summary or another page.';
  } finally {
    session.busy = false;
    if (session !== current) {
      await session.pdf?.loadingTask.destroy();
    } else {
      prev.disabled = number === 1;
      next.disabled = number === count;
      summaryView.disabled = false;
      if (paging && dialog.open && document.activeElement === pdfView) {
        const opposite = origin === next ? prev : next;
        (origin.disabled ? opposite : origin).focus();
      }
    }
  }
}

function setZoom(expanded) {
  canvas.classList.toggle('large', expanded);
  zoom.setAttribute('aria-pressed', expanded);
  zoom.title = expanded ? 'Fit to width' : 'Zoom in';
  zoom.setAttribute('aria-label', zoom.title);
}

zoom.onclick = () => setZoom(!canvas.classList.contains('large'));
next.onclick = () => showPage(current.page + 1);
prev.onclick = () => showPage(current.page - 1);
summaryView.onclick = showSummary;
pdfView.onclick = () => showPage(current.page);
summary.onclick = (event) => {
  const target = event.target.closest('[data-page]');
  if (target) showPage(Number(target.dataset.page));
};
dialog.onkeydown = (event) => {
  if (!summary.hidden || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  // Let the browser pan a wide page without switching to another page.
  if (event.target === readerBody && readerBody.scrollWidth > readerBody.clientWidth) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
  if (event.key === 'ArrowLeft') prev.click();
  if (event.key === 'ArrowRight') next.click();
};
function releaseReader() {
  if (!current.busy) current.pdf?.loadingTask.destroy();
  current = null;
  summaryView.disabled = false;
  canvas.width = 0;
  canvas.removeAttribute('aria-label');
  summary.replaceChildren();
}

dialog.onclose = () => {
  if (!dialog.open && current) releaseReader();
};
