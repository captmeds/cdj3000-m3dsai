from navigation_support import open_navigation
from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# Multiplayer (B2B): two signed-in Chromium users in one room (fake media), against a local
# Worker (`wrangler dev --local`, BASE, default :8797); WebKit degrades gracefully on a
# static server (CDJ_URL). Skips the two-browser part when no Worker is running.
import os, sys, json, signal, time, subprocess, urllib.request
from playwright.sync_api import sync_playwright
import fixture_tracks
BASE = os.environ.get('BASE', 'http://localhost:8797'); STATIC = os.environ.get('CDJ_URL', APP_URL)
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails = []
def chk(c, m):
  print(('ok ' if c else 'FAIL ') + m, flush=True)
  if not c: fails.append(m)
from local_d1 import sql  # Pinned local CLI; fixture SQL failures must remain visible.
def worker_up():
  try: urllib.request.urlopen(BASE + '/healthz', timeout=5).read(); return True
  except Exception: return False
# Hard cap for the whole file: a hung browser/WebRTC wait must fail, never stall CI.
def _too_long(*_): print('FAIL e2e_multiplayer exceeded its 240 s budget', flush=True); os._exit(2)
signal.signal(signal.SIGALRM, _too_long); signal.alarm(int(os.environ.get('MP_TEST_BUDGET_S', '240')))
DIAG = "JSON.stringify({mode: window.__cdj.mpPanel.state.mode, rtc: window.__cdj.mpPanel.state.rtc, err: window.__cdj.mpPanel.state.lastRtcError || null, pcs: [...window.__cdj.mpPanel.state.pcs.values()].map(pc=>[pc.signalingState, pc.iceConnectionState, pc.iceGatheringState, pc.connectionState]), people: window.__cdj.mpPanel.client && window.__cdj.mpPanel.client.people})"
def until(pg, cond, ms):
  try: pg.wait_for_function(cond, timeout=ms); return True
  except Exception: return False
browsers = []
ARGS = ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns']
with sync_playwright() as p:
  if worker_up():
    b = p.chromium.launch(executable_path=CHROME, args=ARGS); browsers.append(b)
    sql('DELETE FROM rate_limits')
    pages = []
    for who in ['host', 'guest']:
      em = f'mp-{who}-{int(time.time())}@example.test'
      ctx = b.new_context(viewport={'width': 1280, 'height': 800}, bypass_csp=True); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e, errs=errs: errs.append(str(e)))  # bypass_csp: Playwright's polling wait_for_function evaluates strings, which the Worker CSP (no unsafe-eval) refuses
      pg.goto(BASE + '/auth/register'); pg.fill('#full_name', f'DJ {who.title()}'); pg.fill('#email', em); pg.fill('#password', 'correct-horse-9'); pg.fill('#phone', '0812-3456-7890'); pg.click('button[type=submit]'); pg.wait_for_load_state()
      sql(f"UPDATE users SET email_verified_at=datetime('now') WHERE email='{em}'")
      # Room ownership/audio coverage models existing accounts, not paid signup.
      # The separate subscription suite retains new-user paywall assertions.
      sql(f"INSERT INTO app_free_accounts(user_id) SELECT id FROM users WHERE email='{em}' ON CONFLICT(user_id) DO NOTHING")
      pg.goto(BASE + '/auth/login'); pg.fill('#email', em); pg.fill('#password', 'correct-horse-9'); pg.click('button[type=submit]'); pg.wait_for_load_state()
      pages.append((pg, errs))
    (H, herr), (G, gerr) = pages
    H.goto(BASE + '/'); H.wait_for_function('window.__cdj && window.__cdj.rig', timeout=60000); fixture_tracks.load(H); H.mouse.click(5, 500)
    H.evaluate("window.__cdj.powerOn()"); H.wait_for_function("window.__cdj.rig.decks.every(d=>d.loaded)", timeout=60000)
    open_navigation(H,'#mp-toggle').click(); H.click('[data-mp=create]'); H.wait_for_function("window.__cdj.mpPanel.client && window.__cdj.mpPanel.client.state==='open'", timeout=15000)
    H.click('[data-mp=claimA]'); code = H.evaluate("window.__cdj.mpPanel.client.code")
    chk(len(code) == 6, f'host created room {code}')
    G.goto(BASE + f'/?mp={code}'); G.wait_for_function('window.__cdj && window.__cdj.rig', timeout=60000); fixture_tracks.load(G)
    chk(G.locator('.mp-panel').is_visible() and G.input_value('[data-mp=joincode]') == code, 'room link opens the panel with the code')
    G.click('[data-mp=join]'); G.wait_for_function("window.__cdj.mpPanel.client && window.__cdj.mpPanel.client.state==='open'", timeout=30000)
    G.wait_for_function("window.__cdj.rig.decks.every(d=>d.loaded)", timeout=60000)
    G.evaluate("(()=>{const c=window.__cdj.mpPanel.client; window.__log=[]; const r=c.receive.bind(c); c.receive=(raw)=>{window.__log.push(String(raw).slice(0,200)); try { return r(raw);} catch(e){ window.__log.push('ERR '+e.stack); throw e; }};})()")
    G.click('[data-mp=claimB]'); G.wait_for_function("window.__cdj.mpPanel.client.myDeck()==='B'", timeout=10000)
    H.wait_for_function("window.__cdj.mpPanel.client.people.length===2 && window.__cdj.mpPanel.client.people.every(p=>p.deck)", timeout=10000)
    ro = H.evaluate("window.__cdj.mpPanel.client.people.map(p=>[p.name,p.deck,p.host])"); chk(sorted(ro) == sorted([['DJ Host', 'A', True], ['DJ Guest', 'B', False]]), f'roster {ro}')
    chk(G.evaluate("document.querySelectorAll('section.deck.mp-locked').length===1 && document.querySelector('section.deck.mp-locked').dataset.mpOwner==='DJ Host'"), 'guest sees the other deck locked')
    G.evaluate("window.__cdj.mpPanel.client.claim('A')"); G.wait_for_timeout(500)
    chk(G.evaluate("window.__cdj.mpPanel.client.error") == 'deck_taken', 'server refuses a taken deck')
    G.evaluate("window.__cdj.mpPanel.client.send({t:'deck',deck:'A',action:'play'})"); G.wait_for_timeout(500)
    chk(G.evaluate("window.__cdj.mpPanel.client.error") == 'not_your_deck', 'server rejects control of the other deck')
    # shared mixer both ways
    G.evaluate("window.__cdj.rig.mixer.channels[0].setFader(0.2)"); H.wait_for_timeout(800)
    chk(abs(H.evaluate("window.__cdj.rig.mixer.channels[0].fader") - 0.2) < 0.01, 'guest fader reaches host mixer')
    H.evaluate("window.__cdj.rig.mixer.setCrossfader(-0.7); window.__cdj.rig.mixer.channels[1].setEq('low',-12)"); G.wait_for_timeout(800)
    chk(abs(G.evaluate("window.__cdj.rig.mixer.crossfader") + 0.7) < 0.01 and abs(G.evaluate("window.__cdj.rig.mixer.channels[1].eq.low") + 12) < 0.01, 'host crossfader/EQ reach guest mixer')
    rtt = H.evaluate("window.__cdj.mpPanel.client.rttMs"); chk(rtt is not None, f'ping shown ({rtt} ms)')
    # audio: guest deck B -> host over WebRTC (STUN only); host master -> guest. Where no peer
    # path exists (this sandbox gathers no ICE candidates; strict NAT without TURN) both sides
    # must fall back within ~12 s: the host plays deck B itself, driven by the guest's buttons.
    decided = "['stream','fallback'].includes(window.__cdj.mpPanel.state.mode)"
    ok_h = until(H, decided, 40000); ok_g = until(G, decided, 10000)
    chk(ok_h and ok_g, f"audio path decided within the 12 s RTC deadline + watchdog (host {H.evaluate(DIAG)} / guest {G.evaluate(DIAG)})")
    mode = H.evaluate("window.__cdj.mpPanel.state.mode"); print('audio path:', mode, '/ guest', G.evaluate("window.__cdj.mpPanel.state.mode"))
    if mode == 'stream':
      G.evaluate("(()=>{const d=window.__cdj.rig.deck('B'); if(!d.playing) d.togglePlay();})()")
      lvl = H.evaluate("""(async()=>{const e=window.__cdj.engine; const a=e.ctx.createAnalyser(); a.fftSize=2048; e.chains.get('B').extIn.connect(a); await new Promise(r=>setTimeout(r,1500)); const d=new Float32Array(2048); let s=0; for(let k=0;k<5;k++){a.getFloatTimeDomainData(d); for(const x of d) s+=x*x; await new Promise(r=>setTimeout(r,60));} return Math.sqrt(s/(5*2048));})()""")
      chk(lvl > 0.001, f"guest's deck audio arrives on the host's channel (rms {lvl:.4f})")
      gm = G.evaluate("(()=>{const s=window.__cdj.mpPanel.state; return [Boolean(s.audioEl&&s.audioEl.srcObject), window.__cdj.engine.localMuted];})()")
      chk(gm == [True, True], f'guest hears the host master instead of its own output {gm}')
    else:
      chk('fallback' in H.locator('[data-mp=status]').inner_text(), 'host status says fallback')
      chk(not H.evaluate("window.__cdj.engine.remoteDecks && window.__cdj.engine.remoteDecks.B"), "host's own deck B stays audible")
      chk(not G.evaluate("window.__cdj.engine.localMuted"), 'guest keeps hearing its own rig')
      G.evaluate("(()=>{const d=window.__cdj.rig.deck('B'); if(!d.playing) d.togglePlay();})()")
      chk(until(H, "window.__cdj.rig.deck('B').playing", 8000), "guest's PLAY drives the host's deck B")
      G.evaluate("(()=>{const d=window.__cdj.rig.deck('B'); if(d.playing) d.togglePlay();})()")
      chk(until(H, "!window.__cdj.rig.deck('B').playing", 8000), "guest's PAUSE too")
    # kick
    guid = G.evaluate("window.__cdj.mpPanel.client.me"); H.evaluate(f"window.__cdj.mpPanel.client.kick({json.dumps(guid)})")
    G.wait_for_function("window.__cdj.mpPanel.client.state==='closed'", timeout=10000)
    chk('removed' in (G.evaluate("window.__cdj.mpPanel.client.error") or ''), 'host can kick')
    H.wait_for_timeout(500); chk(H.evaluate("window.__cdj.mpPanel.client.people.length") == 1, 'kicked guest released its deck')
    H.click('[data-mp=leave]'); chk(H.evaluate("window.__cdj.mpPanel.client") is None and not H.evaluate("window.__cdj.engine.localMuted"), 'leave returns to solo')
    chk(not herr and not gerr, f'no page errors {herr[:2]} {gerr[:2]}')
    b.close()
  else:
    print(f'SKIP two-browser part: no Worker at {BASE}')
  # WebKit: graceful without a Worker (static server) — panel works, connection fails cleanly.
  for name in ['webkit', 'chromium']:
    b = p.webkit.launch() if name == 'webkit' else p.chromium.launch(executable_path=CHROME); browsers.append(b)
    pg = b.new_page(viewport={'width': 390, 'height': 844}, has_touch=True); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(STATIC); pg.wait_for_function('window.__cdj && window.__cdj.rig')
    chk(pg.evaluate("window.__cdj.mpPanel.client") is None, f'{name}: solo by default')
    open_navigation(pg,pg.locator('#mp-toggle')).click(); chk(pg.locator('.mp-panel').is_visible(), f'{name}: panel opens (mobile size)')
    pg.locator('[data-mp=create]').click(); pg.wait_for_timeout(2500)
    stx = pg.locator('[data-mp=status]').inner_text()
    chk('disconnected' in stx or 'connecting' in stx, f'{name}: no room server -> clear status ({stx[:50]})')
    pg.locator('[data-mp=leave]').click(); chk(pg.evaluate("window.__cdj.mpPanel.client") is None, f'{name}: leave back to solo')
    chk(not errs, f'{name}: no page errors {errs[:2]}')
    b.close()
  for b in browsers:
    try: b.close()
    except Exception: pass
# Needs real devices/networks; cannot be proven in a headless runner:
for why in ['iPhone Safari: audio unlock tap (ENABLE AUDIO), screen-lock behaviour and WebRTC audio playback on a real iPhone',
            'Real NAT traversal over STUN between two networks (no TURN): which path (stream/fallback) a given pair of networks gets',
            'Audible latency of the guest stream (~100-300 ms) on real speakers']:
  print('REAL-DEVICE ONLY (not run here):', why)
print('FAILED' if fails else 'ALL OK', fails); sys.exit(1 if fails else 0)
