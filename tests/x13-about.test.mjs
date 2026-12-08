import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DISCLAIMER, OWNERSHIP, VENDOR_RIGHTS, aboutHtml } from '../public/src/ui/about.js';
const D = 'CDJ, DJM and rekordbox are trademarks of AlphaTheta Corporation (Pioneer DJ). PRODJ3000 is an independent M3DS AI product and is not affiliated with, endorsed or sponsored by them.';
assert.equal(DISCLAIMER, D);
const h = aboutHtml('1.2.3'); assert.ok(h.includes(D) && h.includes('/THIRD-PARTY-NOTICES.md') && h.includes('M3DS AI'));
const idx = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
assert.ok(idx.includes(D) && !idx.includes('m3DS ai DJ') && !idx.includes('/manuals/'));
const v = JSON.parse(readFileSync(new URL('../public/version.json', import.meta.url), 'utf8')); assert.equal(v.owner, 'M3DS AI');
const n = readFileSync(new URL('../public/THIRD-PARTY-NOTICES.md', import.meta.url), 'utf8');
for (const k of ['MPL-2.0', 'unmodified', 'LGPL-2.1', 'mpg123', 'flac-decoder', 'BSD-3-Clause', 'LGPL-3.0-or-later']) assert.ok(n.includes(k), k);
const w = readFileSync(new URL('../worker/index.js', import.meta.url), 'utf8');
assert.ok(!w.includes('m3DS ai DJ') && w.includes("from: 'PRODJ3000 <noreply@m3dsai.com>'"));
assert.ok(/user && !user\.phone/.test(w), 'server blocks accounts without a number');
const mf = JSON.parse(readFileSync(new URL('../public/site.webmanifest', import.meta.url), 'utf8')); assert.equal(mf.name, 'PRODJ3000');
console.log('x12 about/notices/rename ok');
{ // about block reads exactly as the owner specified, with the build version filled in
  const text = aboutHtml('9.8.7').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  for (const s of ['PRODJ3000', 'Version 9.8.7 · A Meds product. © 2026 m3dsai.com. All rights reserved.', D,
    'Hardware manuals: CDJ-3000 · DJM-A9 (official AlphaTheta downloads).',
    'Third-party notices · Terms of use · Licence · Attribution · Account & product updates · Subscription & renewal · Privacy Policy · Terms', 'Support: meds@m3dsai.com']) assert.ok(text.includes(s), s);
  const html = aboutHtml('1');
  for (const href of ['https://support.alphatheta.com/en-us/articles/4404617347865', 'https://support.alphatheta.com/en-us/articles/15916598774553', '/THIRD-PARTY-NOTICES.md', '/terms', '/LICENSE.txt', '/NOTICE', '/auth/account', 'https://m3dsai.com/privacy-policy', 'https://m3dsai.com/terms-of-service', 'mailto:meds@m3dsai.com']) assert.ok(html.includes(`href="${href}"`), href);
}

assert.ok(h.includes(OWNERSHIP) && h.includes(VENDOR_RIGHTS), 'About distinguishes first-party licensing from vendor rights');
for (const page of [idx, w]) {
  assert.ok(page.includes('© 2026 M3DS AI'), 'visible ownership notice');
  assert.ok(page.includes('href="/THIRD-PARTY-NOTICES.md">Third-party licences</a>'), 'vendor licence access remains visible');
  assert.ok(!/100% (?:my|M3DS AI|our) code/i.test(page), 'no blanket ownership claim over vendor code');
}
assert.ok(idx.includes('href="/terms">Licence and attribution</a>'));
assert.ok(w.includes('href="/NOTICE">Attribution</a>'));
