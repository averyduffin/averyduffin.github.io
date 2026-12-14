// Share button on project pages: the phone's share sheet where there is one, otherwise copy the link.
for (const b of document.querySelectorAll('[data-share]')) {
  b.hidden = false;
  const say = (text) => { b.textContent = text; setTimeout(() => (b.textContent = 'Share'), 2500); };
  b.addEventListener('click', async () => {
    const url = b.dataset.share;
    try { if (navigator.share) return await navigator.share({ title: document.title, url }); } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); say('Link copied ✓'); } catch { say('Copy the address bar to share'); }
  });
}
