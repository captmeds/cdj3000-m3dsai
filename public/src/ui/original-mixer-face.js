// Visual composition restored from live-v96-4c740d34 mixer-panel.js.
// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md.
// Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Only the visual layout is historical; all controls drive the rewritten model.
import {el,createButton,createKnob,createSlider,setText} from './controls.js';
import {INPUT_SOURCES,CROSSFADER_ASSIGN,CROSSFADER_CURVES,FADER_CURVES,EQ_CURVES,SEND_CHANNELS,INSERT_SOURCES} from '../core/mixer.js';
import {BEAT_FX_TYPES} from '../core/fx.js';
const FX_SCREEN_W=500,FX_SCREEN_H=408;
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

/**
 * A level indicator as the metal has it: a column of `count` segments, red at the
 * top, orange under it and green below, lit from the foot by the level (0..1).
 */
function faceMeter(count) {
  const root = el('div', 'face-meter');
  const segments = [];
  for (let i = 0; i < count; i += 1) {
    const segment = el('div', `meter-cell ${i === 0 ? 'red' : i < 5 ? 'orange' : 'green'}`);
    segments.push(segment);
    root.append(segment);
  }
  let shown = -1;
  return {
    root,
    set(level) {
      const lit = Math.round(Math.max(0, Math.min(1, level)) * count);
      if (lit === shown) return;
      shown = lit;
      segments.forEach((segment, index) => segment.classList.toggle('lit', count - index <= lit));
    },
  };
}

export function restoreMixerFace(panel) { new OriginalMixerFace(panel); }
class OriginalMixerFace {
 constructor(panel){
  Object.assign(this,panel);this.panel=panel;
  const originalChildren=[...panel.root.children];
  this.face=panel.root;panel.root.classList.add('legacy-mixer-face','restored-mixer');
  const micSection=originalChildren.find(n=>n.classList.contains('mixer-body'))?.querySelector('.hardware-mic');
  const micKnobs=[...micSection.querySelectorAll('.knob')];
  const controlFor=root=>({root,setLabel:text=>{const label=root.querySelector('.btn-label');if(label)label.textContent=text;},setLed:on=>root.classList.toggle('on',!!on)});
  const micButtons=[...micSection.querySelectorAll('button')].map(controlFor);
  const wrapKnob=root=>({root});
  this.micParts={levels:{mic1:wrapKnob(micKnobs[0]),mic2:wrapKnob(micKnobs[1])},eq:{high:wrapKnob(micKnobs[2]),low:wrapKnob(micKnobs[3])},talkover:micButtons[1],fxParameter:wrapKnob(micKnobs[4]),reverb:micButtons[5],reverbParameter:wrapKnob(micKnobs[5])};
  this.phantomButton=createButton({label:'+48V',hint:'Phantom power is controlled by your physical audio interface'});this.phantomButton.root.disabled=true;
  this.micBeatFxLed=el('div');this.clip=el('div');
  this.masterCues={A:this.phones.A.cue,B:this.phones.B.cue};
  this.micFxButtons=this.micFxButtons.map(b=>({button:b}));
  this.colorFxButtons=this.colorFxButtons.map(b=>({button:b,type:b.value}));
  this.fxBandButtons=this.fxBandButtons.map(b=>({button:b}));
  this.fxChannelButtons=this.fxChannelButtons.map(b=>({button:b,channel:b.value}));
  for(const section of ['A','B'])this.phones[section].monoSplit=this.phones[section].split;
  this.strips.forEach((s,i)=>Object.assign(s,{channel:this.mixer.channels[i],colorFx:s.color,cues:{A:s.cueA,B:s.cueB},beatFxLed:el('div')}));
  this.layoutFace();
  // Keep current utility and browser-only controls available without changing the photograph's face.
  const more=el('details','mixer-browser-controls');more.append(el('summary','','MIXER SETTINGS / BROWSER CONTROLS'));
  const storage=el('div','mixer-browser-controls-body');storage.append(...originalChildren.filter(n=>n!==panel.utilityScreen));more.append(storage);panel.utilityScreen.append(more);document.body.append(panel.utilityScreen);
  const settingsButton=createButton({label:'DJM-A9 SETTINGS',onClick:()=>panel.openUtility()});
  settingsButton.root.classList.add('mixer-settings-open');settingsButton.root.dataset.control='mixer-settings';panel.root.append(place(settingsButton.root,940,16,235,38));
  panel.bindings.push(()=>this.drawScreen());
  panel.crossfader=this.crossfaderFace;panel.crossfaderFace=this.crossfaderFace.root;
  panel.masterMeter=this.masterMeters[0];panel.masterMeters=this.masterMeters;
  this.strips.forEach((s,i)=>{s.fader=s.faceFader;s.meter=s.faceMeter;this.accessibleFader(s.fader,'CH'+(i+1)+' level',()=>s.channel.fader,'vertical');s.patchButton.root.setAttribute('aria-label','CH'+(i+1)+' deck patch');s.assignSwitch.root.setAttribute('aria-label','CH'+(i+1)+' crossfader assign');});
  this.accessibleFader(panel.crossfader,'Crossfader',()=>(this.mixer.crossfader+1)/2,'horizontal');
  this.insertSourceSwitch.root.setAttribute('aria-label','Insert source');
  for(const node of panel.root.querySelectorAll('.hw'))if(node.__midi)node.classList.add('midi-mappable');
  if(this.xpad.__midi)this.xpad.classList.add('midi-mappable');
  panel.bindings.push(()=>{this.linkCueB.setLed(this.mixer.linkCue.held);for(const sw of [this.eqCurveSwitch,this.faderCurveSwitch,this.crossCurveSwitch])sw.control.root.dataset.position=String(sw.list.indexOf(sw.read()));for(const s of this.strips){s.assignSwitch.root.dataset.position=String(CROSSFADER_ASSIGN.indexOf(s.channel.crossfaderAssign));s.beatFxLed.classList.toggle('on',this.mixer.beatFx.channel==='CH'+(this.strips.indexOf(s)+1));}this.centerLockLamp.classList.toggle('on',this.mixer.centerLock);});
 }
 accessibleFader(control,label,read,orientation){
  const node=control.root;
  node.tabIndex=0;node.setAttribute('role','slider');node.setAttribute('aria-label',label);node.setAttribute('aria-orientation',orientation);node.setAttribute('aria-valuemin','0');node.setAttribute('aria-valuemax','100');
  const update=()=>node.setAttribute('aria-valuenow',String(Math.round(Math.max(0,Math.min(1,read()))*100)));
  node.addEventListener('keydown',event=>{
   const delta={ArrowUp:.01,ArrowRight:.01,ArrowDown:-.01,ArrowLeft:-.01,PageUp:.1,PageDown:-.1}[event.key];
   if(delta===undefined&&event.key!=='Home'&&event.key!=='End')return;
   event.preventDefault();event.stopPropagation();
   const next=event.key==='Home'?0:event.key==='End'?1:node.__midi.norm+delta;
   node.__midi.setNorm(Math.max(0,Math.min(1,next)));update();
  });
  node.addEventListener('pointerup',update);node.addEventListener('pointercancel',update);this.panel.bindings.push(update);update();
 }
 faceNote(text){this.panel.fxReadout.textContent=text;}
 stepKnob(face,cx,cy,r,list,read,write){
  const control=createKnob({min:0,max:list.length-1,value:Math.max(0,list.indexOf(read())),onInput:n=>write(list[Math.round(n)])});
  control.root.classList.add('face-knob','knob-step');face.append(place(control.root,cx-r,cy-r,r*2,r*2));
  this.panel.bindings.push(()=>control.set(Math.max(0,list.indexOf(read()))));return control;
 }
  layoutFace() {
    const face = this.face;
    face.replaceChildren();
    const put = (node, x, y, w, h) => { face.append(place(node, x, y, w, h)); return node; };
    const knob = (control, cx, cy, r, kind = 'dark') => {
      control.root.classList.add('face-knob', `knob-${kind}`);
      put(control.root, cx - r, cy - r, r * 2, r * 2);
      return control;
    };
    const key = (control, x, y, w, h, kind) => {
      control.root.classList.add('hw', ...kind.split(' '));
      const caption=control.root.textContent.trim();if(caption)control.root.setAttribute('aria-label',caption);
      put(control.root, x, y, w, h);
      return control;
    };
    const s = (text, x, y, cls = '') => face.append(silk(text, x, y, cls));
    const rule = (x, y, w, h = 2) => put(el('div', 'silk-rule'), x, y, w, h);

    put(el('div', 'chassis'), 0, 0, 1200, 1248);
    s('m3DS ai', 552, 36, 'logo');
    s('USB', 145, 40, 'label');
    s('⌨ A', 78, 57, 'small');
    s('⌨ B', 215, 57, 'small');
    put(el('div', 'usb-slot'), 28, 73, 100, 72);
    put(el('div', 'usb-slot'), 166, 73, 100, 72);
    // The section frames the metal prints.
    rule(146, 160, 2, 990);
    rule(293, 50, 2, 1100);
    rule(815, 50, 2, 1100);
    rule(945, 50, 2, 1100);
    rule(295, 665, 520);
    rule(162, 842, 131);

    // ---------------------------------------------------------------- MIC
    const mic = this.micParts;
    s('MIC', 79, 168, 'head');
    s('1', 38, 211, 'label'); s('2', 38, 282, 'label'); s('LEVEL', 120, 247, 'small');
    knob(mic.levels.mic1, 79, 210, 20);
    knob(mic.levels.mic2, 79, 282, 20);
    s('HI', 42, 363, 'label'); s('LOW', 37, 434, 'label'); s('EQ', 118, 400, 'small');
    knob(mic.eq.high, 79, 362, 20);
    knob(mic.eq.low, 79, 433, 20);
    s('TALKOVER', 79, 486, 'label');
    key(mic.talkover, 64, 497, 30, 30, 'round-lamp red');
    mic.talkover.setLabel('');
    s('MIC FX', 79, 554, 'label');
    rule(78, 598, 2, 92);
    this.micFxButtons.forEach(({ button }, index) => key(button, 57, [568, 628, 690][index], 44, 30, 'lit-key blue'));
    this.micFxButtons[2].button.setLabel('MEGA\nPHONE');
    s('PARAMETER', 79, 749, 'label');
    knob(mic.fxParameter, 79, 788, 28, 'ring');
    s('LOW', 50, 817, 'tiny'); s('HI', 104, 817, 'tiny');
    s('MIC REVERB', 79, 858, 'label');
    key(mic.reverb, 58, 874, 42, 27, 'lit-key blue');
    mic.reverb.setLabel('ON');
    s('PARAMETER', 79, 922, 'label');
    knob(mic.reverbParameter, 79, 960, 28, 'ring');
    s('MIN', 50, 990, 'tiny'); s('MAX', 110, 990, 'tiny');
    s('BEAT FX', 79, 1034, 'small');
    put(this.micBeatFxLed, 70, 1050, 18, 8);
    this.micBeatFxLed.className = 'fx-lamp';
    s('MIC', 79, 1085, 'label'); s('— PUSH TO TALK', 79, 1100, 'tiny');
    key(this.micButton, 61, 1113, 36, 36, 'ring-key blue');
    this.micButton.setLabel('ON');

    // ------------------------------------------- MIC 1 PHANTOM, BLUETOOTH, MIDI
    s('— MIC 1 PHANTOM —', 220, 170, 'small'); s('— ON/OFF', 215, 186, 'tiny');
    key(this.phantomButton, 200, 197, 42, 28, 'lit-key red');
    this.phantomButton.setLabel('+48V');
    s('— BLUETOOTH —', 220, 245, 'small'); s('— PAIRING', 215, 261, 'micro');
    // A page cannot pair a Bluetooth device (manual p59), so the key says so.
    key(createButton({ label: '✱', onClick: () => this.faceNote('BLUETOOTH: a page cannot pair a device (p59)') }), 200, 270, 42, 28, 'lit-key blue');
    s('— MIDI —', 220, 320, 'small'); s('ON/OFF', 220, 338, 'tiny');
    key(this.midiButton, 200, 350, 42, 28, 'lit-key blue');
    this.midiButton.setLabel('—');
    s('START/STOP', 220, 398, 'tiny');
    key(createButton({ label: '▶︎/■', onClick: () => {
      // MIDI START/STOP (p58): Start and Stop alternately, sent even while MIDI is off.
      // The page's MIDI clock output (browser extra) sends START/STOP on the chosen port.
      if (this.panel.onMidiStartStop) { this.midiStarted = !this.midiStarted; const r = this.panel.onMidiStartStop(this.midiStarted); if (r === false) { this.midiStarted = !this.midiStarted; this.faceNote('MIDI START/STOP: no MIDI port open (p58)'); } else this.faceNote(`MIDI ${this.midiStarted ? 'START' : 'STOP'} sent (p58)`); return; }
      const out = this.midiOut;
      if (!out || !out.port) { this.faceNote('MIDI START/STOP: no MIDI port open (p58)'); return; }
      this.midiStarted = !this.midiStarted;
      if (this.midiStarted) out.start(); else out.stop();
      this.faceNote(`MIDI ${this.midiStarted ? 'START' : 'STOP'} sent (p58)`);
    } }), 200, 408, 42, 28, 'lit-key blue');

    // --------------------------------------------------------- SOUND COLOR FX
    s('SOUND COLOR FX', 220, 465, 'head');
    s('CENTER LOCK', 213, 489, 'boxed small');
    this.centerLockLamp = put(el('div', 'center-lamp'), 256, 482, 20, 14);
    s('OFF', 205, 505, 'tiny'); s('ON', 238, 505, 'tiny');
    key(this.centerLock, 200, 511, 42, 25, 'slide-switch');
    this.centerLock.setLabel('');
    const colorSpots = [[168, 569], [230, 569], [230, 630], [168, 690], [168, 630], [230, 690]];
    this.colorFxButtons.forEach(({ button, type }, index) => {
      const [x, y] = colorSpots[index];
      key(button, x, y, 42, 29, 'lit-key white');
      if (type === 'DUB ECHO') button.setLabel('DUB\nECHO');
    });
    s('PARAMETER', 220, 749, 'label');
    knob(this.colorParameter, 220, 783, 22);
    s('MIN', 193, 817, 'tiny'); s('MAX', 248, 817, 'tiny');

    // ----------------------------------------------------------- HEADPHONES A
    this.buildPhones(face, 'A', { cx: 220, title: 858, keys: 874, mix: 961, level: 1044 });
    s('PHONES A', 220, 1098, 'label');
    put(el('div', 'jack'), 205, 1120, 30, 30);
    put(el('div', 'jack mini'), 208, 1176, 24, 24);

    // ------------------------------------------------------------- channels
    this.strips.forEach((strip, index) => this.layoutStrip(face, strip, 364 + 127 * index, index));
    rule(340, 1110, 470);
    s('CROSSFADER ASSIGN', 552, 1112, 'label boxed-bg');
    s('MAGVEL FADER', 552, 1131, 'magvel');
    s('〈A', 435, 1182, 'head'); s('B〉', 675, 1182, 'head');
    this.crossfaderFace = createSlider({
      className: 'cross-fader', axis: 'x', start: 20, travel: 131, min: -1, max: 1, value: this.mixer.crossfader, detent: 0,
      onInput: (value) => this.mixer.setCrossfader(value),
    });
    put(this.crossfaderFace.root, 476, 1146, 171, 70);
    this.crossfaderFace.root.dataset.breakdown = 'crossfader';

    // ------------------------------------------------------------- MASTER
    s('MASTER', 882, 35, 'head'); s('LEVEL', 882, 57, 'small');
    knob(this.masterLevel, 882, 92, 24);
    s('0dB', 918, 68, 'micro'); s('−∞', 858, 125, 'tiny'); s('+5dB', 912, 125, 'tiny');
    this.clip.className = 'clip-lamp';
    put(this.clip, 866, 137, 24, 13);
    setText(this.clip, 'CLIP');
    s('L', 852, 165, 'tiny'); s('dB', 882, 165, 'tiny'); s('R', 914, 165, 'tiny');
    this.masterMeters = [faceMeter(17), faceMeter(17)];
    put(this.masterMeters[0].root, 848, 174, 11, 292);
    put(this.masterMeters[1].root, 910, 174, 11, 292);
    ['9', '6', '3', '0', '−3', '−6', '−9', '−12', '−15', '−18', '−21', '−24', '−27', '−30', '−33'].forEach((label, index) => s(label, 884, 188 + index * 19, 'tiny'));

    s('BOOTH EQ', 884, 485, 'label');
    s('HI', 848, 517, 'small'); knob(this.boothEq.high, 884, 514, 18);
    s('LOW', 843, 578, 'small'); knob(this.boothEq.low, 884, 578, 18);
    s('BOOTH LEVEL', 884, 608, 'label');
    knob(this.boothLevel, 884, 640, 22);
    s('−∞', 855, 672, 'tiny'); s('0', 908, 672, 'tiny');

    // The master channel's CUE keys and Beat FX indicator.
    s('A', 842, 697, 'small'); s('B', 905, 697, 'small');
    this.masterCues.A.setLabel('CUE');
    this.masterCues.B.setLabel('CUE');
    key(this.masterCues.A, 832, 706, 52, 27, 'cue-key');
    key(this.masterCues.B, 898, 706, 34, 27, 'cue-key outline');
    this.masterBeatFxLed = put(el('div', 'fx-lamp'), 850, 760, 16, 8);
    s('BEAT FX', 895, 764, 'tiny');

    this.buildPhones(face, 'B', { cx: 882, title: 800, keys: 815, mix: 888, level: 958, r: 17, mixTitle: 26, under: 24, levelTitle: 27 });
    rule(830, 996, 105);
    this.eqCurveSwitch = this.faceSwitch(face, 'EQ CURVE', 882, 1008, 1018, ['ISO', 'EQ'], EQ_CURVES, () => this.mixer.eqCurve, (value) => this.mixer.setEqCurve(value));
    this.faderCurveSwitch = this.faceSwitch(face, 'CH FADER', 882, 1054, 1076, ['◢', '◢', '▰'], FADER_CURVES, () => this.mixer.channels[0].faderCurve, (value) => this.mixer.setFaderCurve(value));
    this.crossCurveSwitch = this.faceSwitch(face, 'CROSSFADER', 882, 1113, 1135, ['⊓', '⋀', '✕'], CROSSFADER_CURVES, () => this.mixer.crossfaderCurve, (value) => this.mixer.setCrossfaderCurve(value));

    // ----------------------------------------------------------- MULTI I/O
    s('MULTI I/O', 1068, 40, 'head');
    s('SEND CH', 989, 56, 'tiny');
    s('MIC', 974, 72, 'micro'); s('CF.A', 1004, 70, 'micro'); s('CF.B', 1031, 84, 'micro'); s('MASTER', 1038, 113, 'micro');
    s('4', 958, 88, 'micro'); s('3', 956, 101, 'micro'); s('2', 956, 114, 'micro'); s('1', 960, 127, 'micro');
    this.sendChannelKnob = this.stepKnob(face, 993, 102, 22, SEND_CHANNELS, () => this.mixer.insert.sendChannel, (value) => this.mixer.setInsertSendChannel(value));
    s('INSERT SOURCE', 1068, 62, 'small'); s('RETURN', 1068, 75, 'tiny'); s('USB', 1068, 134, 'tiny');
    this.insertSourceSwitch = createButton({
      label: '',
      onClick: () => {
        const list = INSERT_SOURCES;
        this.mixer.setInsertSource(list[(list.indexOf(this.mixer.insert.source) + 1) % list.length]);
      },
    });
    key(this.insertSourceSwitch, 1058, 85, 22, 40, 'slide-switch vertical');
    s('USB', 1143, 62, 'small');
    put(el('div', 'usb-slot small'), 1112, 72, 53, 63);
    s('5V ⎓ 2.1A', 1150, 148, 'tiny');
    s('SEND LEVEL', 989, 153, 'small');
    knob(this.insertSendLevel, 990, 190, 22);
    s('MIN', 965, 220, 'tiny'); s('MAX', 1015, 220, 'tiny');
    s('INSERT', 1068, 160, 'small');
    key(this.insertButton, 1052, 174, 32, 32, 'round-lamp blue');
    this.insertButton.setLabel('');

    // ------------------------------------------------------------- BEAT FX
    s('BEAT FX', 1070, 233, 'head');
    put(el('div', 'screen-bezel'), 966, 247, 204, 178);
    this.screen = el('canvas', 'fx-canvas');
    this.screen.width = FX_SCREEN_W;
    this.screen.height = FX_SCREEN_H;
    // Opaque, as the deck screens are: the screen paints its whole background.
    this.screenCtx = this.screen.getContext('2d', { alpha: false });
    put(this.screen, 984, 260, 172, 140);
    s('X-PAD', 1068, 433, 'label');
    this.xpad.className = 'x-pad';
    this.xpad.replaceChildren();
    put(this.xpad, 967, 443, 200, 45);

    const fx = this.mixer.beatFx;
    // BEAT ◀︎ ▶︎, TAP, AUTO/TAP and QUANTIZE/UTILITY also drive the UTILITY screen while it
    // is open (manual p75), which is the one place the metal gives them a second job.
    put(el('div', 'beat-frame'), 992, 509, 158, 38);
    key(createButton({ label: '◀︎', onClick: () => this.mixer.beatFx.cycleFraction(-1) }), 996, 515, 45, 26, 'rubber-key');
    s('BEAT', 1068, 527, 'label');
    key(createButton({ label: '▶︎', onClick: () => this.mixer.beatFx.cycleFraction(1) }), 1098, 515, 47, 26, 'rubber-key');
    s('AUTO\n/TAP', 1010, 557, 'tiny');
    key(this.fxBpmMode, 993, 571, 34, 34, 'metal-round');
    this.fxBpmMode.setLabel('');
    key(this.fxTap, 1043, 551, 54, 54, 'tap-key');
    this.fxTap.setLabel('TAP');
    s('QUANTIZE\n— UTILITY', 1126, 557, 'tiny');
    key(this.fxQuantize, 1110, 573, 30, 30, 'round-lamp red');
    this.fxQuantize.setLabel('');
    s('WAKE UP', 1125, 612, 'chip');

    s('FX FREQUENCY', 1068, 628, 'label');
    this.fxBandButtons.forEach(({ button }, index) => key(button, [990, 1047, 1105][index], 640, 40, 24, 'lit-key blue'));

    // The effect selector: fourteen positions, DELAY at the left end stop and MOBIUS
    // at the right (manual p47 item 9), printed round the knob as the metal prints them.
    [['FLANGER', 1045, 687], ['PHASER', 1090, 687], ['REVERB', 1030, 698], ['FILTER', 1104, 698], ['HELIX', 1024, 710],
      ['TRIPLET FILTER', 1130, 710], ['SPIRAL', 1018, 722], ['TRANS', 1115, 722], ['PING PONG', 1008, 735], ['ROLL', 1112, 735],
      ['ECHO', 1016, 746], ['TRIPLET ROLL', 1128, 746], ['DELAY', 1022, 758], ['MOBIUS', 1106, 758]]
      .forEach(([label, x, y]) => s(label, x, y, 'micro'));
    this.fxTypeKnob = this.stepKnob(face, 1072, 727, 25, BEAT_FX_TYPES, () => fx.type, (type) => {
      while (fx.type !== type) fx.cycleType(BEAT_FX_TYPES.indexOf(type) > BEAT_FX_TYPES.indexOf(fx.type) ? 1 : -1);
      
      
    });

    this.fxChannelButtons.slice(0, 6).forEach(({ channel, button }, index) => {
      const row = index < 4 ? 0 : 1;
      const column = index < 4 ? index : index - 4;
      const labels = { MIC: 'MIC', MASTER: 'MST' };
      if (labels[channel]) button.setLabel(labels[channel]);
      // CH1–CH4 across the first row; MIC and MST at the ends of the second.
      key(button, 983 + [0, 1, 2, 3, 0, 3][index] * 47, row === 0 ? 803 : 857, 38, 22, 'lit-key blue');
    });
    // CH SELECT's second row on the metal is MIC, CF.A, CF.B, MST: the model selects a
    // channel, the mic or the master (CHANNEL_BEAT_FX), so CF.A and CF.B say why not.
    // CF.A and CF.B apply the effect to the channels assigned to that crossfader side (p47 item 10).
    this.fxSideButtons = this.fxChannelButtons.filter(({channel}) => channel === 'CF.A' || channel === 'CF.B');
    key(this.fxSideButtons[0].button, 1030, 857, 38, 22, 'lit-key blue');
    key(this.fxSideButtons[1].button, 1077, 857, 38, 22, 'lit-key blue');
    s('CH SELECT', 1068, 842, 'label');

    s('TIME', 1068, 918, 'label');
    knob(this.fxTime, 1068, 955, 24, 'endless');
    s('LEVEL / DEPTH', 1068, 1011, 'label');
    knob(this.fxLevel, 1068, 1047, 24);
    this.fxLevel.root.dataset.breakdown = 'beatfx.level';
    s('MIN', 1043, 1088, 'tiny'); s('MAX', 1094, 1088, 'tiny');
    s('ON/OFF', 1068, 1117, 'label');
    key(this.fxOn, 1038, 1130, 60, 60, 'fx-on');
    this.fxOn.setLabel('');

    s('PROFESSIONAL MIXER', 1028, 1218, 'small');
    s('DJM-A9', 1150, 1216, 'model');
  }

  /** One channel strip (manual p24-25), about its column's centre line `cx`. */
  layoutStrip(face, strip, cx, index) {
    const put = (node, x, y, w, h) => { face.append(place(node, x, y, w, h)); return node; };
    const s = (text, x, y, cls = '') => face.append(silk(text, x, y, cls));
    const knob = (control, x, y, r, kind = 'dark') => {
      control.root.classList.add('face-knob', `knob-${kind}`);
      put(control.root, x - r, y - r, r * 2, r * 2);
    };
    const channel = strip.channel;
    // The input selector switch: its positions printed round it (p24-25).
    s('DIGITAL', cx - 33, 80, 'micro'); s('LINE', cx, 80, 'micro'); s('PHONO', cx + 33, 80, 'micro');
    s('⌨ B', cx - 33, 95, 'micro'); s('RETURN', cx + 40, 95, 'micro'); s('⌨ A', cx - 37, 113, 'micro'); s('▯ USB', cx + 42, 113, 'micro'); s('✱', cx - 37, 128, 'micro');
    strip.sourceKnob = this.stepKnob(face, cx - 2, 110, 18, INPUT_SOURCES, () => channel.inputSource, (value) => channel.setInputSource(value));
    s(String(index + 1), cx - 34, 153, 'channel-no');
    // Rear-panel patch (DJM-A9 p.10-11): which player is cabled into this channel.
    // The real unit does this with cables; here a tap walks DECK A → DECK B, and a
    // deck already on another channel moves (swapping with the one it displaces).
    strip.patchButton = createButton({
      label: '',
      hint: 'rear-panel patch: cable deck A or B into this channel (p.10-11)',
      onClick: () => {
        const here = this.rig.decks.findIndex((d) => d.mixerChannel === index);
        const next = this.rig.decks[(here + 1) % this.rig.decks.length];
        this.rig.patchDeck(next.id, index);
        this.panel.refreshPatch();
      },
    });
    strip.patchButton.root.classList.add('hw', 'patch-chip');
    strip.patchButton.root.dataset.patchChannel = String(index);
    put(strip.patchButton.root, cx + 6, 140, 54, 16);
    s('TRIM', cx, 159, 'label');
    knob(strip.trim, cx, 193, 20);
    s('−∞', cx - 24, 225, 'tiny'); s('+9', cx + 22, 225, 'tiny');
    strip.faceMeter = faceMeter(15);
    put(strip.faceMeter.root, cx - 62, 176, 16, 286);
    ['12', '9', '6', '3', '0', '−3', '−6', '−9', '−12', '−15', '−18', '−21', '−24', '−27', '−30'].forEach((label, row) => s(label, cx - 38, 185 + row * 19.1, 'micro'));
    s('EQ/\nISO', cx - 22, 244, 'micro');
    const eqRows = [['HI', 'high', 252, 288], ['MID', 'mid', 347, 385], ['LOW', 'low', 442, 482]];
    for (const [label, band, labelY, knobY] of eqRows) {
      s(label, cx, labelY, 'label');
      knob(strip.eq[band], cx, knobY, 25, 'ring');
      strip.eq[band].root.dataset.breakdown = 'ch' + (index + 1) + '.eq.' + band;
      s('−26/−∞', cx - 12, knobY + 34, 'micro'); s('+6', cx + 26, knobY + 34, 'micro');
    }
    if (index < 3) put(el('div', 'silk-rule'), cx + 62, 80, 2, 460);
    s('COLOR', cx, 556, 'label'); s('LOCK', cx, 576, 'chip');
    knob(strip.colorFx, cx, 618, 34, 'color');
    strip.colorFx.root.dataset.breakdown = 'ch' + (index + 1) + '.color';
    s('LOW', cx - 38, 657, 'micro'); s('HI', cx + 38, 657, 'micro');
    s('A', cx - 38, 697, 'small'); s('B', cx + 26, 697, 'small');
    strip.cues.A.root.classList.add('hw', 'cue-key');
    strip.cues.B.root.classList.add('hw', 'cue-key', 'outline');
    strip.cues.A.setLabel('CUE');
    strip.cues.B.setLabel('CUE');
    put(strip.cues.A.root, cx - 51, 706, 52, 27);
    put(strip.cues.B.root, cx + 16, 706, 33, 27);
    strip.beatFxLed.className = 'fx-lamp';
    put(strip.beatFxLed, cx - 32, 760, 16, 8);
    s('BEAT FX', cx + 10, 764, 'tiny');
    // The channel fader: 10 at the top, 0 at the foot (p25 item 9).
    strip.faceFader = createSlider({
      className: 'channel-fader', axis: 'y', start: 10, travel: 130, min: 0, max: 1, value: channel.fader, reverse: true,
      onInput: (value) => channel.setFader(value),
    });
    put(strip.faceFader.root, cx - 42, 843, 84, 150);
    strip.faceFader.root.dataset.breakdown = 'ch' + (index + 1) + '.fader';
    for (let step = 0; step <= 10; step += 1) s(String(10 - step), cx + 62, 853 + step * 13, 'tiny');
    // CROSSFADER ASSIGN: a three-position switch, A, THRU, B (p25 item 10).
    s('A  THRU  B', cx, 1043, 'small');
    strip.assignSwitch = createButton({
      label: '',
      onClick: () => {
        const list = CROSSFADER_ASSIGN;
        channel.setCrossfaderAssign(list[(list.indexOf(channel.crossfaderAssign) + 1) % list.length]);
      },
    });
    strip.assignSwitch.root.classList.add('hw', 'slide-switch', 'three');
    put(strip.assignSwitch.root, cx - 22, 1056, 44, 30);
  }

  /** HEADPHONES A or B (manual p31): LINK CUE, MONO SPLIT, MIX and LEVEL. */
  buildPhones(face, section, { cx, title, keys, mix, level, r = 21, mixTitle = 36, under = 33, levelTitle = 36 }) {
    const put = (node, x, y, w, h) => { face.append(place(node, x, y, w, h)); return node; };
    const s = (text, x, y, cls = '') => face.append(silk(text, x, y, cls));
    const phones = this.phones[section];
    s(`HEADPHONES ${section}`, cx, title, 'head');
    // LINK CUE is the mixer half of the deck's TOUCH CUE (p31): both sections carry
    // the key, and both hold the same model state.
    const link = section === 'A' ? this.linkCueButton : createButton({label:'', onClick:()=>this.mixer.setLinkCue(!this.mixer.linkCue.held)});
    if(section === 'B') this.linkCueB = link;
    link.setLabel('LINK\nCUE');
    link.root.classList.add('hw', 'amber-key');
    put(link.root, cx - 52, keys, 42, 27);
    phones.monoSplit.setLabel('MONO\nSPLIT');
    phones.monoSplit.root.classList.add('hw', 'amber-key');
    put(phones.monoSplit.root, cx + 10, keys, 42, 27);
    s('MIX', cx, mix - mixTitle, 'label');
    phones.mix.root.classList.add('face-knob', 'knob-dark');
    put(phones.mix.root, cx - r, mix - r, r * 2, r * 2);
    s('CUE', cx - 27, mix + under, 'micro'); s('MASTER', cx + 30, mix + under, 'micro');
    s('LEVEL', cx, level - levelTitle, 'label');
    phones.level.root.classList.add('face-knob', 'knob-dark');
    put(phones.level.root, cx - r, level - r, r * 2, r * 2);
    s('−∞', cx - 27, level + under, 'micro'); s('0', cx + 22, level + under, 'micro');
  }

  /**
   * A slide switch with its legend over it and its positions printed beside it: a
   * press walks it to the next position, the way the other switches on the face work.
   */
  faceSwitch(face, title, cx, titleY, y, legends, list, read, write) {
    face.append(silk(title, cx, titleY - 2, 'small'));
    if (legends.length === 2) {
      face.append(silk(legends[0], cx - 34, y + 13, 'small'), silk(legends[1], cx + 35, y + 13, 'small'));
    } else {
      face.append(silk(legends.join('  '), cx, titleY + 14, 'micro'));
    }
    const control = createButton({ label: '', onClick: () => write(list[(list.indexOf(read()) + 1) % list.length]) });
    control.root.classList.add('hw', 'slide-switch', list.length === 3 ? 'three' : 'two');
    control.root.setAttribute('aria-label',title);
    face.append(place(control.root, cx - 20, y, 40, 27));
    return { control, list, read };
  }


  drawScreen(){
    const fx=this.mixer.beatFx;
    const key=[fx.quantizeState,fx.bpmMode,fx.bpm,fx.bpmBlinking?Math.floor(performance.now()/400):0,fx.type,fx.fraction,fx.effectMillis,fx.xpadTouched,fx.xpadPosition,Object.values(fx.frequencyBands).join(','),this.settings.displayWhite,this.settings.displayBrightness].join('|');
    if(this.screenPaintKey===key)return;this.screenPaintKey=key;
    const ctx=this.screenCtx;ctx.setTransform(1,0,0,1,0,0);
    const white=this.settings.displayWhite,ink=white?'#101216':'#ffffff';
    ctx.fillStyle=white?'#f2f3f5':'#000000';ctx.fillRect(0,0,FX_SCREEN_W,FX_SCREEN_H);
    const text=(value,x,y,size,color=ink,align='left',weight=600)=>{ctx.font=`${weight} ${size}px "Helvetica Neue", Arial, sans-serif`;ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(value,x,y);ctx.textAlign='left';};
    this.drawBeatFxScreen(ctx,text,ink);
    const dim=1-Math.max(.15,Math.min(1,Number(this.settings.displayBrightness)||1));if(dim>0){ctx.fillStyle=`rgba(0,0,0,${dim})`;ctx.fillRect(0,0,FX_SCREEN_W,FX_SCREEN_H);}
  }
  drawBeatFxScreen(ctx, text, ink) {
    const fx = this.mixer.beatFx;
    // QUANTIZE: red when locked, grey when on without grid information, absent off (p49).
    if (fx.quantizeState !== 'off') {
      const color = fx.quantizeState === 'locked' ? '#ff3b3b' : '#7a7d83';
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.strokeRect(14, 22, 132, 38);
      text('QUANTIZE', 80, 50, 22, color, 'center', 700);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(156, 22, 90, 38);
    text(fx.bpmMode, 201, 50, 22, '#000000', 'center', 700);
    // The BPM blinks while AUTO cannot measure the input (p49).
    const blinkOff = fx.bpmBlinking && Math.floor(performance.now() / 400) % 2 === 1;
    if (!blinkOff) text(fx.bpm.toFixed(1), 430, 64, 54, ink, 'right', 400);
    text('BPM', 436, 64, 18, '#9da2aa');
    text(fx.type, 250, 130, 52, ink, 'center', 500);
    // The beat ladder: the previous, the selected and the next beat (p49).
    const beats = fx.fractions || [];
    const at = beats.indexOf(fx.fraction);
    ctx.strokeStyle = '#8a8d93';
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 152, 472, 64);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(176, 152, 148, 64);
    // The screen prints a whole beat as the number alone: 1/2, 1, 2 (p49).
    const label = (fraction) => (fraction === undefined ? '' : beatLabel(fraction, fx.spec.beats).replace(/\/1$/, ''));
    text(label(beats[at - 1]), 95, 198, 40, ink, 'center', 400);
    text(label(fx.fraction), 250, 198, 40, '#000000', 'center', 500);
    text(label(beats[at + 1]), 405, 198, 40, ink, 'center', 400);
    // TIME: the milliseconds the beat works out to, or the TIME knob's own value.
    text('TIME', 190, 262, 18, '#7a7d83', 'right');
    text(`${Math.round(fx.effectMillis)}`, 250, 268, 40, ink, 'center', 600);
    text('msec', 300, 262, 18, '#7a7d83');
    // The X-PAD bar: lit while the pad is touched, with the operation position (p49).
    ctx.fillStyle = fx.xpadTouched ? '#8a4dff' : '#5a2de0';
    ctx.fillRect(14, 288, 472, 40);
    if (fx.xpadTouched) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(14 + fx.xpadPosition * 468, 288, 4, 40);
    }
    const note = this.screenNote && performance.now() < this.screenNoteUntil ? this.screenNote : (this.panel.soundCheckScreenOpen() ? `X-PAD ${this.settings.soundCheckFrequencyHz}Hz` : 'X-PAD');
    text(note.length > 34 ? `${note.slice(0, 33)}…` : note, 250, 316, 20, '#ffffff', 'center', 700);
    // FX FREQUENCY: which bands the effect is open to, as the three filter shapes (p49).
    const bands = [['LOW', 70], ['MID', 250], ['HI', 430]];
    for (const [band, x] of bands) {
      const open = fx.frequencyBands[band.toLowerCase()];
      ctx.strokeStyle = open ? ink : '#3a3d44';
      ctx.lineWidth = 4;
      ctx.beginPath();
      if (band === 'LOW') { ctx.moveTo(x - 24, 380); ctx.lineTo(x - 24, 356); ctx.lineTo(x, 356); ctx.lineTo(x, 380); ctx.lineTo(x + 24, 380); ctx.lineTo(x + 24, 356); }
      if (band === 'MID') { ctx.moveTo(x - 24, 356); ctx.lineTo(x + 24, 382); }
      if (band === 'HI') { ctx.moveTo(x - 24, 382); ctx.lineTo(x, 356); ctx.lineTo(x + 24, 382); }
      ctx.stroke();
    }
    if (fx.settingSource === 'stored') text('STORED', 250, 402, 14, '#7a7d83', 'center');
  }

}
function beatLabel(fraction, kind) {
  if (kind === 'level') return `${Math.round(fraction)}%`;
  if (fraction < 0) return `-${beatLabel(-fraction, kind)}`;
  if (Number.isInteger(fraction)) return `${fraction}/1`;
  const denominator = [16, 12, 8, 6, 4, 3, 2].find((d) => Math.abs(fraction * d - Math.round(fraction * d)) < 1e-9) || 16;
  const numerator = Math.round(fraction * denominator);
  const divisor = gcd(numerator, denominator);
  return `${numerator / divisor}/${denominator / divisor}`;
}

function gcd(a,b){while(b){const t=b;b=a%b;a=t;}return a||1;}
