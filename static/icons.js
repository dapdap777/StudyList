const paths = {
  list: 'M9 5h12M9 12h12M9 19h12M2 5l1.5 1.5L6 3.5M2 12l1.5 1.5L6 10.5M2 19l1.5 1.5L6 17.5',
  calendar:
    'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M3 10h18M8 3v4m8-4v4M8 14h.1m3.9 0h.1m3.9 0h.1M8 17h.1m3.9 0h.1',
  chart: 'M4 20V10h3v10zM10.5 20V4h3v16zM17 20v-7h3v7z',
  bell: 'M5 10a7 7 0 1 1 14 0q0 4 2 7H3q2-3 2-7M10 20q2 3 4 0',
  down: 'M6 9l6 6 6-6',
  plus: 'M12 5v14M5 12h14',
  close: 'M5 5l14 14M19 5L5 19',
  next: 'M9 6l6 6-6 6',
  prev: 'M15 6l-6 6 6 6',
  check: 'M5 12l4.5 4.5L19 7',
  filter: 'M3 7h5m4 0h9M3 17h10m4 0h4M8 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m5 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  dots: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  repeat: 'M4 10V8q0-3 3-3h13m-3-3 3 3-3 3m3 6v2q0 3-3 3H4m3-3-3 3 3 3',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  flag: 'M5 21V4q3-2 7 0t7 0v10q-3 2-7 0t-7 0',
  target: 'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-4 0v4h4',
  edit: 'M4 15L16 3q2-2 5 2L9 18l-6 2zM14 5l5 5M13 20h8',
  trash: 'M4 6h16m-11 0V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  book: 'M12 6Q7 3 2 5v14q6-2 10 1 4-3 10-1V5Q17 3 12 6v14',
  fire: 'M12 22C2 22 1 12 8 8q0 3 2 3 4-3 0-10 9 3 8 12l2-3q4 12-8 12Z',
  pie: 'M10 3a9 9 0 1 0 11 11H10ZM14 2v8h8q-1-7-8-8Z',
};
function icon(name, size = 18) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${name === 'fire' ? '#ff944e' : 'none'}" stroke="currentColor" stroke-width="${name === 'dots' ? 3.6 : 1.85}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
document
  .querySelectorAll('[data-icon]')
  .forEach((el) =>
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, el.id === 'inbox' ? 22 : 18)),
  );
