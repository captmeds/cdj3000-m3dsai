// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import {validatePreset} from './rig-presets.js';
import {performanceData} from './prepared-performance.js';
import {TEMPO_RANGES} from './tempo.js';
const tempoFields=['range','slider','rate','faderRate','masterTempo','keyShift','tempoResetOn','catching','outOfRange','syncLock'];
function cleanTempo(value){if(!value)return null;const t=Object.fromEntries(tempoFields.map(k=>[k,value[k]]));if(!TEMPO_RANGES.includes(t.range)||!Number.isFinite(t.slider)||Math.abs(t.slider)>1||![t.rate,t.faderRate].every(n=>Number.isFinite(n)&&n>=0&&n<=16)||!Number.isInteger(t.keyShift)||Math.abs(t.keyShift)>12||!['masterTempo','tempoResetOn','catching','outOfRange','syncLock'].every(k=>typeof t[k]==='boolean'))throw Error('Invalid checkpoint tempo');return t;}
export const STUDIO_SESSION_KEY='djpro3000:studio-session:v1';
export function deckCheckpoint(deck,file){
 if(!deck.loaded||!deck.track)return null;
 const duration=deck.duration||deck.track.duration;
 if(!(duration>0))return null;
 const slots=Array.from({length:8},(_,i)=>{const at=deck.cues.at(i);if(at==null)return null;return{at,out:deck.cues.isLoop(i)?deck.cues.values[i].out:null,name:deck.cues.nameFor(i),color:deck.cues.colorFor(i)};});
 return {id:deck.id,name:deck.track.name||'Track',artist:deck.track.artist||'',duration,position:Math.max(0,Math.min(duration-.001,deck.position||0)),tempo:cleanTempo(deck.tempo),sync:!!deck.sync,key:deck.track.key||'',keyName:deck.track.keyName||'',keySemitone:deck.track.keySemitone??null,keyDetected:!!deck.track.keyDetected,cuePoint:deck.cuePoint||0,bpm:deck.grid.bpm,gridDetected:!!deck.track.gridDetected,offset:deck.grid.offset,preparedId:deck.track.preparedTrackId||'',file:file?{name:file.name,bytes:file.size,modified:file.lastModified}:null,performance:performanceData({slots},duration)};
}
export function validateStudioSession(value){
 if(!value||value.format!=='m3ds-studio-session'||value.version!==1||!Array.isArray(value.decks)||value.decks.length>2||typeof value.savedAt!=='string'||!Number.isFinite(Date.parse(value.savedAt)))throw Error('Invalid studio session');
 if(new TextEncoder().encode(JSON.stringify(value)).length>3000000)throw Error('Session exceeds 3 MB');
 const preset=validatePreset(value.preset),seen=new Set();
 const decks=value.decks.map(d=>{if(!d||!['A','B'].includes(d.id)||seen.has(d.id)||typeof d.name!=='string'||d.name.length>300||!Number.isFinite(d.duration)||d.duration<=0||!Number.isFinite(d.position)||d.position<0||d.position>=d.duration||!Number.isFinite(d.bpm)||d.bpm<20||d.bpm>300||!Number.isFinite(d.offset)||Math.abs(d.offset)>d.duration)throw Error('Invalid deck checkpoint');seen.add(d.id);
  let file=null;if(d.file){const f=d.file;if(typeof f.name!=='string'||f.name.length>300||!Number.isSafeInteger(f.bytes)||f.bytes<0||!Number.isFinite(f.modified)||f.modified<0)throw Error('Invalid track file reference');file={name:f.name,bytes:f.bytes,modified:f.modified};}
  if(d.keySemitone!=null&&(!Number.isInteger(d.keySemitone)||d.keySemitone<0||d.keySemitone>11))throw Error('Invalid checkpoint key');if(d.cuePoint!=null&&(!Number.isFinite(d.cuePoint)||d.cuePoint<0||d.cuePoint>=d.duration))throw Error('Invalid checkpoint cue');
  return{id:d.id,tempo:cleanTempo(d.tempo),sync:d.sync===true,key:String(d.key||'').slice(0,32),keyName:String(d.keyName||'').slice(0,64),keySemitone:d.keySemitone??null,keyDetected:d.keyDetected===true,cuePoint:d.cuePoint||0,rowId:typeof d.rowId==='string'?d.rowId.slice(0,300):'',gridDetected:d.gridDetected===true,name:d.name,artist:String(d.artist||'').slice(0,300),duration:d.duration,position:d.position,bpm:d.bpm,offset:d.offset,preparedId:typeof d.preparedId==='string'?d.preparedId.slice(0,300):'',file,performance:performanceData(d.performance,d.duration)};
 });
 return{format:'m3ds-studio-session',version:1,savedAt:value.savedAt,preset,decks,set:value.set&&value.set.version===1?value.set:null};
}
export function matchRecoveryFile(descriptor,files){
 if(!descriptor)return null;
 const matches=[...files].filter(f=>f.name===descriptor.name&&f.size===descriptor.bytes&&f.lastModified===descriptor.modified);
 if(matches.length>1)throw Error('More than one file matches '+descriptor.name+'. Choose only the original file.');
 return matches[0]||null;
}
export function gridOffsetAt(seconds,bpm){if(!Number.isFinite(seconds)||seconds<0||!Number.isFinite(bpm)||bpm<20||bpm>300)throw Error('Use BPM 20–300 before aligning the grid.');const beat=60/bpm;return seconds%beat;}
export function tapBpm(times){const gaps=times.slice(-9).slice(1).map((n,i)=>n-times.slice(-9)[i]).filter(n=>n>0);if(gaps.length<3||gaps.some(n=>n<200||n>3000))return null;const sorted=[...gaps].sort((a,b)=>a-b),median=sorted[Math.floor(sorted.length/2)];if(gaps.some(n=>Math.abs(n-median)>median*.25))return null;return Math.round(60000/(gaps.reduce((a,b)=>a+b,0)/gaps.length)*1000)/1000;}
