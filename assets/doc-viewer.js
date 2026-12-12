/* Inline certificate viewer. The View control is a button: it fills the modal
   with page images and never navigates. Clicks on the backdrop or Close
   (data-pdf-close) hide it; clicks on the pages themselves do not. */
(function () {
  function viewButton(index) {
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0) return '';
    return `<button class="primary" type="button" data-view="${i}">View</button>`;
  }

  function pageMarkup(srcs, title, esc) {
    const e = typeof esc === 'function' ? esc : (s => String(s == null ? '' : s));
    const pages = Array.isArray(srcs) ? srcs : [];
    if (!pages.length) return '<p class="pdf-empty">Preview is not available for this document.</p>';
    return pages.map((src, i) => {
      const caption = pages.length > 1 ? `<figcaption>Page ${i + 1} of ${pages.length}</figcaption>` : '';
      return `<figure class="pdf-page"><img src="${e(src)}" alt="${e(title)} page ${i + 1}">${caption}</figure>`;
    }).join('');
  }

  /* True only for the backdrop and the Close control, not for the image box. */
  function shouldClose(target) {
    return !!(target && typeof target.closest === 'function' && target.closest('[data-pdf-close]'));
  }

  function onKey(event) {
    return !!(event && event.key === 'Escape');
  }

  function open(els, doc) {
    const title = (doc && doc.title) || 'Document';
    const srcs = els.previews(doc || {});
    els.titleEl.textContent = title;
    els.pages.innerHTML = pageMarkup(srcs, title, els.esc);
    if (typeof els.pages.scrollTop === 'number') els.pages.scrollTop = 0;
    els.modal.hidden = false;
  }

  function close(els) {
    if (!els.modal || els.modal.hidden) return;
    els.modal.hidden = true;
    els.pages.innerHTML = '';
  }

  window.DocViewer = { viewButton, pageMarkup, shouldClose, onKey, open, close };
})();
