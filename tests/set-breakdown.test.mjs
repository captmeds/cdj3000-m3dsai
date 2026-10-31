// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fftMagnitudes, analyseDemo, controlAt, handBlobs, paintDemoFrame, demoHandAt,
  synthesizeDemo, analyseSet, agreementText, detectLoops, AUDIO_LIMIT_SECONDS,
} from '../public/src/analysis/set-breakdown.js';

test('a pure sine peaks in the matching FFT bin', () => {
  const n = 1024, k = 40;
  const input = new Float32Array(n);
  for (let i = 0; i < n; i++) input[i] = Math.sin((2 * Math.PI * k * i) / n);
  const mag = fftMagnitudes(input);
  let peak = 0;
  for (let i = 1; i < mag.length; i++) if (mag[i] > mag[peak]) peak = i;
  assert.equal(peak, k);
  assert.ok(mag[k] > mag[k - 1] * 5);
});

test('the booth map hits filter, low EQ and the crossfader, and ignores empty space', () => {
  assert.equal(controlAt(0.45, 0.24).id, 'ch1.color');
  assert.equal(controlAt(0.35, 0.36).id, 'ch1.eq.low');
  assert.equal(controlAt(0.50, 0.89).id, 'crossfader');
  assert.equal(controlAt(0.12, 0.34).id, 'deckA.jog');
  assert.equal(controlAt(0.01, 0.01), null);
});

test('skin motion finds a hand and leaves a blue frame empty', () => {
  const w = 48, h = 32;
  const blank = paintDemoFrame(w, h, null, 8);
  const hand = paintDemoFrame(w, h, { x: 0.5, y: 0.5 }, 8);
  const blobs = handBlobs(hand, blank, w, h, []);
  assert.equal(blobs.length, 1);
  assert.ok(Math.abs(blobs[0].x - 0.5) < 0.08);
  assert.ok(Math.abs(blobs[0].y - 0.5) < 0.08);
  assert.equal(handBlobs(blank, blank, w, h, []).length, 0);
});

test('demo tempo sits on 120 and the scripted moves are confirmed by the spectrogram', () => {
  const report = analyseDemo();
  assert.ok(Math.abs(report.bpm - 120) < 1.5, report.bpm);
  assert.ok(report.bpmConfidence > 0.35, report.bpmConfidence);
  const confirmed = report.events.filter((e) => e.agreement === 'confirmed');
  const ids = confirmed.map((e) => e.controlId);
  assert.ok(ids.includes('ch1.color'), ids.join(','));
  assert.ok(ids.includes('ch1.eq.low'), ids.join(','));
  assert.ok(ids.includes('crossfader'), ids.join(','));
  assert.equal(agreementText('confirmed'), 'AUDIO AGREES');
  assert.equal(agreementText('unconfirmed'), '?');
  const jog = report.events.find((e) => e.controlId === 'deckA.jog');
  assert.equal(jog.agreement, 'unconfirmed');
  const loop = report.events.find((e) => e.kind === 'loop');
  assert.ok(loop, report.events.map((e) => e.kind + '@' + e.t.toFixed(2)).join(' '));
  assert.equal(loop.agreement, 'unconfirmed');
  assert.ok(loop.t < 1.2);
  const echo = report.events.find((e) => e.kind === 'effect');
  assert.ok(echo && echo.t > 6.5, echo && echo.t);
  const filter = confirmed.find((e) => e.controlId === 'ch1.color');
  assert.ok(filter.t > 1.5 && filter.t < 3.2, filter.t);
  assert.equal(report.spectrogram.rows, 64);
  assert.ok(report.spectrogram.rgba.length === report.spectrogram.columns * report.spectrogram.rows * 4);
  const cross = confirmed.find((e) => e.controlId === 'crossfader');
  assert.match(cross.label, /→/);
});

test('an audio-only file does not invent hand disagreement', () => {
  const clip = synthesizeDemo();
  const report = analyseSet(clip.mono, clip.sampleRate);
  assert.ok(report.events.length >= 3);
  assert.ok(report.events.every((e) => e.agreement === 'audio'));
  assert.equal(report.gestures.length, 0);
});

test('a steady tone is not called a loop, and analysis stays inside the time cap', () => {
  const sampleRate = 11025, n = sampleRate * 4, mono = new Float32Array(n);
  for (let i = 0; i < n; i++) mono[i] = 0.2 * Math.sin(2 * Math.PI * 220 * i / sampleRate);
  assert.equal(detectLoops(mono, sampleRate, 120).length, 0);
  assert.equal(AUDIO_LIMIT_SECONDS, 180);
  assert.ok(demoHandAt(2.2));
  assert.equal(demoHandAt(1.2), null);
});
