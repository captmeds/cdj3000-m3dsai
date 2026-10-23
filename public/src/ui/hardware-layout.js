// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original faceplate composition based on the product's earlier visible layout.
// Existing controls are retained with their event handlers, MIDI handles and state bindings.
const mark=(node,name)=>{if(node)node.dataset.face=name;};
export function arrangePlayer(panel){
 const r=panel.root;r.classList.add('original-face');
 for(const [name,control] of Object.entries({sync:panel.syncButton,master:panel.masterButton,'key-sync':panel.keySyncButton,range:panel.rangeButton,'master-tempo':panel.masterTempoButton,reset:panel.tempoResetButton,tempo:panel.tempoFader,'vinyl-speed':panel.vinylKnob,tension:panel.tensionKnob}))mark(control.root,name);
 for(const n of r.querySelectorAll('.player-options>.btn'))mark(n,n.textContent.trim().toLowerCase().replaceAll(' ','-'));
 for(const n of r.querySelectorAll('.player-transport>.btn'))if(!n.classList.contains('transport-cue')&&!n.classList.contains('transport-play'))mark(n,n.textContent.trim().replace('−','down').replace('+','up').toLowerCase().replaceAll(' ','-'));
 for(const [i,n]of [...r.querySelectorAll('.player-browser>button')].entries())mark(n,['filter','search','tag','touch-cue'][i]);
 mark(r.querySelector('.player-browser>label:not(.load-label)'),'preview');
 mark(panel.selector.root,'browse');
 for(const n of r.querySelectorAll('.player-loop>.btn'))mark(n,n.textContent.trim().toLowerCase().replaceAll(' ','-').replaceAll('/',''));
}
export function arrangeMixer(panel){
 panel.root.classList.add('original-face');
 for(const strip of panel.strips){
  const nodes={source:strip.source.closest('label'),trim:strip.trim.root,high:strip.eq.high.root,mid:strip.eq.mid.root,low:strip.eq.low.root,color:strip.color.root,'cue-a':strip.cueA.root,'cue-b':strip.cueB.root,meter:strip.meter.root,fader:strip.fader.root,assign:strip.assign.closest('label')};
  for(const [name,n]of Object.entries(nodes))mark(n,name);
 }
 for(const [name,control]of Object.entries({'master-level':panel.masterLevel,'booth-level':panel.boothLevel,'master-meter':panel.masterMeter,'booth-high':panel.boothEq.high,'booth-low':panel.boothEq.low,'link-cue':panel.linkCueButton,'fx-name':{root:panel.fxNameReadout},'fx-readout':{root:panel.fxReadout},'fx-select':panel.fxTypeKnob,'fx-level':panel.fxLevel,'fx-time':panel.fxTime,'fx-tap':panel.fxTap,'fx-mode':panel.fxBpmMode,'fx-quantize':panel.fxQuantize,'fx-on':panel.fxOn,'fx-down':panel.fxBeatDown,'fx-up':panel.fxBeatUp,'fx-store':panel.fxStore,'fx-load':panel.fxLoad}))mark(control.root,name);
 for(const control of panel.fxChannelButtons)control.root.classList.add('face-fx-channel');
 for(const control of panel.fxBandButtons)control.root.classList.add('face-fx-band');
 const face=document.createElement('div');face.className='mixer-face';face.append(...panel.root.children);panel.root.append(face);
}
