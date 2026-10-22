// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { hostOk, mintBoot, verifyBoot, parseRekordboxXmlMeta } from '../worker/protect.js';
import assert from 'node:assert/strict';

assert.equal(hostOk('cdj3000.m3dsai.com'), true);
assert.equal(hostOk('prodj3000.m3dsai.com'), true);
assert.equal(hostOk('prodj3000.m3dsai.com.evil.example'), false);
assert.equal(hostOk('evil.example'), false);
assert.equal(hostOk('cdj3000-m3dsai.foo.workers.dev'), true);

const env = { BOOT_HMAC: 'test-secret' };
const boot = await mintBoot(env, 'usr_abc', 'build-xyz');
assert.ok(boot.token.includes('build-xyz'));
assert.equal((await verifyBoot(env, boot.token)).userHash, boot.userHash);
assert.equal(await verifyBoot(env, boot.token + 'x'), null);

const meta = parseRekordboxXmlMeta('<DJ_PLAYLISTS><COLLECTION><TRACK TrackID="1" Name="A" Artist="B" AverageBpm="128.00" TotalTime="180" Location="file://x.mp3"></TRACK></COLLECTION></DJ_PLAYLISTS>');
assert.equal(meta.trackCount, 1);
assert.equal(meta.tracks[0].name, 'A');
console.log('x17-protect ok');
