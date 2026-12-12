// Homepage content merge. Defaults in assets/site-data.js must survive when
// /api/content (Supabase) has not been updated with the new section keys.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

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
  for (const f of ['assets/site-data.js', 'assets/projects-data.js', 'assets/content.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), context, { filename: f });
  }
  return context.window;
}

const jsonResponse = body => ({ ok: true, json: async () => body });
// Content objects are created inside a vm realm, so deepStrictEqual rejects
// them even when the values match. Compare the JSON instead.
const same = (actual, expected) => assert.equal(JSON.stringify(actual), JSON.stringify(expected));

test('education entries are the five sheet rows, newest first', () => {
  const { Content } = boot(async () => { throw new Error('offline'); });
  const rows = Content.get().education.map(e => [e.program, e.school, e.when]);
  same(rows, [
    ['Post Graduate Program in Data Science and Engineering', 'Great Lakes Executive Learning | Great Lakes Institute of Management, Bengaluru', 'Jun 2024 – Jan 2025'],
    ['Certification in Data Science and AI', 'CODE, IIT Madras, Chennai', 'Dec 2021 – Sep 2022'],
    ['Integrated Masters in Physics', 'University of Hyderabad, Hyderabad', '2013 – 2018'],
    ['12th', 'S.V.H.S.S, Palemad', '2010 – 2012'],
    ['10th', 'S.V.H.S, Palemad', '2009 – 2010']
  ]);
});

test('certificates point at the three committed PDFs and their verification URLs', () => {
  const { Content } = boot(async () => { throw new Error('offline'); });
  const docs = Content.get().certificates;
  assert.equal(docs.length, 3);
  const byUrl = Object.fromEntries(docs.map(d => [d.verifyUrl, d]));

  const transcript = byUrl['https://www.mygreatlearning.com/certificate/HNDPBJIA'];
  assert.equal(transcript.type, 'Transcript');
  assert.equal(transcript.issuer, 'Great Lakes Executive Learning');
  assert.equal(transcript.date, '7th March 2025');
  assert.equal(transcript.studentId, 'ZAEOU9KV0W');
  assert.equal(transcript.credentialId, 'HNDPBJIA');
  assert.equal(transcript.courses.length, 14);
  same(
    transcript.courses.filter(c => c.status === 'Complete').map(c => c.name),
    ['Database Management Systems - I', 'Database Management Systems - II']
  );
  assert.ok(transcript.courses.every(c => c.status === 'Excel' || c.status === 'Complete'));

  const certificate = byUrl['https://www.mygreatlearning.com/certificate/FOQGCUXB'];
  assert.equal(certificate.type, 'Certificate');
  assert.equal(certificate.date, 'January 2025');
  assert.equal(certificate.studentId, 'ZAEOU9KV0W');
  assert.equal(certificate.credentialId, 'FOQGCUXB');

  const iit = byUrl['https://skillsacademy.iitm.ac.in/iitprogram/pages/certificate/DSA05478_32.pdf'];
  assert.equal(iit.type, 'Certificate');
  assert.equal(iit.title, 'Advanced Certification in Data Science and AI');
  assert.match(iit.issuer, /IIT Madras/);
  assert.equal(iit.date, 'Dec-2021 to Sep-2022');
  assert.equal(iit.credentialId, 'DSA05478_32');

  for (const doc of docs) {
    assert.match(doc.file, /^\/assets\/certificates\/[a-z0-9-]+\.pdf$/);
    const abs = path.join(root, doc.file.slice(1));
    const head = fs.readFileSync(abs).subarray(0, 5).toString();
    assert.equal(head, '%PDF-', doc.file);
    assert.equal(Content.safeHref(doc.file).startsWith('/assets/certificates/'), true);
    assert.equal(Content.safeHref(doc.verifyUrl), doc.verifyUrl);
  }
  assert.equal(Content.safeHref('javascript:alert(1)'), '#');
});

test('missing education and certificates keys fall back to site-data defaults', async () => {
  const { Content } = boot(async () => jsonResponse({
    content: {
      site: { data: { name: 'From API', role: 'AI Engineer' }, version: 9 },
      experience: { data: [{ role: 'API role', company: 'API co', when: '', bullets: ['**shipped**'], more: [] }], version: 2 }
    }
  }));
  const defaults = Content.get();
  const { content, changed } = await Content.load();
  assert.equal(changed, true);
  assert.equal(content.site.name, 'From API');
  assert.equal(content.site.lede, undefined, 'site is replaced wholesale, not deep-merged');
  assert.equal(content.experience[0].role, 'API role');
  same(content.education, defaults.education);
  same(content.certificates, defaults.certificates);
  assert.equal(content.education.length, 5);
  assert.equal(content.certificates.length, 3);
  assert.ok(Array.isArray(content.projects) && content.projects.length > 0);
  assert.ok(Array.isArray(content.skills) && content.skills.length > 0);
});

test('a null section row does not wipe the default', async () => {
  const { Content } = boot(async () => jsonResponse({
    content: { education: { data: null, version: 1 }, certificates: { data: undefined, version: 1 } }
  }));
  const { content, changed } = await Content.load();
  assert.equal(changed, false);
  assert.equal(content.education.length, 5);
  assert.equal(content.certificates.length, 3);
});

test('an explicit education payload from the API replaces the default', async () => {
  const custom = [{ program: 'Custom', school: 'Somewhere', when: '2020' }];
  const { Content } = boot(async () => jsonResponse({
    content: { education: { data: custom, version: 3 } }
  }));
  const { content, changed } = await Content.load();
  assert.equal(changed, true);
  same(content.education, custom);
  assert.equal(content.certificates.length, 3, 'unmentioned certificates stay on the default');
});

test('API failure keeps the defaults and does not reject', async () => {
  const { Content } = boot(async () => { throw new Error('network down'); });
  const { content, changed, error } = await Content.load();
  assert.equal(changed, false);
  assert.match(error, /network down/);
  assert.equal(content.education[0].program, 'Post Graduate Program in Data Science and Engineering');
  assert.equal(content.certificates[0].type, 'Transcript');
});

test('homepage nav and section hooks include education and certificates', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /href="#education"/);
  assert.match(html, /href="#certificates"/);
  assert.match(html, /id="educationList"/);
  assert.match(html, /id="certificateList"/);
  assert.match(html, /id="pdfModal"/);
  for (const file of [
    '/assets/certificates/great-lakes-pgp-data-science-engineering-certificate.pdf',
    '/assets/certificates/great-lakes-pgp-data-science-engineering-transcript.pdf',
    '/assets/certificates/iit-madras-code-advanced-certification-data-science-ai.pdf'
  ]) assert.match(html, new RegExp(file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});
