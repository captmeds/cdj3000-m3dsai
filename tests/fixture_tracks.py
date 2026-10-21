"""Test-only tracks for the browser tests. The app ships no tracks (decks start empty),
so tests that need music load two synthesized WAVs (128 and 126 BPM, rendered by node from
tests/fixtures/synth-track.js, never deployed) through window.__cdj.loadFile. The bytes are
passed in directly (no blob: module import, which the Worker's CSP refuses)."""
import base64, os, subprocess, tempfile
_HERE = os.path.dirname(os.path.abspath(__file__))
_DIR = os.path.join(tempfile.gettempdir(), 'cdj-fixture-tracks')
_JS = r"""async ([files]) => {
  const decks = window.__cdj.rig.decks;
  for (let i = 0; i < decks.length; i++) {
    if (decks[i].loaded) continue;
    const [name, b64] = files[i % files.length];
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
    await window.__cdj.loadFile(decks[i].id, new File([u8], name, { type: 'audio/wav' }));
  }
  return decks.map((d) => d.loaded);
}"""
_cache = None

def _files():
    global _cache
    if _cache is None:
        if not os.path.isdir(_DIR) or len(os.listdir(_DIR)) < 2:
            subprocess.run(['node', os.path.join(_HERE, 'fixtures', 'render-wavs.mjs'), _DIR], check=True)
        _cache = []
        for f in sorted(os.listdir(_DIR)):
            n = f.split('-', 1)[1]
            _cache.append([n, base64.b64encode(open(os.path.join(_DIR, f), 'rb').read()).decode()])
    return _cache

def load(pg, timeout=60000):
    """Load the two test tracks onto the decks (no-op for a deck already loaded)."""
    pg.evaluate(_JS, [_files()])
    pg.wait_for_function('window.__cdj.rig.decks.every(d => d.loaded && d.track)', timeout=timeout)
