from browser_support import CHROME, TEST_WORKSPACE, APP_URL
import sys, time
from playwright.sync_api import sync_playwright
import fixture_tracks
import os
URL=sys.argv[1] if len(sys.argv)>1 else os.environ.get('CDJ_URL',APP_URL)
MOCK="""(() => { const input={name:'Mock Ctrl',onmidimessage:null}; navigator.requestMIDIAccess=()=>Promise.resolve({inputs:new Map([['i',input]]),outputs:new Map(),onstatechange:null}); window.__mockMidi=(b)=>input.onmidimessage&&input.onmidimessage({data:new Uint8Array(b)}); })();"""
fails=[]
P="[...window.__cdj.deckPanels.values()][0]"
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    browser_started=time.monotonic();print(name,'utility browser start',flush=True)
    b = p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
    pg=b.new_page(viewport={'width':1440,'height':900}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    if name=='chromium': pg.add_init_script(MOCK)
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.wait_for_timeout(2500)
    deck=pg.locator('section.deck').first
    def click(loc):
      bb=loc.bounding_box(); pg.mouse.click(bb['x']+bb['width']/2, bb['y']+bb['height']/2); pg.wait_for_timeout(200)
    sel=deck.locator('.rotary-dial').first; sb=sel.bounding_box(); sc=(sb['x']+sb['width']/2, sb['y']+sb['height']/2)
    def turn(n):
      pg.mouse.move(*sc)
      for _ in range(abs(n)): pg.mouse.wheel(0, 100 if n>0 else -100); pg.wait_for_timeout(120)
    menu=deck.locator('button.screen-key', has_text='MENU').first; back=deck.locator('button', has_text='BACK').first
    # De-flaked (was quarantined): a hold no longer sleeps a fixed 1.15 s and hopes the page's
    # 1 s timer fired first on a slow runner. It keeps the button down until the deck reports
    # UTILITY (the timer fires while held), then releases; a short press is well under 1 s.
    UT=f"{P}.screen==='UTILITY'"
    # A tap is down+up; if the page's main thread is busy (track analysis right after load on a
    # slow runner) the queued pointerup can be handled after the 1 s hold timer -> UTILITY.
    # Real fix for the test: only time taps/short presses once the main thread is idle.
    IDLE="""() => new Promise(res => { const t0=performance.now(); let last=t0, calm=0;
      const step=()=>{ const n=performance.now(); calm = (n-last) < 40 ? calm+1 : 0; last=n;
        if (calm>=10 || n-t0>15000) res(calm>=10); else setTimeout(step, 20); }; setTimeout(step, 20); })"""
    idle=lambda: pg.evaluate(IDLE)
    def held(release):
      try: pg.wait_for_function(UT, timeout=6000)
      except Exception: pass
      release(); pg.wait_for_timeout(150)
    def hold(loc, ms=None):
      bb=loc.bounding_box(); pg.mouse.move(bb['x']+bb['width']/2, bb['y']+bb['height']/2); pg.mouse.down()
      if ms is None: held(pg.mouse.up); return
      pg.wait_for_timeout(ms); pg.mouse.up(); pg.wait_for_timeout(200)
    scr=lambda: pg.evaluate(f"{P}.screen")
    def chk(c, m):
      print(('ok ' if c else 'FAIL ')+name+': '+m,flush=True)
      if not c: fails.append(name+': '+m)
    # MENU/UTILITY (p.36, p.73): short press = HISTORY, hold ~1 s = UTILITY, MENU closes from any level.
    def wait(cond, ms=4000):
      try: pg.wait_for_function(cond, timeout=ms); return True
      except Exception: return False
    # The page may still be settling after load on a busy runner: wait for the deck to be idle.
    wait(f"{P}.screen==='WAVE' || {P}.screen==='BROWSE'", 10000); wait("window.__cdj.rig.decks.every(d=>!d.track||d.loaded!==false)", 20000); idle()
    click(menu); wait(f"{P}.screen==='HISTORY'"); chk(scr()=='HISTORY', f'MENU short press opens HISTORY ({scr()})')
    click(menu); wait(f"{P}.screen==='WAVE'"); chk(scr()=='WAVE', 'MENU closes the recent tracks list (p.36)')
    # The deletable HISTORY category is a separate list reached through BROWSE (p.41).
    click(deck.get_by_role('button',name='BROWSE',exact=True))
    cv=deck.locator('canvas.display-canvas'); cb=cv.bounding_box()
    pg.mouse.click(cb['x']+47/960*cb['width'],cb['y']+301/540*cb['height']); pg.wait_for_timeout(150)
    chk(scr()=='HISTORY' and not pg.evaluate(f"{P}.recentList"), 'BROWSE HISTORY category is distinct from recent tracks')
    click(menu); wait(f"{P}.historyMenu===true"); chk(pg.evaluate(f"{P}.historyMenu")==True, 'MENU on History category opens deletion menu (p.41)')
    click(back); click(back)
    while scr()!='WAVE' and scr()!='BROWSE': click(back)
    idle(); hold(menu, 400); chk(scr()!='UTILITY', 'a 0.4 s press does not open UTILITY')
    while scr()=='HISTORY': click(back)
    hold(menu); chk(scr()=='UTILITY', f'MENU held 1 s opens UTILITY ({scr()})')
    click(sel); click(sel); click(menu); chk(scr()!='UTILITY', 'MENU closes UTILITY from a deeper level')
    # touch: same hold through pointer events with pointerType touch
    pg.evaluate(f"(()=>{{const b={P}.utilityButton.root; b.setPointerCapture=()=>{{}}; b.dispatchEvent(new PointerEvent('pointerdown',{{bubbles:true,pointerType:'touch',pointerId:7}}));}})()")
    held(lambda: pg.evaluate(f"{P}.utilityButton.root.dispatchEvent(new PointerEvent('pointerup',{{bubbles:true,pointerType:'touch',pointerId:7}}))"))
    chk(scr()=='UTILITY', 'touch hold opens UTILITY'); click(menu)
    if name=='chromium':
      mid=pg.evaluate(f"(()=>{{window.__cdj.midiMapMode.learn.devices={{}}; window.__cdj.midiMapMode.reindex(); return {P}.utilityButton.root.dataset.midiId;}})()")
      pg.evaluate("id=>{window.__cdj.midiMapMode.setActive(true); window.__cdj.midiMapMode.select(id); window.__mockMidi([0x90,40,127]); window.__cdj.midiMapMode.setActive(false);}", mid)
      pg.evaluate("window.__mockMidi([0x90,40,127])"); held(lambda: pg.evaluate("window.__mockMidi([0x80,40,0])"))
      chk(scr()=='UTILITY', 'mapped MIDI note held 1 s opens UTILITY')
      def tap_until(cond):
        idle(); pg.evaluate("window.__mockMidi([0x90,40,127]); window.__mockMidi([0x80,40,0])")
        try: pg.wait_for_function(cond, timeout=4000)
        except Exception: pass
        pg.wait_for_timeout(150)
      tap_until(f"{P}.screen!=='UTILITY'"); chk(scr()!='UTILITY', 'mapped MIDI note tap closes UTILITY')
      tap_until(f"{P}.screen==='HISTORY'"); chk(scr()=='HISTORY', f'mapped MIDI note tap opens HISTORY ({scr()})')
    else:
      pg.evaluate(f"{P}.utilityButton.root.__midi.press()"); held(lambda: pg.evaluate(f"{P}.utilityButton.root.__midi.release()"))
      chk(scr()=='UTILITY', 'MIDI-path hold opens UTILITY (no Web MIDI here)'); click(menu)
    while scr() not in ('WAVE','BROWSE'): click(back)
    print(name,'initial hold/input assertions seconds',round(time.monotonic()-browser_started,2),flush=True)
    cats=pg.evaluate(f"(()=>{{const p={P}; return [0,1,2,3,4].map(c=>[c,p.utilityItemsFor(c).map(i=>[i.label,i.values.length,i.current])]);}})()")
    results={}
    for c,items in cats:
      category_started=time.monotonic();print(name,'utility category',c,'start',flush=True)
      for i,(label,n,cur) in enumerate(items):
        if n<2: continue
        item_started=time.monotonic();print(name,'utility item',c,label,'start',flush=True)
        hold(menu)  # open UTILITY (held, p.73)
        st=pg.evaluate(f"{P}.utilityLevel"); 
        while st>0: click(back); st=pg.evaluate(f"{P}.utilityLevel")
        def seek(k, target):
          for _ in range(30):
            d = target - pg.evaluate(f"{P}.utilityCursor[{k}]")
            if d == 0: return
            turn(1 if d > 0 else -1)
        seek(0, c); click(sel)            # category
        seek(1, i); click(sel)            # item -> options
        start = pg.evaluate(f"{P}.utilityCursor[2]")
        before = pg.evaluate(f"{P}.utilityItemsFor({c})[{i}].current")
        for _ in range(5):
          turn(1); pg.wait_for_timeout(150)
          if pg.evaluate(f"{P}.utilityCursor[2]") != start: break
        after=pg.evaluate(f"(()=>{{const p={P}; return p.utilityItemsFor({c})[{i}].current;}})()")
        results[f"{c}:{label}"]=(before,after,'OK' if str(after)!=str(before) else 'NO CHANGE')
        if pg.evaluate("window.__cdj.midiMapMode.active"): pg.evaluate("window.__cdj.midiMapMode.setActive(false)")
        click(menu)  # close
        print(name,'utility item',c,label,'seconds',round(time.monotonic()-item_started,2),'result',results[f'{c}:{label}'],flush=True)
      print(name,'utility category',c,'seconds',round(time.monotonic()-category_started,2),flush=True)
    bad={k:v for k,v in results.items() if v[2]!='OK'}
    chk(not bad, f'every editable Utility item changes its actual current value {bad}')
    for k in ['3:PLAYER No.','3:MIDI CHANNEL','3:LINK (BROWSER)','3:MIDI MAP (EXTRA)']: chk(results.get(k,('','','MISSING'))[2]=='OK', f'{k} changed through MENU + selector {results.get(k)}')
    unavailable=pg.evaluate(f"(()=>{{const p={P};return [1,2,3,4].flatMap(c=>p.utilityItemsFor(c)).filter(i=>['SCREEN SAVER','SLIP FLASHING','ON AIR DISPLAY','DUPLICATION','AUTO STANDBY'].includes(i.label)).map(i=>[i.label,i.values.length,i.current]);}})()")
    chk(len(unavailable)==5 and all(n==0 and value=='UNAVAILABLE' for _,n,value in unavailable), f'hardware-only settings are informational {unavailable}')
    pd=pg.evaluate(f"(()=>{{const p={P}; return [p.deck.playerNumber, p.deck.midiChannel, window.__cdj.proLink.enabled, window.__cdj.playerMidi.get(p.deck.id).channel()];}})()")
    chk(str(pd[3])==str(pd[1]), f'MIDI CHANNEL reaches the MIDI engine {pd}')
    chk(pd[2] is True, 'LINK row turned PRO DJ LINK on')
    f=pg.evaluate("JSON.stringify(window.__cdj.settingsFile.build().decks)")
    chk('playerNumber' not in f and 'midiChannel' not in f and 'duplication' not in f, 'PRO DJ LINK items (no dagger) are not in MY SETTINGS')
    chk(not errs, f'no page errors {errs[:2]}')
    print(name,'utility all assertions seconds',round(time.monotonic()-browser_started,2),flush=True)
    print(name, len(results),'items changed via real controls; not changed:', bad, 'screen', pg.evaluate(f"{P}.screen"), 'errors', errs[:3],flush=True); closing=time.monotonic();b.close();print(name,'browser close seconds',round(time.monotonic()-closing,2),flush=True)

print('FAILED' if fails else 'ALL OK', fails); sys.exit(1 if fails else 0)
