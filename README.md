# ResearchLens AI

**[Open dashboard](https://aditya-kusale.github.io/ResearchLens-AI-Research-Workspace/)** · [Compare papers](https://aditya-kusale.github.io/ResearchLens-AI-Research-Workspace/#insights)

Choose **Compare** while the sample PDFs load. The comparison stays open when the papers arrive. Select a term to see counts and jump to the first matching page. Activating a shared or distinct term moves keyboard focus to **Matching passages**. The **Library** return link moves focus back to **Explore your papers**. When browser Back or Forward switches views, any open dialog closes and focus moves to the destination heading.

ResearchLens AI is a private, browser-based research workspace for exploring papers. Import PDFs, find relevant passages with page-level citations, create extractive summaries, and compare themes across your collection—all stored locally in your browser.

![ResearchLens library with three sample papers](assets/library.png)

<details>
<summary>Compare mentions of a term across papers</summary>

![Compare mentions of a term across papers](assets/compare.png)

</details>

## What works

- Search results show five passages per page. If papers share a title, their filenames appear in search, comparisons, the reader and downloaded citations. Check those filenames before sharing notes. In search results and **Compare**, screen readers announce the paper title alongside each page number. **Download all passages** saves every ranked match with the query, paper title and source page in a plain text file on your device.

- Try three original two-page examples in **Sample papers**. Switch to **My papers** for your own collection. The library and removal dialog show the original filename so you can distinguish versions with the same PDF title.
- Save papers, switch between grid and list views, and follow summary links to their source pages.
- Bookmarks update across tabs in the same browser profile and origin. In **Saved papers**, bookmark changes wait until the reader or removal dialog closes. When another tab removes the last bookmark, focus moves from the hidden sort or layout controls to **Library**. If another tab unsaves the paper while you cancel removal, focus moves to the next available bookmark or the **Library** link. Each paper has its own bookmark record so simultaneous saves in different tabs do not overwrite each other. Existing bookmark lists remain readable. Browsers with Web Locks serialize simultaneous saves. Press the bookmark button again to undo a save even while another tab is writing. If storage is unavailable, bookmarks stay in the current tab only.
- Removing a PDF updates the library even if another tab is saving bookmarks. Focus moves to the next available title, or to **Add PDFs** when the library is empty. Removing the last saved paper in **Saved papers** focuses the **Library** link. Canceling keeps focus on the removal button.
- To see PDFs added or removed in another tab, switch back to **My papers** or reload the page.

- Import multiple text-based PDFs by file picker or drag and drop.
- Extract text page by page in the browser with PDF.js.
- Keep extracted text and the original PDFs in browser IndexedDB so the collection survives a refresh on that device.
- Split pages into overlapping passages and rank them for questions with a local TF-IDF retrieval index.
- Open a source citation in the PDF reader at its cited page. Use the left and right arrow keys to turn pages. After **Zoom in**, press Tab to focus the document and use the arrow keys to pan. Press Shift+Tab to return to the toolbar and turn pages again. Following a summary citation moves keyboard focus to the PDF button.
- Create extractive paper summaries from sentences in the source.
- Select a term in **Compare** to see its total mentions in each paper and open the first matching page. Counts use original pages, so overlapping passages are counted only once.
- Compare shared vocabulary, paper-specific emphasis, and possible coverage gaps across papers.
- Remove papers and their local data from the collection.

## Run locally

Serve this directory over HTTP, then open it in a modern browser. PDF.js, its worker, fonts and sample documents are bundled locally.

```sh
python -m http.server 8000
```

Then visit `http://localhost:8000`.

## Privacy and current limits

PDF contents and the search index stay in the browser's IndexedDB; they are not uploaded to a server. This static MVP does not use a language model or external vector database. Search uses BM25 lexical ranking, summaries select source sentences, and collection comparisons are vocabulary-based signals. Treat retrieved passages as evidence to review, and verify potential gaps against the papers themselves. Scanned PDFs without selectable text need OCR, which is not included.

## Text processing tests

Run `node --test tests/papers.mjs` with Node.js 22.12 or newer to check measurement precision, page citations and passage boundaries. Existing indexed documents keep their saved passages until imported again.

The three bundled PDFs include prepared page text in `assets/samples/text.json`. The browser checks each PDF’s SHA-256 digest before using the text for search and comparison. If the PDF changes or the text is unavailable, PDF.js extracts the text locally. The reader always displays the original PDF. Personal uploads always use PDF.js.

After replacing a sample PDF, run `node tests/samples.cjs --write` with the local server and Playwright set up as described below. Review the generated text and run the browser tests before committing.

## Browser tests

Start the local server above. In a second terminal, run the following from the repository root with Node.js installed.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/samples.cjs
node tests/workspace.cjs
node tests/bookmarks.cjs
```

Set `RESEARCHLENS_URL` to use another server or `CHROMIUM_PATH` for a local browser. The tests exercise imports, rapid switching between PDFs, reading, search, comparison, bookmarks, reloads, restricted storage and mobile layouts in isolated browser contexts.

## Next steps toward the full platform

1. Add an opt-in embedding model and semantic vector search.
2. Add a secured API for grounded answer synthesis and citation verification.
3. Add OCR for scanned papers and richer citation/reference extraction.
4. Add accounts and encrypted synchronization for collections across devices.

## License

ResearchLens AI is available under the [MIT License](LICENSE).
