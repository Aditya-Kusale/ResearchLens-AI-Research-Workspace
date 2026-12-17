// A shared 24-unit grid keeps the controls aligned at text size.
const paths = {
  library: 'M4 4v16M9 4v16M14 5l4-1 3 15-4 1z',
  bookmark: 'M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-5-7 5z',
  compare: 'M8.5 5a7 7 0 1 0 .01 0M15.5 5a7 7 0 1 0 .01 0',
  help: 'M12 2a10 10 0 1 0 .01 0M9 9a3 3 0 1 1 4.5 2.6q-1.5.9-1.5 2M12 17v.1',
  search: 'M10.5 3a7.5 7.5 0 1 0 .01 0M16 16l5 5',
  zoom: 'M10.5 3a7.5 7.5 0 1 0 .01 0M16 16l5 5M7.5 10.5h6m-3-3v6',
  plus: 'M4 12h16M12 4v16',
  arrow: 'M3 12h17m-7-7 7 7-7 7',
  back: 'M21 12H4m7-7-7 7 7 7',
  external: 'M5 19 19 5M6 5h13v13',
  down: 'M6 9l6 6 6-6',
  sort: 'M6 4v16m-4-4 4 4 4-4M12 5h10m-10 5h7m-7 5h4',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list: 'M3 5h1m-1 7h1m-1 7h1M8 5h13M8 12h13M8 19h13',
  upload: 'M12 16V3M7 8l5-5 5 5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4',
  lock: 'M4 11h16v10H4zM7 11V8a5 5 0 0 1 10 0v3m-5 4v2',
  close: 'M5 5l14 14M5 19 19 5',
  file: 'M5 3h9l5 5v13H5zM14 3v5h5M9 12h6m-6 4h4',
  summary: 'M4 4h16M4 9h16M4 14h8m-8 5h5M18 12q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5Z',
  trash: 'M3 6h18M5 6l1 15h12l1-15M9 6V3h6v3m-5 4v7m4-7v7',
};
export function icon(name) {
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
for (const placeholder of document.querySelectorAll('[data-icon]')) {
  placeholder.outerHTML = icon(placeholder.dataset.icon);
}
