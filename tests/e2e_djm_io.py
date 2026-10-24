from navigation_support import open_navigation
from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# DJM-A9 I/O (browser extra): MIDI clock out/in, MULTI I/O SEND/RETURN, BLUETOOTH input, LINK status.
import os, sys
from playwright.sync_api import sync_playwright
import fixture_tracks
URL=os.environ.get('CDJ_URL',APP_URL)
MOCK="""(()=>{ const sent=[]; window.__midiSent=sent; const input={name:'Clock Src',onmidimessage:null};
 const output={name:'Mock Out', send:(d,ts)=>sent.push([d[0], ts||0])};
 navigator.requestMIDIAccess=()=>Promise.resolve({inputs:new Map([['i',input]]),outputs:new Map([['o',output]]),onstatechange:null,addEventListener(){}});
 window.__midiIn=(b,ts)=>input.onmidimessage&&input.onmidimessage({data:new Uint8Array(b),timeStamp:ts});
 if (window.HTMLMediaElement) HTMLMediaElement.prototype.setSinkId=async function(id){ this.__sink=id; };
 const ed=navigator.mediaDevices&&navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
 if (ed) navigator.mediaDevices.enumerateDevices=async()=>[...(await ed()).filter(d=>d.kind!=='audiooutput'),{kind:'audiooutput',deviceId:'fx-box',label:'USB FX Interface',groupId:''},{kind:'audiooutput',deviceId:'bt-1',label:'AirPods Max',groupId:''}]; })()"""
fails=[]
def chk(c,m):
  print(('ok ' if c else 'FAIL ')+m)
  if not c: fails.append(m)
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']) if name=='chromium' else p.webkit.launch()
    ctx=b.new_context(viewport={'width':1440,'height':900})
    if name=='chromium': ctx.add_init_script(MOCK)
    pg=ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.mouse.click(5,500)
    pg.evaluate("window.__cdj.powerOn()"); pg.wait_for_function("window.__cdj.rig.decks.every(d=>d.loaded)", timeout=60000); pg.wait_for_timeout(1000)
    open_navigation(pg,pg.locator('#audio-toggle')).click(); pg.wait_for_selector('.ap-djmio')
    pg.evaluate("document.querySelector('.ap-djmio').open=true"); pg.wait_for_timeout(1700)
    chk(pg.locator('.ap-djmio').is_visible(), f'{name}: DJM-A9 I/O section in AUDIO')
    if name=='chromium':
      pg.select_option('[data-io=mout]', 'Mock Out'); pg.check('[data-io=clockOn]')
      pg.evaluate("window.__midiSent.length=0"); pg.wait_for_timeout(1000)
      bpm=pg.evaluate("window.__cdj.rig.masterDeck.bpm")
      clocks=pg.evaluate("window.__midiSent.filter(x=>x[0]===0xF8)")
      gaps=[clocks[i+1][1]-clocks[i][1] for i in range(len(clocks)-1)]
      want=60000/(bpm*24)
      chk(len(clocks)>0 and all(abs(g-want)<0.01 for g in gaps), f'{name}: clock 24 ppqn at master {bpm} BPM, {len(clocks)} clocks, gap {gaps[0] if gaps else 0:.3f} ms (want {want:.3f})')
      pg.evaluate("window.__midiSent.length=0; window.__cdj.mixerPanel.onMidiStartStop(true); window.__cdj.mixerPanel.onMidiStartStop(false)")
      ss=pg.evaluate("window.__midiSent.filter(x=>x[0]!==0xF8).map(x=>x[0])")
      chk(ss==[0xFA,0xFC], f'{name}: START/STOP bytes {ss}')
      pg.check('[data-io=follow]')
      pg.evaluate("(()=>{for(let i=0;i<60;i++) window.__midiIn([0xF8], 1000+i*60000/(128*24));})()")
      fx=pg.evaluate("window.__cdj.rig.mixer.beatFx.tappedBpm")
      chk(abs((fx or 0)-128)<0.11, f'{name}: Beat FX BPM follows external clock ({fx})')
      opts=pg.evaluate("[...document.querySelectorAll('[data-io=send] option')].map(o=>o.textContent)")
      chk('USB FX Interface' in opts, f'{name}: SEND lists outputs {opts}')
      pg.select_option('[data-io=send]', 'fx-box'); pg.wait_for_timeout(300)
      chk(pg.evaluate("window.__cdj.engine.sendDevice")=='fx-box', f'{name}: SEND routed to chosen output')
      chk(pg.evaluate("window.__cdj.engine.returnCapture")==None, f'{name}: no input permission asked before RETURN is turned on')
      pg.check('[data-io=retOn]'); pg.wait_for_timeout(800)
      r=pg.evaluate("(()=>{const e=window.__cdj.engine; const t=e.returnCapture&&e.returnCapture.stream.getAudioTracks()[0]; return t?[t.readyState, JSON.stringify(t.getSettings&&t.getSettings())]:null;})()")
      chk(r is not None and r[0]=='live', f'{name}: RETURN captures an input {r and r[0]}')
      chk(r is not None and '"echoCancellation":false' in r[1], f'{name}: RETURN raw (no echo cancellation)')
      # BLUETOOTH input reaches a channel set to BLUETOOTH
      pg.check('[data-io=btOn]'); pg.wait_for_timeout(800)
      lvl=pg.evaluate("""(async()=>{const c=window.__cdj,e=c.engine,r=c.rig,m=r.mixer; r.decks.forEach(d=>d.pause&&d.pause()); const A=r.deck('A'); const ch=m.channels[A.mixerChannel]; ch.setInputSource('Bluetooth'); ch.setFader(1);
        const chain=e.chains.get('A'); const a=e.ctx.createAnalyser(); a.fftSize=2048; chain.trim.connect(a); await new Promise(x=>setTimeout(x,700)); const d=new Float32Array(2048); let s=0; for(let k=0;k<5;k++){a.getFloatTimeDomainData(d); for(const x of d) s+=x*x; await new Promise(x=>setTimeout(x,50));}
        const on=Math.sqrt(s/(5*2048)); ch.setInputSource('DIGITAL'); await new Promise(x=>setTimeout(x,300)); a.getFloatTimeDomainData(d); let s2=0; for(const x of d) s2+=x*x; return [on, Math.sqrt(s2/2048)];})()""")
      chk(lvl[0]>0.001, f'{name}: BLUETOOTH input audible on a BLUETOOTH channel (rms {lvl[0]:.4f})')
      bto=pg.locator('[data-io=btOuts]').inner_text(); chk('AirPods Max' in bto, f'{name}: Bluetooth outputs listed ({bto[:50]})')
    else:
      dis=pg.evaluate("['mout','send'].map(k=>document.querySelector(`[data-io=${k}]`).disabled)")
      can_route=pg.evaluate('window.__cdj.engine.phonesOutputSupported()')
      chk(dis == [True, not can_route], f'{name}: MIDI clock disabled and SEND follows output-routing support {dis}, routing={can_route}')
      chk(pg.evaluate("window.__cdj.mixerPanel.onMidiStartStop(true)")==False, f'{name}: START/STOP reports no port')
    pg.evaluate("window.__cdj.rig.mixer.proDjLinkOn=true"); pg.evaluate("window.__cdj.proLink.enable()"); pg.wait_for_timeout(1300)
    lk=pg.locator('[data-io=link]').inner_text(); chk('LINKED' in lk and 'players' in lk, f'{name}: Wi-Fi/LAN link status ({lk[:60]})')
    chk(not errs, f'{name}: no page errors {errs[:2]}')
    b.close()
print('FAILED' if fails else 'ALL OK', fails); sys.exit(1 if fails else 0)
