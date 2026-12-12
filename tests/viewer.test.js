// Inline certificate viewer: View stays on the page, opens the image box,
// and a click outside that box hides it again.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const same = (actual, expected) => assert.equal(JSON.stringify(actual), JSON.stringify(expected));

function boot(fetchImpl) {
  const context = {
    window: {},
    fetch: fetchImpl,
    AbortController,
    setTimeout,
    clearTimeout,
    console
  };
  vm.createContext(context);
  for (const f of [
    'assets/site-data.js',
    'assets/projects-data.js',
    'assets/certificate-previews.js',
    'assets/content.js',
    'assets/doc-viewer.js'
  ]) {
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), context, { filename: f });
  }
  return context.window;
}

const jsonResponse = body => ({ ok: true, json: async () => body });

function node(attrs, className) {
  const n = {
    attrs: attrs || {},
    className: className || '',
    parent: null,
    hidden: false,
    innerHTML: '',
    textContent: '',
    scrollTop: 0,
    closest(sel) {
      let cur = this;
      while (cur) {
        if (sel === '[data-pdf-close]' && Object.prototype.hasOwnProperty.call(cur.attrs, 'data-pdf-close')) return cur;
        if (sel.startsWith('.') && cur.className.split(/\s+/).includes(sel.slice(1))) return cur;
        cur = cur.parent;
      }
      return null;
    }
  };
  n.append = child => { child.parent = n; return child; };
  return n;
}

/* Same decisions home.js uses: outside / Close hides the box, the pages do not. */
function click(target, els, DocViewer) {
  if (DocViewer.shouldClose(target)) DocViewer.close(els);
}
function key(event, els, DocViewer) {
  if (DocViewer.onKey(event)) DocViewer.close(els);
}

test('View is a button and does not open a new tab', () => {
  const { DocViewer } = boot(async () => { throw new Error('offline'); });
  const html = DocViewer.viewButton(0);
  assert.equal(html, '<button class="primary" type="button" data-view="0">View</button>');
  assert.doesNotMatch(html, /href|target|_blank|<a[\s>]/i);

  const home = fs.readFileSync(path.join(root, 'assets/home.js'), 'utf8');
  const block = home.slice(home.indexOf("$('certificateList')"), home.indexOf("$('projectGrid')"));
  assert.match(block, /DocViewer\.viewButton\(i\)/);
  assert.match(block, /Verify ↗/);
  assert.doesNotMatch(block, /View PDF|data-pdf=|<iframe/);
  const withoutVerify = block.replace(/\$\{doc\.verifyUrl \? `<a href="\$\{safeHref\(doc\.verifyUrl\)\}" target="_blank" rel="noopener">Verify ↗<\/a>` : ''\}/, '');
  assert.doesNotMatch(withoutVerify, /target="_blank"/);
  assert.match(home, /DocViewer\.shouldClose\(e\.target\)\) closeDoc/);
  assert.match(home, /DocViewer\.onKey\(e\)\) closeDoc/);
  assert.doesNotMatch(home, /pdfFrame|window\.open\(/);
});

test('clicking View opens that document in the box, and an outside click hides it', () => {
  const { Content, DocViewer } = boot(async () => { throw new Error('offline'); });
  const docs = Content.get().certificates;
  const modal = node({}, 'pdf-modal');
  modal.hidden = true;
  const backdrop = modal.append(node({ 'data-pdf-close': '' }, 'pdf-backdrop'));
  const dialog = modal.append(node({}, 'pdf-dialog'));
  const closeBtn = dialog.append(node({ 'data-pdf-close': '' }, ''));
  const pages = dialog.append(node({}, 'pdf-pages'));
  const titleEl = node({}, '');
  const els = { modal, pages, titleEl, esc: Content.esc, previews: Content.certificatePreviews };

  DocViewer.open(els, docs[1]);
  assert.equal(modal.hidden, false, 'the viewer box opens');
  assert.equal(titleEl.textContent, docs[1].title);
  assert.match(pages.innerHTML, new RegExp(docs[1].previews[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(pages.innerHTML, /great-lakes-pgp-data-science-engineering-transcript-1\.webp/);
  assert.match(pages.innerHTML, /<img /);

  click(pages, els, DocViewer);
  click(dialog, els, DocViewer);
  assert.equal(modal.hidden, false, 'clicks inside the box leave the image up');
  assert.match(pages.innerHTML, /<img /);

  click(backdrop, els, DocViewer);
  assert.equal(modal.hidden, true, 'a click outside the box hides it');
  assert.equal(pages.innerHTML, '', 'the image is removed');

  DocViewer.open(els, docs[0]);
  assert.equal(modal.hidden, false);
  click(closeBtn, els, DocViewer);
  assert.equal(modal.hidden, true);
  assert.equal(pages.innerHTML, '');

  DocViewer.open(els, docs[2]);
  key({ key: 'Enter' }, els, DocViewer);
  assert.equal(modal.hidden, false);
  key({ key: 'Escape' }, els, DocViewer);
  assert.equal(modal.hidden, true);
  assert.equal(pages.innerHTML, '');
});

test('preview images are derived from the PDF path when Supabase omits them', async () => {
  const file = '/assets/certificates/great-lakes-pgp-data-science-engineering-certificate.pdf';
  const win = boot(async () => jsonResponse({
    content: {
      certificates: {
        data: [{ type: 'Certificate', title: 'From Supabase', file, verifyUrl: 'https://www.mygreatlearning.com/certificate/FOQGCUXB' }],
        version: 4
      }
    }
  }));
  const { content } = await win.Content.load();
  assert.equal(content.certificates[0].previews, undefined);
  const pages = win.Content.certificatePreviews(content.certificates[0]);
  same(pages, win.CERTIFICATE_PREVIEWS[file]);
  assert.equal(pages.length, 1);
  for (const src of pages) {
    const buf = fs.readFileSync(path.join(root, src.slice(1)));
    assert.equal(buf.subarray(0, 4).toString(), 'RIFF', src);
    assert.equal(buf.subarray(8, 12).toString(), 'WEBP', src);
  }

  const fresh = boot(async () => { throw new Error('offline'); });
  for (const doc of fresh.Content.get().certificates) {
    same(fresh.Content.certificatePreviews(doc), doc.previews);
    same(fresh.Content.certificatePreviews({ file: doc.file }), doc.previews);
    const head = fs.readFileSync(path.join(root, doc.file.slice(1))).subarray(0, 5).toString();
    assert.equal(head, '%PDF-', doc.file);
  }
});

test('an explicit preview list wins, and a script URL falls back to the PDF map', () => {
  const { Content, DocViewer, CERTIFICATE_PREVIEWS } = boot(async () => { throw new Error('offline'); });
  const file = '/assets/certificates/iit-madras-code-advanced-certification-data-science-ai.pdf';
  same(
    Content.certificatePreviews({ file, previews: ['/assets/certificates/previews/custom.webp'] }),
    ['/assets/certificates/previews/custom.webp']
  );
  same(
    Content.certificatePreviews({ file, previews: ['javascript:alert(1)'] }),
    CERTIFICATE_PREVIEWS[file]
  );
  CERTIFICATE_PREVIEWS['/assets/certificates/multi.pdf'] = ['/p-1.webp', '/p-2.webp'];
  const srcs = Content.certificatePreviews({ file: '/assets/certificates/multi.pdf' });
  same(srcs, ['/p-1.webp', '/p-2.webp']);
  const html = DocViewer.pageMarkup(srcs, 'Multi "doc"', Content.esc);
  assert.equal((html.match(/<img /g) || []).length, 2);
  assert.match(html, /Page 1 of 2/);
  assert.match(html, /Page 2 of 2/);
  assert.match(html, /alt="Multi &quot;doc&quot; page 1"/);
});

test('a single preview is capped to the viewer height and is not blurred', () => {
  const css = fs.readFileSync(path.join(root, 'assets/home.css'), 'utf8');
  const imgRule = css.match(/\.pdf-page img\{[^}]+\}/);
  assert.ok(imgRule, 'preview image rule exists');
  assert.match(imgRule[0], /width:auto/);
  assert.match(imgRule[0], /height:auto/);
  assert.match(imgRule[0], /max-width:min\(100%/);
  assert.match(imgRule[0], /max-height:calc\(100dvh/);
  assert.match(imgRule[0], /object-fit:contain/);
  assert.doesNotMatch(imgRule[0], /width:100%|filter:|blur\(|transform:/);
  const dialog = css.match(/\.pdf-dialog\{[^}]+\}/);
  assert.match(dialog[0], /width:fit-content/);
  assert.match(dialog[0], /max-width:100%/);
  assert.match(dialog[0], /max-height:100%/);
  assert.match(dialog[0], /display:flex/);
  assert.match(dialog[0], /flex-direction:column/);
  const pages = css.match(/\.pdf-pages\{[^}]+\}/);
  assert.match(pages[0], /overflow:hidden/);
  assert.match(css, /\.pdf-bar h3\{[^}]*-webkit-line-clamp:2/);
});

test('the homepage modal is an image box, not a PDF frame', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /id="pdfModal"/);
  assert.match(html, /id="pdfPages"/);
  assert.match(html, /class="pdf-backdrop"[^>]*data-pdf-close/);
  assert.match(html, /id="pdfClose"[^>]*data-pdf-close/);
  assert.doesNotMatch(html, /<iframe/);
  const previewsAt = html.indexOf('/assets/certificate-previews.js');
  const contentAt = html.indexOf('/assets/content.js');
  const viewerAt = html.indexOf('/assets/doc-viewer.js');
  const homeAt = html.indexOf('/assets/home.js');
  assert.ok(previewsAt !== -1 && previewsAt < contentAt && contentAt < viewerAt && viewerAt < homeAt);
});
