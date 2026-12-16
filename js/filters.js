// Project filters: by status and by type (derived from `kind`). Pure functions, shared by the page and the tests.
export const STATUS = { building: 'Building', shipped: 'Shipped', research: 'Researching', idea: 'Idea' }; // same order as the cards
export const TYPES = { books: 'Books', games: 'Games & apps', tools: 'Tools', other: 'Other' };

export function typeOf(p) {
  const k = (p.kind || '').toLowerCase();
  if (/\bbooks?\b/.test(k)) return 'books'; // same rule as isBook in tools/pages.mjs
  if (/\bgames?\b|\bandroid\b|\bapps?\b/.test(k)) return 'games';
  if (/\btools?\b|open source/.test(k)) return 'tools';
  return 'other';
}

// f = { status: 'all' | status, type: 'all' | type }
export const shows = (p, f) => (f.status === 'all' || p.status === f.status) && (f.type === 'all' || typeOf(p) === f.type);

// Buttons for one group: 'all' plus every value present, each with how many projects it would show given the other group.
export function options(projects, group, f) {
  const names = group === 'status' ? STATUS : TYPES;
  const key = group === 'status' ? (p) => p.status : typeOf;
  const pool = projects.filter((p) => shows(p, { ...f, [group]: 'all' }));
  const all = { value: 'all', label: group === 'status' ? 'Any status' : 'All', count: pool.length };
  return [all, ...Object.keys(names).filter((v) => projects.some((p) => key(p) === v))
    .map((v) => ({ value: v, label: names[v], count: pool.filter((p) => key(p) === v).length }))];
}

// Read / write the filter in the query string (?type=books&status=shipped) so a filtered view can be shared.
export function fromQuery(search) {
  const q = new URLSearchParams(search);
  const status = q.get('status'), type = q.get('type');
  return { status: Object.hasOwn(STATUS, status ?? '') ? status : 'all', type: Object.hasOwn(TYPES, type ?? '') ? type : 'all' };
}
export function toQuery(f) {
  const q = new URLSearchParams();
  if (f.type !== 'all') q.set('type', f.type);
  if (f.status !== 'all') q.set('status', f.status);
  const s = q.toString();
  return s ? `?${s}` : '';
}
