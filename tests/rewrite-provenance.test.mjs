import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const inventory = JSON.parse(readFileSync(join(root, 'docs/rewrite-release-inventory.json'), 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile()) yield path;
  }
}

test('release does not reintroduce an original non-vendor blob at any public path', () => {
  const inherited = new Set(inventory.importedNonVendorBlobs.map(row => row.sha256));
  assert.ok(inherited.size > 39, 'complete imported non-vendor inventory');
  for (const path of files(join(root, 'public'))) {
    assert.ok(!path.endsWith('.map'), `private source map shipped: ${relative(root, path)}`);
    assert.ok(!inherited.has(hash(readFileSync(path))), `imported blob returned: ${relative(root, path)}`);
  }
});

test('intentionally retained vendor bundles preserve their audited bytes', () => {
  assert.equal(inventory.retainedImportVendorBlobs.length, 3);
  for (const row of inventory.retainedImportVendorBlobs) {
    assert.match(row.path, /^public\/vendor\//);
    assert.equal(hash(readFileSync(join(root, row.path))), row.sha256, row.path);
  }
});
