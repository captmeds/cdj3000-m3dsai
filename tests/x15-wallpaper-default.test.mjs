import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
const W = await import('../public/src/ui/wallpaper.js');
const store = (v) => ({ getItem: (k) => (k === W.WALL_KEY ? v : null) });
assert.equal(W.DEFAULT_WALL, 'decksociety'); assert.equal(W.BUILT_INS.decksociety, 'Deck Society');
assert.equal(W.wallChoice(store(null)), 'decksociety');      // new user / never picked
assert.equal(W.wallChoice(store('astro')), 'astro');         // saved choice kept
assert.equal(W.wallChoice(store('crowd')), 'crowd'); assert.equal(W.wallChoice(store('none')), 'none'); assert.equal(W.wallChoice(store('bogus')), 'decksociety');
assert.match(W.builtInImage('decksociety', 1440, 1, 900), /wall-decksociety-1920\.webp.*wall-decksociety-1920\.jpg/);
assert.match(W.builtInImage('decksociety', 1440, 2, 900), /wall-decksociety-3840/);
assert.match(W.builtInImage('decksociety', 390, 3, 844), /wall-decksociety-portrait/);
assert.match(W.builtInImage('astro', 1440, 1), /wall-astro-2560/);
for (const f of ['wall-decksociety-1920', 'wall-decksociety-3840', 'wall-decksociety-portrait']) for (const ext of ['webp', 'jpg']) assert.ok(existsSync(new URL(`../public/brand/wallpaper/${f}.${ext}`, import.meta.url)), f + ext);
for (const f of ['thumb-decksociety.webp', '../decksociety/decksociety-logo.png', '../decksociety/decksociety-logo.webp']) assert.ok(existsSync(new URL(`../public/brand/wallpaper/${f}`, import.meta.url)), f);
console.log('x15 wallpaper default ok');
