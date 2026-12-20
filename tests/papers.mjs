import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sampleText, buildIndex, searchIndex, splitIntoPassages, summarize } from '../papers.js';

test('cited sentences retain decimal values and page numbers', () => {
  const measurements = 'Average stream temperature increased from 4.25 to 6.75 degrees across the three measurement sites.';
  const conclusion = 'The change was largest near the mouth of the river.';
  const next = 'Temperatures at the upstream station were 2.25 degrees lower.';
  const paper = { pages: [
    { number: 5, text: measurements + ' ' + conclusion },
    { number: 6, text: next }
  ] };
  assert.deepEqual(summarize(paper).map(item => [item.sentence, item.page]), [
    [measurements, 5], [conclusion, 5], [next, 6]
  ]);
});

test('a single passage does not produce duplicate hits from its last 28 words', () => {
  const text = 'snow '.repeat(169) + 'catchment';
  const passages = splitIntoPassages(text, 3);
  const index = buildIndex([{ id: 'example', title: 'River flow', passages }]);
  assert.equal(searchIndex('catchment', index).length, 1);
  assert.deepEqual(passages, [{ page: 3, text }]);
});

test('short tokens at a page boundary are still indexed', () => {
  const passages = splitIntoPassages('x '.repeat(170) + 'ice', 7);
  assert.equal(passages.length, 2);
  assert.equal(passages[1].text, 'x '.repeat(28) + 'ice');
  assert.equal(passages[1].page, 7);
  assert.deepEqual(splitIntoPassages('   ', 8), []);
});

test('prepared sample passages match their PDFs and retain page numbers', async () => {
  const directory = new URL('../assets/samples/', import.meta.url);
  const entries = JSON.parse(await readFile(new URL('text.json', directory), 'utf8'));
  for (const [name, entry] of Object.entries(entries)) {
    const pdf = await readFile(new URL(name, directory));
    const result = await sampleText(pdf, entry);
    assert.equal(result.title, entry.title);
    assert.equal(result.pageCount, 2);
    assert.deepEqual(result.passages, entry.pages.flatMap((text, i) => splitIntoPassages(text, i + 1)));
    assert.equal(await sampleText(pdf.subarray(1), entry), null);
    assert.equal(await sampleText(pdf, { ...entry, pages: [null] }), null);
    assert.equal(await sampleText(pdf, undefined), null);
  }
});
