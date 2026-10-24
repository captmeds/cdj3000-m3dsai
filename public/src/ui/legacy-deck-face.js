// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. See LICENSE.
// Presentation restored from live-v96-4c740d34. Existing rewritten controls keep their handlers.
import {el,createButton} from './controls.js';
import {HOT_CUE_COLORS} from '../core/hotcues.js';
import {SEARCH_INPUT_BOX} from './deck-menu-display.js';
function place(node, x, y, w, h) {
  node.style.left = `${x}px`;
  node.style.top = `${y}px`;
  if (w !== undefined) node.style.width = `${w}px`;
  if (h !== undefined) node.style.height = `${h}px`;
  return node;
}

/** Silk-screened legend, centred on (x, y); a newline breaks it the way the metal does. */
function silk(text, x, y, className = '') {
  return place(el('div', `silk ${className}`.trim(), text), x, y);
}


export function restoreDeckFace(p){
 const face=p.root;
 
 const existing=p.faceButtons=Object.fromEntries([...face.querySelectorAll('button')].map(b=>[b.textContent.trim(),b]));
 const extras=el('div','legacy-extra-controls');extras.hidden=true;
 extras.append(...face.children);face.append(extras);
 face.classList.remove('original-face');face.classList.add('legacy-deck-face');
 const put=(control,x,y,w,h,classes='',label)=>{const n=control?.root||control;if(!n)return; const accessible=n.getAttribute('aria-label')||n.textContent.trim();if(accessible)n.setAttribute('aria-label',accessible); n.className=n.tagName==='BUTTON'?'btn btn-face hw '+classes:n.className; if(n.__midi)n.classList.add('midi-mappable'); n.removeAttribute('data-face');n.style.position='absolute';place(n,x,y,w,h);if(label!==undefined){const caption=n.querySelector('.btn-label');if(caption)caption.textContent=label;}face.append(n);return n;};
 const button=(label,x,y,w,h,classes,caption)=>put(existing[label],x,y,w,h,classes,caption);
 face.append(
      place(el('div', 'chassis'), 3, 100, 1084, 1372),
      place(el('div', 'chassis-lip'), 12, 1466, 1066, 34),
      place(el('div', 'housing'), 165, 0, 757, 506),
     );
 face.append(
      silk('m3DS ai', 545, 1421, 'logo'),
      silk('MULTI PLAYER', 900, 1459, 'model-small'),
      silk('CDJ-3000', 1017, 1459, 'model'),
     );
 face.append(silk('m3DS ai', 246, 44, 'rekordbox'), silk('— UTILITY', 842, 48, 'small') );
 face.append(
      silk('5V ⎓ 1A', 60, 192, 'tiny'),
      place(el('div', 'glyph-laptop'), 113, 118, 22, 16),
      silk('USB\nSTOP', 123, 157, 'small'),
      silk('SD', 97, 331, 'small'),
      place(el('div', 'glyph-sd'), 68, 320, 13, 17),
      silk('TIME\nMODE', 44, 388, 'tiny'),
      silk('AUTO\nCUE', 122, 388, 'tiny'),
      place(el('div', 'silk-dash'), 44, 373, 8, 2),
      place(el('div', 'silk-dash'), 112, 373, 12, 2),
     );
 face.append(place(el('div', 'glyph-usb'), 50, 202, 20, 11) );
 face.append(place(el('div', 'glyph-power'), 976, 110, 18, 20), place(el('div', 'selector-pad'), 918, 158, 114, 262) );
 face.append(
      silk('MP3/AAC/WAV/\nAIFF/FLAC/ALAC', 975, 461, 'formats'),
      silk('VINYL SPEED ADJ.', 993, 503, 'label'),
      silk('TOUCH / BRAKE', 993, 523, 'tiny'),
      place(el('div', 'glyph-touch'), 902, 578, 22, 16),
      place(el('div', 'glyph-brake'), 1004, 578, 24, 16),
     );
 face.append(
      silk('HOT CUE', 545, 526, 'label'),
      place(el('div', 'silk-rule'), 165, 525, 338, 2),
      place(el('div', 'silk-rule'), 588, 525, 334, 2),
      silk('·CALL/', 36, 525, 'tiny'),
      silk('DELETE', 84, 525, 'tiny boxed'),
      place(el('div', 'silk-rule'), 113, 557, 38, 2),
     );
 face.append(
      silk('IN/CUE', 58, 601, 'label'), silk('OUT', 142, 601, 'label'), silk('RELOOP/EXIT', 242, 601, 'label'),
      place(el('div', 'silk-rule'), 90, 637, 20, 2), place(el('div', 'silk-rule'), 174, 637, 36, 2),
      place(el('div', 'silk-rule'), 274, 637, 50, 2), silk('LOOP', 345, 638, 'label'),
      silk('IN ADJUST', 58, 681, 'chip'), silk('OUT ADJUST', 142, 681, 'chip'),
      place(el('div', 'silk-rule'), 82, 725, 36, 2), place(el('div', 'silk-rule'), 166, 725, 36, 2),
      silk('BEAT LOOP', 243, 726, 'label'), silk('1/2X', 58, 758, 'chip'), silk('2X', 142, 758, 'chip'),
      silk('BEAT\nJUMP', 100, 803, 'tiny'),
      silk('CUE/LOOP\nCALL', 725, 606, 'label'), silk('DELETE', 824, 600, 'label narrow'), silk('MEMORY', 888, 600, 'label narrow'),
      place(el('div', 'silk-rule'), 713, 637, 30, 2), place(el('div', 'silk-rule'), 773, 637, 28, 2),
      place(el('div', 'silk-rule'), 851, 637, 18, 2),
     );
 face.append(place(el('div', 'key-frame'), 937, 611, 121, 52) );
 face.append(silk('JOG ADJUST', 843, 695, 'label'), silk('LIGHT', 825, 770, 'micro'), silk('HEAVY', 866, 770, 'micro') );
 face.append(silk('┏━ INST. DOUBLES', 993, 693, 'label'), place(el('div', 'key-frame'), 935, 705, 123, 108) );
 face.append(silk('TEMPO', 997, 859, 'label'), silk('±6 / ±10 / ±16 / WIDE', 997, 877, 'micro') );
 face.append(silk('MASTER\nTEMPO', 997, 946, 'label') );
 face.append(
      silk('DIRECTION', 92, 866, 'label'),
      place(el('div', 'lever-frame'), 28, 877, 126, 76),
      silk('SLIP REV', 122, 897, 'lever-legend'),
      silk('FWD', 122, 916, 'lever-legend'),
      silk('REV', 122, 936, 'lever-legend rev'),
     );
 face.append(
      silk('TRACK SEARCH', 92, 997, 'label'), place(el('div', 'search-pill'), 30, 1008, 124, 58),
      silk('SEARCH', 92, 1085, 'label'), place(el('div', 'search-pill'), 30, 1098, 124, 58),
     );
 face.append(silk('PLAY / PAUSE', 92, 1334, 'label') );
 face.append(
      silk('TEMPO\nRESET', 894, 1268, 'label'),
      silk('0', 950, 1231, 'label'),
      silk('−', 941, 1065, 'label'),
      silk('+', 941, 1394, 'label'),
      place(el('div', 'tempo-scale'), 939, 1072, 3, 316),
     );

 put(p.sourceButton,197,60,98,27,'screen-key');put(p.browseButton,317,60,98,27,'screen-key blue');
 put(p.libraryButtons['TAG LIST'],437,60,98,27,'screen-key blue');put(p.libraryButtons.PLAYLIST,556,60,98,27,'screen-key blue','PLAY LIST');
 button('SEARCH',675,60,98,27,'screen-key blue');put(p.utilityButton,794,60,97,27,'screen-key');
 put(p.display,217,113,656,369);p.display.className='display-canvas';
 put(p.loadLabel,217,485,656,17);p.loadLabel.className='load-label';
 // Keep the native search field inside the canvas query strip in the face's design coordinates.
 const search=SEARCH_INPUT_BOX;put(p.searchInput,217+search.x*656/960,113+search.y*369/540,search.w*656/960,search.h*369/540);p.searchInput.className='screen-field';
 put(p.filterInput,233,448,420,26);p.filterInput.className='screen-field';
 p.sourceLamp=put(el('div','source-lamp'),484,30,118,5);
 const media=()=>p.onInsertMedia?p.onInsertMedia():p.fileInput.click();
 const usb=createButton({label:'',className:'usb-port',onClick:media});put(usb,25,118,68,64,'usb-port');usb.root.append(el('span','usb-socket'));usb.root.setAttribute('aria-label','USB — load music');p.slotUsb=usb;
 p.slotSd=createButton({label:'',onClick:media});put(p.slotSd,22,240,121,72,'sd-slot');p.slotSd.root.setAttribute('aria-label','SD — load music');
 const stop=createButton({label:'',onClick:()=>p.note('Local music library remains connected')});put(stop,103,175,40,40,'metal-round');stop.root.setAttribute('aria-label','USB STOP');
 // The historical shared TIME MODE/AUTO CUE cap: tap for time, hold for Auto Cue.
 let timeStart=0,heldTimeKey=null,cancelTimeKey=false;const time=createButton({label:'',onDown:()=>timeStart=performance.now(),onUp:event=>{if(cancelTimeKey||event?.type==='pointercancel')return;if(performance.now()-timeStart>=1000){p.deck.toggleAutoCue();p.note('AUTO CUE '+(p.deck.autoCue?'ON':'OFF')+' · '+p.deck.autoCueLevel);}else p.deck.toggleTimeMode();p.render();}});put(time,67,371,32,32,'metal-round');time.root.dataset.legacyControl='auto-cue';time.root.setAttribute('aria-label','TIME MODE / AUTO CUE');p.hiddenAutoCueButton=p.autoCueButton;p.autoCueButton=time;
 time.root.addEventListener('keydown',event=>{if(!['Enter',' '].includes(event.key))return;event.preventDefault();event.stopPropagation();if(!heldTimeKey&&!event.repeat){heldTimeKey=event.key;time.root.__midi.press();}});
 time.root.addEventListener('keyup',event=>{if(event.key!==heldTimeKey)return;event.preventDefault();event.stopPropagation();heldTimeKey=null;time.root.__midi.release();});
 time.root.addEventListener('blur',()=>{if(!heldTimeKey)return;heldTimeKey=null;cancelTimeKey=true;time.root.__midi.release();cancelTimeKey=false;p.render();});

 button('SLIP',26,441,48,26,'red-key');button('QUANTIZE',92,441,48,26,'red-key');
 put(p.backButton,925,166,46,42,'pad-key');button('TAG TRACK',978,166,47,42,'pad-key tight','TAG TRACK\n/ REMOVE');
 button('TRACK FILTER',925,368,46,44,'pad-key','•TRACK\nFILTER\n—EDIT');put(p.libraryButtons.SHORTCUT,978,368,47,44,'pad-key','SHORT\nCUT');
 put(p.selector,918,228,114,114);p.selector.root.querySelector('.rotary-label')?.remove();
 put(p.vinylKnob,971,536,48,48);p.vinylKnob.root.classList.add('face-knob');
 put(p.callDeleteButton,27,537,73,41,'call-key','');
 const colors=HOT_CUE_COLORS;
 p.hotCueButtons.forEach((b,i)=>{put(b,Math.round(165+i*98.3),537,72,41,'cue-pad');b.root.style.setProperty('--pad',colors[i]);});
 button('IN',29,609,58,58,'loop-cap','');button('OUT',113,609,58,58,'loop-cap','');button('RELOOP / EXIT',213,609,58,58,'reloop','');
 button('4 BEAT',39,706,38,38,'beat-loop','4');button('8 BEAT',123,706,38,38,'beat-loop','8');
 button('BEAT JUMP −',35,785,44,38,'jump-key','◀︎');button('BEAT JUMP +',121,785,44,38,'jump-key','▶︎');
 button('CALL −',682,623,30,30,'call-round','◀︎');button('CALL +',742,623,30,30,'call-round','▶︎');
 const del=createButton({label:'',onClick:()=>p.deck.deleteMemoryCue?.()});put(del,802,614,48,48,'metal-round');del.root.setAttribute('aria-label','DELETE MEMORY CUE');button('MEMORY',871,623,30,30,'metal-round','');
 p.jogModeLamp=put(el('div','jog-mode-lamp'),941,615,54,44);p.jogModeLamp.append(el('span','vinyl','VINYL'),el('span','cdj','CDJ'));
 button('VINYL',1003,617,48,40,'pad-key','JOG\nMODE');put(p.tensionKnob,819,711,48,48);p.tensionKnob.root.classList.add('face-knob');
 put(p.syncButton,942,717,47,37,'pad-key sync-key','BEAT\nSYNC');put(p.masterButton,1007,717,47,37,'pad-key master-key');put(p.keySyncButton,964,775,67,31,'pad-key key-sync');
 put(p.rangeButton,983,883,28,28,'metal-round','');put(p.masterTempoButton,983,963,28,28,'metal-round lamp-red','');
 p.leverHandle=put(el('div','lever-handle'),33,900,58,30);button('REVERSE',30,879,122,76,'lever-zone','');
 button('TRACK −',34,1013,48,48,'metal-search','|◀︎◀︎');button('TRACK +',101,1013,48,48,'metal-search','▶︎▶︎|');
 button('SEARCH −',34,1103,48,48,'metal-search','◀︎◀︎');button('SEARCH +',101,1103,48,48,'metal-search','▶︎▶︎');
 put(p.transportButtons.cue,33,1194,118,118,'big-key cue-key transport-cue');put(p.transportButtons.play,33,1345,118,118,'big-key play-key transport-play','▶︎/II');
 put(p.jog,182,661,724,724);p.jog.className='legacy-jog jog-mappable midi-mappable';
 for(const n of [p.jogSpin,p.jogFace]){n.width=n.height=724;n.style.cssText='position:absolute;inset:0;width:724px;height:724px;pointer-events:none';}
 p.jogBase=el('canvas','jog-canvas');p.jogBase.width=p.jogBase.height=724;p.jogBase.style.cssText='position:absolute;inset:0;width:724px;height:724px;pointer-events:none';p.jog.prepend(p.jogBase);
 p.jogCtx=p.jogBase.getContext('2d');p.jogSpinCtx=p.jogSpin.getContext('2d');p.jogFaceCtx=p.jogFace.getContext('2d');
 p.tempoResetLamp=put(el('div','tempo-reset-lamp'),926,1227,17,6);put(p.tempoResetButton,874,1210,40,40,'metal-round','');
 put(p.tempoFader,959,1019,73,418);p.tempoFader.root.classList.add('tempo-slider');
 face.append(place(el('div','jog-arc rev'),250,1262,70,70),silk('–\nREV',276,1323,'label'),place(el('div','jog-arc fwd'),768,1262,70,70),silk('+\nFWD',813,1323,'label'));
 p.status.hidden=true;
}
const JOG_SIZE=724,JOG_DISPLAY_RADIUS=112,PLATTER_SECONDS_PER_TURN=1.8,JOG_RING_WARN_SECONDS=30;
const FONT='"Helvetica Neue", Arial, sans-serif',JOG_RING_ALPHA={OFF:0,1:.35,2:1};
const SCREEN={red:'#ff3b3b',blue:'#2f9bff',orange:'#ff9b21'};
const jogPresentation={
 text(ctx,text,x,y,{size=12,weight=700,color='#fff',align='left'}={}){ctx.font=`${weight} ${size}px ${FONT}`;ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(text,x,y);},
 clip(ctx,text,max,{size=12,weight=700}={}){ctx.font=`${weight} ${size}px ${FONT}`;while(text.length&&ctx.measureText(text).width>max)text=text.slice(0,-1);return text;},
 drawBrightness(ctx,value,{width,height}){const a=Math.max(0,(5-Number(value||3))*.1);if(a){ctx.fillStyle=`rgba(0,0,0,${a})`;ctx.fillRect(0,0,width,height);}},
  drawJog() {
    const scale = this.jogScale || 1;
    const size = JOG_SIZE;
    const c = size / 2;
    const deck = this.deck;
    const R = JOG_DISPLAY_RADIUS;

    // The fixed layer: the metal (painted once per size, `jogLayers`) and on the jog
    // display's disc the ring illumination and the legends.
    let ctx = this.jogCtx;
    ctx.setTransform(ctx.canvas.width / JOG_SIZE, 0, 0, ctx.canvas.height / JOG_SIZE, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(this.jogLayers(ctx.canvas.width).base, 0, 0, size, size);

    // The jog display (manual p.26, drawn after its figure): a dark disc with the
    // legends on its rim, the jog ring illumination as a band across it, the grey
    // playback point ring with its turning notch (the turning layer), and the artwork
    // in its red frame with the cue/loop/Hot Cue point marked on the frame (the top
    // layer). The jog ring illumination (p.76): JOG RING BRIGHTNESS sets how bright it
    // is, JOG RING INDICATOR blinks it through the last thirty seconds of the track,
    // and it takes the SLIP colour while Slip is on.
    const warn = (this.jogRingIndicator === true || this.jogRingIndicator === 'ON') && Boolean(deck.track) && deck.remaining <= JOG_RING_WARN_SECONDS;
    const blink = !warn || Math.floor(performance.now() / 400) % 2 === 0;
    const ringAlpha = (JOG_RING_ALPHA[this.jogRingBrightness] ?? JOG_RING_ALPHA['2']) * (blink ? 1 : 0.12);
    if (ringAlpha > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(c, c, R - 3, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalAlpha = ringAlpha;
      ctx.fillStyle = deck.slipEnabled ? SCREEN.red : '#1f86e8';
      ctx.fillRect(c - R, c - R * 0.34, R * 2, R * 0.68);
      ctx.restore();
    }

    // The legends, on a thin ring line broken where each one is printed (p.26).
    ctx.strokeStyle = '#4a4c51';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(c, c, R * 0.86, 0, Math.PI * 2);
    ctx.stroke();
    const legends = [
      { label: 'MODE', at: -90, lit: true, color: '#9ea1a7' },
      { label: 'VINYL', at: -48, lit: deck.jogMode === 'VINYL', color: SCREEN.blue },
      { label: 'MASTER', at: 48, lit: deck.master, color: SCREEN.orange },
      { label: 'BEAT SYNC', at: 90, lit: true, color: '#9ea1a7' },
      { label: 'SYNC', at: 132, lit: deck.sync, color: '#ffffff' },
      { label: 'SLIP', at: -132, lit: deck.slipEnabled, color: SCREEN.red },
    ];
    ctx.font = `700 10px ${FONT}`;
    ctx.textAlign = 'center';
    for (const legend of legends) {
      const radians = (legend.at * Math.PI) / 180;
      const bottom = legend.at > 0;
      ctx.save();
      ctx.translate(c + Math.cos(radians) * R * 0.86, c + Math.sin(radians) * R * 0.86);
      ctx.rotate(radians + (bottom ? -Math.PI / 2 : Math.PI / 2));
      const width = this.legendWidth(ctx, legend.label) + 8;
      ctx.fillStyle = '#1a1a1c';
      ctx.fillRect(-width / 2, -7, width, 14);
      ctx.fillStyle = legend.lit ? legend.color : '#45474c';
      ctx.fillText(legend.label, 0, 4);
      ctx.restore();
    }
    ctx.textAlign = 'left';

    // The top layer: the artwork, the cue mark and the dimming over the whole disc.
    ctx = this.jogFaceCtx;
    ctx.setTransform(ctx.canvas.width / JOG_SIZE, 0, 0, ctx.canvas.height / JOG_SIZE, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const ring = (outer, inner, fill) => jogRing(ctx, c, outer, inner, fill);
    // The artwork (item 2): the rig has no cover art, so the disc carries the
    // track's name on the device's colour.
    const art = ctx.createLinearGradient(c - 60, c - 60, c + 60, c + 60);
    art.addColorStop(0, deck.track ? this.deviceColor : '#1a1c20');
    art.addColorStop(1, deck.track ? '#2a0f33' : '#0d0e10');
    ring(R * 0.55, 0, deck.track ? SCREEN.red : '#2a2b2f');
    ring(R * 0.47, 0, art);
    if (deck.track) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(c, c, R * 0.46, 0, Math.PI * 2);
      ctx.clip();
      const name = deck.track.name.toUpperCase();
      this.text(ctx, this.clip(ctx, name, 96, { size: 12, weight: 800 }), c, c + 8, { size: 12, weight: 800, color: '#ffffff', align: 'center' });
      if (deck.track.artist) this.text(ctx, this.clip(ctx, deck.track.artist.toUpperCase(), 90, { size: 10, weight: 700 }), c, c - 6, { size: 10, weight: 700, color: '#ffd23a', align: 'center' });
      ctx.restore();

      // Item 6: the cue/loop/Hot Cue point, a mark on the frame at its angle.
      const cueAt = deck.loops.active && deck.loops.in !== null ? deck.loops.in : deck.cuePoint;
      // It sits where the notch will stand when the track reaches that point.
      const cueTurn = (cueAt / PLATTER_SECONDS_PER_TURN) * Math.PI * 2 * deck.direction;
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(cueTurn);
      ctx.fillStyle = SCREEN.orange;
      ctx.fillRect(-4, -R * 0.56, 8, R * 0.1);
      ctx.restore();
    }

    // JOG LCD BRIGHTNESS (p.75) dims the jog display the way LCD BRIGHTNESS dims the
    // main screen: the top layer's dimming lies over the two layers under it.
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.clip();
    this.drawBrightness(ctx, this.jogLcdBrightness, { width: size, height: size });
    ctx.restore();
  }

  /**
   * The turning layer, drawn at the platter's zero turn: the dimpled rim, and the jog
   * display's grey playback point ring with its notch (p.26 item 4). The ring is round,
   * so turning it with the notch changes nothing but the notch. Drawn once per bitmap
   * size; `turnJog` turns it.
   */,
  drawJogSpin() {
    const scale = this.jogScale || 1;
    const size = JOG_SIZE;
    const c = size / 2;
    const R = JOG_DISPLAY_RADIUS;
    const ctx = this.jogSpinCtx;
    ctx.setTransform(ctx.canvas.width / JOG_SIZE, 0, 0, ctx.canvas.height / JOG_SIZE, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(this.jogLayers(ctx.canvas.width).rim, 0, 0, size, size);
    jogRing(ctx, c, R * 0.72, R * 0.55, '#d9dadc');
    ctx.fillStyle = '#000000';
    ctx.fillRect(c - 5, c - R * 0.74, 10, R * 0.2);
  }

  /** A jog legend's printed width, measured once per label. */,
  legendWidth(ctx, label) {
    if (!this.legendWidths) this.legendWidths = new Map();
    let width = this.legendWidths.get(label);
    if (width === undefined) {
      width = ctx.measureText(label).width;
      this.legendWidths.set(label, width);
    }
    return width;
  }

  /**
   * The jog's metal as two bitmaps at the jog canvas's pixel size: `base`, everything
   * that never moves — the silver edge, the dark rim bed, the bright inner rim, the
   * grooved platter with its sheen and the jog display's dark disc — and `rim`, the
   * finger dimples alone on a clear ground, which `drawJog` turns with the platter.
   * The dimples sit between r 293 and r 341, inside the rim bed and clear of every
   * fixed part, so drawing them over the finished base is what painting them in
   * order was. Repainted only when the bitmap size changes.
   */,
  jogLayers(pixels) {
    if (this.jogCache && this.jogCache.pixels === pixels) return this.jogCache;
    const size = JOG_SIZE;
    const c = size / 2;
    const scale = pixels / size;
    const layer = () => {
      const bitmap = document.createElement('canvas');
      bitmap.width = pixels;
      bitmap.height = pixels;
      const ctx = bitmap.getContext('2d');
      ctx.setTransform(ctx.canvas.width / JOG_SIZE, 0, 0, ctx.canvas.height / JOG_SIZE, 0, 0);
      return { bitmap, ctx };
    };

    const base = layer();
    let ctx = base.ctx;
    const metal = (outer, inner, spin = 0) => {
      const gradient = ctx.createConicGradient(spin, c, c);
      [['#8d9097', 0], ['#e9ebee', 0.12], ['#9a9ea5', 0.25], ['#dfe2e6', 0.4], ['#8a8e95', 0.52], ['#eceef0', 0.66], ['#979aa1', 0.8], ['#dadde1', 0.92], ['#8d9097', 1]]
        .forEach(([color, stop]) => gradient.addColorStop(stop, color));
      jogRing(ctx, c, outer, inner, gradient);
    };
    // The silver outer edge, the side of the jog, and the dark bed of the dimpled rim.
    metal(362, 343);
    jogRing(ctx, c, 343, 341, '#4a4c50');
    jogRing(ctx, c, 341, 290, '#2b2c2f');
    // The bright inner rim and the platter top with its fine grooves.
    metal(290, 283, 0.6);
    jogRing(ctx, c, 283, 112, '#0b0b0c');
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    for (let r = 118; r < 282; r += 3) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    // A soft sheen across the platter, fixed to the room rather than the platter.
    const sheen = ctx.createLinearGradient(c - 280, c - 280, c + 280, c + 280);
    sheen.addColorStop(0, 'rgba(255,255,255,0.07)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(255,255,255,0.03)');
    jogRing(ctx, c, 283, 112, sheen);
    // The jog display's dark disc, under everything drawn on it each frame.
    jogRing(ctx, c, JOG_DISPLAY_RADIUS, 0, '#1a1a1c');

    // The dimpled rim: dark metal with the oval finger dimples, drawn about the centre
    // at the platter's zero turn.
    const rim = layer();
    ctx = rim.ctx;
    ctx.translate(c, c);
    for (let i = 0; i < 24; i += 1) {
      ctx.save();
      ctx.rotate((i / 24) * Math.PI * 2);
      const dimple = ctx.createRadialGradient(0, -318, 2, 0, -316, 26);
      dimple.addColorStop(0, '#46484d');
      dimple.addColorStop(0.7, '#2f3034');
      dimple.addColorStop(1, '#1d1e21');
      ctx.fillStyle = dimple;
      ctx.beginPath();
      ctx.ellipse(0, -317, 19, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#18191b';
      for (const dot of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(dot * 30, -330, 2.2, 0, Math.PI * 2);
        ctx.arc(dot * 26, -304, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    this.jogCache = { pixels, base: base.bitmap, rim: rim.bitmap };
    return this.jogCache;
  }
};
function jogRing(ctx, c, outer, inner, fill) {
  ctx.beginPath();
  ctx.arc(c, c, outer, 0, Math.PI * 2);
  if (inner > 0) ctx.arc(c, c, inner, 0, Math.PI * 2, true);
  ctx.fillStyle = fill;
  ctx.fill('evenodd');
}

export function paintRestoredJog(p){
 for(const [key,value] of Object.entries(jogPresentation))if(key!=='drawJog')p[key]=value;
 jogPresentation.drawJog.call(p);p.drawJogSpin();
 p.jogSpin.style.transform=`rotate(${(p.deck.position||0)/1.8*360*(p.deck.direction||1)}deg)`;
 if(p.sourceLamp){p.sourceLamp.style.setProperty('--led',p.deviceColor||'#2199ff');p.sourceLamp.classList.toggle('lit',p.deck.loaded);}
 p.jogModeLamp?.classList.toggle('vinyl-on',p.deck.jogMode==='VINYL');
 p.tempoResetLamp?.classList.toggle('lit',p.deck.tempo.tempoPercent===0);
 for(const [label,on] of [['SLIP',p.deck.slipEnabled],['QUANTIZE',p.deck.quantize],['IN',p.deck.loops.in!==null],['OUT',p.deck.loops.out!==null],['RELOOP / EXIT',p.deck.loops.active]])p.faceButtons[label]?.classList.toggle('on',!!on);
 if(p.leverHandle)p.leverHandle.style.top=p.deck.direction<0?'920px':'900px';
}
