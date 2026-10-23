import test from 'node:test';
import assert from 'node:assert/strict';
import {trackLoadError} from '../public/src/ui/load-feedback.js';
test('browser decoder errors expose stable UI feedback and retain diagnostic cause',()=>{
 for(const original of [new DOMException('Unable to decode audio data','EncodingError'),new DOMException('The buffer passed contains an unknown content type.','EncodingError'),new Error('Audio decoding failed')]){
  const result=trackLoadError(original);assert.equal(result.code,'DECODE_FAILED');assert.match(result.message,/^DECODE FAILED:/);assert.equal(result.cause,original);
 }
});
test('load lock, cancellation, worker and size errors retain their distinct feedback',()=>{
 for(const error of [new Error('LOAD LOCK while playing'),new Error('Load canceled: power changed'),new Error('track worker stopped'),Object.assign(new Error('This file needs a streaming decoder.'),{tooLong:true})])assert.equal(trackLoadError(error),error);
});
