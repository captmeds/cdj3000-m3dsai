// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
export function cleanTracklist(rows){return(Array.isArray(rows)?rows:[]).slice(0,500).filter(r=>r&&Number.isFinite(r.seconds)&&r.seconds>=0&&r.seconds<86400&&['A','B'].includes(r.deck)).map(r=>({seconds:Math.round(r.seconds*1000)/1000,deck:r.deck,title:String(r.title||'Track').slice(0,300),artist:String(r.artist||'').slice(0,300)}));}
export function tracklistText(rows){return ['PRODJ3000 mix tracklist','Automatic deck activity times; review transitions before publishing.','',...cleanTracklist(rows).map(r=>`${Math.floor(r.seconds/3600).toString().padStart(2,'0')}:${Math.floor(r.seconds/60%60).toString().padStart(2,'0')}:${Math.floor(r.seconds%60).toString().padStart(2,'0')}  ${r.artist?r.artist+' — ':''}${r.title} [Deck ${r.deck}]`)].join('\n');}
export class MixTracklist{
 constructor(){this.rows=[];this.pending=new Map();this.active=new Set();}
 sample(rig,seconds){const heard=new Set();for(const d of rig.decks){if(!d.loaded||!d.playing||rig.mixer.channelLevel(d.mixerChannel)<=.01)continue;const identity=d.track?.preparedTrackId||d.track?.name||'';const key=d.id+'|'+identity;heard.add(key);if(!this.pending.has(key))this.pending.set(key,seconds);if(!this.active.has(key)&&seconds-this.pending.get(key)>=1){this.active.add(key);const last=this.rows.filter(r=>r.deck===d.id).at(-1);if(!last||last.title!==(d.track?.name||'Track')||seconds-last.seconds>20)this.rows.push({seconds:this.pending.get(key),deck:d.id,title:d.track?.name||'Track',artist:d.track?.artist||''});this.rows=this.rows.slice(0,500);}}
  for(const key of this.pending.keys())if(!heard.has(key)){this.pending.delete(key);this.active.delete(key);}return cleanTracklist(this.rows);
 }
}
