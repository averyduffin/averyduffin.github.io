// Renders the site from content/*.json and starts the 3D sky. Add a project or an update by editing the JSON only.
import { STATUS, shows, options, fromQuery, toQuery } from './filters.js';
const ICON = { shipped: '✦', building: '🛠', research: '🔎', idea: '💡' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const $ = (id) => document.getElementById(id);
const BUILT_BY = { 'ai-agents': 'Built overnight by AI agents' };
const NOW_MAX = 5, LOG_MAX = 8; // items shown before "more"
const page = (p) => `p/${encodeURIComponent(p.id)}.html`;

async function load(name) {
  const r = await fetch(`content/${name}.json`, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`content/${name}.json: ${r.status}`);
  return r.json();
}

function card(p) {
  const pic = p.image
    ? `<div class="pic ${/cover|zombies|peter-pan/.test(p.image) ? 'cover' : ''}" style="background-image:url('${esc(p.image)}')" role="img" aria-label="${esc(p.title)}"></div>`
    : `<div class="pic none">${ICON[p.status] ?? '✦'}</div>`;
  const links = (p.links || []).map((l) => `<a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`).join('')
    || (/\bbooks?\b/i.test(p.kind || '') ? '<span class="btn soon">Coming soon</span>' : ''); // same rule as tools/pages.mjs
  return `<article class="card" id="p-${esc(p.id)}" data-status="${esc(p.status)}">
    ${pic}
    <div class="body">
      <div class="meta"><span class="status ${esc(p.status)}">${STATUS[p.status] ?? esc(p.status)}</span><span>${esc(p.kind)}</span><span>Updated ${fmt(p.updated)}</span></div>
      ${BUILT_BY[p.builtBy] ? `<span class="badge-ai" title="Built overnight by AI coding agents, reviewed by Avery each morning">${BUILT_BY[p.builtBy]}</span>` : ''}
      <h3><a href="${page(p)}">${esc(p.title)}</a></h3>
      <p class="tag">${esc(p.tagline)}</p>
      <details><summary>More</summary><p>${esc(p.description)}</p>
        ${p.highlights?.length ? `<ul>${p.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}</details>
      ${p.tags?.length ? `<div class="tags">${p.tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="actions"><a class="btn primary" href="${page(p)}" aria-label="Full story: ${esc(p.title)}">Full story →</a>${links}</div>
    </div>
  </article>`;
}

// The "Now" strip: what's being built (projects with status "building"), what's stuck and what's next (from site.json, written by hand).
function nowStrip(now, projects) {
  const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
  const item = (x) => `<li>${byId[x.project] ? `<a href="#p-${esc(x.project)}" data-id="${esc(x.project)}">${esc(byId[x.project].title)}</a>: ` : ''}${esc(x.text)}</li>`;
  // Newest first; past the first few, link to the filtered grid instead of a wall of text on phones.
  const active = projects.filter((p) => p.status === 'building').sort((a, b) => b.updated.localeCompare(a.updated));
  const building = active.slice(0, NOW_MAX).map((p) => item({ project: p.id, text: p.tagline })).join('')
    + (active.length > NOW_MAX ? `<li class="more"><a href="?status=building#projects" data-filter="building">+ ${active.length - NOW_MAX} more in progress →</a></li>` : '');
  const col = (title, cls, body) => `<div class="now-col ${cls}"><h3>${title}</h3>${body}</div>`;
  // Say so when the hand-written part hasn't been touched for over two weeks, instead of pretending it's current.
  const age = now.week ? (Date.now() - new Date(`${now.week}T12:00:00`)) / 864e5 : 0;
  const week = now.week ? `<p class="now-week">Week of ${fmt(now.week)}${age > 14 ? ` <span class="now-stale">· not updated for ${Math.floor(age / 7)} weeks</span>` : ''}</p>` : '';
  return week + `<div class="now-cols">${[
    col('Building', 'building', `<ul>${building}</ul>`),
    col('Stuck', 'stuck', now.stuck?.length ? `<ul>${now.stuck.map(item).join('')}</ul>` : '<p class="muted">Nothing logged as stuck this week.</p>'),
    col('Next', 'next', now.next?.length ? `<ul>${now.next.map(item).join('')}</ul>` : '<p class="muted">Not decided yet.</p>'),
  ].join('')}</div>`;
}

// Two filter groups (type and status), combined. The choice is kept in the URL so a filtered view can be shared.
let allProjects = [], filter = { status: 'all', type: 'all' };
function setFilter(f, push = true) {
  filter = f;
  const group = (g, title) => `<div class="filter-group" role="group" aria-label="${title}">${options(allProjects, g, f).map((o) =>
    `<button type="button" data-g="${g}" data-v="${o.value}" aria-pressed="${f[g] === o.value}"${o.count || f[g] === o.value ? '' : ' disabled'}>${o.label} <span class="n">${o.count}</span></button>`).join('')}</div>`;
  const had = $('filters').contains(document.activeElement) && document.activeElement.dataset;
  $('filters').innerHTML = group('type', 'Filter projects by type') + group('status', 'Filter projects by status');
  if (had) $('filters').querySelector(`[data-g="${had.g}"][data-v="${had.v}"]`)?.focus(); // keep keyboard focus after re-render
  let n = 0;
  for (const p of allProjects) { const c = $(`p-${p.id}`); if (c) { c.hidden = !shows(p, f); n += !c.hidden; } }
  $('filter-empty').hidden = n > 0;
  if (push) history.replaceState(null, '', `${location.pathname}${toQuery(f)}${location.hash}`);
}

export function focusProject(id) {
  const el = $(`p-${id}`);
  if (!el) return;
  if (el.hidden) setFilter({ status: 'all', type: 'all' });
  el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  el.querySelector('details')?.setAttribute('open', '');
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

async function main() {
  const [site, projects, updates] = await Promise.all([load('site'), load('projects'), load('updates')]);
  const order = { building: 0, shipped: 1, research: 2, idea: 3 };
  projects.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || b.updated.localeCompare(a.updated));

  $('name').textContent = site.name;
  $('tagline').textContent = site.tagline; // also in index.html so it paints before JS
  $('intro').textContent = site.intro;
  $('links').innerHTML = site.links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('');

  $('now-list').innerHTML = nowStrip(site.now || {}, projects);
  $('now-list').addEventListener('click', (e) => {
    const a = e.target.closest('[data-id]'); if (a) { e.preventDefault(); focusProject(a.dataset.id); }
    const m = e.target.closest('[data-filter]'); if (m) { e.preventDefault(); setFilter({ status: m.dataset.filter, type: 'all' }); $('projects').scrollIntoView(); }
  });

  $('grid').innerHTML = projects.map(card).join('');
  allProjects = projects;
  setFilter(fromQuery(location.search), false);
  $('filters').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-g]'); if (!b) return;
    setFilter({ ...filter, [b.dataset.g]: b.dataset.v });
  });
  $('filter-reset').addEventListener('click', () => setFilter({ status: 'all', type: 'all' }));

  const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
  updates.sort((a, b) => b.date.localeCompare(a.date));
  $('updates').innerHTML = updates.map((u, i) => `<li${i >= LOG_MAX ? ' hidden' : ''}><time datetime="${esc(u.date)}">${fmt(u.date)}</time>${byId[u.project] ? `<a href="#p-${esc(u.project)}" data-id="${esc(u.project)}">${esc(byId[u.project].title)}</a> · ` : ''}${esc(u.text)}</li>`).join('');
  if (updates.length > LOG_MAX) {
    $('log-more').hidden = false; $('log-more').textContent = `Show all ${updates.length} entries`;
    $('log-more').addEventListener('click', () => { $('updates').querySelectorAll('li[hidden]').forEach((li) => (li.hidden = false)); $('log-more').hidden = true; });
  }
  $('updates').addEventListener('click', (e) => { const a = e.target.closest('[data-id]'); if (a) { e.preventDefault(); focusProject(a.dataset.id); } });
  $('how-steps').innerHTML = site.how.map((h) => `<div><b>${esc(h.title)}</b><p>${esc(h.text)}</p></div>`).join('');
  if (updates[0]) $('updated').textContent = `Last updated ${fmt(updates[0].date)}.`;

  const fromHash = () => { if (location.hash.startsWith('#p-')) focusProject(decodeURIComponent(location.hash.slice(3))); };
  setTimeout(fromHash, 300);
  addEventListener('hashchange', fromHash);

  try {
    const { startSky } = await import('./scene.js');
    const sky = startSky($('sky'), projects, { onPick: focusProject, label: $('star-label'), statusName: STATUS });
    // Stars brighten while their card is on screen
    if (sky && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => es.forEach((e) => sky.highlight(e.target.id.slice(2), e.isIntersecting)), { threshold: 0.4 });
      document.querySelectorAll('.card').forEach((c) => io.observe(c));
    }
  } catch (e) { console.warn('3D sky unavailable:', e); }
}

main().catch((e) => { console.error(e); $('intro').textContent = 'Could not load the content. If you opened this file directly, serve the folder instead (python3 -m http.server).'; });
