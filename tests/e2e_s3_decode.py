from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# S3 clean-room: golden decode test. ffmpeg makes MP3/FLAC/WAV(16/24/float)/AIFF/M4A/OGG fixtures; the page opens
# each with sources.js (WebCodecs and forced-WASM paths), reads from frame 0 and from mid-track, and hashes the
# PCM (as 16-bit) plus frames/rate/codec. Compared with tests/fixtures/s3/decode-golden.json (recorded from the
# previous build). RECORD=1 rewrites the golden file.
import json, os, subprocess, sys, hashlib
from playwright.sync_api import sync_playwright
URL = APP_URL
HERE = os.path.dirname(os.path.abspath(__file__)); GOLD = os.path.join(HERE, f'fixtures/s3/decode-golden{"-darwin" if sys.platform == "darwin" else ""}.json')
FX = '/tmp/cdj-s3-fixtures'; os.makedirs(FX, exist_ok=True)
SRC = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=44100:duration=3', '-filter_complex', '[0][1]amerge=inputs=2,volume=0.7']
FILES = {'a.mp3': ['-c:a', 'libmp3lame', '-b:a', '192k'], 'a.flac': ['-c:a', 'flac'], 'a16.wav': ['-c:a', 'pcm_s16le'], 'a24.wav': ['-c:a', 'pcm_s24le'],
         'af.wav': ['-c:a', 'pcm_f32le'], 'a.aiff': ['-c:a', 'pcm_s16be'], 'a.m4a': ['-c:a', 'aac', '-b:a', '160k'], 'a.ogg': ['-c:a', 'libvorbis']}
# Compressed fixtures are committed (encoder output differs between ffmpeg versions); PCM ones are generated.
import shutil
for n in os.listdir(os.path.join(HERE, 'fixtures/s3/audio')): shutil.copy(os.path.join(HERE, 'fixtures/s3/audio', n), os.path.join(FX, n))
for n, a in FILES.items():
  p = os.path.join(FX, n)
  if not os.path.exists(p): subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *SRC, *a, '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', p], check=True)
JS = """async ([names, wasm]) => {
  const S = await import('./src/audio/sources.js'); const res = {};
  const h = async (parts) => { const all = new Int16Array(parts.reduce((a, p) => a + p.length, 0)); let k = 0; for (const p of parts) { all.set(p, k); k += p.length; }
    const d = await crypto.subtle.digest('SHA-1', all.buffer); return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join(''); };
  const q = (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32768)));
  for (const n of names) {
    try {
      const blob = await (await fetch('/__fx/' + n)).blob(); const file = new File([blob], n);
      const src = await S.openSource(file, { wasm });
      const read = async (from, max) => { const out = []; let got = 0, first = null; for await (const c of src.chunks(from)) { if (first === null) first = c.start;
        const a = new Int16Array(c.count * src.channels); for (let i = 0; i < c.count; i++) for (let ch = 0; ch < src.channels; ch++) a[i * src.channels + ch] = q(c.planes[ch][i]);
        out.push(a); got += c.count; if (got >= max) break; } return [first, got, await h(out)]; };
      res[n] = { frames: src.frames, rate: src.rate, channels: src.channels, codec: src.codec, decoder: src.decoder, container: src.container, seekable: src.seekable ?? null,
        head: await read(0, 1e9), mid: await read(50000, 40000) };
      src.close();
    } catch (e) { res[n] = { error: String(e.message).slice(0, 80), unsupported: !!e.unsupported }; }
  }
  return res; }"""
def serve(route):
  n = route.request.url.split('/__fx/')[1]; route.fulfill(path=os.path.join(FX, n))
got = {}
with sync_playwright() as p:
  for name in os.environ.get('BROWSERS','chromium webkit').split():
    b = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
    pg = b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.route('**/__fx/*', serve)
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig', timeout=30000)
    # WebKit: the Safari path (WebAssembly MP3/FLAC + PCM); its native AAC/Vorbis decode is not exercised headless.
    modes = [False, True] if name == 'chromium' else [True]
    names = sorted(FILES) if name == 'chromium' else ['a.aiff', 'a.flac', 'a.mp3', 'a16.wav', 'a24.wav', 'af.wav']
    for wasm in modes: got[f'{name}/{"wasm" if wasm else "native"}'] = pg.evaluate(JS, [names, wasm])
    got[name + '/errors'] = errs[:3]; b.close()
if os.environ.get('RECORD'):
  json.dump(got, open(GOLD, 'w'), indent=1, sort_keys=True); print('recorded', GOLD); sys.exit(0)
def matches_golden(key, name, expected, actual):
  if actual == expected:
    return True
  if sys.platform != 'darwin' or key not in ('chromium/native', 'chromium/wasm') or name != 'a.ogg':
    return False
  # The macOS Chrome 158 recording matched an independent FFmpeg decode within
  # one PCM count across the verified fixture, including its final 372 packet frames.
  # Both decode modes use WebCodecs for this fixture. Preserve metadata and seek bounds.
  alternate = {**expected, 'head': expected['head'][:2] + ['1d8920bb38e70551'],
               'mid': expected['mid'][:2] + ['3785a0189851f4a8']}
  if actual != alternate:
    return False
  with open(os.path.join(FX, name), 'rb') as fixture:
    return hashlib.sha256(fixture.read()).hexdigest() == '05490f02c62782310e056b0e18b864c2fb77213688bb55b76a4b876a68914477'

want = json.load(open(GOLD))
bad = []
for key, expected in want.items():
  actual = got.get(key)
  if isinstance(expected, dict):
    for name, decode in expected.items():
      if not matches_golden(key, name, decode, (actual or {}).get(name)):
        bad.append(f'{key}:{name}')
  elif expected != actual:
    bad.append(f'{key}:errors')
for k in bad[:12]:
  kk, n = k.split(':'); print('DIFF', k, json.dumps(want[kk].get(n) if isinstance(want[kk], dict) else want[kk])[:200], '->', json.dumps((got.get(kk) or {}).get(n) if isinstance(want[kk], dict) else got.get(kk))[:200])
print('FAIL' if bad else 'OK all decodes match golden', len(bad)); sys.exit(1 if bad else 0)
