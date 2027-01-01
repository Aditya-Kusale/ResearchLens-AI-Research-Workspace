const DB_NAME = 'researchlens-local';
const DB_VERSION = 1;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
const CHUNK_WORDS = 170;
const STOP_WORDS = new Set(('a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not of off on once only or other ought our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves also may might must shall shoulds using use used useds').split(/\s+/));

export function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

export function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('papers', { keyPath: 'id' });
      store.createIndex('uploadedAt', 'uploadedAt');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Wait for commit, not just request success (a quota failure can still abort a write).
export function transact(db, mode, action) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('papers', mode);
    const request = action(transaction.objectStore('papers'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function readPdf(buffer) {
  const pdf = await import('./vendor/pdfjs/pdf.min.mjs');
  pdf.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  // The worker takes ownership of the buffer it receives.
  const task = pdf.getDocument({ data: new Uint8Array(buffer.slice(0)), isEvalSupported: false });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy();
    if (error.name === 'PasswordException') throw new Error('Use a PDF without password protection.');
    throw new Error('This PDF could not be opened. Check that the file is valid.');
  }
}

export function splitIntoPassages(text, pageNumber) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const passages = [];
  for (let start = 0; start < words.length; start += CHUNK_WORDS - 28) {
    const passage = words.slice(start, start + CHUNK_WORDS).join(' ').trim();
    passages.push({ page: pageNumber, text: passage });
    // Do not emit a final passage made entirely of the preceding overlap.
    if (start + CHUNK_WORDS >= words.length) break;
  }
  return passages;
}

// Only the bundled examples have prepared text. A changed PDF must be parsed
// again so that search results and page citations match the reader.
export async function sampleText(buffer, entry) {
  if (!entry?.title || !Array.isArray(entry.pages) || !entry.pages.length ||
      !entry.pages.every(text => typeof text === 'string' && text.trim()) ||
      !globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (hash !== entry.sha256) return null;
  const pages = entry.pages.map((text, i) => ({number: i + 1, text}));
  const passages = pages.flatMap(page => splitIntoPassages(page.text, page.number));
  return {title: entry.title, pages, passages, pageCount: pages.length};
}

export async function extractPdf(file, onProgress, sampleId) {
  const buffer = await file.arrayBuffer();
  const pdf = await readPdf(buffer);
  try {
    const pages = [];
    const passages = [];
    let title = file.name.replace(/\.pdf$/i, '');
    try {
      const metadata = await pdf.getMetadata();
      if (metadata?.info?.Title?.trim()) title = metadata.info.Title.trim();
    } catch { /* Some PDFs do not expose metadata. */ }

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      // In the bundled field notes, only the 12-point body copy is evidence.
      // Keep all selectable text in user imports, regardless of formatting.
      const items = sampleId ? content.items.filter((item) => item.height === 12) : content.items;
      const text = items.map((item) => item.str || '').join(' ').replace(/\s+/g, ' ').trim();
      pages.push({ number: pageNumber, text });
      passages.push(...splitIntoPassages(text, pageNumber));
      onProgress?.(pageNumber, pdf.numPages);
    }
    if (!passages.length) throw new Error('No selectable text was found. This may be a scanned PDF; OCR is not included yet.');

    return {
      id: sampleId || crypto.getRandomValues(new Uint32Array(4)).join('-'), name: file.name, title, size: file.size,
      pageCount: pdf.numPages, uploadedAt: new Date().toISOString(), pages, passages,
      fileBuffer: buffer,
    };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export function words(text) {
  const tokens = text.toLowerCase().match(/[\p{L}\d][\p{L}\p{M}\d'-]+/gu) || [];
  return tokens.filter((word) => !STOP_WORDS.has(word));
}

function termCounts(text) {
  const counts = new Map();
  for (const word of words(text)) counts.set(word, (counts.get(word) || 0) + 1);
  return counts;
}

export function buildIndex(papers) {
  const docs = papers.flatMap((paper) => paper.passages.map((passage) => ({ ...passage, paperId: paper.id, paperTitle: paper.citationTitle ?? paper.title })));
  const df = new Map();
  const countsByPassage = docs.map((doc) => termCounts(doc.text));
  countsByPassage.forEach((counts) => counts.forEach((_, term) => df.set(term, (df.get(term) || 0) + 1)));
  const lengths = countsByPassage.map((counts) => [...counts.values()].reduce((sum, n) => sum + n, 0));
  const averageLength = lengths.reduce((sum, n) => sum + n, 0) / lengths.length || 1;
  return { docs, df, countsByPassage, lengths, averageLength };
}

export function searchIndex(query, index, limit = 5) {
  const queryTerms = [...new Set(words(query))];
  if (!queryTerms.length || !index.docs.length) return [];
  const n = index.docs.length;
  const ranked = index.docs.map((doc, position) => {
    const counts = index.countsByPassage[position];
    const length = index.lengths[position];
    let score = 0;
    queryTerms.forEach((term) => {
      const frequency = counts.get(term) || 0;
      if (!frequency) return;
      const inverseFrequency = Math.log(1 + (n - (index.df.get(term) || 0) + 0.5) / ((index.df.get(term) || 0) + 0.5));
      score += inverseFrequency * (frequency * 2.2) / (frequency + 1.2 * (0.25 + 0.75 * length / index.averageLength));
    });
    return { ...doc, score };
  });
  return ranked.filter((doc) => doc.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}

export function summarize(paper, maxSentences = 4) {
  const source = paper.pages.map((page) => page.text).join(' ');
  // Keep decimal measurements and punctuation within the cited sentence.
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : null;
  const sentences = paper.pages.flatMap(({ text, number }) => {
    const parts = segmenter
      ? Array.from(segmenter.segment(text), item => item.segment)
      : text.split(/(?<=[.!?])\s+/);
    return parts.map(sentence => ({ sentence: sentence.trim(), page: number }));
  });
  const docCounts = termCounts(source);
  const scored = sentences.map(({ sentence, page }, position) => {
    const sentenceWords = words(sentence);
    const score = sentenceWords.reduce((sum, word) => sum + Math.log1p(docCounts.get(word) || 0), 0) / Math.max(1, Math.sqrt(sentenceWords.length));
    return { sentence, page, position, score };
  }).filter((item) => item.sentence.length > 35);
  return scored.sort((a, b) => b.score - a.score).slice(0, maxSentences).sort((a, b) => a.position - b.position);
}

function topicScores(paper) {
  const counts = termCounts(paper.pages.map((page) => page.text).join(' '));
  const max = [...counts.values()].reduce((high, n) => Math.max(high, n), 1);
  return new Map([...counts].map(([term, count]) => [term, count / max]));
}

export function getCollectionAnalysis(papers) {
  if (papers.length < 2) return { themes: [], distinct: [], gaps: [] };
  const scores = papers.map(topicScores);
  const union = new Set(scores.flatMap((map) => [...map.keys()]));
  const rows = [...union].map((term) => {
    const perPaper = scores.map((map) => map.get(term) || 0);
    const coverage = perPaper.filter((value) => value > 0.06).length;
    const mean = perPaper.reduce((sum, value) => sum + value, 0) / scores.length;
    return { term, coverage, mean, perPaper, prominent: perPaper.some((score) => score > 0.16) };
  });
  const themes = rows.filter((row) => row.coverage >= 2 && row.term.length > 3).sort((a, b) => b.coverage - a.coverage || b.mean - a.mean).slice(0, 8);
  const distinct = rows.filter((row) => row.coverage === 1).sort((a, b) => b.mean - a.mean).slice(0, 8);
  const gaps = papers.map((paper, index) => {
    const absent = rows.filter((row) => row.perPaper[index] < 0.04 && row.prominent).sort((a, b) => b.mean - a.mean).slice(0, 4);
    return { paper, absent };
  }).filter((item) => item.absent.length);
  return { themes, distinct, gaps };
}
