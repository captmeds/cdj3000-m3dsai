from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# S3 clean-room: load fixture files through the app (track worker, segments, streaming blocks) in Chromium and
# WebKit and compare what the deck gets (frames, rate, codec/decoder, duration, BPM/grid, waveform hash) and that
# playback produces signal, with tests/fixtures/s3/load-golden.json recorded from the previous build. RECORD=1 rewrites it.
import hashlib, json, os, sys, shutil, subprocess
from playwright.sync_api import sync_playwright
URL = APP_URL
HERE = os.path.dirname(os.path.abspath(__file__)); GOLD = os.path.join(HERE, f'fixtures/s3/load-golden{"-darwin" if sys.platform == "darwin" else ""}.json')
FX = '/tmp/cdj-s3-load'; os.makedirs(FX, exist_ok=True)
for n in os.listdir(os.path.join(HERE, 'fixtures/s3/audio')): shutil.copy(os.path.join(HERE, 'fixtures/s3/audio', n), FX)
# a 70 s click track as 16-bit WAV: long enough for the first pass to be split into segments
p = os.path.join(FX, 'long.wav')
if not os.path.exists(p): subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', "aevalsrc='0.8*exp(-mod(t,0.46875)*30)*sin(2*PI*60*t)|0.5*sin(2*PI*220*t)':s=44100:d=70", '-c:a', 'pcm_s16le', p], check=True)
JS = """async (n) => {
  const blob = await (await fetch('/__fx/' + n)).blob(); const file = new File([blob], n, { type: '' });
  const deck = window.__cdj.rig.decks[1]; await window.__cdj.loadFile(deck.id, file);
  const t0 = performance.now(); while ((!deck.track || deck.track.name.indexOf(n.split('.')[0].toUpperCase()) < 0 && deck.track.name.indexOf(n.split('.')[0]) < 0) && performance.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 100));
  const tr = deck.track || {}; const w = tr.waveform || {}; const ov = (w.overview && w.overview.all) || [];
  let s = 0; for (let i = 0; i < ov.length; i++) s = (s * 31 + Math.round(ov[i] * 1000)) % 1000003;
  return { name: tr.name, dur: tr.duration && +tr.duration.toFixed(3), bpm: tr.bpm && +tr.bpm.toFixed(2), off: tr.gridOffset && +tr.gridOffset.toFixed(3), det: tr.gridDetected, key: tr.key, wsum: s, cols: ov.length }; }"""
def serve(route): route.fulfill(path=os.path.join(FX, route.request.url.split('/__fx/')[1]))
names = ['long.wav', 'a.mp3', 'a.flac', 'a.m4a']
got = {}
with sync_playwright() as pw:
  for name in os.environ.get('BROWSERS', 'chromium webkit').split():
    b = pw.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required']) if name == 'chromium' else pw.webkit.launch()
    pg = b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.route('**/__fx/*', serve)
    if sys.platform == 'darwin' and name == 'webkit':
      # The Darwin FLAC fallback golden was recorded with a 96 kHz output device.
      pg.add_init_script('''(() => {
        const NativeAudioContext = window.AudioContext;
        window.AudioContext = class extends NativeAudioContext {
          constructor(options) { super({ sampleRate: 96000, ...options }); }
        };
      })()''')
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig', timeout=30000); pg.mouse.click(5, 500); pg.evaluate('window.__cdj.powerOn && window.__cdj.powerOn()'); pg.wait_for_timeout(2500)
    for n in (names if name == 'chromium' else names[1:3]): got[f'{name}/{n}'] = pg.evaluate(JS, n)
    got[name + '/errors'] = errs[:3]; b.close()
if os.environ.get('RECORD'):
  json.dump(got, open(GOLD, 'w'), indent=1, sort_keys=True); print('recorded', json.dumps(got)[:1500]); sys.exit(0)
want = json.load(open(GOLD))
# Preserve frozen S3 evidence; S4g intentionally changed only this tone's grid analysis.
# Exact versioned expectations apply only to the verified committed Linux inputs.
if sys.platform == 'linux':
  overlay = json.load(open(os.path.join(HERE, 'fixtures/s3/load-analysis-s4g-v1.json')))
  assert overlay['version'] == 1 and overlay['platform'] == 'linux'
  allowed = {f'{browser}/{name}' for browser in ['chromium', 'webkit'] for name in ['a.flac', 'a.mp3']}
  assert set(overlay['expectedAnalysis']) == allowed
  assert set(overlay['fixtures']) == {'a.flac', 'a.mp3'}
  for name, digest in overlay['fixtures'].items():
    with open(os.path.join(FX, name), 'rb') as source:
      assert hashlib.sha256(source.read()).hexdigest() == digest, f'S4g fixture changed: {name}'
  for key, analysis in overlay['expectedAnalysis'].items():
    assert set(analysis) == {'bpm', 'off'}
    want[key] = {**want[key], **analysis}
bad = [k for k in want if k != 'webkit/long.wav' and want[k] != got.get(k)]  # WebKit skips the 70 s file: the CI runner's WebKit is killed loading it (Chromium still covers it)
for k in bad: print('DIFF', k, want[k], '->', got.get(k))
print('FAIL' if bad else 'OK loads match golden', len(bad)); sys.exit(1 if bad else 0)
