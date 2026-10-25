from navigation_support import open_navigation
from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# MIDI MAP mode (Ableton-style): mocked Web MIDI in Chromium, no Web MIDI in WebKit.
from playwright.sync_api import sync_playwright
import fixture_tracks
import sys
import os
URL=os.environ.get('CDJ_URL',APP_URL)
MOCK = """
(() => {
  const listeners = [];
  const input = { name: 'Mock Ctrl', onmidimessage: null };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = () => Promise.resolve(access);
  window.__mockMidi = (bytes) => input.onmidimessage && input.onmidimessage({ data: new Uint8Array(bytes) });
})();
"""
NOMIDI = "try { delete Navigator.prototype.requestMIDIAccess; } catch (e) {} try { Object.defineProperty(navigator,'requestMIDIAccess',{value:undefined}); } catch (e) {}"
fails = []
def check(cond, msg):
  print(('ok ' if cond else 'FAIL ') + msg)
  if not cond: fails.append(msg)
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script(MOCK if name == 'chromium' else NOMIDI)
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.wait_for_timeout(1200)
    if name == 'chromium':
      pg.evaluate("async()=>{await __cdj.efxLink.connect();__cdj.hardware.selectInput('Mock Ctrl')}")
    open_navigation(pg,pg.locator('#midimap-toggle')).click()
    check(pg.evaluate("document.body.classList.contains('midi-map-mode')"), f'{name}: map mode on')
    n = pg.evaluate("document.querySelectorAll('[data-midi-scope] .midi-mappable').length")
    check(n > 80, f'{name}: {n} mappable controls overlaid')
    scopes = pg.evaluate("[...new Set([...document.querySelectorAll('[data-midi-scope] .midi-mappable')].map(n=>n.closest('[data-midi-scope]').dataset.midiScope))]")
    check(set(scopes) >= {'deckA', 'deckB', 'mixer'}, f'{name}: scopes {scopes}')
    # pick the channel 1 fader-ish control: first mixer fader handle
    fid = pg.evaluate("(() => { const n=[...document.querySelectorAll('[data-midi-scope=mixer] .midi-mappable')].find(n=>n.__midi.kind==='fader'); n.scrollIntoView(); return n.dataset.midiId; })()")
    pg.evaluate("id => { const n=document.querySelector(`[data-midi-id=\"${id}\"]`); n.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0})); }", fid)
    check(pg.evaluate("window.__cdj.midiMapMode.learn.selected") == fid, f'{name}: click selects {fid}')
    check(pg.locator('.midi-map-panel').is_visible(), f'{name}: panel visible')
    status = pg.locator('.midi-map-panel .mmp-status').inner_text()
    if name == 'chromium':
      check('Mock Ctrl' in status, f'{name}: device listed ({status[:60]})')
      before = pg.evaluate("id => document.querySelector(`[data-midi-id=\"${id}\"]`).__midi.norm", fid)
      pg.evaluate("window.__mockMidi([0xb0, 7, 3])")
      lab = pg.evaluate("id => document.querySelector(`[data-midi-id=\"${id}\"] .midi-ovl`).textContent", fid)
      check(lab == 'CC 7 ch1', f'{name}: overlay label {lab}')
      open_navigation(pg,pg.locator('#midimap-toggle')).click()
      pg.evaluate("id => document.querySelector(`[data-midi-id=\"${id}\"]`).__midi.setNorm(0.3)", fid)
      pg.evaluate("window.__mockMidi([0xb0,7,120])")
      held = pg.evaluate("id => document.querySelector(`[data-midi-id=\"${id}\"]`).__midi.norm", fid)
      check(abs(held-0.3) < 0.01, f'{name}: soft takeover holds ({held:.2f})')
      pg.evaluate("() => { for (let x=30;x<=127;x++) window.__mockMidi([0xb0,7,x]); }")
      after = pg.evaluate("id => document.querySelector(`[data-midi-id=\"${id}\"]`).__midi.norm", fid)
      model = pg.evaluate("window.__cdj.rig.mixer.channels.map(c=>c.fader)")
      check(after > 0.99 and max(model) > 0.99, f'{name}: CC drives fader 0.30->{after:.2f}, model {model}')
      # button via note: deck A PLAY-ish button
      open_navigation(pg,pg.locator('#midimap-toggle')).click()
      bid = pg.evaluate("(() => { const n=[...document.querySelectorAll('[data-midi-scope=deckA] .midi-mappable')].find(n=>n.__midi.kind==='button'); return n.dataset.midiId; })()")
      pg.evaluate("id => window.__cdj.midiMapMode.select(id)", bid)
      pg.evaluate("window.__mockMidi([0x90, 36, 127])")
      check(pg.evaluate("id => window.__cdj.midiMapMode.learn.labelFor(id)", bid) == 'NOTE 36 ch1', f'{name}: note -> button')
      jid = pg.evaluate("document.querySelector('[data-midi-scope=deckB] .jog-mappable, [data-midi-scope=deckB] .midi-mappable[data-midi-id*=\"|jog|\"]').dataset.midiId")
      pg.evaluate("id => window.__cdj.midiMapMode.select(id)", jid)
      pg.evaluate("window.__mockMidi([0xb1, 16, 1])")
      check(pg.evaluate("id => window.__cdj.midiMapMode.learn.bindingsFor(id)[0].binding.mode", jid) == 'relative', f'{name}: jog relative')
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/midimap-chromium.png')
      # Delete clears
      pg.evaluate("id => window.__cdj.midiMapMode.select(id)", bid); pg.keyboard.press('Delete')
      check(pg.evaluate("id => window.__cdj.midiMapMode.learn.labelFor(id)", bid) == '', f'{name}: Delete clears')
      # right click clears
      pg.evaluate("id => document.querySelector(`[data-midi-id=\"${id}\"]`).dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:2}))", jid)
      check(pg.evaluate("id => window.__cdj.midiMapMode.learn.labelFor(id)", jid) == '', f'{name}: right-click clears')
      # persisted per device + MY SETTINGS
      check('Mock Ctrl' in pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('cdj:midilearn:devices')))"), f'{name}: stored per device')
      check('midiMap' in pg.evaluate("window.__cdj.settingsFile.build()"), f'{name}: in MY SETTINGS file')
    else:
      check('no Web MIDI' in status, f'{name}: graceful no-MIDI message')
      pg.evaluate("id => window.__cdj.midiMapMode.select(id)", fid)
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    check(not pg.evaluate("document.body.classList.contains('midi-map-mode')"), f'{name}: Esc leaves map mode')
    check(pg.locator('.midi-ovl').count() == 0, f'{name}: overlays removed')
    check(not errs, f'{name}: no page errors {errs[:2]}')
    ctx.close(); b.close()
print('FAILED' if fails else 'ALL OK', fails); sys.exit(1 if fails else 0)
