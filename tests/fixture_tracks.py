"""Test-only tracks for the browser tests. The app ships no tracks (decks start empty),
so each test that needs music loads two synthesized WAVs (128 and 126 BPM, from
tests/fixtures/synth-track.js, never deployed) through window.__cdj.loadFile."""
import os
_SRC = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'synth-track.js')).read()
_JS = r"""async (src) => {
  const origin = location.origin;
  const code = src.split("'../../public/src/").join("'" + origin + '/src/');
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  const S = await import(url);
  const specs = S.demoLibrary();
  const wav = (r) => {
    const [l, rt] = r.channels, n = l.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
    v.setUint32(24, r.sampleRate, true); v.setUint32(28, r.sampleRate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
    for (let i = 0, o = 44; i < n; i++, o += 4) { v.setInt16(o, Math.max(-1, Math.min(1, l[i])) * 32767, true); v.setInt16(o + 2, Math.max(-1, Math.min(1, rt[i])) * 32767, true); }
    return buf;
  };
  const decks = window.__cdj.rig.decks;
  for (let i = 0; i < decks.length; i++) {
    if (decks[i].loaded) continue;
    const s = specs[i % specs.length];
    const r = S.renderDemoTrack(Object.assign({ sampleRate: 44100 }, s));
    const file = new File([wav(r)], s.name + '.wav', { type: 'audio/wav' });
    await window.__cdj.loadFile(decks[i].id, file);
  }
  return decks.map((d) => d.loaded);
}"""

def load(pg, timeout=60000):
    """Load the two test tracks onto the decks (no-op for a deck already loaded)."""
    pg.evaluate(_JS, _SRC)
    pg.wait_for_function('window.__cdj.rig.decks.every(d => d.loaded && d.track)', timeout=timeout)
