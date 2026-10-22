// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// All animation/timer callers must agree on the external effect tempo source.
export function effectClock(rig,rack,remote=null,measured=rig.multiIoDeck?.()||rig.masterDeck){const master=rig.masterDeck,sampler=!!rack?.djs&&(!!rack.master?.enabled||rig.mixer.insert.sendChannel==='CH3'||rig.mixer.insert.sendChannel==='MASTER'&&rack.djs.playing&&!master?.playing),deck=measured;return {sampler,bpm:sampler?rack.djs.bpm:deck?.bpm||remote?.bpm};}
