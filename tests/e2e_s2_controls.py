from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# S2 clean-room: control kit + fit/quality/diagnostics HUD spec checks in Chromium and WebKit.
import sys
from playwright.sync_api import sync_playwright
URL = (APP_URL + '?debug')
JS = """async () => {
  const C = await import('./src/ui/controls.js'); const out = {};
  const k = C.createKnob({ label: 'T', min: -1, max: 1, value: 0, onInput: (v) => out.kin = v }); document.body.append(k.root);
  out.k0 = k.root.querySelector('.knob-pointer').style.transform; k.root.__midi.setNorm(1); out.k1 = [k.value, k.root.querySelector('.knob-pointer').style.transform];
  k.root.querySelector('.knob-dial').dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true })); out.kw = +k.value.toFixed(4);
  k.root.querySelector('.knob-dial').dispatchEvent(new MouseEvent('dblclick')); out.kd = k.value;
  const turns = []; const r = C.createRotary({ onTurn: (n) => turns.push(n), onPress: () => turns.push('p') }); document.body.append(r.root);
  r.root.querySelector('.rotary-dial').dispatchEvent(new WheelEvent('wheel', { deltaY: -3, cancelable: true })); r.step(2); r.root.__midi.nudge(20); r.root.__midi.press(); out.turns = turns;
  const f = C.createFader({ min: -1, max: 1, center: true }); document.body.append(f.root); f.root.__midi.setNorm(0.503); out.f = f.value; f.root.__midi.setNorm(0.9); out.f2 = +f.value.toFixed(3);
  const s = C.createSlider({ start: 10, travel: 100, min: 0, max: 1, value: 0.5, reverse: true, detent: 0.5, ticks: 8, legend: 'X' }); document.body.append(s.root);
  out.s = [s.root.querySelector('.slider-cap').style.top, s.root.querySelectorAll('.slider-tick').length, s.root.querySelectorAll('.slider-tick.long').length];
  s.root.__midi.setNorm(0.502); out.s2 = s.value; s.set(1); out.s3 = s.root.querySelector('.slider-cap').style.top;
  const b = C.createButton({ label: 'PLAY', toggle: true, onClick: () => out.bc = (out.bc || 0) + 1 }); b.root.__midi.press(); b.root.__midi.release(); out.b = [b.led, out.bc];
  const m = C.meterBar(); m.set(0.5); out.m = [m.root.querySelectorAll('.lit').length, m.root.querySelectorAll('.hot').length];
  out.diag = !!document.querySelector('.diag.open') && document.querySelector('.diag-body').textContent.startsWith('FPS');
  out.stage = getComputedStyle(document.querySelector('.stage') || document.body).transform !== 'none';
  return out; }"""
WANT = {'k0': 'rotate(0deg)', 'k1': [1, 'rotate(140deg)'], 'kw': 0.96, 'kd': 0, 'turns': [-1, 2, 8, 'p'], 'f': 0, 'f2': 0.8,
        's': ['60px', 9, 3], 's2': 0.5, 's3': '10px', 'b': [True, 1], 'm': [6, 2], 'diag': True, 'stage': True}
bad = 0
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
    pg = b.new_page(viewport={'width': 1440, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig', timeout=30000); pg.wait_for_timeout(800)
    got = pg.evaluate(JS); diff = {k: (got.get(k), v) for k, v in WANT.items() if got.get(k) != v}
    print(name, 'OK' if not diff and not errs else 'FAIL', diff, errs[:2]); bad += bool(diff or errs); b.close()
sys.exit(1 if bad else 0)
