// Portions (c) Dinkum, MIT, see THIRD-PARTY-NOTICES.md. Other parts Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import { clamp, dbToGain } from './units.js';
import { memoryStore } from './media.js';

/**
 * The DJM-A9's UTILITY menu as a model: every item the manual prints, in the order
 * it prints them, with the page it comes from, its factory value and its value list.
 *
 * The mixer's own controls (trim, EQ, fader, the output switches) are the hardware's
 * front panel and live on `Mixer`; this is the settings screen behind the
 * QUANTIZE/UTILITY (WAKE UP) button (manual p75). The distinction matters because
 * three of these items are not front-panel controls at all — BALANCE and the
 * DIGITAL MASTER OUT reference level shape the master output (p76) and SOUND CHECK
 * generates a signal for checking the speakers (p84, p87) — and because the screen's
 * items are the ones OWNER SETTING SAVE and MY SETTINGS SAVE write and read
 * (p78, p85, p86).
 *
 * Two rules of the manual are held here as rules rather than as prose:
 *  - LOCK "determines whether or not the [MIXER SETTINGS] can be changed" (p78), so a
 *    write to a MIXER SETTINGS item is refused while the lock is on. The LOCK item
 *    itself is writable, or the lock could never be released.
 *  - HEADPHONES A/B MONO SPLIT's NONE value "doesn't change the headphones settings
 *    when MY SETTINGS are imported" (p79), so a LOAD skips it instead of writing it.
 *
 * Items that already live on the mixer or on the Beat FX section are bound to them
 * rather than copied: `syncFrom(mixer)` reads them and `applyTo(mixer)` writes them,
 * so there is one source of truth for a value like MASTER OUT: ATT. The items with no
 * other home (BALANCE, the DIGITAL MASTER OUT group, POWER MANAGEMENT, LOCK, the
 * BRIGHTNESS group, SOUND CHECK and the GENERAL SETTINGS group) hold their values here.
 *
 * Persistence is an injected store shaped `{ read(key), write(key, value) }` with an
 * in-memory default, because a browser page's only storage is localStorage and this
 * model never reaches for it (`src/core/media.js` `memoryStore`, and
 * `src/ui/app.js` `browserStore` for the page's own wrapper).
 */

/** The four UTILITY menus, in the order the manual prints them (p76, p79, p83, p84). */
export const UTILITY_MENUS = ['MIXER SETTINGS', 'MY SETTINGS', 'GENERAL SETTINGS', 'SOUND CHECK'];

/**
 * MIXER SETTINGS → POWER MANAGEMENT (DJM-A9 manual p.77 table, p.84), OFF / ON*, factory
 * ON. The setting key stays `autoStandby` so settings saved by earlier versions still load.
 */
export const AUTO_STANDBY_SETTINGS = ['OFF', 'ON'];

/**
 * POWER MANAGEMENT's time, printed on p.84: "When [POWER MANAGEMENT] is set to [ON], the
 * unit enters Off mode after 20 minutes without being used in the following ways. – No
 * audio signals are input to the channels on the unit. – There is no PRO DJ LINK
 * connection." [QUANTIZE/UTILITY (WAKE UP)] exits Off mode (p.47 item 6, p.84).
 */
export const POWER_MANAGEMENT_SECONDS = 20 * 60;
export const AUTO_STANDBY_SECONDS = POWER_MANAGEMENT_SECONDS;

/**
 * The dim step ahead of Off mode. The manual prints one threshold, not two: it
 * describes Off mode alone (p84), so the panel's dimming is the model's own figure
 * and it is held as a named constant rather than folded into the manual's number.
 */
export const STANDBY_DIM_SECONDS = 60;

/**
 * The input level above which a channel counts as carrying audio, which is the first
 * of the manual's two conditions for staying awake (p84). It is the same gate
 * TALKOVER uses for "sound is input to the microphone" (manual p34).
 */
export const STANDBY_INPUT_GATE = 0.02;

/** MIXER SETTINGS → LOCK (manual p78), factory UNLOCKED. */
export const LOCKS = ['LOCKED', 'UNLOCKED'];

/**
 * MY SETTINGS → MIDI CH (manual p80, p57): "Sets the MIDI channel for the unit" — 1* to
 * 16, the channel the mixer sends on when a computer is connected over USB.
 */
export const MIDI_CHANNEL_RANGE = { min: 1, max: 16, step: 1 };

/**
 * MY SETTINGS → MIDI BUTTON TYPE (manual p80, p57): TOGGLE* or TRIGGER, the transmission
 * method for the unit's buttons. The MIDI section holds the same two positions
 * (`src/core/midi.js` `MIDI_BUTTON_TYPES`); they are repeated here so the settings tree
 * does not depend on that module's exports, and the item is bound to a `MidiSettings`
 * instance when one is handed in, so there is still one source of truth at runtime.
 */
export const MIDI_BUTTON_TYPE_OPTIONS = ['TOGGLE', 'TRIGGER'];

/**
 * MIXER SETTINGS → BALANCE (manual p76): "Sets the output balance. Setting values:
 * L128 to 0* to R127", adjustable with the X-PAD. 0 is the centre and the factory
 * setting; the manual's own asymmetry — 128 steps to the left of centre and 127 to
 * the right — is why the two ends are not mirror images.
 */
export const BALANCE_MIN = -128;
export const BALANCE_MAX = 127;

/**
 * MIXER SETTINGS → MASTER OUT: PEAK LIMITER (manual p76), factory 21dB. "Sets whether to
 * adjust the analog master output that exceeds the set value with peak limiter. Setting
 * values: OFF, 21dB*, 18dB, 15dB, 12dB" — the manual prints the values but never the
 * scale they are on (nothing says whether 21dB is above the mixer's meter zero, above
 * full scale, or an amount of gain reduction), so a threshold cannot be derived from it
 * without guessing. The rig's graph therefore keeps its own master limiter always in
 * circuit at −1.5 dBFS with a 20:1 ratio (src/audio/engine.js `masterLimiter`), and the
 * item is reported as held rather than exposed. Ordering is the one thing the manual
 * does fix: OFF is no limiting, and 21dB is the loosest of the four.
 */
export const MASTER_PEAK_LIMITERS = ['OFF', '21dB', '18dB', '15dB', '12dB'];

/**
 * MIXER SETTINGS → DIGITAL MASTER OUT: REFERENCE LEVEL (manual p76): "Sets the output
 * level for when the master level indicator lights up at [0] dB. Setting values:
 * −30dBFS, −27dBFS, −24dBFS, −21dBFS*, −18dBFS, −15dBFS, −12dBFS, −9dBFS, −6dBFS."
 * The manual also warns that sound may distort even when the indicator does not show
 * the maximum level, which is what a reference level closer to 0 dBFS means.
 */
export const DIGITAL_REFERENCE_LEVELS_DBFS = [-30, -27, -24, -21, -18, -15, -12, -9, -6];
export const DIGITAL_REFERENCE_DEFAULT_DBFS = -21;

/**
 * MIXER SETTINGS → DIGITAL MASTER OUT: SAMPLING RATE (manual p76), factory 96kHz.
 *
 * The item is held with the manual's values because the settings tree is the
 * manual's, but a browser cannot set it: an AudioContext is created at the sample
 * rate the browser and the operating system choose, and a page has no way to ask for
 * another one — the graph is resampled to the output device instead. So the item is
 * marked unemulable and the rig reports the rate it actually runs at
 * (`AudioEngine.digitalMasterStatus`). Claiming a 96 kHz setting would be a lie the
 * audio path could not keep.
 */
export const DIGITAL_SAMPLING_RATES_KHZ = [44.1, 48, 88.2, 96];

/** MIXER SETTINGS → DIGITAL MASTER OUT: PEAK LIMITER (manual p77), factory ON. */
export const DIGITAL_PEAK_LIMITER = ['OFF', 'ON'];

/** MIXER SETTINGS → DIGITAL MASTER OUT: MONO/STEREO (manual p77), factory STEREO. */
export const DIGITAL_FORMATS = ['MONO', 'STEREO'];

/**
 * MIXER SETTINGS → MIC: MIC TO MASTER PEAK LIMITER and MIC TO BOOTH PEAK LIMITER
 * (manual p77, p78), both factory OFF. The ladder is printed once and used twice.
 */
export const MIC_PEAK_LIMITERS = ['0dB', '3dB', '6dB', '9dB', '12dB', '15dB', '18dB', '21dB', 'OFF'];

/**
 * MIXER SETTINGS → MIC: MIC TO BOOTH ATT. (manual p77): "−∞, −18dB, −15dB, −12dB,
 * −9dB, −6dB, −3dB, 0dB*". −∞ is a position of the list rather than a number, so it
 * is held as −Infinity and its gain is zero.
 */
export const MIC_TO_BOOTH_ATT_DB = [-Infinity, -18, -15, -12, -9, -6, -3, 0];

/** MIXER SETTINGS → MIC: MIC TO REC OUT EXCLUDE MIC (manual p78), factory OFF. */
export const MIC_TO_REC_OUT_EXCLUDE_MIC = ['OFF', 'ON'];

/** MY SETTINGS → HEADPHONES A and B MONO SPLIT (manual p79). */
export const MONO_SPLIT_SETTINGS = ['STEREO', 'MONO SPLIT', 'NONE'];

/** MY SETTINGS → BRIGHTNESS DISPLAY (manual p81): 1 to 5, factory 5, plus WHITE. */
export const BRIGHTNESS_DISPLAY = [1, 2, 3, 4, 5, 'WHITE'];
export const BRIGHTNESS_DISPLAY_DEFAULT = 5;

/** MY SETTINGS → BRIGHTNESS INDICATOR (manual p81): 1 to 3, factory 3. */
export const BRIGHTNESS_INDICATOR = [1, 2, 3];
export const BRIGHTNESS_INDICATOR_DEFAULT = 3;

/**
 * What the two brightness ladders are worth as light output. The manual prints the
 * steps (p81) and not what each one measures, so the fractions are the model's own:
 * the display's five steps run from just under half to full and WHITE is the full
 * white theme, and the indicator's three steps are the coarser ladder the hardware
 * gives it.
 */
export const DISPLAY_BRIGHTNESS_LEVELS = { 1: 0.4, 2: 0.55, 3: 0.7, 4: 0.85, 5: 1, WHITE: 1 };
export const INDICATOR_BRIGHTNESS_LEVELS = { 1: 0.45, 2: 0.7, 3: 1 };

/** GENERAL SETTINGS → Wi-Fi ON/OFF (manual p83), factory OFF. */
export const WIFI_ON_OFF = ['OFF', 'ON'];

/** GENERAL SETTINGS → CONNECT BY PASSWORD (manual p83). */
export const CONNECT_BY_PASSWORD = ['SELECT SSID', 'MANUAL'];

/**
 * Why the GENERAL SETTINGS menu is not emulable, as one honest sentence the screen
 * prints instead of pretending. The manual's items describe a wireless LAN radio, a
 * WPS button, a WPA supplicant, a DHCP client and an IP and MAC address (p83); a web
 * page has none of those and cannot have them — the browser will not hand a page a
 * network interface, an SSID or a MAC address, and the rig's only connection is the
 * page's own.
 */
export const WIRELESS_LAN_REASON = 'a page has no wireless LAN: no radio, no WPS button, no IP or MAC address to show — the browser keeps those, so this rig has nothing to set here';

/**
 * SOUND CHECK → SOURCE (manual p84): "Sets a signal type (white noise/sine wave) to
 * generate. Setting values: NOISE*, SINE." NOISE generates white noise and SINE a
 * sine wave whose frequency the X-PAD sets.
 */
export const SOUND_CHECK_SOURCES = ['NOISE', 'SINE'];

/**
 * SOUND CHECK → STEREO (manual p84): "Sets a channel (left or right) to generate a
 * signal. Setting values: L, L+R*, R."
 */
export const SOUND_CHECK_STEREO = ['L', 'L+R', 'R'];

/**
 * SOUND CHECK → OUTPUT (manual p84: "Selects where the signals are output to"). The
 * menu page prints no value list; the screen figure on p87 does, and it is
 * MASTER, BOOTH and MASTER + BOOTH. The factory position is not printed anywhere, so
 * it is the model's figure and it is held as a named constant.
 */
export const SOUND_CHECK_OUTPUTS = ['MASTER', 'BOOTH', 'MASTER + BOOTH'];
export const SOUND_CHECK_OUTPUT_DEFAULT = 'MASTER';

/**
 * The SINE frequency the X-PAD sets (manual p84). The manual prints one value — the
 * screen figure on p87 reads "X-PAD : 1000Hz" — and no ladder, so the ladder across
 * the audio band is the model's own and 1000 Hz is the manual's printed position.
 * The X-PAD's travel maps onto the ladder, which is how the hardware's "predetermined
 * frequency" is reachable without a documented scale.
 */
export const SOUND_CHECK_FREQUENCIES_HZ = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
export const SOUND_CHECK_FREQUENCY_HZ = 1000;

/**
 * SOUND CHECK → VOLUME (manual p84: "Adjusts the volume of sound check signals"). The
 * manual prints no steps for it — the screen figure on p87 shows a bar rather than a
 * number — so the travel is the 0..1 every other level control in the rig uses, walked
 * in eight steps, and the factory position is the model's own first step.
 */
export const SOUND_CHECK_VOLUME_STEPS = 8;
export const SOUND_CHECK_VOLUME_DEFAULT = 1 / SOUND_CHECK_VOLUME_STEPS;

/** The keys the two saved copies live under, inside whatever store is handed in. */
export const SETTINGS_STORE_KEYS = { owner: 'ownerSetting', mySettings: 'mySettings' };

/**
 * Every UTILITY item, in the manual's order and grouping.
 *
 * `kind` is what the screen does with it: `enum` steps a printed value list, `range`
 * is a travel walked in steps, `action` is a button with no value (SAVE, LOAD,
 * CONNECT BY WPS), `display` only shows something (the LAN INFORMATION items) and
 * `group` carries the hardware's grouping line so the screen can print MASTER OUT
 * above PEAK LIMITER, ATT. and MONO/STEREO the way the manual does.
 */
export const SETTINGS_ITEMS = [
  // ------------------------------------------------------------ MIXER SETTINGS
  {
    key: 'mixer.balance',
    menu: 'MIXER SETTINGS',
    group: 'BALANCE',
    label: 'BALANCE',
    page: 76,
    kind: 'range',
    range: { min: BALANCE_MIN, max: BALANCE_MAX, step: 1 },
    factory: 0,
    note: 'L128 to 0* to R127; the X-PAD adjusts it (p76)',
  },
  {
    key: 'mixer.master.peakLimiter',
    menu: 'MIXER SETTINGS',
    group: 'MASTER OUT',
    label: 'PEAK LIMITER',
    page: 76,
    kind: 'enum',
    options: MASTER_PEAK_LIMITERS,
    factory: '21dB',
    applied: false,
    note: 'the manual prints the values but not the scale they sit on, so no threshold can be derived from them (p76)',
  },
  {
    key: 'mixer.master.att',
    menu: 'MIXER SETTINGS',
    group: 'MASTER OUT',
    label: 'ATT.',
    page: 76,
    kind: 'enum',
    options: [0, -3, -6, -9, -12],
    factory: 0,
  },
  {
    key: 'mixer.master.format',
    menu: 'MIXER SETTINGS',
    group: 'MASTER OUT',
    label: 'MONO/STEREO',
    page: 76,
    kind: 'enum',
    options: ['STEREO', 'MONO'],
    factory: 'STEREO',
  },
  {
    key: 'digital.reference',
    menu: 'MIXER SETTINGS',
    group: 'DIGITAL MASTER OUT',
    label: 'REFERENCE LEVEL',
    page: 76,
    kind: 'enum',
    options: DIGITAL_REFERENCE_LEVELS_DBFS,
    factory: DIGITAL_REFERENCE_DEFAULT_DBFS,
    note: 'the output level at which the master level indicator lights 0 dB (p76)',
  },
  {
    key: 'digital.samplingRate',
    menu: 'MIXER SETTINGS',
    group: 'DIGITAL MASTER OUT',
    label: 'SAMPLING RATE',
    page: 76,
    kind: 'enum',
    options: DIGITAL_SAMPLING_RATES_KHZ,
    factory: 96,
    emulable: false,
    reason: 'a page cannot set an AudioContext sample rate: the browser and the operating system choose it and the graph is resampled to the output device, so the rig reports the rate it actually runs at',
  },
  {
    key: 'digital.peakLimiter',
    menu: 'MIXER SETTINGS',
    group: 'DIGITAL MASTER OUT',
    label: 'PEAK LIMITER',
    page: 77,
    kind: 'enum',
    options: DIGITAL_PEAK_LIMITER,
    factory: 'ON',
  },
  {
    key: 'digital.format',
    menu: 'MIXER SETTINGS',
    group: 'DIGITAL MASTER OUT',
    label: 'MONO/STEREO',
    page: 77,
    kind: 'enum',
    options: DIGITAL_FORMATS,
    factory: 'STEREO',
  },
  {
    key: 'booth.att',
    menu: 'MIXER SETTINGS',
    group: 'BOOTH OUT',
    label: 'ATT.',
    page: 77,
    kind: 'enum',
    options: [0, -3, -6, -9, -12],
    factory: 0,
  },
  {
    key: 'booth.format',
    menu: 'MIXER SETTINGS',
    group: 'BOOTH OUT',
    label: 'MONO/STEREO',
    page: 77,
    kind: 'enum',
    options: ['STEREO', 'MONO'],
    factory: 'STEREO',
  },
  {
    key: 'booth.muteWhenMicOn',
    menu: 'MIXER SETTINGS',
    group: 'BOOTH OUT',
    label: 'MUTE WHEN MIC ON',
    page: 77,
    kind: 'enum',
    options: ['OFF', 'ON'],
    factory: 'OFF',
  },
  {
    key: 'mic.toMasterPeakLimiter',
    menu: 'MIXER SETTINGS',
    group: 'MIC',
    label: 'MIC TO MASTER PEAK LIMITER',
    page: 77,
    kind: 'enum',
    options: MIC_PEAK_LIMITERS,
    factory: 'OFF',
    applied: false,
    note: 'the rig has no separate microphone-to-master limiter; the master limiter already carries it (p77)',
  },
  {
    key: 'mic.toBoothAtt',
    menu: 'MIXER SETTINGS',
    group: 'MIC',
    label: 'MIC TO BOOTH ATT.',
    page: 77,
    kind: 'enum',
    options: MIC_TO_BOOTH_ATT_DB,
    factory: 0,
    applied: false,
    note: 'the rig routes the microphone through the mixer’s own sum, so there is no separate microphone send to the booth output to attenuate (p77)',
  },
  {
    key: 'mic.toBoothPeakLimiter',
    menu: 'MIXER SETTINGS',
    group: 'MIC',
    label: 'MIC TO BOOTH PEAK LIMITER',
    page: 78,
    kind: 'enum',
    options: MIC_PEAK_LIMITERS,
    factory: 'OFF',
    applied: false,
    note: 'same as MIC TO BOOTH ATT.: no separate microphone send to the booth output to limit (p78)',
  },
  {
    key: 'mic.toRecOutExcludeMic',
    menu: 'MIXER SETTINGS',
    group: 'MIC',
    label: 'MIC TO REC OUT EXCLUDE MIC',
    page: 78,
    kind: 'enum',
    options: MIC_TO_REC_OUT_EXCLUDE_MIC,
    factory: 'OFF',
    applied: false,
    note: 'the rig has no REC OUT terminal (p78)',
  },
  {
    key: 'mic.phantomLock',
    menu: 'MIXER SETTINGS',
    group: 'MIC',
    label: 'MIC PHANTOM LOCK',
    page: 78,
    kind: 'enum',
    options: ['LOCKED', 'UNLOCKED'],
    factory: 'LOCKED',
  },
  // Extras the owner asked for; neither the DJM-A9 nor the CDJ-3000 manual has them.
  {
    key: 'proDjLink',
    menu: 'MIXER SETTINGS',
    group: 'EXTRA',
    label: 'PRO DJ LINK: TABS (extra)',
    page: 13,
    kind: 'enum',
    options: ['OFF', 'ON'],
    factory: 'OFF',
    note: 'browser extra: links this page\u2019s tabs/windows on this computer as separate players (player numbers, link-wide tempo master, BEAT SYNC). Other computers are not linked',
  },
  {
    key: 'proDjLinkRemote',
    menu: 'MIXER SETTINGS',
    group: 'EXTRA',
    label: 'PRO DJ LINK: OTHER DEVICES (extra)',
    page: 13,
    kind: 'action',
    note: 'browser extra: joins other computers/phones signed in to this site through the m3DS relay, by a 6-character link code entered on each device (or MY DEVICES for your own account). Turns PRO DJ LINK on. Up to 6 connections per link; nothing is stored',
  },
  {
    key: 'midiMapping',
    menu: 'MIXER SETTINGS',
    group: 'EXTRA',
    label: 'MIDI CONTROLLER MAPPING (extra)',
    page: 57,
    kind: 'action',
    note: 'browser extra: map a USB MIDI controller to the decks and mixer (learn, save/load); MIDI OUT and MIDI START/STOP are unchanged',
  },
  {
    key: 'phonesOutput',
    menu: 'MIXER SETTINGS',
    group: 'EXTRA',
    label: 'HEADPHONES OUTPUT DEVICE (extra)',
    page: 31,
    kind: 'action',
    note: 'browser extra: sends the headphones mix (CUE A/B, MIX, MONO SPLIT) to a second sound card or headset; the master stays on the default output. Needs setSinkId (Chrome/Edge/Firefox; not Safari)',
  },
  {
    key: 'efxLink',
    menu: 'MIXER SETTINGS',
    group: 'EXTRA',
    label: 'EFX-1000 MIDI THRU / FADER FX (extra)',
    page: 31,
    kind: 'action',
    note: 'browser extra for the EFX-1000: MIDI OUT/THRU echoes incoming MIDI to a chosen MIDI output (Web MIDI: Chrome/Edge; unsupported on Safari), and the fader effect lets a DJM-A9 channel fader or the crossfader drive the jog break, DEPTH or MIX (off by default)',
  },
  {
    key: 'faderStart',
    menu: 'MIXER SETTINGS',
    group: 'EXTRA',
    label: 'FADER START (not in manual)',
    page: 77,
    kind: 'enum',
    options: ['OFF', 'ON'],
    factory: 'OFF',
    note: 'extra, not in the manuals: channel fader up plays the deck on that channel from its cue point, fader down returns it to the cue point',
  },
  {
    key: 'crossfaderStart',
    menu: 'MIXER SETTINGS',
    group: 'EXTRA',
    label: 'CROSSFADER START (not in manual)',
    page: 77,
    kind: 'enum',
    options: ['OFF', 'ON'],
    factory: 'OFF',
    note: 'extra, not in the manuals: opening the crossfader to a channel\u2019s side plays its deck from the cue point, closing it fully returns it to the cue point',
  },
  {
    key: 'autoStandby',
    menu: 'MIXER SETTINGS',
    group: '',
    label: 'POWER MANAGEMENT',
    page: 77,
    kind: 'enum',
    options: AUTO_STANDBY_SETTINGS,
    factory: 'ON',
    note: 'OFF mode after 20 minutes without channel audio or a PRO DJ LINK connection (p84)',
  },
  {
    key: 'lock',
    menu: 'MIXER SETTINGS',
    group: '',
    label: 'LOCK',
    page: 78,
    kind: 'enum',
    options: LOCKS,
    factory: 'UNLOCKED',
    note: 'LOCKED stops the MIXER SETTINGS from being changed (p78)',
  },
  {
    key: 'owner.save',
    menu: 'MIXER SETTINGS',
    group: 'OWNER SETTING',
    label: 'SAVE',
    page: 78,
    kind: 'action',
    note: 'saves MIXER SETTINGS and MY SETTINGS as the unit’s OWNER SETTING, which becomes the default at power on (p78)',
  },
  {
    key: 'owner.load',
    menu: 'MIXER SETTINGS',
    group: 'OWNER SETTING',
    label: 'LOAD',
    page: 78,
    kind: 'action',
    note: 'calls up the saved OWNER SETTING (p78)',
  },

  // -------------------------------------------------------------- MY SETTINGS
  {
    key: 'my.load',
    menu: 'MY SETTINGS',
    group: '',
    label: 'MY SETTINGS LOAD',
    page: 79,
    kind: 'action',
    note: 'calls up the MY SETTINGS saved on a storage device (p79, p86)',
  },
  {
    key: 'my.save',
    menu: 'MY SETTINGS',
    group: '',
    label: 'MY SETTINGS SAVE',
    page: 79,
    kind: 'action',
    note: 'saves the current MY SETTINGS to a storage device (p79, p85)',
  },
  // Browser extra: the page has no storage device, so these two download / read a JSON
  // file standing in for one (p79, p85-86). The SAVE/LOAD above keep using the page's storage.
  {
    key: 'my.saveFile',
    menu: 'MY SETTINGS',
    group: '',
    label: 'SAVE TO FILE (extra)',
    page: 85,
    kind: 'action',
    note: 'browser extra: downloads MY SETTINGS, the stored Beat FX setting and both decks\u2019 MY SETTINGS as a .json file (stands in for the storage device, p85)',
  },
  {
    key: 'my.loadFile',
    menu: 'MY SETTINGS',
    group: '',
    label: 'LOAD FROM FILE (extra)',
    page: 86,
    kind: 'action',
    note: 'browser extra: picks a saved .json MY SETTINGS file and calls it up; bad files are refused (stands in for the storage device, p86)',
  },
  {
    key: 'my.loadBeatFxSetting',
    menu: 'MY SETTINGS',
    group: '',
    label: 'LOAD STORED BEAT FX SETTING',
    page: 79,
    kind: 'action',
    note: 'restores the stored beat and FX FREQUENCY settings (p79)',
  },
  {
    key: 'my.storeBeatFxSetting',
    menu: 'MY SETTINGS',
    group: '',
    label: 'STORE BEAT FX SETTING',
    page: 79,
    kind: 'action',
    note: 'stores the current beat and FX FREQUENCY settings (p79)',
  },
  {
    key: 'my.headphonesA',
    menu: 'MY SETTINGS',
    group: 'HEADPHONES A',
    label: 'MONO SPLIT',
    page: 79,
    kind: 'enum',
    options: MONO_SPLIT_SETTINGS,
    factory: 'STEREO',
  },
  {
    key: 'my.headphonesB',
    menu: 'MY SETTINGS',
    group: 'HEADPHONES B',
    label: 'MONO SPLIT',
    page: 79,
    kind: 'enum',
    options: MONO_SPLIT_SETTINGS,
    factory: 'NONE',
  },
  {
    key: 'my.beatFxQuantize',
    menu: 'MY SETTINGS',
    group: '',
    label: 'BEAT FX QUANTIZE',
    page: 79,
    kind: 'enum',
    options: ['OFF', 'ON'],
    factory: 'ON',
  },
  {
    key: 'my.micLowCut',
    menu: 'MY SETTINGS',
    group: '',
    label: 'MIC LOW CUT',
    page: 80,
    kind: 'enum',
    options: ['OFF', 'ON'],
    factory: 'ON',
    note: 'the manual’s ON value is the one for MC (p80)',
  },
  {
    key: 'my.micEchoBeats',
    menu: 'MY SETTINGS',
    group: '',
    label: 'MIC ECHO BEATS',
    page: 80,
    kind: 'enum',
    options: [1 / 8, 1 / 4, 1 / 2, 3 / 4, 1, 2, 4, 8],
    factory: 1,
  },
  {
    key: 'my.talkoverMode',
    menu: 'MY SETTINGS',
    group: 'TALKOVER',
    label: 'MODE',
    page: 80,
    kind: 'enum',
    options: ['ADVANCED', 'NORMAL'],
    factory: 'ADVANCED',
  },
  {
    key: 'my.talkoverLevel',
    menu: 'MY SETTINGS',
    group: 'TALKOVER',
    label: 'LEVEL',
    page: 80,
    kind: 'enum',
    options: [-Infinity, -24, -18, -12, -6],
    factory: -18,
  },
  // The MIDI section's two items, in the order the manual prints them (p80). They are
  // bound to a `MidiSettings` instance when the panel has one (src/core/midi.js) and
  // hold their own value when it does not, so the items exist on the screen either way
  // and MY SETTINGS SAVE carries them (p85).
  {
    key: 'my.midiChannel',
    menu: 'MY SETTINGS',
    group: 'MIDI',
    label: 'CH',
    page: 80,
    kind: 'range',
    range: MIDI_CHANNEL_RANGE,
    factory: MIDI_CHANNEL_RANGE.min,
  },
  {
    key: 'my.midiButtonType',
    menu: 'MY SETTINGS',
    group: 'MIDI',
    label: 'BUTTON TYPE',
    page: 80,
    kind: 'enum',
    options: MIDI_BUTTON_TYPE_OPTIONS,
    factory: MIDI_BUTTON_TYPE_OPTIONS[0],
  },
  {
    key: 'my.brightnessDisplay',
    menu: 'MY SETTINGS',
    group: 'BRIGHTNESS',
    label: 'DISPLAY',
    page: 81,
    kind: 'enum',
    options: BRIGHTNESS_DISPLAY,
    factory: BRIGHTNESS_DISPLAY_DEFAULT,
  },
  {
    key: 'my.brightnessIndicator',
    menu: 'MY SETTINGS',
    group: 'BRIGHTNESS',
    label: 'INDICATOR',
    page: 81,
    kind: 'enum',
    options: BRIGHTNESS_INDICATOR,
    factory: BRIGHTNESS_INDICATOR_DEFAULT,
  },

  // -------------------------------------------------------- GENERAL SETTINGS
  // Every item of this menu is a wireless LAN item (p83) and none of it is emulable,
  // which is why each one carries the same honest reason and no `applied` path: the
  // screen prints the reason rather than a value that would mean nothing.
  {
    key: 'general.wifi',
    menu: 'GENERAL SETTINGS',
    group: 'Wi-Fi',
    label: 'Wi-Fi ON/OFF',
    page: 83,
    kind: 'enum',
    options: WIFI_ON_OFF,
    factory: 'OFF',
    emulable: false,
    reason: WIRELESS_LAN_REASON,
  },
  {
    key: 'general.wps',
    menu: 'GENERAL SETTINGS',
    group: 'Wi-Fi',
    label: 'CONNECT BY WPS',
    page: 83,
    kind: 'action',
    emulable: false,
    reason: WIRELESS_LAN_REASON,
  },
  {
    key: 'general.password',
    menu: 'GENERAL SETTINGS',
    group: 'Wi-Fi',
    label: 'CONNECT BY PASSWORD',
    page: 83,
    kind: 'enum',
    options: CONNECT_BY_PASSWORD,
    factory: 'SELECT SSID',
    emulable: false,
    reason: WIRELESS_LAN_REASON,
  },
  {
    key: 'general.wifiInformation',
    menu: 'GENERAL SETTINGS',
    group: 'Wi-Fi',
    label: 'INFORMATION',
    page: 83,
    kind: 'display',
    emulable: false,
    reason: WIRELESS_LAN_REASON,
  },
  {
    key: 'general.lanInformation',
    menu: 'GENERAL SETTINGS',
    group: 'LAN',
    label: 'INFORMATION',
    page: 83,
    kind: 'display',
    emulable: false,
    reason: WIRELESS_LAN_REASON,
  },

  // ------------------------------------------------------------- SOUND CHECK
  {
    key: 'soundCheck.source',
    menu: 'SOUND CHECK',
    group: '',
    label: 'SOURCE',
    page: 84,
    kind: 'enum',
    options: SOUND_CHECK_SOURCES,
    factory: 'NOISE',
  },
  {
    key: 'soundCheck.stereo',
    menu: 'SOUND CHECK',
    group: '',
    label: 'STEREO',
    page: 84,
    kind: 'enum',
    options: SOUND_CHECK_STEREO,
    factory: 'L+R',
  },
  {
    key: 'soundCheck.volume',
    menu: 'SOUND CHECK',
    group: '',
    label: 'VOLUME',
    page: 84,
    kind: 'range',
    range: { min: 0, max: 1, step: 1 / SOUND_CHECK_VOLUME_STEPS },
    factory: SOUND_CHECK_VOLUME_DEFAULT,
  },
  {
    key: 'soundCheck.output',
    menu: 'SOUND CHECK',
    group: '',
    label: 'OUTPUT',
    page: 84,
    kind: 'enum',
    options: SOUND_CHECK_OUTPUTS,
    factory: SOUND_CHECK_OUTPUT_DEFAULT,
  },
];

/** The item for a key, or null. */
export function settingsItem(key) {
  return SETTINGS_ITEMS.find((item) => item.key === key) ?? null;
}

/** The items of one menu, in the manual's order. */
export function settingsMenuItems(menu) {
  return SETTINGS_ITEMS.filter((item) => item.menu === menu);
}

/** True for the items that carry a value (as opposed to SAVE, LOAD and a display). */
export function isValueItem(item) {
  return item.kind === 'enum' || item.kind === 'range';
}

/** A fresh copy of every factory value, exactly as the manual's starred lists print them. */
export function factorySettings() {
  const values = {};
  for (const item of SETTINGS_ITEMS) if (isValueItem(item)) values[item.key] = item.factory;
  return values;
}

/**
 * Snap a value onto the item's own value list, or clamp it into its travel. The
 * manual prints value lists for the switch items (a MASTER OUT: ATT. of −7 dB is not
 * a position) and only a travel for BALANCE and VOLUME.
 */
export function snapToItem(item, value, fallback = item?.factory) {
  if (!item) return null;
  if (item.kind === 'range') {
    const step = item.range.step || 1;
    const stepped = Math.round((Number(value) - item.range.min) / step) * step + item.range.min;
    if (Number.isNaN(stepped)) return fallback;
    return clamp(stepped, item.range.min, item.range.max);
  }
  if (item.kind !== 'enum') return value;
  const numeric = Number(value);
  if (Number.isNaN(numeric)) {
    return item.options.find((option) => String(option).toUpperCase() === String(value).toUpperCase()) ?? fallback;
  }
  if (!Number.isFinite(numeric)) {
    return item.options.find((option) => !Number.isFinite(option)) ?? fallback;
  }
  const finite = item.options.filter(Number.isFinite);
  return finite.reduce((best, option) => (Math.abs(option - numeric) < Math.abs(best - numeric) ? option : best), finite[0]);
}

/**
 * JSON has no −∞, and two of the manual's value lists have it as a position
 * (MIC TO BOOTH ATT., p77, and TALKOVER LEVEL, p80). A store that round-trips through
 * JSON would turn it into null, so the saved copies carry it as a string.
 */
const NEGATIVE_INFINITY = '-INF';

function encodeSetting(value) {
  return typeof value === 'number' && !Number.isFinite(value) ? NEGATIVE_INFINITY : value;
}

function decodeSetting(value) {
  return value === NEGATIVE_INFINITY ? -Infinity : value;
}

/**
 * Which items already live on the mixer or the Beat FX section. A binding is what
 * makes OWNER SETTING SAVE and MY SETTINGS SAVE mean something: SAVE reads the
 * hardware's own state, and LOAD writes it back, rather than keeping a second copy of
 * a value the front panel already owns.
 */
const BINDINGS = {
  'mixer.master.att': {
    read: (mixer) => mixer.masterAttenuationDb,
    write: (mixer, value) => mixer.setMasterAttenuationDb(value),
  },
  'mixer.master.format': {
    read: (mixer) => (mixer.masterMono ? 'MONO' : 'STEREO'),
    write: (mixer, value) => mixer.setMasterFormat(value),
  },
  'booth.att': {
    read: (mixer) => mixer.boothAttenuationDb,
    write: (mixer, value) => mixer.setBoothAttenuationDb(value),
  },
  'booth.format': {
    read: (mixer) => (mixer.boothMono ? 'MONO' : 'STEREO'),
    write: (mixer, value) => mixer.setBoothFormat(value),
  },
  'booth.muteWhenMicOn': {
    read: (mixer) => (mixer.boothMuteWhenMicOn ? 'ON' : 'OFF'),
    write: (mixer, value) => mixer.setBoothMuteWhenMicOn(value === 'ON'),
  },
  'mic.phantomLock': {
    read: (mixer) => mixer.mic.phantomLock,
    write: (mixer, value) => mixer.mic.setPhantomLock(value),
  },
  // NONE is a third position rather than a state: it leaves the headphones settings
  // alone when MY SETTINGS are imported (p79), so a read reports the split the section
  // is actually in and a write is skipped for it (`applyTo`).
  proDjLink: {
    read: (mixer) => (mixer.proDjLinkOn ? 'ON' : 'OFF'),
    write: (mixer, value) => { mixer.proDjLinkOn = value === 'ON'; if (mixer.onProDjLink) mixer.onProDjLink(mixer.proDjLinkOn); },
  },
  faderStart: {
    read: (mixer) => (mixer.faderStart ? 'ON' : 'OFF'),
    write: (mixer, value) => { mixer.faderStart = value === 'ON'; },
  },
  crossfaderStart: {
    read: (mixer) => (mixer.crossfaderStart ? 'ON' : 'OFF'),
    write: (mixer, value) => { mixer.crossfaderStart = value === 'ON'; },
  },
  'my.headphonesA': {
    read: (mixer) => (mixer.headphones.A.monoSplit ? 'MONO SPLIT' : 'STEREO'),
    write: (mixer, value) => mixer.setMonoSplit('A', value === 'MONO SPLIT'),
  },
  'my.headphonesB': {
    read: (mixer) => (mixer.headphones.B.monoSplit ? 'MONO SPLIT' : 'STEREO'),
    write: (mixer, value) => mixer.setMonoSplit('B', value === 'MONO SPLIT'),
  },
  'my.beatFxQuantize': {
    read: (mixer) => (mixer.beatFx.quantize ? 'ON' : 'OFF'),
    write: (mixer, value) => mixer.beatFx.setQuantize(value === 'ON'),
  },
  'my.micLowCut': {
    read: (mixer) => (mixer.mic.lowCut ? 'ON' : 'OFF'),
    write: (mixer, value) => mixer.mic.setLowCut(value === 'ON'),
  },
  'my.micEchoBeats': {
    read: (mixer) => mixer.mic.echoBeats,
    write: (mixer, value) => mixer.mic.setEchoBeats(value),
  },
  'my.talkoverMode': {
    read: (mixer) => mixer.mic.talkoverMode,
    write: (mixer, value) => mixer.mic.setTalkoverMode(value),
  },
  'my.talkoverLevel': {
    read: (mixer) => mixer.mic.talkoverLevelDb,
    write: (mixer, value) => mixer.mic.setTalkoverLevelDb(value),
  },
};

/** The binding of an item, or null when the settings own the value themselves. */
export function settingsBinding(key) {
  return BINDINGS[key] ?? null;
}

/**
 * The mixer's settings screen as a model.
 *
 * `mixer` is optional and only the two SAVE/LOAD paths and the bindings need it; the
 * values, the store and the standby timer work without one, which is what lets the
 * model be tested on its own.
 */
export class MixerSettings {
  constructor({
    store = memoryStore(),
    mixer = null,
    // The MIDI section, when the rig has one (`src/core/midi.js` `MidiSettings`). It is
    // optional and read by shape alone: without it the two MIDI items hold their values
    // here, and with it they are the section's (manual p80).
    midi = null,
    // The two standby thresholds are constructor options so a caller can drive the
    // timer without waiting 20 minutes for it; the defaults are the manual's own.
    standbySeconds = AUTO_STANDBY_SECONDS,
    dimSeconds = STANDBY_DIM_SECONDS,
  } = {}) {
    this.store = store;
    this.mixer = mixer;
    this.midi = midi;
    this.values = factorySettings();
    // The UTILITY screen's own state: which menu is open and which item is selected
    // (manual p74: the screen shows the menu, the setting items and the page number).
    this.menu = UTILITY_MENUS[0];
    this.selected = settingsMenuItems(this.menu)[0]?.key ?? null;
    this.standby = {
      enabled: this.values.autoStandby === 'ON',
      seconds: standbySeconds,
      dimSeconds: dimSeconds,
      idle: 0,
      state: 'on', // on | dim | off (the manual's Off mode, p84)
    };
    this.soundCheck = {
      running: false, // the TAP button starts and stops the signal (p87)
      frequencyIndex: SOUND_CHECK_FREQUENCIES_HZ.indexOf(SOUND_CHECK_FREQUENCY_HZ),
    };
    this.ownerSaved = null;
    this.mySettingsSaved = null;
    // "The [MY SETTINGS] saved as [OWNER SETTING] are the default settings when you
    // turn the unit on" (p78), so a store that holds one is read at construction.
    this.loadOwnerSetting();
  }

  // ------------------------------------------------------------------- values

  /**
   * The MIDI section's two items (manual p80, p57), bound to the section when one is
   * handed in. The section's own API is used when it has one (`setChannel` and
   * `setButtonType` in `src/core/midi.js`), and its plain properties are the fallback;
   * the read is the section's report either way, so its own validation is what the
   * screen ends up showing.
   */
  midiItem(key) {
    const midi = this.midi;
    if (!midi) return null;
    if (key === 'my.midiChannel') {
      return {
        read: () => midi.channel,
        write: (value) => {
          if (typeof midi.setChannel === 'function') midi.setChannel(value);
          else midi.channel = value;
        },
      };
    }
    if (key === 'my.midiButtonType') {
      return {
        read: () => midi.buttonType,
        write: (value) => {
          if (typeof midi.setButtonType === 'function') midi.setButtonType(value);
          else midi.buttonType = value;
        },
      };
    }
    return null;
  }

  /** Hand in the MIDI section (src/core/midi.js `MidiSettings`), or null for none. */
  attachMidi(midi) {
    this.midi = midi ?? null;
    return this.midi;
  }

  get(key) {
    const item = settingsItem(key);
    if (!item) return null;
    // HEADPHONES MONO SPLIT's NONE is a property of the saved setting rather than a
    // state a headphones section can be in (p79), so it reads back as itself even
    // though the section has no such position.
    if (key.startsWith('my.headphones') && this.values[key] === 'NONE') return 'NONE';
    const midi = this.midiItem(key);
    if (midi) return midi.read();
    const binding = settingsBinding(key);
    if (binding && this.mixer) return binding.read(this.mixer);
    return isValueItem(item) ? this.values[key] : null;
  }

  /**
   * Write an item. A MIXER SETTINGS item is refused while LOCK is LOCKED (manual p78);
   * LOCK itself is writable, or the lock could never be released. An item the manual
   * prints but the rig cannot carry (`emulable: false`) refuses too, so nothing can
   * read back a value the audio path does not honour.
   */
  set(key, value) {
    const item = settingsItem(key);
    if (!item || !isValueItem(item)) return null;
    if (item.emulable === false) return this.get(key);
    if (item.menu === 'MIXER SETTINGS' && key !== 'lock' && this.locked) return this.get(key);
    const snapped = snapToItem(item, value, this.get(key));
    if (snapped === null || snapped === undefined) return this.get(key);
    const binding = settingsBinding(key);
    const midi = this.midiItem(key);
    // A NONE position is stored and not written: the manual's rule is that it leaves the
    // headphones settings alone (p79), so it must not move the section either.
    const skipped = snapped === 'NONE' && key.startsWith('my.headphones');
    if (midi) midi.write(snapped);
    else if (binding && this.mixer && !skipped) binding.write(this.mixer, snapped);
    // The model's own copy follows either way, so a snapshot or a report never shows a
    // value the front panel has already left behind. Where a section is the owner, the
    // copy is what the section reports, so its own clamping is what is kept.
    this.values[key] = midi ? midi.read() : snapped;
    if (key === 'autoStandby') this.standby.enabled = snapped === 'ON';
    return this.get(key);
  }

  /** Step an item through its value list, or its travel, in the given direction. */
  step(key, direction = 1) {
    const item = settingsItem(key);
    if (!item || !isValueItem(item)) return null;
    if (item.kind === 'range') {
      const step = item.range.step || 1;
      return this.set(key, (this.get(key) ?? item.factory) + direction * step);
    }
    const index = item.options.findIndex((option) => option === this.get(key));
    const next = (index + direction + item.options.length) % item.options.length;
    return this.set(key, item.options[next]);
  }

  // ----------------------------------------------------------- the screen state

  /** The items of one menu, in the manual's order. */
  get items() {
    return settingsMenuItems(this.menu);
  }

  /** The page a menu's own list starts on, for the screen's page number (manual p74). */
  menuPage(menu) {
    return settingsMenuItems(menu)[0]?.page ?? null;
  }

  /** The item the TIME knob's selection is on (manual p74, p75). */
  get selectedItem() {
    return settingsItem(this.selected) ?? this.items[0] ?? null;
  }

  /** Select a menu; the selection moves to its first item. */
  selectMenu(menu) {
    const named = String(menu).toUpperCase();
    if (!UTILITY_MENUS.includes(named)) return this.menu;
    this.menu = named;
    this.selected = settingsMenuItems(named)[0]?.key ?? null;
    return this.menu;
  }

  /** The TIME knob moves the selection within the menu (manual p75). */
  selectItem(key) {
    const item = settingsItem(key);
    if (!item || item.menu !== this.menu) return this.selected;
    this.selected = key;
    return this.selected;
  }

  /** Step the selection by an offset, wrapping at the ends of the menu. */
  stepSelection(direction = 1) {
    const items = this.items;
    if (items.length === 0) return null;
    const index = items.findIndex((item) => item.key === this.selected);
    const next = (index + direction + items.length) % items.length;
    this.selected = items[next].key;
    return this.selected;
  }

  // --------------------------------------------------------------------- LOCK

  get lock() {
    return this.get('lock');
  }

  get locked() {
    return this.lock === 'LOCKED';
  }

  // -------------------------------------------------------------- sound check

  /**
   * SOUND CHECK (manual p84, p87). TAP starts and stops the signal; SOURCE picks white
   * noise or a sine, STEREO picks the channel, VOLUME the level and OUTPUT where it
   * goes.
   */
  toggleSoundCheck() {
    this.soundCheck.running = !this.soundCheck.running;
    return this.soundCheck.running;
  }

  setSoundCheckRunning(on) {
    this.soundCheck.running = Boolean(on);
    return this.soundCheck.running;
  }

  get soundCheckFrequencyHz() {
    return SOUND_CHECK_FREQUENCIES_HZ[this.soundCheck.frequencyIndex] ?? SOUND_CHECK_FREQUENCY_HZ;
  }

  /** The X-PAD sets the frequency (manual p84): its travel walks the ladder. */
  setSoundCheckXpad(position) {
    const ratio = clamp(position, 0, 1);
    this.soundCheck.frequencyIndex = Math.round(ratio * (SOUND_CHECK_FREQUENCIES_HZ.length - 1));
    return this.soundCheckFrequencyHz;
  }

  get soundCheckXpadPosition() {
    return this.soundCheck.frequencyIndex / Math.max(1, SOUND_CHECK_FREQUENCIES_HZ.length - 1);
  }

  setSoundCheckFrequency(hz) {
    const index = SOUND_CHECK_FREQUENCIES_HZ.indexOf(Number(hz));
    if (index >= 0) this.soundCheck.frequencyIndex = index;
    return this.soundCheckFrequencyHz;
  }

  /** VOLUME as the gain the graph applies. */
  get soundCheckVolumeGain() {
    return clamp(this.get('soundCheck.volume') ?? 0, 0, 1);
  }

  /** STEREO: which channel carries the signal (manual p84). */
  soundCheckChannels() {
    const stereo = this.get('soundCheck.stereo');
    return {
      left: stereo === 'R' ? 0 : 1,
      right: stereo === 'L' ? 0 : 1,
    };
  }

  /** OUTPUT: where the signal goes (manual p84, and the screen figure on p87). */
  soundCheckSends() {
    const output = this.get('soundCheck.output');
    return {
      master: output === 'MASTER' || output === 'MASTER + BOOTH' ? 1 : 0,
      booth: output === 'BOOTH' || output === 'MASTER + BOOTH' ? 1 : 0,
    };
  }

  // -------------------------------------------------------- master output items

  /**
   * BALANCE (manual p76) as the gain pair the graph applies to the two sides of the
   * master output. The manual prints the value list and not a law: a balance
   * attenuates the side it is turned away from and leaves the other at unity, which is
   * what this does — 0 is unity on both sides. The manual's own asymmetry falls out of
   * the numbers: at L128 the right side is silent and at R127 the left side is 1/128.
   */
  balanceGains() {
    const balance = this.get('mixer.balance') ?? 0;
    if (balance === 0) return { left: 1, right: 1 };
    if (balance < 0) return { left: 1, right: clamp(1 + balance / 128, 0, 1) };
    return { left: clamp(1 - balance / 128, 0, 1), right: 1 };
  }

  /**
   * DIGITAL MASTER OUT: REFERENCE LEVEL (manual p76) as a gain. The manual says what
   * the value means — the output level at which the master level indicator lights
   * 0 dB — and prints no transfer, so the model takes the value relative to the
   * factory −21 dBFS, which makes the factory position unity: a reference closer to
   * 0 dBFS means the same meter reading puts more signal out of the terminal, and the
   * manual's warning that the sound may distort before the indicator shows the
   * maximum level is that headroom being spent.
   */
  get digitalReferenceGain() {
    const reference = this.get('digital.reference') ?? DIGITAL_REFERENCE_DEFAULT_DBFS;
    return dbToGain(reference - DIGITAL_REFERENCE_DEFAULT_DBFS);
  }

  get digitalMasterMono() {
    return this.get('digital.format') === 'MONO';
  }

  get digitalLimiterOn() {
    return this.get('digital.peakLimiter') === 'ON';
  }

  // --------------------------------------------------------------- brightness

  /** BRIGHTNESS DISPLAY (manual p81) as the fraction the panel writes into CSS. */
  get displayBrightness() {
    return DISPLAY_BRIGHTNESS_LEVELS[this.get('my.brightnessDisplay')] ?? 1;
  }

  /** BRIGHTNESS DISPLAY's WHITE value: the display's white theme (manual p81). */
  get displayWhite() {
    return this.get('my.brightnessDisplay') === 'WHITE';
  }

  /** BRIGHTNESS INDICATOR (manual p81) as the fraction the panel writes into CSS. */
  get indicatorBrightness() {
    return INDICATOR_BRIGHTNESS_LEVELS[this.get('my.brightnessIndicator')] ?? 1;
  }

  // ------------------------------------------------------------------ standby

  /**
   * POWER MANAGEMENT (manual p78, p84). The manual: "When [POWER MANAGEMENT] is set to [ON],
   * the unit enters standby mode after 20 minutes without ..." - no audio signals input
   * to the channels and no PRO DJ LINK connection - and the QUANTIZE/UTILITY (WAKE UP)
   * button exits it. The 20 minutes is the manual's; the step ahead of it that dims the
   * panel is the model's. The model
   * takes the measured input level as its first condition and dims ahead of Off mode,
   * which is the one threshold the manual does not print.
   *
   * The rig's decks are patched straight into the mixer's channels rather than over a
   * PRO DJ LINK network connection, so the manual's second condition holds while the
   * first does not: it is the channel audio that keeps the unit awake, and any
   * operation resets the timer.
   */
  advance(dt, { input = 0 } = {}) {
    if (!this.standby.enabled) {
      this.standby.idle = 0;
      this.standby.state = 'on';
      return this.standby.state;
    }
    if (input > STANDBY_INPUT_GATE) return this.noteActivity();
    this.standby.idle += Math.max(0, Number(dt) || 0);
    if (this.standby.idle >= this.standby.seconds) this.standby.state = 'off';
    else if (this.standby.idle >= this.standby.dimSeconds) this.standby.state = 'dim';
    else this.standby.state = 'on';
    return this.standby.state;
  }

  /** Any operation restores the panel and restarts the idle timer (manual p84). */
  noteActivity() {
    this.standby.idle = 0;
    this.standby.state = 'on';
    return this.standby.state;
  }

  /** The QUANTIZE/UTILITY (WAKE UP) button's other half (manual p47 item 5, p84). */
  wake() {
    return this.noteActivity();
  }

  get standbyState() {
    return this.standby.state;
  }

  get dimmed() {
    return this.standby.state === 'dim';
  }

  get asleep() {
    return this.standby.state === 'off';
  }

  /** Seconds left before Off mode, for the screen's countdown. */
  get standbySecondsLeft() {
    return Math.max(0, this.standby.seconds - this.standby.idle);
  }

  // --------------------------------------------------------- save and restore

  /**
   * Read the state the tree covers out of the mixer — what SAVE writes (manual p78,
   * p85). Items with no binding keep the value they hold here.
   */
  syncFrom(mixer = this.mixer) {
    if (!mixer && !this.midi) return this.values;
    for (const item of SETTINGS_ITEMS) {
      if (!isValueItem(item)) continue;
      // The MIDI section owns its two items, so a read is its report (manual p80).
      const midi = this.midiItem(item.key);
      if (midi) {
        this.values[item.key] = midi.read();
        continue;
      }
      if (!mixer) continue;
      const binding = settingsBinding(item.key);
      if (!binding) continue;
      // HEADPHONES MONO SPLIT's NONE is not a state a headphones section can be in —
      // it means "the headphones settings doesn't change when MY SETTINGS are
      // imported" (p79) — so a read that finds NONE leaves it alone rather than
      // replacing it with the position the section happens to be in.
      if (item.key.startsWith('my.headphones') && this.values[item.key] === 'NONE') continue;
      this.values[item.key] = binding.read(mixer);
    }
    return this.values;
  }

  /**
   * Write the settings back into the mixer — what LOAD calls up (manual p78, p86).
   *
   * A LOAD is not the operation LOCK guards: the manual locks the changing of MIXER
   * SETTINGS (p78), while a LOAD calls up settings the unit already holds, so it
   * writes through the binding rather than through `set`. HEADPHONES MONO SPLIT's NONE
   * is skipped, which is the manual's own rule (p79).
   */
  applyTo(mixer = this.mixer, { skipNone = true } = {}) {
    if (!mixer && !this.midi) return this.values;
    for (const item of SETTINGS_ITEMS) {
      if (!isValueItem(item)) continue;
      const value = this.values[item.key];
      // The MIDI section's two items go back to the section (manual p80).
      const midi = this.midiItem(item.key);
      if (midi) {
        midi.write(value);
        this.values[item.key] = midi.read();
        continue;
      }
      if (!mixer) continue;
      const binding = settingsBinding(item.key);
      if (!binding) continue;
      if (skipNone && value === 'NONE' && item.key.startsWith('my.headphones')) continue;
      binding.write(mixer, value);
    }
    return this.values;
  }

  /**
   * A copy of the values, ready for a store. `menu` narrows it to one UTILITY menu:
   * OWNER SETTING SAVE writes MIXER SETTINGS and MY SETTINGS together (p78) and MY
   * SETTINGS SAVE writes that menu alone (p85). The per-effect Beat FX items are not
   * part of either — LOAD/STORE BEAT FX SETTING owns them (p79).
   */
  snapshot(menus = ['MIXER SETTINGS', 'MY SETTINGS']) {
    const wanted = Array.isArray(menus) ? menus : [menus];
    const saved = {};
    for (const item of SETTINGS_ITEMS) {
      if (!isValueItem(item) || !wanted.includes(item.menu)) continue;
      saved[item.key] = encodeSetting(this.values[item.key]);
    }
    return saved;
  }

  /** Write a saved copy back over the values, snapping each one onto its own list. */
  applySnapshot(saved) {
    if (!saved || typeof saved !== 'object') return null;
    for (const [key, value] of Object.entries(saved)) {
      const item = settingsItem(key);
      if (!item || !isValueItem(item)) continue;
      this.values[key] = snapToItem(item, decodeSetting(value));
      if (key === 'autoStandby') this.standby.enabled = this.values[key] === 'ON';
    }
    return this.values;
  }

  /** Hand the model a different store (the page's localStorage wrapper, say). */
  setStore(store) {
    if (store && typeof store.read === 'function' && typeof store.write === 'function') this.store = store;
    return this.store;
  }

  /**
   * A store that throws — a blocked or full localStorage, a private-mode window — must
   * not take the mixer down with it: what is lost is only what was remembered, which is
   * the same bargain `browserStore` in `src/ui/app.js` makes.
   */
  readStore(key) {
    try {
      return this.store.read(key);
    } catch {
      return null;
    }
  }

  writeStore(key, value) {
    try {
      this.store.write(key, value);
    } catch {
      // Nothing to do: the settings stay in memory.
    }
    return value;
  }

  /** OWNER SETTING → SAVE (manual p78). */
  saveOwnerSetting() {
    this.syncFrom();
    const saved = this.snapshot();
    this.writeStore(SETTINGS_STORE_KEYS.owner, saved);
    this.ownerSaved = saved;
    return saved;
  }

  /** OWNER SETTING → LOAD (manual p78); null when nothing has been saved. */
  loadOwnerSetting() {
    const saved = this.readStore(SETTINGS_STORE_KEYS.owner);
    if (!saved) return null;
    this.applySnapshot(saved);
    this.applyTo();
    this.ownerSaved = saved;
    return saved;
  }

  /** MY SETTINGS SAVE (manual p79, p85): the MY SETTINGS menu alone. */
  saveMySettings() {
    this.syncFrom();
    const saved = this.snapshot('MY SETTINGS');
    this.writeStore(SETTINGS_STORE_KEYS.mySettings, saved);
    this.mySettingsSaved = saved;
    return saved;
  }

  /** MY SETTINGS LOAD (manual p79, p86); null when nothing has been saved. */
  loadMySettings() {
    const saved = this.readStore(SETTINGS_STORE_KEYS.mySettings);
    if (!saved) return null;
    this.applySnapshot(saved);
    this.applyTo();
    this.mySettingsSaved = saved;
    return saved;
  }

  /**
   * FACTORY RESET (manual p88): the factory settings are restored and the unit's saved
   * OWNER SETTING goes with them. The manual prints the procedure — a power button held
   * with the QUANTIZE/UTILITY (WAKE UP) button and a [YES] confirmed with TAP (p88) — and
   * not whether the saved OWNER SETTING survives it; the model drops it because the saved
   * copy is the power-on default (p78), so keeping it would undo the reset at the next
   * boot. The MY SETTINGS copy goes with it for the same reason.
   */
  factoryReset() {
    this.reset();
    this.writeStore(SETTINGS_STORE_KEYS.owner, null);
    this.writeStore(SETTINGS_STORE_KEYS.mySettings, null);
    this.ownerSaved = null;
    this.mySettingsSaved = null;
    this.applyTo();
    return this.values;
  }

  /**
   * Restore every factory value exactly as the manual's starred lists print them. The
   * bound items are pushed back into the mixer, so the front panel and the screen agree
   * after the reset.
   */
  reset() {
    this.values = factorySettings();
    this.standby.enabled = this.values.autoStandby === 'ON';
    this.soundCheck.running = false;
    this.soundCheck.frequencyIndex = SOUND_CHECK_FREQUENCIES_HZ.indexOf(SOUND_CHECK_FREQUENCY_HZ);
    this.menu = UTILITY_MENUS[0];
    this.selected = settingsMenuItems(this.menu)[0]?.key ?? null;
    this.noteActivity();
    return this.values;
  }

  toJSON() {
    return {
      menu: this.menu,
      selected: this.selected,
      lock: this.lock,
      locked: this.locked,
      standby: { ...this.standby },
      soundCheck: {
        running: this.soundCheck.running,
        frequencyHz: this.soundCheckFrequencyHz,
        source: this.get('soundCheck.source'),
        stereo: this.get('soundCheck.stereo'),
        output: this.get('soundCheck.output'),
        volume: this.get('soundCheck.volume'),
      },
      balance: { value: this.get('mixer.balance'), ...this.balanceGains() },
      digitalMasterOut: {
        referenceDb: this.get('digital.reference'),
        referenceGain: this.digitalReferenceGain,
        samplingRateKhz: this.get('digital.samplingRate'),
        samplingRateEmulable: false,
        peakLimiter: this.get('digital.peakLimiter'),
        format: this.get('digital.format'),
      },
      brightness: {
        display: this.get('my.brightnessDisplay'),
        displayLevel: this.displayBrightness,
        indicator: this.get('my.brightnessIndicator'),
        indicatorLevel: this.indicatorBrightness,
      },
      midi: {
        channel: this.get('my.midiChannel'),
        buttonType: this.get('my.midiButtonType'),
        section: Boolean(this.midi),
      },
      values: { ...this.values },
    };
  }
}
