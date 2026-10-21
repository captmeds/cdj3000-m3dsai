// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { el, createButton, createFader, createKnob, createSlider, group, meterBar, setData, setText, midiHandle } from './controls.js';
import { dragUp, isSideways, pointerFraction } from './orient.js';
import { fitScale, isGesturing } from './fit.js';
import { RedrawGate, invalidate, onScreen } from './redraw.js';
import { renderRatio } from './quality.js';
import { BEAT_FX_TYPES, CHANNEL_BEAT_FX, FX_FREQUENCY_BANDS, SOUND_COLOR_FX } from '../core/fx.js';
import {
  MixerSettings,
  UTILITY_MENUS,
} from '../core/settings.js';
import { memoryStore } from '../core/media.js';
import {
  CROSSFADER_ASSIGN,
  CROSSFADER_CURVES,
  EQ_CURVES,
  FADER_CURVES,
  FADER_CURVE_LABELS,
  HEADPHONE_SECTIONS,
  INPUT_SOURCES,
  INSERT_SOURCES,
  MIC_ECHO_BEATS,
  MIC_EQ_MAX_DB,
  MIC_EQ_MIN_DB,
  MIC_FX_TYPES,
  MIC_LOW_CUT_OPTIONS,
  MixerChannel,
  OUTPUT_ATTENUATION_DB,
  OUTPUT_FORMATS,
  PHANTOM_LOCKS,
  SEND_CHANNELS,
  SEND_LEVEL_DEFAULT,
  TALKOVER_LEVELS_DB,
  TALKOVER_MODES,
  TRIM_MAX_DB,
  TRIM_MIN_DB,
  lampStyle,
  mixerHeldControls,
} from '../core/mixer.js';
import { gainToDb } from '../core/units.js';

const EQ_DB = { min: -26, max: 6 };

/** The Beat FX screen's design space, about three times the photograph's 172×140 screen. */
const FX_SCREEN_W = 500;
const FX_SCREEN_H = 408;

/** Place a node on the face, in the photograph's pixels. */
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
const BOOTH_EQ_DB = { min: -12, max: 6 };
const MIC_EQ_DB = { min: MIC_EQ_MIN_DB, max: MIC_EQ_MAX_DB };
/** How long a MIC button press may last and still count as the on/off switch. */
const MIC_PRESS_MS = 350;
/**
 * How long QUANTIZE/UTILITY (WAKE UP) must be held to open the UTILITY screen
 * (manual p75: the screen is opened by pressing and holding the button and closed
 * with a press of it).
 */
const UTILITY_HOLD_MS = 450;

/**
 * MixerPanel — the DJM-A9 between the decks.
 *
 * The MIC section on the left, then four channel strips (the input selector
 * switch, the CROSSFADER ASSIGN selector switch, TRIM, 3-band EQ/ISO, COLOUR,
 * CUE A and CUE B, the Beat FX indicator, fader, level meter), the BEAT FX section
 * with its screen, FX FREQUENCY buttons, CH SELECT row, TIME knob and X-PAD in the
 * middle, and underneath the crossfader with the three curve switches, the master
 * and booth controls with their output switches, the two headphone monitor
 * sections with CUE A MASTER / CUE B MASTER (named on p93, the block diagram's CUE
 * mixing block — the manual's part-name lists never print those two buttons), the
 * LINK CUE button that arms the deck's Touch Cue, MULTI I/O's INSERT loop, and the
 * USB / MIDI / Bluetooth sections, of which only MIDI ON/OFF can exist in a page.
 * Channels 3 and 4 exist and work but have no source in a two-deck rig.
 *
 * The panel also owns the UTILITY screen's model (`MixerSettings`), because the
 * screen is where the manual puts those items (p74-88) and because three of them are
 * the panel's own presentation: BRIGHTNESS DISPLAY and INDICATOR drive its brightness
 * through the stylesheet's variables, POWER MANAGEMENT dims and then sleeps it, and
 * the rest are the settings the mixer and the audio graph read. The model is handed to
 * the engine (`AudioEngine.attachSettings`) for the items that are audio — BALANCE, the
 * DIGITAL MASTER OUT reference level and SOUND CHECK.
 *
 * A store can be handed in for the settings that are remembered between reloads
 * (`{ read(key), write(key, value) }`; `src/ui/app.js` `browserStore` is the page's
 * own). Without one the settings live in memory for the session. The MIDI section
 * (`src/core/midi.js` `MidiSettings`) can be handed in the same way, for the two MY
 * SETTINGS items that belong to it (p80).
 */
export class MixerPanel {
  constructor(mixer, rig, engine, { store = null, midi = null } = {}) {
    this.mixer = mixer;
    this.rig = rig;
    this.engine = engine;
    // The DJM's own MIDI settings (src/core/midi.js), handed in by src/ui/app.js.
    // The MIDI ON/OFF button is the one control of the USB/MIDI section a page can
    // have (manual p58), and this is the model it gates.
    this.midi = midi;
    this.midiOut = null; // set by the page once a port arrives (src/ui/app.js)
    this.settings = new MixerSettings({ mixer, store: store ?? memoryStore(), midi });
    if (engine && typeof engine.attachSettings === 'function') engine.attachSettings(this.settings);
    this.root = el('section', 'mixer');
    this.build();
    // Any operation restores the panel and restarts the idle timer (manual p84). The
    // listener is on the root in the capture phase, so it also fires while the panel
    // is asleep and its controls are dark.
    this.root.addEventListener('pointerdown', () => this.settings.noteActivity(), true);
  }

  build() {
    this.strips = this.mixer.channels.map((channel, index) => this.buildStrip(channel, index));
    this.micParts = this.buildMic();
    this.buildCenter();
    this.buildMaster();
    this.buildUtility();
    this.buildPowerNote();
    this.refreshPatch();
    // The master channel's CUE keys are the headphone sections' CUE A MASTER and CUE B
    // MASTER (the block diagram's names, p93): they put the master on that cue bus.
    this.masterCues = { A: this.phones.A.cueMaster, B: this.phones.B.cueMaster };
    this.utilityLevel = 0;
    this.utilityMenuIndex = 0;
    this.layoutFace();
    this.refreshPatch();
  }

  /** Repaint the channel names after a rear-panel patch change. */
  refreshPatch() {
    (this.channelNames || []).forEach((nameEl, i) => {
      const d = this.rig.decks.find((c) => c.mixerChannel === i);
      if (nameEl) nameEl.textContent = d ? `DECK ${d.id}` : `CH${i + 1}`;
      const strip = this.strips && this.strips[i];
      if (strip && strip.patchButton) strip.patchButton.setLabel(d ? `◂ ${d.id}` : '◂ —');
    });
  }

  buildStrip(channel, index) {
    const root = el('div', 'channel-strip');
    const deck = this.rig.decks.find((candidate) => candidate.mixerChannel === index);
    // The Beat FX indicator (manual p25 item 8): it lights on the channel the
    // CH SELECT button picked and blinks while Beat FX is applied to it.
    const beatFxLed = el('div', 'strip-led');
    beatFxLed.title = 'BEAT FX - lit on the CH SELECT channel, blinking while the effect is applied';
    const head = el('div', 'channel-head');
    const nameEl = el('div', 'channel-name', deck ? `DECK ${deck.id}` : `CH${index + 1}`);
    (this.channelNames ||= [])[index] = nameEl;
    head.append(nameEl, beatFxLed);
    root.append(head);

    // Input selector switch (manual p24 item 1, p25 item 1): the positions the
    // manual prints, walked one at a time. A browser has the deck's own audio and
    // no other input, so only the position the rig feeds carries sound and the line
    // under the switch says which position that is.
    const source = createButton({
      label: `SRC: ${channel.inputSource}`,
      size: 'tiny',
      hint: 'input selector (p24)',
      onClick: () => {
        const next = INPUT_SOURCES[(INPUT_SOURCES.indexOf(channel.inputSource) + 1) % INPUT_SOURCES.length];
        channel.setInputSource(next);
      },
    });
    const sourceReadout = el('div', 'strip-source', '');
    // CROSSFADER ASSIGN (A, THRU, B) selector switch (manual p25 item 10): the
    // three positions in the order the manual prints them, walked one at a time.
    // The rig patches its two decks A and B at boot (src/core/rig.js), and the
    // switch is what MULTI I/O's automatic switch-off reads when SEND CH is on
    // CF.A or CF.B (manual p45), so without it that rule could never be reached.
    const assign = createButton({
      label: `CF: ${channel.crossfaderAssign}`,
      size: 'tiny',
      hint: 'CROSSFADER ASSIGN (A, THRU, B) (p25) - THRU bypasses the crossfader',
      onClick: () => {
        const next = CROSSFADER_ASSIGN[(CROSSFADER_ASSIGN.indexOf(channel.crossfaderAssign) + 1) % CROSSFADER_ASSIGN.length];
        channel.setCrossfaderAssign(next);
      },
    });
    const assignReadout = el('div', 'strip-source', '');
    const ioRow = el('div', 'btn-grid');
    ioRow.append(source.root, assign.root);
    root.append(ioRow, sourceReadout, assignReadout);

    const trim = createKnob({
      label: 'TRIM',
      value: channel.trimDb,
      // The manual prints no range for TRIM (p25 item 3, p27); both ends are the
      // model's own, so the knob's travel comes from the model rather than from a
      // figure borrowed from the EQ/ISO knobs' printed range.
      min: TRIM_MIN_DB,
      max: TRIM_MAX_DB,
      defaultValue: 0,
      format: (value) => `${value > 0 ? '+' : ''}${value.toFixed(1)}`,
      onInput: (value) => channel.setTrimDb(value),
    });

    const eq = {};
    for (const band of ['high', 'mid', 'low']) {
      eq[band] = createKnob({
        label: band === 'high' ? 'HI' : band === 'mid' ? 'MID' : 'LOW',
        value: channel.eq[band],
        min: EQ_DB.min,
        max: EQ_DB.max,
        defaultValue: 0,
        format: (value) => `${value > 0 ? '+' : ''}${value.toFixed(0)}`,
        onInput: (value) => channel.setEq(band, value),
      });
    }

    const colorFx = createKnob({
      label: 'COLOUR',
      value: 0,
      min: -1,
      max: 1,
      defaultValue: 0,
      format: (value) => (Math.abs(value) < 0.01 ? 'OFF' : value.toFixed(2)),
      onInput: (value) => channel.setColorFx(value),
    });

    // One CUE button per headphone section (manual p25 items 6-7).
    const cues = {};
    for (const section of HEADPHONE_SECTIONS) {
      cues[section] = createButton({
        label: `CUE ${section}`,
        size: 'tiny',
        toggle: true,
        onClick: () => channel.setCueFor(section, !channel.isCued(section)),
      });
    }

    const meter = meterBar();
    const fader = createFader({
      value: channel.fader,
      vertical: true,
      onInput: (value) => channel.setFader(value),
      format: (value) => (value <= 0.001 ? '-∞' : gainToDb(MixerChannel.faderGainFor(value, channel.faderCurve)).toFixed(0)),
    });

    const knobs = el('div', 'strip-knobs');
    knobs.append(trim.root, eq.high.root, eq.mid.root, eq.low.root, colorFx.root);
    const cueRow = el('div', 'btn-grid');
    cueRow.append(cues.A.root, cues.B.root);
    const faderRow = el('div', 'strip-fader');
    faderRow.append(meter.root, fader.root);
    root.append(knobs, cueRow, faderRow);

    return { root, channel, source, sourceReadout, assign, assignReadout, trim, eq, colorFx, cues, fader, meter, beatFxLed };
  }

  buildCenter() {
    const centre = el('div', 'mixer-centre');
    const fx = this.mixer.beatFx;

    const section = group('BEAT FX', 'beat-fx');
    // The BPM gestures the manual prints need to know whether the TAP button is
    // being held, and whether AUTO/TAP is held with it (p51): with TAP held the
    // TIME knob sets the BPM, and with both held the knob and the BEAT buttons
    // move it in 0.1 steps. The buttons are press-and-hold controls, so the panel
    // keeps the two states rather than inferring them.
    this.tapHeld = false;
    this.autoTapHeld = false;
    this.fxTypeButton = createButton({
      label: fx.type,
      size: 'small',
      onClick: () => {
        this.fxTypeButton.setLabel(fx.cycleType(1));
        this.refreshFractions();
        this.refreshTimeKnob();
      },
    });
    // The BEAT buttons step the beat list of the selected effect, which the
    // manual prints per effect (p81-82), so the row is rebuilt on a type change.
    this.fractions = el('div', 'fx-fractions');
    this.fractionButtons = [];
    // The TIME knob's previous reading, which is what tells the 0.1-step gesture
    // which way the knob was turned (p51).
    this.lastTimeKnobValue = fx.timeValue;
    // BEAT down and up (manual p47 item 4): they step the beat list, and while the
    // TAP button is held they set the BPM in increments of 0.1 instead (p51), which
    // is the same button doing the second job the manual gives it.
    this.fxBeatDown = createButton({
      label: 'BEAT \u25c0',
      size: 'tiny',
      hint: 'previous beat · hold TAP to set the BPM in 0.1 steps (p51)',
      onClick: () => {
        if (this.tapHeld) {
          fx.nudgeBpm(-1);
          this.refreshTimeKnob();
          return;
        }
        fx.cycleFraction(-1);
        this.refreshFractions();
        this.refreshTimeKnob();
      },
    });
    this.fxBeatUp = createButton({
      label: 'BEAT \u25b6',
      size: 'tiny',
      hint: 'next beat · hold TAP to set the BPM in 0.1 steps (p51)',
      onClick: () => {
        if (this.tapHeld) {
          fx.nudgeBpm(1);
          this.refreshTimeKnob();
          return;
        }
        fx.cycleFraction(1);
        this.refreshFractions();
        this.refreshTimeKnob();
      },
    });

    this.fxChannelButtons = CHANNEL_BEAT_FX.map((channel) => {
      const button = createButton({
        label: channel.replace('CH', ''),
        size: 'tiny',
        toggle: true,
        onClick: () => fx.setChannel(fx.channel === channel ? 'MASTER' : channel),
      });
      return { channel, button };
    });
    this.fxBandButtons = FX_FREQUENCY_BANDS.map((band) => {
      const button = createButton({
        label: band,
        size: 'tiny',
        toggle: true,
        onClick: () => fx.toggleFrequencyBand(band),
      });
      return { band, button };
    });
    const bandRow = el('div', 'btn-grid');
    bandRow.append(...this.fxBandButtons.map(({ button }) => button.root));
    const channelRow = el('div', 'btn-grid');
    channelRow.append(...this.fxChannelButtons.map(({ button }) => button.root));

    this.fxLevel = createKnob({
      label: 'LEVEL',
      value: fx.level,
      min: 0,
      max: 1,
      defaultValue: 0.5,
      format: (value) => value.toFixed(2),
      onInput: (value) => fx.setLevel(value),
    });
    this.fxDepth = createKnob({
      label: 'DEPTH',
      value: fx.depth,
      min: 0,
      max: 1,
      defaultValue: 0.5,
      format: (value) => value.toFixed(2),
      onInput: (value) => fx.setDepth(value),
    });
    // TIME knob (manual p48 item 11): it sets the effect time directly, inside
    // the range the manual prints for the selected effect (p52-56), so its
    // travel is the current effect's millisecond range and a type change
    // re-scales it. Turning it back to the beat's own value hands the time back
    // to the BEAT buttons.
    this.fxTime = createKnob({
      label: 'TIME',
      value: fx.timeValue,
      min: fx.spec.time.min,
      max: fx.spec.time.max,
      defaultValue: fx.timeValue,
      format: (value) => timeLabel(value, fx.spec.time.unit),
      // Manual p51: "You can also set the BPM manually by turning the [TIME] knob
      // while pressing the [TAP] button", and "Turn the [TIME] knob while pressing
      // the [TAP] and [AUTO/TAP] buttons ... to set the BPM in increments of 0.1".
      // With neither held the knob is the effect time (p48 item 11), which is what
      // the range above is scaled to.
      onInput: (value) => {
        const previous = this.lastTimeKnobValue;
        this.lastTimeKnobValue = value;
        if (this.tapHeld && this.autoTapHeld) {
          if (value !== previous) fx.nudgeBpm(value > previous ? 1 : -1);
          this.refreshTimeKnob();
          return;
        }
        if (this.tapHeld) {
          fx.setBpmFromTimeKnob(value);
          this.refreshTimeKnob();
          return;
        }
        fx.setTimeMillis(value);
      },
    });
    // TAP button (manual p47 item 4, p51): more than two taps in time with the
    // beat set the BPM from the average interval between them.
    this.fxTap = createButton({
      label: 'TAP',
      size: 'small',
      hint: 'tap the beat - 3 taps set the BPM · hold it with TIME or BEAT to set the BPM by hand (p51)',
      onDown: () => {
        this.tapHeld = true;
      },
      onUp: () => {
        this.tapHeld = false;
      },
      onClick: () => {
        if (this.utilityOpen) {
          this.utilityInput('enter');
          return;
        }
        fx.tapTempo(this.engine.ctx ? this.engine.ctx.currentTime : performance.now() / 1000);
        this.refreshTimeKnob();
      },
    });
    // AUTO/TAP button (manual p48 item 7): which BPM measuring method is active.
    this.fxBpmMode = createButton({
      label: `AUTO/TAP: ${fx.bpmMode}`,
      size: 'small',
      hint: 'AUTO measures the input over 70-180 BPM; TAP sets it by hand · hold with TAP for 0.1 steps (p51)',
      onDown: () => {
        this.autoTapHeld = true;
      },
      onUp: () => {
        this.autoTapHeld = false;
      },
      onClick: () => {
        if (this.utilityOpen) {
          this.utilityInput('back');
          return;
        }
        this.fxBpmMode.setLabel(`AUTO/TAP: ${fx.toggleBpmMode()}`);
        this.refreshTimeKnob();
      },
    });
    // QUANTIZE/UTILITY (WAKE UP) button (manual p47 item 5, p75): a press turns
    // Quantize on and off and also exits Power Management Off mode (p84); a press and
    // hold opens the UTILITY screen, and while the screen is open a press closes it.
    this.fxQuantize = createButton({
      label: 'QUANTIZE',
      size: 'tiny',
      hint: 'on: the effect aligns to the track grid · hold for UTILITY (p75)',
      onDown: () => {
        this.utilityHeld = false;
        this.utilityHoldTimer = setTimeout(() => {
          this.utilityHoldTimer = null;
          this.utilityHeld = true;
          this.openUtility();
          // A hold ends in a timer, not an input event, so the screen is told itself.
          invalidate();
        }, UTILITY_HOLD_MS);
      },
      onUp: () => {
        if (this.utilityHoldTimer) {
          clearTimeout(this.utilityHoldTimer);
          this.utilityHoldTimer = null;
        }
      },
      onClick: () => {
        // The hold already opened the screen, and a press while it is open closes it
        // (manual p75) rather than reaching the Quantize switch.
        if (this.utilityHeld) {
          this.utilityHeld = false;
          return;
        }
        if (this.utilityOpen) {
          this.closeUtility();
          return;
        }
        this.settings.wake();
        fx.setQuantize(!fx.quantize);
      },
    });
    this.fxOn = createButton({
      label: 'ON/OFF',
      toggle: true,
      onClick: () => fx.toggle(),
    });
    // STORE and LOAD BEAT FX SETTING (manual p79, p81, p82): STORE captures the
    // beat and the FX FREQUENCY of every effect as one setting, LOAD hands it back,
    // and with nothing stored LOAD calls up the factory beats with all three bands.
    this.fxStore = createButton({
      label: 'STORE',
      size: 'tiny',
      hint: 'STORE BEAT FX SETTING (p81)',
      onClick: () => {
        fx.storeSetting();
        this.refreshFractions();
      },
    });
    this.fxLoad = createButton({
      label: 'LOAD',
      size: 'tiny',
      hint: 'LOAD STORED BEAT FX SETTING (p79)',
      onClick: () => {
        fx.loadSetting();
        this.refreshFractions();
      },
    });
    // The X-PAD turns the effect on while it is touched and its slide moves the
    // selected effect's parameter (manual p47 item 3). On the SOUND CHECK screen the
    // same pad sets the sine frequency instead (manual p84), which is what the screen's
    // "X-PAD :" readout shows.
    this.xpad = el('div', 'fx-pad');
    this.xpad.append(el('span', 'fx-pad-label', 'X-PAD'));
    const slide = (event) => {
      const rect = this.xpad.getBoundingClientRect();
      let position;
      if (isSideways()) {
        // The strip stands on its end under the shell's rotation: the pad's
        // own left-to-right is the screen's top-to-bottom there.
        position = (event.clientY - rect.top) / Math.max(1, rect.height);
      } else {
        position = (event.clientX - rect.left) / Math.max(1, rect.width);
      }
      if (this.soundCheckScreenOpen()) {
        this.settings.setSoundCheckXpad(position);
        return;
      }
      fx.setXpad(position);
      fx.touchXpad();
    };
    this.xpad.addEventListener('pointerdown', (event) => {
      this.xpad.setPointerCapture(event.pointerId);
      slide(event);
    });
    this.xpad.addEventListener('pointermove', (event) => {
      if (event.buttons) slide(event);
    });
    const release = () => fx.releaseXpad();
    this.xpad.addEventListener('pointerup', release);
    this.xpad.addEventListener('pointercancel', release);
    // MIDI MAP (browser extra): a fader or knob slides the X-PAD; it lets go when the control rests.
    let xpadIdle = null;
    let xpadNorm = 0.5;
    midiHandle(this.xpad, {
      kind: 'fader',
      label: 'X-PAD',
      get norm() { return xpadNorm; },
      setNorm: (n) => {
        xpadNorm = n;
        if (this.soundCheckScreenOpen()) { this.settings.setSoundCheckXpad(n); return; }
        fx.setXpad(n); fx.touchXpad();
        clearTimeout(xpadIdle); xpadIdle = setTimeout(release, 400);
      },
    });

    // The screen's elements (manual p49): QUANTIZE, AUTO/TAP with the BPM, the
    // effect name, the beat/parameter with the time it works out to, the X-PAD
    // status, and the two things the screen carries about the stored Beat FX
    // setting — which FX FREQUENCY bands are open and whether the section is
    // running the stored setting or the factory one. QUANTIZE is red when locked,
    // gray when the unit is on but is not receiving grid information, and absent
    // when it is off.
    this.fxQuantizeReadout = el('span', 'fx-screen-item', 'QUANTIZE');
    this.fxBpmReadout = el('span', 'fx-screen-item', 'AUTO');
    this.fxNameReadout = el('span', 'fx-screen-item', fx.type);
    this.fxReadout = el('span', 'fx-screen-item', '500 ms');
    this.fxXpadReadout = el('span', 'fx-screen-item', 'X-PAD --');
    this.fxBandReadout = el('span', 'fx-screen-item', 'FX FREQ');
    this.fxSettingReadout = el('span', 'fx-screen-item', 'BEAT FX factory');
    this.fxScreen = el('div', 'fx-screen');
    this.fxScreen.append(
      this.fxQuantizeReadout,
      this.fxBpmReadout,
      this.fxNameReadout,
      this.fxReadout,
      this.fxXpadReadout,
      this.fxBandReadout,
      this.fxSettingReadout,
    );
    const tapRow = el('div', 'btn-grid');
    tapRow.append(this.fxTap.root, this.fxBpmMode.root, this.fxQuantize.root, this.fxStore.root, this.fxLoad.root);
    const fxRow = el('div', 'fx-row');
    fxRow.append(this.fxTime.root, this.fxLevel.root, this.fxDepth.root, this.fxOn.root);
    const beatRow = el('div', 'btn-grid');
    beatRow.append(this.fxBeatDown.root, this.fractions, this.fxBeatUp.root);
    section.append(this.fxTypeButton.root, beatRow, bandRow, channelRow, tapRow, fxRow, this.xpad, this.fxScreen);

    this.crossfader = createFader({
      value: 0,
      min: -1,
      max: 1,
      step: 0.01,
      format: (value) => (value < -0.98 ? 'A' : value > 0.98 ? 'B' : value.toFixed(2)),
      onInput: (value) => this.mixer.setCrossfader(value),
    });
    this.crossfader.setLabel('CROSSFADER');
    // Both curve switches are three-position switches on the hardware (manual
    // p26 items 16-17). The hardware prints the CH FADER's three shapes as glyphs
    // beside the switch, so the panel prints the manual's own words for them; the
    // CROSSFADER's three names are already the manual's.
    this.crossfaderCurve = this.curveSwitch('CF CURVE', CROSSFADER_CURVES, () => this.mixer.crossfaderCurve, (curve) => this.mixer.setCrossfaderCurve(curve));
    this.faderCurve = this.curveSwitch('CH FADER CURVE', FADER_CURVES, () => this.mixer.channels[0].faderCurve, (curve) => this.mixer.setFaderCurve(curve), (curve) => FADER_CURVE_LABELS[curve] ?? curve);
    // EQ CURVE switch (manual p26 item 12): whether the EQ/ISO knobs act as an
    // isolator or as an equaliser. The manual prints one characteristic for both
    // positions (p90), so the switch picks the function and not the law.
    this.eqCurve = createButton({
      label: `EQ CURVE: ${this.mixer.eqCurve}`,
      size: 'small',
      hint: 'isolator or equaliser (p26) - the manual prints one characteristic for both positions (p90)',
      onClick: () => {
        const next = EQ_CURVES[(EQ_CURVES.indexOf(this.mixer.eqCurve) + 1) % EQ_CURVES.length];
        this.mixer.setEqCurve(next);
        this.eqCurve.setLabel(`EQ CURVE: ${this.mixer.eqCurve}`);
      },
    });
    const crossRow = el('div', 'cross-row');
    crossRow.append(this.crossfader.root, this.crossfaderCurve.root, this.faderCurve.root, this.eqCurve.root, section);
    centre.append(crossRow);
    // The face's columns take these by name (see build()).
    this.crossRow = crossRow;
    this.beatFxSection = section;
    this.refreshFractions();
    return centre;
  }

  /** A button that walks a three-position switch, labelled with the position. */
  curveSwitch(label, list, read, write, format = (value) => value) {
    // The metal prints the control's name on the face and shows its value on the
    // screen. This face has no screen for it, so the value rides under the name on
    // its own line: the name stays the metal's word and the pair is never cut,
    // which is what forced the labels down to eight pixels before.
    const face = (value) => `${label}\n${format(value)}`;
    const button = createButton({
      label: face(read()),
      size: 'small',
      onClick: () => {
        const next = list[(list.indexOf(read()) + 1) % list.length];
        write(next);
        button.setLabel(face(next));
      },
    });
    return button;
  }

  /**
   * The TIME knob's travel belongs to the selected effect (manual p52-56), so a
   * type change re-scales it and a beat change moves the readout onto the beat's
   * own value. `set` never emits, so this cannot fight a drag in progress.
   */
  refreshTimeKnob() {
    const fx = this.mixer.beatFx;
    const range = fx.spec.time;
    const value = fx.timeValue;
    if (this.fxTimeRange && (this.fxTimeRange.min !== range.min || this.fxTimeRange.max !== range.max)) {
      this.fxTime = this.rebuildTimeKnob(range, value);
    } else {
      this.fxTime.set(value);
    }
    this.fxTimeRange = range;
    return value;
  }

  /** The TIME knob, rebuilt against the current effect's range and unit. */
  rebuildTimeKnob(range, value) {
    const fx = this.mixer.beatFx;
    const knob = createKnob({
      label: 'TIME',
      value: Math.min(range.max, Math.max(range.min, value)),
      min: range.min,
      max: range.max,
      defaultValue: fx.timeValue,
      format: (millis) => timeLabel(millis, range.unit),
      onInput: (millis) => fx.setTimeMillis(millis),
    });
    const previous = this.fxTime?.root;
    if (previous?.replaceWith) previous.replaceWith(knob.root);
    return knob;
  }

  buildMaster() {
    const master = group('MASTER / BOOTH / PHONES', 'mixer-master');
    this.masterMeter = meterBar();
    this.masterLevel = createKnob({
      label: 'MASTER',
      value: this.mixer.masterLevel,
      min: 0,
      max: 1,
      defaultValue: 0.8,
      big: true,
      format: (value) => value.toFixed(2),
      onInput: (value) => this.mixer.setMasterLevel(value),
    });
    this.boothLevel = createKnob({
      label: 'BOOTH',
      value: this.mixer.boothLevel,
      min: 0,
      max: 1,
      defaultValue: 0.8,
      format: (value) => value.toFixed(2),
      onInput: (value) => this.mixer.setBoothLevel(value),
    });
    // BOOTH EQ (HI, LOW): -12 dB to +6 dB (manual p33, p90).
    this.boothEq = {};
    for (const band of ['high', 'low']) {
      this.boothEq[band] = createKnob({
        label: `BOOTH ${band === 'high' ? 'HI' : 'LOW'}`,
        value: this.mixer.boothEq[band],
        min: BOOTH_EQ_DB.min,
        max: BOOTH_EQ_DB.max,
        defaultValue: 0,
        format: (value) => `${value > 0 ? '+' : ''}${value.toFixed(0)}`,
        onInput: (value) => this.mixer.setBoothEq(band, value),
      });
    }

    // MASTER OUT: ATT. and MONO/STEREO (manual p76); BOOTH OUT: ATT., MONO/STEREO
    // and MUTE WHEN MIC ON (manual p77). They are MIXER SETTINGS menu items, so
    // each is a step switch rather than a knob.
    this.masterAtt = this.curveSwitch(
      'MASTER ATT',
      OUTPUT_ATTENUATION_DB,
      () => this.mixer.masterAttenuationDb,
      (db) => this.mixer.setMasterAttenuationDb(db),
      (db) => `${db} dB`,
    );
    this.masterFormat = this.formatSwitch('MASTER', () => this.mixer.masterMono, (on) => this.mixer.setMasterMono(on));
    this.boothAtt = this.curveSwitch(
      'BOOTH ATT',
      OUTPUT_ATTENUATION_DB,
      () => this.mixer.boothAttenuationDb,
      (db) => this.mixer.setBoothAttenuationDb(db),
      (db) => `${db} dB`,
    );
    this.boothFormat = this.formatSwitch('BOOTH', () => this.mixer.boothMono, (on) => this.mixer.setBoothMono(on));
    this.boothMute = createButton({
      label: 'MUTE BOOTH WHEN MIC ON',
      size: 'tiny',
      hint: 'BOOTH OUT: MUTE WHEN MIC ON (p77)',
      toggle: true,
      onClick: () => this.mixer.setBoothMuteWhenMicOn(!this.mixer.boothMuteWhenMicOn),
    });

    // Two headphone monitor sections, each with its own MIX, LEVEL, MONO SPLIT
    // and CUE MASTER switch (manual p31-32).
    this.phones = {};
    for (const section of HEADPHONE_SECTIONS) {
      const phones = this.mixer.headphones[section];
      const mix = createKnob({
        label: `PHONES ${section} MIX`,
        value: phones.mix,
        min: 0,
        max: 1,
        defaultValue: 0,
        format: (value) => (value < 0.02 ? 'CUE' : value > 0.98 ? 'MASTER' : value.toFixed(2)),
        onInput: (value) => this.mixer.setHeadphoneMix(section, value),
      });
      const level = createKnob({
        label: `PHONES ${section} LEVEL`,
        value: phones.level,
        min: 0,
        max: 1,
        defaultValue: 0.7,
        format: (value) => value.toFixed(2),
        onInput: (value) => this.mixer.setHeadphoneLevel(section, value),
      });
      const monoSplit = createButton({
        label: `MONO SPLIT ${section}`,
        size: 'tiny',
        hint: 'cue in one ear, master in the other (p31)',
        toggle: true,
        onClick: () => this.mixer.setMonoSplit(section, !this.mixer.headphones[section].monoSplit),
      });
      // CUE A MASTER / CUE B MASTER (named on p93, the block diagram): the master
      // monitor signal joins that section's cue bus.
      const cueMaster = createButton({
        label: `CUE ${section} MASTER`,
        size: 'tiny',
        hint: 'the master sound joins this section\u2019s cue bus (p93)',
        toggle: true,
        onClick: () => this.mixer.setCueMaster(section, !this.mixer.headphones[section].cueMaster),
      });
      this.phones[section] = { mix, level, monoSplit, cueMaster };
    }

    // LINK CUE (manual p31): momentary, and the mixer half of the deck's TOUCH CUE
    // (CDJ-3000 manual p.48). While it is held the monitored player's waveform can
    // publish a point through the model; releasing it stops the monitor. The rig has
    // one linked player per side, so the button monitors the master deck.
    this.linkCueButton = createButton({
      label: 'LINK CUE',
      size: 'small',
      hint: 'monitors the linked player while held (p31)',
      onDown: () => this.mixer.setLinkCue(true, this.linkCueDeckId()),
      onUp: () => {
        this.mixer.setLinkCue(false);
        this.mixer.releaseTouchCue(this.linkCueDeck());
      },
    });
    this.linkCueStatus = el('div', 'loop-status', 'LINK CUE: off');
    const linkSection = group('HEADPHONES · LINK', 'link-cue');
    const linkRow = el('div', 'fx-row');
    linkRow.append(this.linkCueButton.root, this.linkCueStatus);
    linkSection.append(linkRow);

    // SOUND COLOR FX: one selection for all four channels, one shared PARAMETER
    // knob and the CENTER LOCK switch (manual p38-39). Pressing the button of the
    // effect that is running turns the section off (p39), and the selected button
    // blinks rather than lighting steadily (p38 item 3).
    const colorSection = group('SOUND COLOR FX', 'color-fx');
    this.colorFxButtons = SOUND_COLOR_FX.map((type) => {
      const button = createButton({
        label: type,
        size: 'tiny',
        toggle: true,
        onClick: () => {
          this.mixer.toggleColorFxType(type);
          this.refreshColorFxStatus();
        },
      });
      return { type, button };
    });
    const colorRow = el('div', 'btn-grid');
    colorRow.append(...this.colorFxButtons.map(({ button }) => button.root));
    this.colorParameter = createKnob({
      label: 'PARAMETER',
      value: this.mixer.colorFxParameter,
      min: 0,
      max: 1,
      defaultValue: 0.5,
      format: (value) => value.toFixed(2),
      onInput: (value) => this.mixer.setColorFxParameter(value),
    });
    this.centerLock = createButton({
      label: 'CENTER LOCK',
      size: 'tiny',
      toggle: true,
      onClick: () => this.mixer.setCenterLock(!this.mixer.centerLock),
    });
    const colorKnobs = el('div', 'fx-row');
    colorKnobs.append(this.colorParameter.root, this.centerLock.root);
    this.colorFxStatus = el('div', 'loop-status', '');
    colorSection.append(colorRow, colorKnobs, this.colorFxStatus);
    // The one thing about the section the page cannot do on its own: the graph
    // reads the selected type and the channel's knob straight into the colour unit,
    // so it has to carry the off position's bypass itself.
    colorSection.append(el('p', 'note', 'The selected button blinks (p38 item 3) and pressing it again turns the section off (p39). src/audio/engine.js reads mixer.colorFxType straight into the colour unit, so the off position needs the bypass passed there.'));

    // MULTI I/O's insert method (manual p42-45): the four controls of p44. The
    // INSERT button blinks while it is on, and the status line under it says what
    // the loop is doing — including when the manual's own rule has switched it off
    // because the SEND CH selection would send the effect sound into its own input.
    const insertSection = group('MULTI I/O · INSERT', 'insert-loop');
    this.insertButton = createButton({
      label: 'INSERT',
      toggle: true,
      hint: 'insert method (p44) - blinks while it is on',
      onClick: () => this.mixer.setInsert(!this.mixer.insert.engaged),
    });
    this.insertSource = this.curveSwitch(
      'INSERT SOURCE',
      INSERT_SOURCES,
      () => this.mixer.insert.source,
      (source) => this.mixer.setInsertSource(source),
    );
    this.insertSendChannel = this.curveSwitch(
      'SEND CH',
      SEND_CHANNELS,
      () => this.mixer.insert.sendChannel,
      (channel) => this.mixer.setInsertSendChannel(channel),
    );
    this.insertSendLevel = createKnob({
      label: 'SEND LEVEL',
      value: this.mixer.insert.sendLevel,
      min: 0,
      max: 1,
      defaultValue: SEND_LEVEL_DEFAULT,
      format: (value) => value.toFixed(2),
      onInput: (value) => this.mixer.setInsertSendLevel(value),
    });
    this.insertStatus = el('div', 'loop-status', 'INSERT off');
    const insertRow = el('div', 'fx-row');
    insertRow.append(
      this.insertSendLevel.root,
      this.insertButton.root,
      this.insertSource.root,
      this.insertSendChannel.root,
    );
    insertSection.append(insertRow, this.insertStatus);

    // The USB, MIDI and Bluetooth sections (manual p57-59), the three top-panel
    // sections the panel did not draw. One of their controls can exist in a page:
    // the MIDI ON/OFF button, which lights while MIDI is on (p58 item 3) and gates
    // every message `src/core/midi.js` sends — the timing clock is the one the
    // manual keeps going while it is off. MIDI START/STOP sends on a MIDI port and
    // this page opens none, and the rest are terminals and lamps that report on
    // hardware a page cannot have, so they are named from the model's own list
    // (MIXER_HELD_CONTROLS) with the page each is printed on and why.
    const ioSection = group('USB · MIDI · BLUETOOTH', 'io-section');
    this.midiButton = createButton({
      label: 'MIDI ON/OFF',
      size: 'small',
      hint: 'MIDI ON/OFF (p58) - the timing clock is sent even while it is off',
      toggle: true,
      onClick: () => {
        if (this.midi) this.midi.setMidiOn(!this.midi.midiOn);
        this.refreshMidiStatus();
      },
    });
    this.midiStatus = el('div', 'loop-status', '');
    const midiRow = el('div', 'fx-row');
    midiRow.append(this.midiButton.root, this.midiStatus);
    ioSection.append(midiRow);
    ioSection.append(el('p', 'note', 'The rest of the manual’s USB, MIDI and Bluetooth sections are terminals and lamps a page cannot have:'));
    for (const held of mixerHeldControls(['usb', 'midi', 'multiIo', 'bluetooth'])) {
      ioSection.append(el('div', 'loop-status', `${held.name} (p${held.page}) — ${held.reason}`));
    }

    const row = el('div', 'master-row');
    this.clip = el('div', 'clip-led');
    // CLIP (manual p26 item 14): the manual prints only that it lights when
    // excessive volume is output from the [MASTER 1] or [MASTER 2] terminals. The
    // rig's lamp holds for two seconds after the master limiter works, which is the
    // panel's own reading of a peak indicator rather than a printed figure.
    this.clip.title = 'CLIP - lights up when excessive volume is output from the MASTER 1 or MASTER 2 terminals (p26)';
    row.append(this.masterMeter.root, this.clip, this.masterLevel.root, this.boothLevel.root);
    row.append(this.boothEq.high.root, this.boothEq.low.root);
    // The hardware booth jacks have no second output in a browser, so the booth
    // feed is switchable onto the one output instead of always silent.
    this.boothMonitor = createButton({
      label: 'BOOTH MON',
      hint: 'listen to the booth feed on this output',
      size: 'tiny',
      toggle: true,
      onClick: () => this.engine.setBoothMonitor(!this.engine.boothMonitorOn),
    });
    row.append(this.boothMonitor.root);
    // The DIGITAL MASTER OUT terminal has no second output here either, so its branch
    // is switchable onto the one output the same way (manual p76, p77).
    this.digitalMonitor = createButton({
      label: 'DIGITAL MON',
      hint: 'listen to the DIGITAL MASTER OUT feed on this output (p76)',
      size: 'tiny',
      toggle: true,
      onClick: () => this.engine.setDigitalMasterMonitor(!this.engine.digitalMonitorOn),
    });
    row.append(this.digitalMonitor.root);
    // MASTER OUT: ATT. and MONO/STEREO (manual p76); BOOTH OUT: ATT., MONO/STEREO
    // and MUTE WHEN MIC ON (manual p77). On the metal these are MIXER SETTINGS menu
    // items - the unit shows them on its screen, not on the face - so they go to the
    // rig's utility screen instead of spending the face's depth on five switches.
    this.faceSettings = [
      this.masterAtt.root,
      this.masterFormat.root,
      this.boothAtt.root,
      this.boothFormat.root,
      this.boothMute.root,
    ];
    // The headphones sit at the right block's foot on the metal - below the Beat FX,
    // not in the master/booth row - so they are their own section and the face
    // places them there.
    this.phonesRow = el('div', 'phones-row');
    for (const section of HEADPHONE_SECTIONS) {
      this.phonesRow.append(
        this.phones[section].mix.root,
        this.phones[section].level.root,
        this.phones[section].monoSplit.root,
        this.phones[section].cueMaster.root,
      );
    }
    // The face's columns take these by name (see build()).
    this.masterRow = row;
    this.colorSection = colorSection;
    this.insertSection = insertSection;
    this.linkSection = linkSection;
    this.ioSection = ioSection;
    master.append(row, this.phonesRow, colorSection, insertSection, linkSection, ioSection);
    master.append(el('p', 'note', 'A browser exposes one output: both headphone sections and the master monitor are summed into it, so each MIX knob decides what you hear. MONO SPLIT separates them, cue to the left and master to the right. The manual prints no scale for the channel or master level indicators (p25 item 2, p26 item 15), so the meters show the rig’s own 0 to 1 travel.'));
    return master;
  }

  /** The player the LINK CUE button monitors: the rig's master player (manual p31). */
  linkCueDeck() {
    return this.rig.masterDeck || null;
  }

  /**
   * The UTILITY screen (manual p74-88): the four menus, the items of the open one in
   * the manual's order, and the controls the manual gives the screen — the TIME knob
   * and the BEAT buttons move the selection, the TAP button confirms, and the AUTO/TAP
   * button cancels (p75). On the SOUND CHECK screen the TAP button starts and stops the
   * signal instead (p87), and the X-PAD sets the sine frequency (p84). The screen also
   * carries what the manual's own screen does (p74): the wireless LAN status, a lock
   * indicator for the MIXER SETTINGS and the page number.
   *
   * The screen is opened by holding QUANTIZE/UTILITY (WAKE UP) and closed with a press
   * of the same button, which is the panel's own wiring in `buildCenter`.
   */
  buildUtility() {
    const settings = this.settings;
    const screen = group('UTILITY', 'utility');
    this.utilityScreen = screen;
    this.utilityScreen.classList.add('closed');
    this.utilityOpen = false;
    this.utilityReset = false;
    this.utilityChoice = 'NO';

    // The settings the metal keeps on this screen rather than on the face: MASTER
    // and BOOTH attenuation, MONO/STEREO output and MUTE WHEN MIC ON (p76, p77).
    if (this.faceSettings && this.faceSettings.length) {
      const settingsRow = el('div', 'btn-grid utility-settings');
      settingsRow.append(...this.faceSettings);
      screen.append(settingsRow);
    }

    // MIC SETTINGS (p78): TALKOVER MODE, TALKOVER LEVEL, ECHO BEATS, PHANTOM LOCK.
    if (this.micSettings) {
      screen.append(el('div', 'group-title', 'MIC SETTINGS'));
      screen.append(this.micSettings);
    }

    // The MIDI section is a MIXER SETTINGS item too (p58, p80): the metal shows it
    // on this screen rather than on the face, where the depth is better spent.
    if (this.ioSection) screen.append(this.ioSection);

    this.utilityMenuButtons = UTILITY_MENUS.map((menu) => {
      const button = createButton({
        label: menu,
        size: 'tiny',
        toggle: true,
        hint: `p${settings.menuPage(menu)}`,
        onClick: () => {
          settings.selectMenu(menu);
          this.refreshUtility();
        },
      });
      return { menu, button };
    });
    const menuRow = el('div', 'btn-grid');
    menuRow.append(...this.utilityMenuButtons.map(({ button }) => button.root));

    // The screen's own line (manual p74): the wireless LAN status and the page number.
    // There is no wireless LAN to report, so the status says so rather than showing a
    // made-up SSID.
    this.utilityLan = el('span', 'fx-screen-item', 'WIRELESS LAN: none (p83)');
    this.utilityPage = el('span', 'fx-screen-item', 'p76');
    this.utilityHead = el('div', 'fx-screen');
    this.utilityHead.append(this.utilityLan, this.utilityPage);
    this.utilityLock = el('div', 'utility-led');
    this.utilityLock.title = 'LOCK - lit while MIXER SETTINGS cannot be changed (p78)';
    const headRow = el('div', 'fx-row');
    headRow.append(this.utilityLock, this.utilityHead);

    // The items of the open menu, rebuilt when the menu changes.
    this.utilityItems = el('div', 'utility-items');
    this.utilityItemButtons = [];
    this.utilitySignature = null;

    // TIME knob: it moves the selection within the menu (manual p75). The knob is
    // rebuilt when the menu changes, the way the effect TIME knob follows its effect.
    this.utilityTime = createKnob({ label: 'TIME', value: 0, min: 0, max: 1, defaultValue: 0 });
    this.utilityBack = createButton({ label: 'BEAT ◀︎', size: 'tiny', hint: 'select the setting (p75)', onClick: () => this.stepUtility(-1) });
    this.utilityForward = createButton({ label: 'BEAT ▶︎', size: 'tiny', hint: 'select the setting (p75)', onClick: () => this.stepUtility(1) });
    this.utilityTap = createButton({
      label: 'TAP',
      size: 'small',
      hint: 'confirm (p75) · SOUND CHECK starts and stops (p87)',
      onClick: () => this.confirmUtility(),
    });
    this.utilityCancel = createButton({
      label: 'AUTO/TAP',
      size: 'small',
      hint: 'cancel the setting (p75)',
      onClick: () => {
        this.utilityReset = false;
        this.utilityChoice = 'NO';
        this.refreshUtility();
      },
    });
    this.utilityExit = createButton({ label: 'EXIT', size: 'tiny', hint: 'close the screen (p75)', onClick: () => this.closeUtility() });
    const controlRow = el('div', 'fx-row');
    controlRow.append(
      this.utilityTime.root,
      this.utilityBack.root,
      this.utilityForward.root,
      this.utilityTap.root,
      this.utilityCancel.root,
      this.utilityExit.root,
    );

    this.utilityReadout = el('div', 'utility-readout', '');
    this.utilityStatus = el('div', 'loop-status', '');

    // FACTORY RESET (manual p88). The hardware reaches its screen by pressing the power
    // button while holding the QUANTIZE/UTILITY (WAKE UP) button; the rig's power button
    // belongs to the page shell (index.html), so the screen is entered here and the
    // manual's own [YES] confirmed with TAP does the reset.
    this.utilityResetButton = createButton({
      label: 'FACTORY RESET',
      size: 'small',
      hint: 'the [FACTORY RESET] screen (p88)',
      onClick: () => {
        this.utilityReset = true;
        this.utilityChoice = 'NO';
        this.refreshUtility();
      },
    });
    this.utilityResetChoice = el('span', 'utility-readout', '');
    const resetRow = el('div', 'fx-row');
    resetRow.append(this.utilityResetButton.root, this.utilityResetChoice);

    // The panel's POWER MANAGEMENT state is not part of the screen: the dim step and
    // Off mode are the panel's own, and the line has to be readable while the screen is
    // closed (manual p78, p84). It is built as its own group in `buildPowerNote`.
    screen.append(menuRow, headRow, this.utilityItems, controlRow, this.utilityReadout, resetRow, this.utilityStatus);
    // `group()` returns the group element itself, so this is what `build()` appends —
    // returning `screen.root` handed it `undefined` and the screen never reached the page.
    return screen;
  }

  /**
   * The panel's POWER MANAGEMENT line (manual p78, p84): whether the timer is on, how
   * long the panel has been idle and when it sleeps, and the manual's own warning when
   * the item is OFF. It sits outside the UTILITY screen so it stays readable while the
   * screen is closed, which is when the timer is doing its work.
   */
  buildPowerNote() {
    const power = group('POWER MANAGEMENT', 'standby-note-group');
    this.powerNote = el('div', 'loop-status', '');
    power.append(this.powerNote);
    return power;
  }

  /** The UTILITY screen is open, so the X-PAD belongs to it. */
  soundCheckScreenOpen() {
    return this.utilityOpen && this.settings.menu === 'SOUND CHECK';
  }

  /** Open the screen: a press and hold of QUANTIZE/UTILITY (WAKE UP) (manual p75). */
  openUtility() {
    this.utilityOpen = true;
    this.utilityLevel = 0;
    this.settings.wake();
    this.utilityScreen.classList.remove('closed');
    this.refreshUtility();
    return this.utilityOpen;
  }

  /** Close it: a press of the same button, or EXIT (manual p75). */
  closeUtility() {
    this.utilityOpen = false;
    this.utilityScreen.classList.add('closed');
    this.utilityReset = false;
    this.utilityChoice = 'NO';
    // The signal is not left running behind a closed screen: TAP is the only control
    // the manual gives it (p87).
    this.settings.setSoundCheckRunning(false);
    return this.utilityOpen;
  }

  /**
   * BEAT ◀︎ / ▶︎ (manual p75: "Press the [BEAT ◀︎] or [BEAT ▶︎] button to select a
   * setting"). An item with no value steps the selection instead, and the FACTORY RESET
   * screen's own YES/NO is what the same buttons walk there (p88).
   */
  stepUtility(direction = 1) {
    if (this.utilityReset) {
      this.utilityChoice = this.utilityChoice === 'YES' ? 'NO' : 'YES';
      this.refreshUtility();
      return this.utilityChoice;
    }
    const item = this.settings.selectedItem;
    if (!item) return null;
    if (item.kind === 'action' || item.kind === 'display') this.settings.stepSelection(direction);
    else this.settings.step(item.key, direction);
    this.refreshUtility();
    return this.settings.get(item.key);
  }

  /** TAP: confirm the setting (p75), start or stop the sound check (p87). */
  confirmUtility() {
    if (this.utilityReset) {
      if (this.utilityChoice === 'YES') this.settings.factoryReset();
      this.utilityReset = false;
      this.utilityChoice = 'NO';
      this.refreshUtility();
      return this.settings.values;
    }
    const item = this.settings.selectedItem;
    if (!item) return null;
    if (item.menu === 'SOUND CHECK') {
      const running = this.settings.toggleSoundCheck();
      // A browser only starts audio from an operation, and TAP is one (manual p87).
      if (running && this.engine?.resume) this.engine.resume().then(() => this.refreshUtility(), () => {});
    }
    if (item.kind === 'action') this.runUtilityAction(item.key);
    this.refreshUtility();
    return this.settings.get(item.key);
  }

  /** What an action item does: SAVE, LOAD and the two Beat FX setting commands. */
  runUtilityAction(key) {
    const settings = this.settings;
    const fx = this.mixer.beatFx;
    if (key === 'owner.save') return settings.saveOwnerSetting();
    if (key === 'owner.load') return settings.loadOwnerSetting();
    if (key === 'my.save') return settings.saveMySettings();
    if (key === 'my.load') return settings.loadMySettings();
    if (key === 'proDjLinkRemote') return this.onProDjLinkRemote ? this.onProDjLinkRemote() : null;
    if (key === 'midiMapping') return this.onMidiMapping ? this.onMidiMapping() : null;
    if (key === 'phonesOutput') return this.onPhonesOutput ? this.onPhonesOutput() : null;
    if (key === 'efxLink') return this.onEfxLink ? this.onEfxLink() : null;
    if (key === 'my.saveFile' || key === 'my.loadFile') return this.onSettingsFile ? this.onSettingsFile(key) : null;
    if (key === 'my.storeBeatFxSetting') {
      fx.storeSetting();
      this.refreshFractions();
      return fx.storedSetting;
    }
    if (key === 'my.loadBeatFxSetting') {
      fx.loadSetting();
      this.refreshFractions();
      return fx.storedSetting;
    }
    return null; // CONNECT BY WPS has nothing to connect to (p83)
  }

  /** Repaint the screen: the menu, the item rows, the value and the status lines. */
  refreshUtility() {
    const settings = this.settings;
    const items = settings.items;
    const signature = `${settings.menu}:${items.length}`;
    if (this.utilitySignature !== signature) {
      this.utilitySignature = signature;
      this.utilityItems.replaceChildren();
      this.utilityItemButtons = items.map((item) => {
        const button = createButton({
          label: item.group ? `${item.group} · ${item.label}` : item.label,
          size: 'tiny',
          toggle: true,
          hint: `p${item.page}`,
          onClick: () => {
            settings.selectItem(item.key);
            this.refreshUtility();
          },
        });
        this.utilityItems.append(button.root);
        return { item, button };
      });
      this.rebuildUtilityTime();
    }
    this.utilityMenuButtons.forEach(({ menu, button }) => button.setLed(menu === settings.menu));
    this.utilityItemButtons.forEach(({ item, button }) => button.setLed(item.key === settings.selected));
    this.utilityLock.classList.toggle('lit', settings.locked);
    const selected = settings.selectedItem;
    setText(this.utilityPage, selected ? `p${selected.page}` : '');
    this.utilityTime.set(Math.max(0, items.findIndex((item) => item.key === settings.selected)));

    if (this.utilityReset) {
      setText(this.utilityResetChoice, `[FACTORY RESET] ${this.utilityChoice} — TAP to confirm (p88)`);
      setText(this.utilityReadout, 'Restoring the factory settings: the saved OWNER SETTING and MY SETTINGS go with them (p88)');
    } else if (selected) {
      setText(this.utilityResetChoice, '');
      const shown = valueLabel(selected, settings.get(selected.key));
      setText(this.utilityReadout, `${selected.label}: ${shown} · p${selected.page}`);
    }
    // The status line is the manual's own two warnings: the LOCK (p78) and what the
    // screen is doing with the signal (p84, p87).
    const lines = [];
    if (this.linkStatus && selected && (selected.key === 'proDjLink' || selected.key === 'proDjLinkRemote')) lines.push(this.linkStatus);
    if (this.phonesOutputMessage && selected && selected.key === 'phonesOutput') lines.push(this.phonesOutputMessage);
    if (this.efxLinkMessage && selected && selected.key === 'efxLink') lines.push(this.efxLinkMessage);
    if (this.settingsFileMessage && selected && (selected.key === 'my.saveFile' || selected.key === 'my.loadFile')) lines.push(this.settingsFileMessage);
    if (settings.locked) lines.push('LOCKED — MIXER SETTINGS cannot be changed (p78)');
    if (selected?.emulable === false) lines.push(selected.reason);
    else if (selected?.note) lines.push(selected.note);
    if (settings.menu === 'SOUND CHECK') lines.push(soundCheckLine(settings));
    if (settings.get('autoStandby') === 'OFF') lines.push('POWER MANAGEMENT OFF — power consumption may increase (p84)');
    setText(this.utilityStatus, lines.join(' · '));
    return this.utilityReadout.textContent;
  }

  /** The TIME knob, rebuilt against the open menu's items (manual p75). */
  rebuildUtilityTime() {
    const settings = this.settings;
    const items = settings.items;
    const index = Math.max(0, items.findIndex((item) => item.key === settings.selected));
    const knob = createKnob({
      label: 'TIME',
      value: index,
      min: 0,
      max: Math.max(0, items.length - 1),
      defaultValue: 0,
      format: (value) => items[Math.round(value)]?.label ?? '--',
      onInput: (value) => {
        const item = items[Math.round(value)];
        if (!item) return;
        settings.selectItem(item.key);
        this.refreshUtility();
      },
    });
    const previous = this.utilityTime?.root;
    if (previous?.replaceWith) previous.replaceWith(knob.root);
    this.utilityTime = knob;
    return knob;
  }

  /**
   * The panel's own presentation from the settings model (manual p81, p84): the two
   * brightness ladders go into the stylesheet's variables — the deck panels are outside
   * this element, so they keep the app's own values — and the standby state becomes a
   * class the stylesheet dims or sleeps the panel with.
   */
  applyPanelState() {
    const settings = this.settings;
    // Custom properties are inherited by the whole face: a write re-resolves the style
    // of every element under it, so they are written only when they change.
    const display = String(settings.displayBrightness);
    const indicator = String(settings.indicatorBrightness);
    if (this.panelVars !== `${display}|${indicator}`) {
      this.panelVars = `${display}|${indicator}`;
      this.root.style.setProperty('--mixer-display', display);
      this.root.style.setProperty('--mixer-indicator', indicator);
    }
    this.root.classList.toggle('display-white', settings.displayWhite);
    this.root.classList.toggle('standby-dim', settings.dimmed);
    this.root.classList.toggle('standby-off', settings.asleep);
    setText(this.powerNote, powerNote(settings));
    this.powerNote.classList.toggle('warn', settings.dimmed || settings.asleep);
  }

  linkCueDeckId() {
    const deck = this.linkCueDeck();
    return deck ? deck.id : null;
  }

  /**
   * The MIC section (manual p34-35, p80), laid out as a channel strip beside
   * channel 1: the two LEVEL knobs, the two band EQ, TALKOVER with its MODE and
   * LEVEL, the three MIC FX with their PARAMETER knob, MIC REVERB with its own
   * parameter, MIC LOW CUT, MIC ECHO BEATS, the MIC button with push-to-talk and
   * MIC 1's phantom switch behind MIC PHANTOM LOCK.
   *
   * The status line is what the capture reports. A browser has no microphone
   * until the user grants one, and the section works without it: the model holds
   * the controls and the line says why there is no signal.
   */
  buildMic() {
    const mic = this.mixer.mic;
    const root = el('div', 'channel-strip mic-strip');
    // MIC 1's own Beat FX indicator (manual p35 item 8): it lights while the
    // [CH SELECT] button in the Beat FX section is set to [MIC] and blinks while
    // Beat FX is applied to the microphone sound — the same law the channel strips'
    // indicators follow (p25 item 8).
    this.micBeatFxLed = el('div', 'strip-led');
    this.micBeatFxLed.title = 'BEAT FX (MIC) - lit while CH SELECT is MIC, blinking while the effect is applied (p35)';
    const micHead = el('div', 'channel-head');
    micHead.append(el('div', 'channel-name', 'MIC'), this.micBeatFxLed);
    root.append(micHead);

    // LEVEL (1, 2) — the manual documents the knobs without a range (p34), so
    // the travel is the 0..1 every other level control in the rig uses.
    const levels = {};
    for (const input of ['mic1', 'mic2']) {
      const number = input === 'mic1' ? '1' : '2';
      levels[input] = createKnob({
        label: `LEVEL ${number}`,
        value: mic.levels[input],
        min: 0,
        max: 1,
        defaultValue: 0.7,
        format: (value) => value.toFixed(2),
        onInput: (value) => mic.setLevel(input, value),
      });
    }

    // MIC EQ (HI, LOW): -12 dB to +12 dB (manual p34, p90).
    const eq = {};
    for (const band of ['high', 'low']) {
      eq[band] = createKnob({
        label: `MIC ${band === 'high' ? 'HI' : 'LOW'}`,
        value: mic.eq[band],
        min: MIC_EQ_DB.min,
        max: MIC_EQ_DB.max,
        defaultValue: 0,
        format: (value) => `${value > 0 ? '+' : ''}${value.toFixed(0)}`,
        onInput: (value) => mic.setEq(band, value),
      });
    }

    const talkover = createButton({
      label: 'TALKOVER',
      size: 'tiny',
      hint: 'attenuates everything but the microphone (p34)',
      toggle: true,
      onClick: () => mic.setTalkover(!mic.talkover),
    });
    const talkoverMode = this.curveSwitch('MODE', TALKOVER_MODES, () => mic.talkoverMode, (mode) => mic.setTalkoverMode(mode));
    const talkoverLevel = this.curveSwitch(
      'TALKOVER LEVEL',
      TALKOVER_LEVELS_DB,
      () => mic.talkoverLevelDb,
      (db) => mic.setTalkoverLevelDb(db),
      dbLabel,
    );

    // MIC FX buttons: the selected one lights, pressing it again turns it off
    // (manual p35).
    this.micFxButtons = MIC_FX_TYPES.map((type) => {
      const button = createButton({
        label: type,
        size: 'tiny',
        toggle: true,
        onClick: () => mic.setFx(mic.fx === type ? null : type),
      });
      return { type, button };
    });
    const fxRow = el('div', 'btn-grid');
    fxRow.append(...this.micFxButtons.map(({ button }) => button.root));
    const fxParameter = createKnob({
      label: 'FX PARAM',
      value: mic.fxParameter,
      min: 0,
      max: 1,
      defaultValue: 0.5,
      format: (value) => value.toFixed(2),
      onInput: (value) => mic.setFxParameter(value),
    });
    const reverb = createButton({
      label: 'REVERB',
      size: 'tiny',
      toggle: true,
      onClick: () => mic.setReverb(!mic.reverb),
    });
    const reverbParameter = createKnob({
      label: 'REV PARAM',
      value: mic.reverbParameter,
      min: 0,
      max: 1,
      defaultValue: 0.5,
      format: (value) => value.toFixed(2),
      onInput: (value) => mic.setReverbParameter(value),
    });
    const lowCut = createButton({
      label: 'LOW CUT',
      size: 'tiny',
      hint: 'MIC LOW CUT, factory ON for MC (p80)',
      toggle: true,
      onClick: () => mic.setLowCut(!mic.lowCut),
    });
    const echoBeats = this.curveSwitch(
      'ECHO BEATS',
      MIC_ECHO_BEATS,
      () => mic.echoBeats,
      (beats) => mic.setEchoBeats(beats),
      (beats) => beatLabel(beats, 'fraction'),
    );

    // MIC button (manual p35): a press switches the microphone on and off, and
    // pressing and holding turns it on only while it is held.
    this.micButton = createButton({
      label: 'MIC',
      hint: 'on/off - hold for push-to-talk',
      onDown: () => {
        this.micPressedAt = performance.now();
        mic.setPushToTalk(true);
        this.ensureMicCapture();
      },
      onUp: () => {
        const held = performance.now() - (this.micPressedAt || 0);
        mic.setPushToTalk(false);
        if (held < MIC_PRESS_MS) {
          mic.toggleMic();
          if (mic.micOn) this.ensureMicCapture();
          else this.closeMicCapture();
        }
        this.refreshMicStatus();
      },
    });
    // MIC 1 PHANTOM ON/OFF, held down (manual p35, p78): it does nothing while
    // MIC PHANTOM LOCK is LOCKED, which is the factory setting.
    this.phantomButton = createButton({
      label: 'PHANTOM',
      size: 'tiny',
      hint: 'MIC 1 +48 V while held (p35) - locked by MIC PHANTOM LOCK (p78)',
      onDown: () => {
        if (!mic.setPhantom(true)) {
          setText(this.micStatus, 'MIC 1 PHANTOM is locked by MIC PHANTOM LOCK (p78)');
          this.micStatus.classList.add('warn');
          // Hold the message for a moment: the frame loop rewrites this line.
          this.micStatusHold = performance.now() + 3000;
        }
      },
      onUp: () => mic.setPhantom(false),
    });
    const phantomLock = this.curveSwitch('PHANTOM LOCK', PHANTOM_LOCKS, () => mic.phantomLock, (lock) => mic.setPhantomLock(lock));

    this.micStatus = el('div', 'mic-status', 'MIC 1: model only');
    const knobs = el('div', 'strip-knobs');
    knobs.append(levels.mic1.root, levels.mic2.root, eq.high.root, eq.low.root, fxParameter.root, reverbParameter.root);
    const buttons = el('div', 'btn-grid');
    buttons.append(talkover.root, lowCut.root, reverb.root, this.micButton.root, this.phantomButton.root);
    // TALKOVER MODE, TALKOVER LEVEL, ECHO BEATS and PHANTOM LOCK are MIC SETTINGS
    // items on the metal (p78) - the unit shows them on its screen, and the face
    // keeps only the switches a hand reaches for mid-set. They go to UTILITY.
    this.micSettings = el('div', 'btn-grid utility-settings');
    this.micSettings.append(talkoverMode.root, talkoverLevel.root, echoBeats.root, phantomLock.root);
    root.append(knobs, fxRow, buttons, this.micStatus);

    return {
      root,
      levels,
      eq,
      talkover,
      talkoverMode,
      talkoverLevel,
      fxParameter,
      reverb,
      reverbParameter,
      lowCut,
      echoBeats,
      phantomLock,
    };
  }

  /** A MONO/STEREO output switch (manual p76, p77). */
  formatSwitch(label, read, write) {
    const button = createButton({
      label: `${label}: ${read() ? 'MONO' : 'STEREO'}`,
      size: 'small',
      hint: 'output method (p76, p77)',
      onClick: () => {
        write(!read());
        button.setLabel(`${label}: ${read() ? 'MONO' : 'STEREO'}`);
      },
    });
    return button;
  }

  /**
   * Ask for a microphone once. Nothing is acquired until the MIC button is
   * pressed (manual p35), and a refusal is reported rather than thrown.
   */
  ensureMicCapture() {
    if (!this.engine?.openMic || this.micRequested) return;
    this.micRequested = true;
    this.engine.openMic().then(() => this.refreshMicStatus(), () => this.refreshMicStatus());
  }

  /** Drop the capture when the MIC button goes off, so nothing listens idle. */
  closeMicCapture() {
    this.micRequested = false;
    if (this.engine?.closeMic) this.engine.closeMic();
    this.refreshMicStatus();
  }

  /**
   * What the SOUND COLOR FX section is doing (manual p38-39): the running effect
   * and the shared PARAMETER knob, or that the section is off because its own
   * button was pressed again.
   */
  refreshColorFxStatus() {
    if (!this.colorFxStatus) return;
    const mixer = this.mixer;
    setText(this.colorFxStatus, mixer.colorFxEnabled
      ? `${mixer.colorFxType} on CH 1 to CH 4 · PARAMETER ${mixer.colorFxParameter.toFixed(2)} (p39)`
      : 'SOUND COLOR FX off — press an effect button to turn the section on again (p39)');
    this.colorFxStatus.classList.toggle('warn', !mixer.colorFxEnabled);
    return this.colorFxStatus.textContent;
  }

  /**
   * What the MIDI section is doing (manual p58, p80): the MIDI ON/OFF button's own
   * light and the two MY SETTINGS values it sends under. Without a MIDI settings
   * object the button says so rather than pretending to have one.
   */
  refreshMidiStatus() {
    if (!this.midiStatus) return;
    if (!this.midi) {
      setText(this.midiStatus, 'MIDI ON/OFF — no MIDI settings are bound to this panel (p58)');
      return;
    }
    this.midiButton.setLed(this.midi.midiOn);
    setText(this.midiStatus, this.midi.midiOn
      ? `MIDI on · channel ${this.midi.channel} · ${this.midi.buttonType} (p58, p80)`
      : 'MIDI off — the timing clock is still sent (p58)');
    return this.midiStatus.textContent;
  }

  /** What the microphone capture is doing, printed under the MIC controls. */
  refreshMicStatus() {
    if (!this.micStatus) return;
    // A message the phantom switch put up is left alone until it expires rather
    // than being wiped by the next frame.
    if (this.micStatusHold && performance.now() < this.micStatusHold) return;
    this.micStatusHold = 0;
    const mic = this.mixer.mic;
    const lines = {
      live: () => `MIC 1 live · input ${(mic.signal * 100).toFixed(0)}%`,
      denied: () => `MIC 1 off — ${mic.captureReason}`,
      unavailable: () => `MIC 1 off — ${mic.captureReason}`,
      idle: () => 'MIC 1: model only (press MIC to open a microphone)',
    };
    setText(this.micStatus, (lines[mic.captureState] || lines.idle)());
    this.micStatus.classList.toggle('warn', mic.captureState === 'denied' || mic.captureState === 'unavailable');
  }

  refreshFractions() {
    const fx = this.mixer.beatFx;
    this.fractions.replaceChildren();
    this.fractionButtons = fx.fractions.map((fraction) => {
      const button = createButton({
        label: beatLabel(fraction, fx.spec.beats),
        size: 'tiny',
        toggle: true,
        onClick: () => {
          fx.setFraction(fraction);
          this.refreshFractions();
        },
      });
      this.fractions.append(button.root);
      return { fraction, button };
    });
    this.fractionButtons.forEach(({ fraction, button }) => button.setLed(fraction === fx.fraction));
    if (this.fxTime) this.refreshTimeKnob();
  }

  // --------------------------------------------------------------- the face
  //
  // The face is laid out in the pixels of the reference photograph
  // (references/djm-a9-top.webp, 1200×1248, the unit from above): every control
  // sits where the photograph has it, at its size there, so the face is checked
  // by laying a screenshot over the photograph. The stylesheet takes the whole
  // face to the rig's millimetre scale in one step (`.mixer` zoom).
  //
  // The controls themselves are the ones the section builders made — the same
  // objects, the same model calls — placed on the face here; the builders' prose
  // readouts are not on the metal and are not placed. What the manual puts on the
  // Beat FX screen (the effect, the beat, the BPM, the UTILITY menus) is drawn on
  // the screen canvas (`drawScreen`).

  layoutFace() {
    const face = this.root;
    face.replaceChildren();
    const put = (node, x, y, w, h) => { face.append(place(node, x, y, w, h)); return node; };
    const knob = (control, cx, cy, r, kind = 'dark') => {
      control.root.classList.add('face-knob', `knob-${kind}`);
      put(control.root, cx - r, cy - r, r * 2, r * 2);
      return control;
    };
    const key = (control, x, y, w, h, kind) => {
      control.root.classList.add('hw', ...kind.split(' '));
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
      if (this.onMidiStartStop) { this.midiStarted = !this.midiStarted; const r = this.onMidiStartStop(this.midiStarted); if (r === false) { this.midiStarted = !this.midiStarted; this.faceNote('MIDI START/STOP: no MIDI port open (p58)'); } else this.faceNote(`MIDI ${this.midiStarted ? 'START' : 'STOP'} sent (p58)`); return; }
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
    key(createButton({ label: '◀︎', onClick: () => this.beatButton(-1) }), 996, 515, 45, 26, 'rubber-key');
    s('BEAT', 1068, 527, 'label');
    key(createButton({ label: '▶︎', onClick: () => this.beatButton(1) }), 1098, 515, 47, 26, 'rubber-key');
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
      this.refreshFractions();
      this.refreshTimeKnob();
    });

    this.fxChannelButtons.forEach(({ channel, button }, index) => {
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
    this.fxSideButtons = ['CF.A', 'CF.B'].map((side) => ({
      channel: side,
      button: createButton({ label: side, toggle: true, onClick: () => this.mixer.beatFx.setChannel(this.mixer.beatFx.channel === side ? 'MASTER' : side) }),
    }));
    key(this.fxSideButtons[0].button, 1030, 857, 38, 22, 'lit-key blue');
    key(this.fxSideButtons[1].button, 1077, 857, 38, 22, 'lit-key blue');
    s('CH SELECT', 1068, 842, 'label');

    s('TIME', 1068, 918, 'label');
    this.timeFace = createKnob({ value: 0, min: 0, max: 1 });
    this.timeFace.root.classList.add('endless');
    knob(this.timeFace, 1068, 955, 24, 'endless');
    this.timeFace.root.querySelector('.knob-dial').dataset.midiLabel = 'TIME';
    this.attachEndless(this.timeFace.root.querySelector('.knob-dial'), (steps) => this.timeTurn(steps));
    s('LEVEL / DEPTH', 1068, 1011, 'label');
    knob(this.fxLevel, 1068, 1047, 24);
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
        this.refreshPatch();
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
      s('−26/−∞', cx - 12, knobY + 34, 'micro'); s('+6', cx + 26, knobY + 34, 'micro');
    }
    if (index < 3) put(el('div', 'silk-rule'), cx + 62, 80, 2, 460);
    s('COLOR', cx, 556, 'label'); s('LOCK', cx, 576, 'chip');
    knob(strip.colorFx, cx, 618, 34, 'color');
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
    const link = section === 'A' ? this.linkCueButton : createButton({
      label: '',
      onDown: () => this.mixer.setLinkCue(true, this.linkCueDeckId()),
      onUp: () => {
        this.mixer.setLinkCue(false);
        this.mixer.releaseTouchCue(this.linkCueDeck());
      },
    });
    if (section === 'B') this.linkCueB = link;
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
    face.append(place(control.root, cx - 20, y, 40, 27));
    return { control, list, read };
  }

  /**
   * A rotary switch with detents (the input selectors, SEND CH, the effect selector):
   * a drag or the wheel steps it through `list`, stopping at both ends, and its pointer
   * stands at the selected position.
   */
  stepKnob(face, cx, cy, r, list, read, write) {
    const root = el('div', 'face-knob knob-step');
    const dial = el('div', 'knob-dial');
    const pointer = el('div', 'knob-pointer');
    dial.append(pointer);
    root.append(dial);
    face.append(place(root, cx - r, cy - r, r * 2, r * 2));
    const turn = (steps) => {
      const index = Math.max(0, Math.min(list.length - 1, list.indexOf(read()) + steps));
      if (list[index] !== read()) write(list[index]);
    };
    this.attachEndless(dial, turn);
    const paint = () => {
      const index = Math.max(0, list.indexOf(read()));
      const angle = list.length > 1 ? -140 + (index / (list.length - 1)) * 280 : 0;
      if (pointer.__angle !== angle) {
        pointer.__angle = angle;
        pointer.style.transform = `rotate(${angle}deg)`;
      }
    };
    paint();
    return { root, paint };
  }

  /**
   * A knob read as steps: a mouse steps it every 24 pixels of vertical drag, a finger
   * every 30° of twist round the knob's centre (the way createKnob reads a finger), and
   * a wheel notch is one step.
   */
  attachEndless(dial, onSteps) {
    let last = null;
    let travel = 0;
    let twist = null;
    const angleOf = (event) => {
      const { nx, ny } = pointerFraction(event, dial);
      return Math.atan2(ny - 0.5, nx - 0.5);
    };
    dial.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      dial.setPointerCapture(event.pointerId);
      last = event;
      travel = 0;
      twist = event.pointerType === 'touch' ? angleOf(event) : null;
    });
    dial.addEventListener('pointermove', (event) => {
      if (!last) return;
      if (twist !== null) {
        const angle = angleOf(event);
        let delta = angle - twist;
        if (delta > Math.PI) delta -= 2 * Math.PI;
        if (delta < -Math.PI) delta += 2 * Math.PI;
        twist = angle;
        // 30° of twist is one step, expressed in the 24-pixel units the drag uses.
        travel += (delta / (Math.PI / 6)) * 24;
      } else {
        travel += dragUp(event, last) / fitScale();
      }
      last = event;
      while (Math.abs(travel) >= 24) {
        const direction = Math.sign(travel);
        travel -= direction * 24;
        onSteps(direction);
      }
    });
    const stop = () => { last = null; };
    dial.addEventListener('pointerup', stop);
    dial.addEventListener('pointercancel', stop);
    dial.addEventListener('wheel', (event) => {
      event.preventDefault();
      onSteps(-Math.sign(event.deltaY));
    }, { passive: false });
    // MIDI MAP (browser extra): a relative encoder steps it.
    midiHandle(dial, {
      kind: 'rotary',
      get label() { return dial.dataset.midiLabel || 'SELECTOR'; },
      nudge: (steps) => onSteps(Math.sign(steps)),
    });
  }

  /** Wi-Fi/LAN status line (p74, p83): the browser link stands in for the LAN. */
  lanLine() {
    const st = String(this.linkStatus || '');
    if (!st.startsWith('LINKED')) return 'WIRELESS LAN: none (browser)';
    const m = st.match(/players ([\d, ]+)/); const relay = /RELAY/.test(st) ? ' RELAY' : '';
    return `LINK${relay}: PLAYERS ${m ? m[1] : '-'}`;
  }

  /** A line of feedback on the Beat FX screen, for a key that has nothing to do here. */
  faceNote(text) {
    this.screenNote = text;
    this.screenNoteUntil = performance.now() + 2600;
  }

  /** BEAT ◀︎ / ▶︎: the beat list, the BPM while TAP is held (p51), or the UTILITY screen (p75). */
  beatButton(direction) {
    const fx = this.mixer.beatFx;
    if (this.utilityOpen) return this.utilityInput('step', direction);
    if (this.tapHeld) {
      fx.nudgeBpm(direction);
      this.refreshTimeKnob();
      return fx.bpm;
    }
    fx.cycleFraction(direction);
    this.refreshFractions();
    this.refreshTimeKnob();
    return fx.fraction;
  }

  /**
   * The TIME knob, which is endless on the metal: it steps the effect time through the
   * selected effect's range (p48 item 11), the BPM while TAP is held (p51), and the
   * UTILITY screen's selection while it is open (p75).
   */
  timeTurn(steps) {
    const fx = this.mixer.beatFx;
    if (this.utilityOpen) return this.utilityInput('step', steps);
    if (this.tapHeld) {
      fx.nudgeBpm(steps * (this.autoTapHeld ? 1 : 10));
      this.refreshTimeKnob();
      return fx.bpm;
    }
    const range = fx.spec.time;
    const span = range.max - range.min;
    const now = fx.timeMillis ?? fx.effectMillis;
    const next = Math.max(range.min, Math.min(range.max, now + steps * Math.max(1, span / 100)));
    fx.setTimeMillis(next);
    return next;
  }

  /**
   * The UTILITY screen's navigation (manual p75): the menus, a menu's items, and an
   * item's value. The TIME knob and BEAT ◀︎ ▶︎ move ('step'), TAP enters ('enter'), and
   * AUTO/TAP goes back up ('back'). FACTORY RESET is the menu list's last row: the metal
   * reaches it with the power button held with QUANTIZE/UTILITY (p88), and the rig's
   * power belongs to the page.
   */
  utilityInput(action, direction = 1) {
    const settings = this.settings;
    const menus = [...UTILITY_MENUS, 'FACTORY RESET'];
    if (this.utilityReset) {
      if (action === 'step') this.stepUtility(direction);
      else if (action === 'enter') { this.confirmUtility(); this.utilityLevel = 0; }
      else { this.utilityReset = false; this.utilityChoice = 'NO'; this.utilityLevel = 0; }
      return this.utilityLevel;
    }
    if (this.utilityLevel === 0) {
      if (action === 'step') this.utilityMenuIndex = (this.utilityMenuIndex + direction + menus.length) % menus.length;
      if (action === 'enter') {
        const menu = menus[this.utilityMenuIndex];
        if (menu === 'FACTORY RESET') {
          this.utilityReset = true;
          this.utilityChoice = 'NO';
        } else {
          settings.selectMenu(menu);
          this.utilityLevel = 1;
        }
      }
      if (action === 'back') this.closeUtility();
      this.refreshUtility();
      return this.utilityLevel;
    }
    const items = settings.items;
    const at = Math.max(0, items.findIndex((item) => item.key === settings.selected));
    if (this.utilityLevel === 1) {
      if (action === 'step' && items.length) settings.selectItem(items[(at + direction + items.length) % items.length].key);
      if (action === 'enter') {
        const item = settings.selectedItem;
        if (item && (item.kind === 'action' || item.menu === 'SOUND CHECK')) this.confirmUtility();
        else if (item && item.kind !== 'display') this.utilityLevel = 2;
      }
      if (action === 'back') this.utilityLevel = 0;
    } else {
      if (action === 'step') this.stepUtility(direction);
      if (action === 'enter' || action === 'back') this.utilityLevel = 1;
    }
    this.refreshUtility();
    return this.utilityLevel;
  }

  /** The Beat FX screen (manual p49), or the UTILITY screen while it is open (p74). */
  /** The frame's layout read, taken before any panel writes (see DeckPanel.measureLayout). */
  measureLayout() {
    if (this.screen) this.screenRect = this.screen.getBoundingClientRect();
  }

  drawScreen() {
    const canvas = this.screen;
    if (!canvas) return;
    const rect = this.screenRect ?? canvas.getBoundingClientRect();
    const drawn = Math.max(rect.width, rect.height);
    const ratio = renderRatio();
    const width = Math.max(64, Math.min(FX_SCREEN_W * 2, Math.round((drawn || FX_SCREEN_W) * ratio)));
    const height = Math.round(width * (FX_SCREEN_H / FX_SCREEN_W));
    // Kept mid-gesture, as the deck screens are (DeckPanel.fitCanvas).
    const resized = !isGesturing() && (canvas.width !== width || canvas.height !== height);
    if (resized) {
      canvas.width = width;
      canvas.height = height;
    }
    // Drawn only when what it shows has changed (src/ui/redraw.js).
    if (!this.screenGate) this.screenGate = new RedrawGate('mixer screen');
    const now = performance.now();
    if (!this.screenGate.shouldDraw(this.screenKey(now), now, { visible: onScreen(rect), resized })) return;
    const ctx = this.screenCtx;
    const scale = canvas.width / FX_SCREEN_W;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const white = this.settings.displayWhite;
    const ink = white ? '#101216' : '#ffffff';
    ctx.fillStyle = white ? '#f2f3f5' : '#000000';
    ctx.fillRect(0, 0, FX_SCREEN_W, FX_SCREEN_H);
    const text = (value, x, y, size, color = ink, align = 'left', weight = 600) => {
      ctx.font = `${weight} ${size}px "Helvetica Neue", Arial, sans-serif`;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.fillText(value, x, y);
      ctx.textAlign = 'left';
    };
    if (this.utilityOpen) this.drawUtilityScreen(ctx, text, ink);
    else this.drawBeatFxScreen(ctx, text, ink);
    // BRIGHTNESS DISPLAY (p81) dims the screen with the rest of the displays.
    const dim = 1 - Math.max(0.15, Math.min(1, Number(this.settings.displayBrightness) || 1));
    if (dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${dim})`;
      ctx.fillRect(0, 0, FX_SCREEN_W, FX_SCREEN_H);
    }
  }

  /** What the Beat FX screen shows that moves without a control being touched: the
   *  BPM the master deck hands it (and the time that works out to), its blink, a
   *  screen note running out, and the UTILITY screen's countdowns while it is open. */
  screenKey(now) {
    const fx = this.mixer.beatFx;
    const note = this.screenNote && now < this.screenNoteUntil ? this.screenNote : '';
    return `${fx.quantizeState}|${fx.bpmMode}|${fx.bpm.toFixed(1)}|${fx.bpmBlinking ? Math.floor(now / 400) % 2 : '-'}|`
      + `${fx.type}|${fx.fraction}|${Math.round(fx.effectMillis)}|${fx.xpadTouched}|${fx.xpadPosition}|${note}|`
      + `${this.utilityOpen ? Math.floor(now / 250) : ''}`;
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
    const note = this.screenNote && performance.now() < this.screenNoteUntil ? this.screenNote : (this.soundCheckScreenOpen() ? `X-PAD ${this.settings.soundCheckFrequencyHz}Hz` : 'X-PAD');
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

  drawUtilityScreen(ctx, text, ink) {
    const settings = this.settings;
    const menus = [...UTILITY_MENUS, 'FACTORY RESET'];
    ctx.fillStyle = '#1b1e25';
    ctx.fillRect(0, 0, FX_SCREEN_W, 30);
    text('UTILITY', 12, 21, 15, ink, 'left', 700);
    text(this.lanLine(), 488, 21, 11, '#7a7d83', 'right');
    if (settings.locked) text('🔒', 340, 21, 13, '#ffb020');
    const rows = (entries, cursor, valueOf) => {
      const perPage = 10;
      const page = Math.floor(Math.max(0, cursor) / perPage);
      entries.slice(page * perPage, page * perPage + perPage).forEach((entry, row) => {
        const index = page * perPage + row;
        const y = 40 + row * 34;
        if (index === cursor) {
          ctx.fillStyle = '#2f6fff';
          ctx.fillRect(6, y, FX_SCREEN_W - 12, 30);
        }
        text(entry, 14, y + 21, 15, ink, 'left', index === cursor ? 700 : 500);
        const value = valueOf ? valueOf(index) : '';
        if (value) text(value, FX_SCREEN_W - 14, y + 21, 15, index === cursor && this.utilityLevel === 2 ? '#ffe600' : ink, 'right', 600);
      });
      const pages = Math.max(1, Math.ceil(entries.length / perPage));
      text(`${page + 1}/${pages}`, FX_SCREEN_W - 12, FX_SCREEN_H - 6, 11, '#7a7d83', 'right');
    };
    if (this.utilityReset) {
      text('FACTORY RESET', 250, 90, 22, ink, 'center', 700);
      text('Restore the factory settings?', 250, 124, 14, '#9da2aa', 'center');
      ['NO', 'YES'].forEach((choice, index) => {
        const x = 150 + index * 200;
        if (this.utilityChoice === choice) { ctx.fillStyle = '#2f6fff'; ctx.fillRect(x - 60, 150, 120, 40); }
        text(choice, x, 178, 20, ink, 'center', 700);
      });
      text('BEAT ◀︎ ▶︎ choose · TAP confirm · AUTO/TAP cancel (p88)', 250, 240, 12, '#7a7d83', 'center');
      return;
    }
    if (this.utilityLevel === 0) {
      rows(menus, this.utilityMenuIndex);
      text('TIME/BEAT select · TAP enter · QUANTIZE close', 12, FX_SCREEN_H - 6, 11, '#7a7d83');
      return;
    }
    const items = settings.items;
    const cursor = Math.max(0, items.findIndex((item) => item.key === settings.selected));
    rows(items.map((item) => (item.group ? `${item.group} ${item.label}` : item.label)), cursor, (index) => {
      const item = items[index];
      return item.kind === 'action' ? '▶︎' : valueLabel(item, settings.get(item.key));
    });
    const selected = settings.selectedItem;
    const line = selected && selected.emulable === false ? selected.reason : (settings.menu === 'SOUND CHECK' ? soundCheckLine(settings) : `${settings.menu} · p${selected ? selected.page : ''}`);
    text(line.length > 60 ? `${line.slice(0, 59)}…` : line, 12, FX_SCREEN_H - 6, 11, '#7a7d83');
  }

  /** Push the model into the face's own lamps and switches every frame. */
  renderFace() {
    const mixer = this.mixer;
    const fx = mixer.beatFx;
    this.strips.forEach((strip) => {
      strip.faceMeter.set(mixer.channelMeters[strip.channel.index] || 0);
      strip.faceFader.set(strip.channel.fader);
      strip.sourceKnob.paint();
      const assign = CROSSFADER_ASSIGN.indexOf(strip.channel.crossfaderAssign);
      setData(strip.assignSwitch.root, 'position', String(assign));
    });
    this.masterMeters[0].set(mixer.masterMeter.left);
    this.masterMeters[1].set(mixer.masterMeter.right);
    this.crossfaderFace.set(mixer.crossfader);
    const masterFx = fx.indicator('MASTER');
    this.masterBeatFxLed.classList.toggle('lit', masterFx !== 'off');
    this.masterBeatFxLed.classList.toggle('blink', masterFx === 'blink');
    this.fxTypeKnob.paint();
    this.sendChannelKnob.paint();
    setData(this.insertSourceSwitch.root, 'position', String(INSERT_SOURCES.indexOf(mixer.insert.source)));
    this.centerLockLamp.classList.toggle('lit', Boolean(mixer.centerLock));
    setData(this.centerLock.root, 'position', mixer.centerLock ? '1' : '0');
    for (const { control, list, read } of [this.eqCurveSwitch, this.faderCurveSwitch, this.crossCurveSwitch]) {
      setData(control.root, 'position', String(list.indexOf(read())));
    }
    if (this.linkCueB) this.linkCueB.setLed(mixer.linkCue.held);
    this.drawScreen();
  }

  render() {
    const mixer = this.mixer;
    const fx = mixer.beatFx;
    // POWER MANAGEMENT (manual p78, p84) runs on the rig's own clock — the animation
    // frame — and the channel meters are the "audio signals input to the channels" the
    // manual names, so a playing deck keeps the panel awake and silence lets it dim and
    // then sleep. Any operation resets the timer from the root's own listener.
    const now = performance.now();
    const dt = this.lastFrame === undefined ? 0 : (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    const input = mixer.channelMeters.reduce((peak, value) => Math.max(peak, value || 0), 0);
    this.settings.advance(dt, { input });
    this.applyPanelState();
    this.strips.forEach((strip) => {
      strip.meter.set(mixer.channelMeters[strip.channel.index] || 0);
      for (const section of HEADPHONE_SECTIONS) strip.cues[section].setLed(strip.channel.isCued(section));
      // The channel's Beat FX indicator (manual p25 item 8): lit on the channel
      // CH SELECT picked, blinking while the effect is applied to it.
      const state = this.mixer.beatFxChannelIndicator(strip.channel.index);
      strip.beatFxLed.classList.toggle('lit', state !== 'off');
      strip.beatFxLed.classList.toggle('blink', state === 'blink');
      // Input selector switch (manual p24, p25): which position is selected, and
      // whether the rig has anything plugged into it — the deck's own audio is the
      // only real source in a browser.
      const live = strip.channel.inputSourceGain > 0;
      strip.source.setLabel(`SRC: ${strip.channel.inputSource}`);
      strip.source.setLed(live);
      setText(strip.sourceReadout, live ? 'deck audio' : `no ${strip.channel.inputSource} input`);
      strip.sourceReadout.classList.toggle('live', live);
      // CROSSFADER ASSIGN (manual p25 item 10): which side the channel is on, and
      // what the crossfader is handing it from where the fader sits. The figure is
      // the crossfader's own gain for this channel, so a curve that leaves a side
      // partly open reads as such instead of as open or closed.
      strip.assign.setLabel(`CF: ${strip.channel.crossfaderAssign}`);
      const cross = mixer.gainForChannel(strip.channel.index);
      const thru = strip.channel.crossfaderAssign === 'THRU';
      setText(strip.assignReadout, thru
        ? 'THRU · crossfader bypassed (p25)'
        : `CF ${strip.channel.crossfaderAssign} · ${cross.toFixed(2)} from the crossfader`);
      strip.assignReadout.classList.toggle('live', cross > 0.995);
    });
    this.masterMeter.set(Math.max(mixer.masterMeter.left, mixer.masterMeter.right));
    this.clip.classList.toggle('lit', mixer.peakHold);
    this.boothMonitor.setLed(this.engine.boothMonitorOn);
    this.digitalMonitor.setLed(this.engine.digitalMonitorOn);
    this.fxOn.setLed(fx.active);
    // ON/OFF blinks while the effect is on (manual p47 item 13), unlike the lamps
    // that light steadily — the law is in the model (MIXER_LAMP_LAWS).
    this.fxOn.root.classList.toggle('blink', fx.active && lampStyle('beatFx.onOff') === 'blink');
    this.fxQuantize.setLed(fx.quantize);
    this.fxBandButtons.forEach(({ band, button }) => button.setLed(fx.frequencyBands[band.toLowerCase()]));
    this.fxChannelButtons.forEach(({ channel, button }) => button.setLed(fx.channel === channel));
    (this.fxSideButtons || []).forEach(({ channel, button }) => button.setLed(fx.channel === channel));
    // SOUND COLOR FX (manual p38 item 3, p39): the selected button blinks, and the
    // section's status line says what is running or that it is off.
    this.colorFxButtons.forEach(({ type, button }) => {
      const selected = mixer.colorFxEnabled && mixer.colorFxType === type;
      button.setLed(selected);
      button.root.classList.toggle('blink', selected && lampStyle('colorFx.button') === 'blink');
    });
    this.refreshColorFxStatus();
    // The screen's elements (manual p49): QUANTIZE red when locked, gray when
    // the unit is on but is not receiving grid information, and absent when it
    // is off; AUTO/TAP with the BPM, blinking when AUTO cannot measure the
    // input; the effect name; the beat with the time it works out to; and the
    // X-PAD's operation position.
    const quantizeClass = `fx-screen-item quantize-${fx.quantizeState}`;
    if (this.fxQuantizeReadout.className !== quantizeClass) this.fxQuantizeReadout.className = quantizeClass;
    setText(this.fxQuantizeReadout, fx.quantizeState === 'off' ? '' : 'QUANTIZE');
    setText(this.fxBpmReadout, `${fx.bpmMode} ${fx.bpm.toFixed(1)} BPM${fx.bpmBlinking ? ' ?' : ''}`);
    this.fxBpmReadout.classList.toggle('blink', fx.bpmBlinking);
    setText(this.fxNameReadout, fx.type);
    setText(this.fxReadout, `${beatLabel(fx.fraction, fx.spec.beats)} · ${fx.effectMillis.toFixed(0)} ms${fx.timeMillis !== null ? ' · TIME' : ''}`);
    // On the SOUND CHECK screen the X-PAD sets the sine frequency, which is what the
    // manual's own screen figure shows (p87: "X-PAD : 1000Hz"); otherwise it reports the
    // effect parameter it is moving (p49).
    setText(this.fxXpadReadout, this.soundCheckScreenOpen()
      ? `X-PAD ${this.settings.soundCheckFrequencyHz}Hz`
      : (fx.xpadTouched ? `X-PAD ${fx.xpadPosition.toFixed(2)}` : 'X-PAD --'));
    // The two screen items about the Beat FX settings (manual p79, p81, p82): which
    // FX FREQUENCY bands are open, and whether the section is running the stored
    // setting or the factory one.
    const open = FX_FREQUENCY_BANDS.filter((band) => fx.frequencyBands[band.toLowerCase()]);
    setText(this.fxBandReadout, `FX FREQ ${open.length > 0 ? open.join(' ') : '--'}`);
    setText(this.fxSettingReadout, fx.settingSource === 'stored' ? 'BEAT FX stored' : 'BEAT FX factory');
    this.refreshTimeKnob();
    this.crossfader.set(mixer.crossfader);

    // MIC section (manual p34-35): the MIC button and phantom lights, which MIC
    // FX is selected, MIC 1's Beat FX indicator and what the capture is doing.
    const mic = mixer.mic;
    this.micButton.setLed(mic.on);
    this.phantomButton.setLed(mic.phantom);
    this.micFxButtons.forEach(({ type, button }) => button.setLed(mic.fx === type));
    const micBeatFx = fx.indicator('MIC');
    this.micBeatFxLed.classList.toggle('lit', micBeatFx !== 'off');
    this.micBeatFxLed.classList.toggle('blink', micBeatFx === 'blink');
    this.refreshMicStatus();

    // Master, booth and headphone switches (manual p32, p76-77).
    this.boothMute.setLed(mixer.boothMuteWhenMicOn);
    for (const section of HEADPHONE_SECTIONS) {
      this.phones[section].monoSplit.setLed(mixer.headphones[section].monoSplit);
      this.phones[section].cueMaster.setLed(mixer.headphones[section].cueMaster);
    }

    // LINK CUE (manual p31): the button is momentary, so its light is the model's
    // held state, and the line beside it says what is being monitored.
    const linkCue = mixer.linkCue;
    this.linkCueButton.setLed(linkCue.held);
    if (linkCue.monitoring !== null) {
      setText(this.linkCueStatus, `TOUCH CUE ${linkCue.monitoring.toFixed(1)}s on ${linkCue.deckId}`);
    } else if (linkCue.held) {
      setText(this.linkCueStatus, linkCue.deckId ? `LINK MONITOR ${linkCue.deckId}` : 'LINK CUE: no linked player');
    } else {
      setText(this.linkCueStatus, 'LINK CUE: off');
    }

    // MULTI I/O (manual p42-45): the INSERT button blinks while it is on, and the
    // line under the controls says what the loop is doing. A browser has no external
    // unit on the RETURN terminals, so the return is silence; the manual's own rule
    // can also have switched the insert off (p45).
    const insert = mixer.insert;
    this.insertButton.setLed(insert.engaged);
    // The INSERT button blinks while it is on (manual p44 item 4).
    this.insertButton.root.classList.toggle('blink', mixer.insertOn && lampStyle('insert.button') === 'blink');
    if (!insert.engaged) {
      setText(this.insertStatus, 'INSERT off — the return is silent');
    } else if (mixer.insertAutoOff) {
      setText(this.insertStatus, `INSERT switched off automatically (p45): ${insert.sendChannel} plays RETURN`);
    } else {
      setText(this.insertStatus, `INSERT on · ${insert.source} → ${insert.sendChannel} · return silent (no external unit)`);
    }
    this.insertStatus.classList.toggle('warn', mixer.insertAutoOff);

    // The USB/MIDI/Bluetooth section (manual p57-59): the MIDI ON/OFF button and
    // the settings it sends under.
    this.refreshMidiStatus();

    // The UTILITY screen repaints with the rest of the panel while it is open, so its
    // value readouts and its countdown follow the model (manual p74-88).
    if (this.utilityOpen) this.refreshUtility();
    this.renderFace();
  }
}

/**
 * The beat ladders are n/d with d in 16, 12, 8, 6, 4, 3, 2, so the label is the
 * exact fraction rather than a rounded one — 2/3 must not read as 1/2. REVERB's
 * BEAT is a reverberation level, not a beat (manual p53).
 */
/**
 * A settings value as the screen prints it. −∞ is a position of two of the manual's
 * value lists (MIC TO BOOTH ATT., p77, and TALKOVER LEVEL, p80), BALANCE is printed as
 * the L/R positions it is numbered in (p76), and MIC ECHO BEATS is a beat fraction
 * (p80).
 */
function valueLabel(item, value) {
  if (value === null || value === undefined) return '--';
  if (item?.key === 'mixer.balance') {
    if (value === 0) return '0';
    return value < 0 ? `L${-value}` : `R${value}`;
  }
  if (item?.key === 'my.micEchoBeats') return beatLabel(value, 'fraction');
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '-∞';
    // A travel is printed to two places; a whole-number list like MIDI CH (1 to 16, p80)
    // prints as the position it is.
    if (item?.kind === 'range') return item.range?.step === 1 ? `${value}` : value.toFixed(2);
    return `${value}`;
  }
  return String(value);
}

/** The SOUND CHECK line (manual p84, p87): what the signal is and where it goes. */
function soundCheckLine(settings) {
  const source = settings.get('soundCheck.source');
  const signal = source === 'SINE' ? `SINE ${settings.soundCheckFrequencyHz} Hz` : 'NOISE';
  const output = settings.get('soundCheck.output');
  const stereo = settings.get('soundCheck.stereo');
  const volume = (settings.get('soundCheck.volume') ?? 0).toFixed(2);
  return `SOUND CHECK ${settings.soundCheck.running ? 'ON' : 'off'} · ${signal} · ${stereo} · volume ${volume} · ${output}`;
}

/**
 * The POWER MANAGEMENT line (manual p78, p84). The manual prints the item as AUTO
 * STANDBY, factory ON, and one rule for it: the unit enters standby after 20 minutes
 * without channel audio or a PRO DJ LINK connection. It prints no figure for a display
 * dim step, and the 20 minutes this countdown runs to is the manual's (p84)
 * timer, not a printed figure — so the line says which is which. The item's printed
 * name is POWER MANAGEMENT; the model calls it POWER MANAGEMENT.
 */
function powerNote(settings) {
  if (settings.get('autoStandby') === 'OFF') return 'POWER MANAGEMENT OFF — the unit never enters Off mode; power consumption may increase (p84)';
  if (settings.standbyState === 'off') return 'OFF MODE — press QUANTIZE/UTILITY (WAKE UP) or any control to wake the panel (p47 item 6)';
  const left = Math.round(settings.standbySecondsLeft);
  const minutes = Math.floor(left / 60);
  const seconds = String(left % 60).padStart(2, '0');
  if (settings.standbyState === 'dim') return `POWER MANAGEMENT — dimmed after ${Math.round(settings.standby.dimSeconds)}s idle · Off mode in ${minutes}:${seconds} (the dim step is the rig's own; the manual prints none)`;
  return `POWER MANAGEMENT ON — Off mode in ${minutes}:${seconds} without channel audio (20 minutes, p84) · any operation restarts the timer`;
}

/**
 * The beat ladders are n/d with d in 16, 12, 8, 6, 4, 3, 2, so the label is the
 * exact fraction rather than a rounded one — 2/3 must not read as 1/2. REVERB's
 * BEAT is a reverberation level, not a beat (manual p53).
 */
function beatLabel(fraction, kind) {
  if (kind === 'level') return `${Math.round(fraction)}%`;
  if (fraction < 0) return `-${beatLabel(-fraction, kind)}`;
  if (Number.isInteger(fraction)) return `${fraction}/1`;
  const denominator = [16, 12, 8, 6, 4, 3, 2].find((d) => Math.abs(fraction * d - Math.round(fraction * d)) < 1e-9) || 16;
  const numerator = Math.round(fraction * denominator);
  const divisor = gcd(numerator, denominator);
  return `${numerator / divisor}/${denominator / divisor}`;
}

/** TALKOVER LEVEL is a decibel value, and its lowest position is -∞ (manual p80). */
function dbLabel(db) {
  return Number.isFinite(db) ? `${db} dB` : '-∞ dB';
}

/**
 * The TIME knob reads milliseconds, except for REVERB where the manual's TIME is
 * a reverberation level in percent rather than a time (p53).
 */
function timeLabel(value, unit) {
  return unit === 'percent' ? `${Math.round(value)}%` : `${value.toFixed(0)} ms`;
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}
