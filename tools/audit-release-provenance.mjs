// Engineering regression evidence, not legal certification or proof of authorship.
// Historical source is processed only as bytes/tokens; bodies are never printed.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, tokenizer } from 'acorn';

const root = fileURLToPath(new URL('../', import.meta.url));
const reference = 'e4e02fdd36b617a6a487045c14d737cdeaa47885';
const minimumTokens = 40;
const git = (...args) => execFileSync('git', args, { cwd: root });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const vendorPaths = [
  'vendor/flac-decoder-0.2.11/flac-decoder.min.js',
  'vendor/mediabunny-1.56.2/mediabunny.min.mjs',
  'vendor/mpg123-decoder-1.0.3/mpg123-decoder.min.js',
];
const vendor = path => path.startsWith('vendor/') || path.startsWith('public/vendor/');
const javascript = path => /\.(?:js|mjs|cjs)$/.test(path);
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? files(path) : entry.isFile() ? [path] : [];
  }).sort();
}
function functions(source) {
  const found = [];
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (node.type?.includes('Function') || node.type === 'ArrowFunctionExpression') {
      const tokens = [...tokenizer(source.slice(node.start, node.end), { ecmaVersion: 'latest', sourceType: 'module' })]
        .map(token => [token.type.label, token.value ?? '']);
      if (tokens.length >= minimumTokens) found.push({
        sha256: sha256(JSON.stringify(tokens)), tokens: tokens.length,
        line: source.slice(0, node.start).split('\n').length,
      });
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  };
  visit(parse(source, { ecmaVersion: 'latest', sourceType: 'module' }));
  return found;
}
const originalPaths = git('ls-tree', '-r', '--name-only', reference).toString().trim().split('\n').filter(Boolean);
const originalBlobs = new Map(), originalFunctions = new Map(), parseErrors = [];
let originalFunctionCount = 0, currentFunctionCount = 0, originalJsFiles = 0, currentJsFiles = 0;
for (const path of originalPaths) {
  const bytes = git('show', `${reference}:${path}`), digest = sha256(bytes);
  if (!originalBlobs.has(digest)) originalBlobs.set(digest, []);
  originalBlobs.get(digest).push(path);
  if (vendor(path) || !javascript(path)) continue;
  originalJsFiles++;
  try {
    for (const fn of functions(bytes.toString())) {
      originalFunctionCount++;
      if (!originalFunctions.has(fn.sha256)) originalFunctions.set(fn.sha256, []);
      originalFunctions.get(fn.sha256).push({ path, ...fn });
    }
  } catch (error) { parseErrors.push({ scope: 'original', path, error: error.message }); }
}
const publicFiles = [], exactBlobMatches = [], unexpectedBlobMatches = [], functionMatches = [], embeddedMatches = [], sourceMaps = [];
let embeddedPayloads = 0;
for (const absolute of files(resolve(root, 'public'))) {
  const path = relative(root, absolute).split('\\').join('/'), bytes = readFileSync(absolute), digest = sha256(bytes);
  publicFiles.push({ path, bytes: bytes.length, sha256: digest });
  const originals = originalBlobs.get(digest);
  if (originals) {
    const allowed = vendorPaths.some(original => path === `public/${original}` && originals.includes(original));
    const match = { path, sha256: digest, originalPaths: originals, allowedVendor: allowed };
    exactBlobMatches.push(match);
    if (!allowed) unexpectedBlobMatches.push(match);
  }
  if (path.endsWith('.map')) sourceMaps.push(path);
  if (!vendor(path) && javascript(path)) {
    currentJsFiles++;
    try {
      for (const fn of functions(bytes.toString())) {
        currentFunctionCount++;
        const originals = originalFunctions.get(fn.sha256);
        if (originals) functionMatches.push({ path, ...fn, originals });
      }
    } catch (error) { parseErrors.push({ scope: 'current', path, error: error.message }); }
  }
  if (/\.(?:svg|html|css|js|mjs)$/.test(path)) {
    for (const match of bytes.toString().matchAll(/data:image\/[^;,]+;base64,([A-Za-z0-9+/=\s]+)/g)) {
      const encoded = match[1].replace(/\s/g, '');
      const decoded = Buffer.from(encoded, 'base64');
      // Reject partial/malformed base64 rather than interpreting arbitrary text.
      if (decoded.toString('base64').replace(/=+$/, '') !== encoded.replace(/=+$/, '')) continue;
      embeddedPayloads++;
      const digest = sha256(decoded), originals = originalBlobs.get(digest);
      if (originals) embeddedMatches.push({ path, sha256: digest, originalPaths: originals });
    }
  }
}
const missingOrChangedVendors = vendorPaths.filter(path => !exactBlobMatches.some(match => match.path === `public/${path}` && match.allowedVendor));
const counters = {
  publicFiles: publicFiles.length, originalFiles: originalPaths.length, originalJsFiles, currentJsFiles,
  originalFunctionCount, currentFunctionCount, crossPathFunctionMatches: functionMatches.length,
  exactBlobMatches: exactBlobMatches.length, allowedVendorMatches: exactBlobMatches.filter(row => row.allowedVendor).length,
  unexpectedBlobMatches: unexpectedBlobMatches.length, missingOrChangedVendors: missingOrChangedVendors.length,
  embeddedPayloads, embeddedMatches: embeddedMatches.length, sourceMaps: sourceMaps.length, parseErrors: parseErrors.length,
};
const ok = ![unexpectedBlobMatches, missingOrChangedVendors, functionMatches, embeddedMatches, sourceMaps, parseErrors].some(rows => rows.length);
const report = {
  head: git('rev-parse', 'HEAD').toString().trim(), reference, minimumTokens,
  method: 'Cross-path SHA-256 blob and complete-function token matches; decoded embedded image payload hashes. Engineering regression evidence, not legal certification or proof of independence.',
  ok, counters, findings: { exactBlobMatches, unexpectedBlobMatches, missingOrChangedVendors, functionMatches, embeddedMatches, sourceMaps, parseErrors }, publicFiles,
};
if (process.argv[2]) writeFileSync(resolve(process.argv[2]), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ head: report.head, reference, ok, counters, ...(process.argv[2] ? { report: resolve(process.argv[2]) } : {}) }, null, 2));
if (!ok) process.exitCode = 1;
