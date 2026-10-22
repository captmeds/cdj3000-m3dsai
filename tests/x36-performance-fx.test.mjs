// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BeatFx } from '../public/src/core/fx.js';
import { PerformanceFxBank, cleanFxPads } from '../public/src/ui/performance-fx.js';
import { SetSession } from '../public/src/ui/set-session.js';
const setup = () => { const fx = new BeatFx(), decks = [{id:'A',mixerChannel:0},{id:'B',mixerChannel:1}]; return { fx, decks, bank: new PerformanceFxBank(fx,decks) }; };
test('hold and latch replace one shared slot; stale release cannot stop another pad', () => {
 const {fx,bank} = setup(); bank.start(0); assert.equal(fx.type,'ECHO'); assert.equal(fx.active,true);
 bank.start(2); bank.release(0); assert.equal(fx.active,true); assert.equal(fx.channel,'CH2'); bank.release(2); assert.equal(fx.active,false);
 bank.start(3); bank.release(3); assert.equal(fx.active,true); bank.start(3); assert.equal(fx.active,false);
});
test('targets resolve live channel remapping; external edits relinquish ownership', () => {
 const {fx,decks,bank} = setup(); decks[0].mixerChannel=3;bank.start(1);assert.equal(fx.channel,'CH4');
 fx.setChannel('MASTER');bank.release(1);assert.equal(fx.active,true);assert.equal(bank.owner,null);
 bank.start(1);decks[0].mixerChannel=2;bank.tick();assert.equal(bank.owner,null);assert.equal(fx.active,false);
 bank.reset();assert.equal(fx.active,false);assert.equal(fx.xpadTouched,false);
});
test('reset bypasses both activation paths without changing transport or assignments', () => {
 const {fx,bank} = setup();bank.start(3);fx.touchXpad();bank.reset();assert.equal(fx.mix,0);assert.equal(bank.pads[3].name,'Reverb Wash');
});
test('session recalls bounded assignments only, without engaging effects', () => {
 const storage={getItem(){return this.value},setItem(k,v){this.value=v}};const s=new SetSession(storage);
 const pads=cleanFxPads([{name:'<literal>',type:'ROLL',target:'B',mode:'latch',amount:9}]);s.update({fxPads:pads});
 const next=new SetSession(storage);assert.equal(next.settings.fxPads[0].amount,1);assert.equal(next.settings.fxPads[0].name,'<literal>');
 const fx=new BeatFx();new PerformanceFxBank(fx,[],next.settings.fxPads);assert.equal(fx.active,false);
 assert.equal(cleanFxPads([{type:'invalid',target:'bad',amount:NaN}])[0].type,'ECHO');
});

test('activation applies predictable amount/bands and observes hardware depth edits', () => {
 const {fx,bank}=setup();fx.setFrequencyBand('LOW',false);fx.setDepth(.99);bank.start(0);
 assert.equal(fx.depth,.5);assert.equal(fx.level,.5);assert.deepEqual(fx.frequencyBands,{low:true,mid:true,hi:true});
 fx.setDepth(.7);bank.release(0);assert.equal(fx.active,true);assert.equal(bank.owner,null);
 assert.equal(cleanFxPads([{type:'REVERB',beat:.125}])[0].beat,1);
});
