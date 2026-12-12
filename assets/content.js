/* Content loader: defaults render instantly; live content from /api/content replaces them when it differs.
   Contract: window.Content.get() -> {site, systems, experience, education, certificates, skills, projects, ...}
             window.Content.load() -> Promise<{content, changed}>  (never rejects)

   Merge rule: every top-level section in the defaults is kept when that key is
   missing from /api/content, or when the row has no data. Supabase can still be
   on an older `content` table (no education or certificates row) and those
   sections still render from assets/site-data.js. A key that IS present with
   non-null data replaces that section wholesale, including an explicit empty
   list. Nested objects such as `site` are not deep-merged: only a missing
   section key falls back. */
(function(){
  const clone = o => JSON.parse(JSON.stringify(o));
  const defaults = () => {
    const src = window.DEFAULT_SITE || {};
    const out = {};
    Object.keys(src).forEach(k => { out[k] = clone(src[k]); });
    out.projects = clone(window.DEFAULT_PROJECTS || []);
    return out;
  };
  let current = defaults();

  function mergeApi(base, body){
    const next = clone(base);
    let changed = false;
    const content = body && body.content;
    Object.keys(next).forEach(k => {
      const row = content && content[k];
      if (!row || row.data == null) return;
      if (JSON.stringify(row.data) !== JSON.stringify(next[k])) { next[k] = row.data; changed = true; }
    });
    return { next, changed };
  }

  async function load(timeoutMs = 3000){
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch('/api/content', { signal: ctl.signal, cache: 'no-cache', headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error('status ' + r.status);
      const body = await r.json();
      const merged = mergeApi(defaults(), body);
      current = merged.next;
      return { content: current, changed: merged.changed };
    } catch (e) {
      return { content: current, changed: false, error: String(e) };   // offline / API down: keep defaults
    } finally { clearTimeout(t); }
  }

  /* Safe inline formatting: escape everything, then allow **bold** only. */
  const esc = s => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const rich = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  /* Only allow http(s), mailto, tel, root-relative and hash links. */
  const safeHref = h => { const s = String(h || '').trim(); return /^(https?:|mailto:|tel:|\/|#)/i.test(s) ? esc(s) : '#'; };

  window.Content = { get: () => current, load, esc, rich, safeHref };
})();
