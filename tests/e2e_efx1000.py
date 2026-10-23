from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# EFX-1000 in the rig: layout at the 6 sizes (below the mixer with no deck overlap, every
# control inside the unit), the audio patch (MULTI I/O send -> unit -> insert return and
# a channel on RETURN), panel controls, the FX tab on phones, MIDI MAP scope and the
# settings that survive a reload. Chromium + WebKit. Screenshots: /workspace/cdj-mobile/.
import os, sys
from playwright.sync_api import sync_playwright
URL = os.environ.get('APP_URL', APP_URL); fails = []
SIZES = [(390, 844, True, 'iphone'), (430, 932, True, 'iphone-max'), (844, 390, True, 'iphone-land'), (820, 1180, True, 'ipad'), (1180, 820, True, 'ipad-land'), (1440, 900, False, 'desktop')]
OUT = f'{TEST_WORKSPACE}/cdj-mobile'; os.makedirs(OUT, exist_ok=True)
def check(ok, what):
  if not ok: fails.append(what)

LAYOUT = """(()=>{
  const fx=document.querySelector('.efx1000'), mx=document.querySelector('.mixer'), decks=[...document.querySelectorAll('.deck')];
  const r=(e)=>e.getBoundingClientRect(); const F=r(fx), M=r(mx);
  const overlap=(a,b)=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1;
  const out=[...fx.querySelectorAll('button,.knob,.rotary,.efx-jogpad')].filter(n=>{const b=r(n);return b.left<F.left-1||b.right>F.right+1||b.top<F.top-1||b.bottom>F.bottom+1}).map(n=>n.textContent.slice(0,10));
  return {belowMixer: M.bottom<=F.top+1, inCentre: fx.parentElement.classList.contains('rig-centre'), deckOverlap: decks.some(d=>overlap(r(d),F)), outside: out,
          buttons: fx.querySelectorAll('button').length, w: F.width, h: F.height};
})()"""

with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required']) if name == 'chromium' else p.webkit.launch()
    for w, h, mob, tag in SIZES:
      ctx = b.new_context(viewport={'width': w, 'height': h}, is_mobile=mob and name == 'chromium', has_touch=mob, device_scale_factor=2 if mob else 1)
      pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig && window.__cdj.efxPanel'); pg.evaluate('document.fonts.ready'); pg.wait_for_timeout(300)
      lay = pg.evaluate(LAYOUT)
      check(lay['belowMixer'] and lay['inCentre'] and not lay['deckOverlap'] and not lay['outside'] and lay['buttons'] >= 40, f'{name} {tag} layout {lay}')
      # Phone portrait: the FX tab is tappable above the footer and frames the unit.
      portrait = pg.evaluate("document.body.classList.contains('phone-portrait')")
      if portrait:
        pg.locator('.view-switch [data-view="efx"]').click(timeout=30000)
        pg.wait_for_function("(()=>{const r=document.querySelector('.efx1000').getBoundingClientRect();return r.left>-2&&r.right<innerWidth+2&&r.width>innerWidth*0.85})()",timeout=10000)
        fr = pg.evaluate("(()=>{const r=document.querySelector('.efx1000').getBoundingClientRect();return {l:r.left,r:r.right,w:innerWidth,cur:__cdj.mobile.current}})()")
        check(fr['l'] > -2 and fr['r'] < fr['w'] + 2 and fr['r'] - fr['l'] > fr['w'] * 0.85, f'{name} {tag} FX tab frame {fr}')
      else:
        pg.locator('.view-switch [data-view="efx"]').click(timeout=30000) if pg.locator('.view-switch [data-view="efx"]').is_visible() else None
        pg.wait_for_timeout(900)
      pg.screenshot(path=f'{OUT}/efx1000-{name}-{tag}.png')
      if tag in ('desktop', 'iphone'):
        # Controls through the face.
        U = 'window.__cdj.efx'
        pg.evaluate("__cdj.powerOn && __cdj.powerOn()")
        pg.wait_for_function('window.__cdj.engine.efx', timeout=15000)
        def click_text(sel, text): pg.locator(sel, has_text=text).first.click()
        click_text('.efx-beat .efx-fx', 'ECHO'); click_text('.efx-band', 'MID'); click_text('.efx-beatbtn', '3/4')
        pg.locator('.efx-tap').click(delay=120); pg.wait_for_timeout(500); pg.locator('.efx-tap').click(delay=120)
        taps=pg.evaluate('__cdj.efx.taps'); expected_bpm=60000/(taps[-1]-taps[0]) if len(taps)==2 else None
        click_text('.efx-lever-beat .efx-lever-pos', 'ON/LOCK'); click_text('.efx-jog .efx-fx', 'VOCODER')
        st = pg.evaluate(f"{U}.state()")
        check(st['beatEffect'] == 'ECHO' and st['bands']['MID'] is False and st['beatLever'] == 'LOCK' and st['jogEffect'] == 'VOCODER' and st['bpmMode'] == 'TAP' and expected_bpm is not None and abs(st['bpm']-expected_bpm)<0.1 and st['beat'] == '1/1', f'{name} {tag} controls {st}')
        box = pg.locator('.efx-jogpad').bounding_box(); cx, cy, rad = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2, box['width'] * 0.4
        click_text('.efx-lever-jog .efx-lever-pos', 'ON/LOCK')
        pg.mouse.move(cx + rad, cy); pg.mouse.down(); pg.mouse.move(cx, cy + rad, steps=6); pg.mouse.move(cx - rad, cy, steps=6)
        moved = pg.evaluate(f"{U}.jog"); pg.mouse.up(); back = pg.evaluate(f"{U}.jog")
        check(moved != 1080 and back == 1080, f'{name} {tag} jog moved {moved} back {back}')
        # Audio: a tone on the MULTI I/O send comes back changed from the unit, and a channel on RETURN hears it.
        audio = pg.evaluate("""(async()=>{const e=__cdj.engine, ctx=e.ctx, m=__cdj.rig.mixer; await ctx.resume();
          const osc=ctx.createOscillator(); osc.frequency.value=330; const g=ctx.createGain(); g.gain.value=0.3; osc.connect(g).connect(e.insertSendSum); osc.start();
          const an=ctx.createAnalyser(); an.fftSize=2048; e.efx.node.connect(an);
          const rms=(a)=>{const d=new Float32Array(a.fftSize); a.getFloatTimeDomainData(d); let s=0; for(const v of d) s+=v*v; return Math.sqrt(s/d.length)};
          __cdj.efx.setLever('jog','OFF'); __cdj.efx.selectBeatEffect('FILTER');
          const ready=async(test,label)=>{const until=performance.now()+5000;while(!test()){if(performance.now()>until)throw Error(label+' not ready: '+JSON.stringify({ctx:ctx.state,time:ctx.currentTime,meter:e.efxMeter,out:rms(an)}));await new Promise(resolve=>setTimeout(resolve,50));}};
          await ready(()=>e.efxMeter&&rms(an)>.01,'EFX native PCM');const out=rms(an);
          const ch=m.channels[1]; const prev=ch.inputSource; ch.setInputSource('RETURN'); m.setInsertSendChannel('CH1');
          const chain=[...e.chains.values()].find(c=>c.deck.mixerChannel===1);await ready(()=>chain&&rms(chain.meter)>.005,'RETURN native PCM');
          const ret=chain?rms(chain.meter):-1; ch.setInputSource(prev); osc.stop();
          return {ctx:ctx.state, out, ret, meter:e.efxMeter}})()""")
        check(audio['out'] > 0.01 and (audio['ret'] > 0.005 or audio['ctx'] != 'running'), f'{name} {tag} audio {audio}')
        # MIDI MAP sees the unit's controls.
        n = pg.evaluate("import('/src/ui/midi-map-mode.js').then(m=>[...m.indexControls().keys()].filter(k=>k.startsWith('efx|')).length)")
        check(n >= 40, f'{name} {tag} midi map controls {n}')
        # MY SETTINGS persistence (browser store; the cloud copy rides the same snapshot).
        pg.evaluate(f"{U}.setKnob('jogMix', 0.9); {U}.setFootSw('BOTH')"); pg.wait_for_timeout(400)
        try:pg.wait_for_function("(()=>{const s=JSON.parse(localStorage.getItem('cdj:efx1000:settings')||'null');return s?.jogMix===.9&&s?.footSw==='BOTH'&&s?.beatEffect==='FILTER'})()",timeout=5000)
        except Exception:
          print(name,tag,'EFX settings not persisted',pg.evaluate("localStorage.getItem('cdj:efx1000:settings')"),flush=True);raise
        pg.reload(); pg.wait_for_function('window.__cdj && window.__cdj.efx'); pg.wait_for_timeout(600)
        try:pg.wait_for_function("__cdj.efx.jogMix===.9&&__cdj.efx.footSw==='BOTH'&&__cdj.efx.beatEffect==='FILTER'",timeout=5000)
        except Exception:
          print(name,tag,'EFX settings not restored',pg.evaluate("({saved:localStorage.getItem('cdj:efx1000:settings'),state:[__cdj.efx.jogMix,__cdj.efx.footSw,__cdj.efx.beatEffect]})"),flush=True);raise
        kept = pg.evaluate(f"[{U}.jogMix, {U}.footSw, {U}.beatEffect]")
        check(abs(kept[0] - 0.9) < 1e-6 and kept[1] == 'BOTH' and kept[2] == 'FILTER', f'{name} {tag} settings kept {kept}')
        pg.evaluate("localStorage.removeItem('cdj:efx1000:settings')")
        if tag == 'desktop':
          pg.locator('.efx1000').screenshot(path=f'{OUT}/efx1000-unit-{name}.png')
      check(not errs, f'{name} {tag} page errors {errs[:2]}')
      print(name, tag, lay, 'errors', errs[:1]); ctx.close()
    b.close()
print('FAILS', fails) if fails else print('e2e_efx1000 ok')
sys.exit(1 if fails else 0)
