// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// DJPRO3000 deploy build: public/ (readable source, what git keeps) -> dist/ (what ships).
// Per file, layout and import paths unchanged: esbuild minifies every first-party module, and
// javascript-obfuscator scrambles the ones that are not on an audio or per-frame hot path.
// Vendored third-party code (public/vendor: mediabunny MPL-2.0, mpg123/flac decoders, audiobox)
// is copied byte for byte so its licence headers stay intact. Source maps go to build/.maps
// (git-ignored, uploaded as a private CI artifact), never into dist/.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { execSync } from 'node:child_process';
import { transformSync } from 'esbuild';
import JavaScriptObfuscator from 'javascript-obfuscator';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'public'), OUT = join(ROOT, 'dist'), MAPS = join(ROOT, 'build/.maps');
const FAST = process.env.DJ_BUILD_FAST === '1'; // minify only (local debugging)
let sha = 'nogit'; try { sha = execSync('git rev-parse --short=8 HEAD', { cwd: ROOT }).toString().trim(); } catch {}
export const BUILD_ID = process.env.DJ_BUILD_ID || `${sha}-${Date.now().toString(36)}`;

// Minify only: real-time audio, timing/sync maths and per-frame drawing. Obfuscator output
// (string-array lookups, flattened control flow) would cost CPU on the audio thread and
// could move beat-sync timing, so these are only minified.
const HOT = [/^src\/audio\//, /^src\/analysis\//, /^src\/core\/(set-planner|planning-analysis|onset-envelope|tempo-grid|track-analysis|transport|tempo|beatgrid|beatjump|loop|units|waveform|midi-clock|deck|mixer|fx|rig|hotcues|media|efx1000|rmx1000|pad-engine|seq-clock|djs1000|rmx-ignite)\.js$/, /^src\/ui\/(deck-panel|deck-menu-display|mixer-panel|legacy-deck-face|legacy-wave-display|original-mixer-face|efx-panel|rmx-panel|djs-panel|ignite-panel|sampler-rack|hardware-control|rig-playback|set-planner|performance-view|performance-tools|performance-fx|mix-moments|set-session|set-breakdown|redraw|controls)\.js$/, /^src\/dev\//, /^src\/core\/watermark\.js$/];
// Control-flow flattening as well: UI and business logic that only runs on user action.
const CFF = [/^src\/ui\/(about|help-menu|phone-prompt|rekordbox-import|midi-map-mode|wallpaper|rec-dialog|mp-panel|audio-panel|djm-io|ds-logo|mobile|orient)\.js$/,
  /^src\/core\/(settings-file|midi-learn|midi-map|usb-export|pdb|anlz|rekordbox|prolink|mp|keydetect|diagnostics|guard)\.js$/];

const tier = (rel) => (HOT.some((r) => r.test(rel)) ? 'hot' : CFF.some((r) => r.test(rel)) ? 'cff' : 'obf');
const OBF = {
  compact: true, sourceType: 'module', target: 'browser', simplify: true,
  identifierNamesGenerator: 'hexadecimal', renameGlobals: false, renameProperties: false,
  stringArray: true, stringArrayThreshold: 0.75, stringArrayEncoding: [], stringArrayRotate: true,
  stringArrayShuffle: true, stringArrayWrappersCount: 1, splitStrings: false,
  selfDefending: false, debugProtection: false, disableConsoleOutput: false, deadCodeInjection: false,
  transformObjectKeys: false, unicodeEscapeSequence: false, numbersToExpressions: false,
  sourceMap: true, sourceMapMode: 'separate',
};
// Keep each file's leading licence/copyright comment.
const header = (code) => { const m = code.match(/^(\s*\/\/[^\n]*\n)+/); return m ? `/*! ${m[0].replace(/^\s*\/\/ ?/gm, '').trim().replace(/\*\//g, '* /')} */\n` : ''; };

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
rmSync(OUT, { recursive: true, force: true }); rmSync(MAPS, { recursive: true, force: true });
cpSync(SRC, OUT, { recursive: true });
// Embed BUILD_ID before minify/obfuscate so it survives.
{
  const wm = join(OUT, 'src/core/watermark.js');
  writeFileSync(wm, readFileSync(wm, 'utf8').replace(/'dev'/g, JSON.stringify(BUILD_ID)));
  const vj = join(OUT, 'version.json');
  try { const v = JSON.parse(readFileSync(vj, 'utf8')); v.buildId = BUILD_ID; writeFileSync(vj, JSON.stringify(v)); } catch {}
  const idx = join(OUT, 'index.html');
  writeFileSync(idx, readFileSync(idx, 'utf8').replace('</head>', `<script>window.__DJ_BUILD_ID=${JSON.stringify(BUILD_ID)}</script></head>`));
}
const stats = { hot: 0, obf: 0, cff: 0, inBytes: 0, outBytes: 0 };
for (const file of walk(join(OUT, 'src')).filter((f) => f.endsWith('.js') && !f.split('/').pop().startsWith('.'))) {
  const rel = relative(OUT, file);
  const code = readFileSync(file, 'utf8');
  const t = FAST ? 'hot' : tier(rel);
  const min = transformSync(code, { loader: 'js', format: 'esm', minify: true, target: 'es2022', legalComments: 'none', sourcemap: 'external', sourcefile: rel });
  let out = min.code, map = min.map;
  if (t !== 'hot') {
    const r = JavaScriptObfuscator.obfuscate(out, { ...OBF, controlFlowFlattening: t === 'cff', controlFlowFlatteningThreshold: 0.5, inputFileName: rel, seed: rel.length });
    out = r.getObfuscatedCode(); map = r.getSourceMap();
  }
  out = out.replace(/\n\/\/# sourceMappingURL=.*$/s, '');
  writeFileSync(file, header(code) + out + '\n');
  mkdirSync(dirname(join(MAPS, rel)), { recursive: true }); writeFileSync(join(MAPS, rel + '.map'), map);
  stats[t]++; stats.inBytes += code.length; stats.outBytes += out.length;
}
for (const f of walk(OUT)) if (f.endsWith('.map')) rmSync(f);
writeFileSync(join(MAPS, 'BUILD_ID'), BUILD_ID + '\n');
// Embed build id into watermark + version (non-functional; for leak tracing).
const wm = join(OUT, 'src/core/watermark.js');
if (statSync(wm).isFile()) writeFileSync(wm, readFileSync(wm, 'utf8').replace(/'dev'/g, JSON.stringify(BUILD_ID)));
const vj = join(OUT, 'version.json');
try { const v = JSON.parse(readFileSync(vj, 'utf8')); v.buildId = BUILD_ID; writeFileSync(vj, JSON.stringify(v)); } catch {}
const idx = join(OUT, 'index.html');
writeFileSync(idx, readFileSync(idx, 'utf8').replace('</head>', `<script>window.__DJ_BUILD_ID=${JSON.stringify(BUILD_ID)}</script></head>`));
console.log(`build ${BUILD_ID}: ${stats.hot} minified, ${stats.obf} obfuscated, ${stats.cff} obfuscated+CFF; src ${(stats.inBytes / 1024) | 0} KB -> ${(stats.outBytes / 1024) | 0} KB`);
