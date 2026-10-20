import sys
from playwright.sync_api import sync_playwright
import os
URL=sys.argv[1] if len(sys.argv)>1 else os.environ.get('CDJ_URL','http://localhost:8766/index.html')
MOCK="""(() => { const input={name:'Mock Ctrl',onmidimessage:null}; navigator.requestMIDIAccess=()=>Promise.resolve({inputs:new Map([['i',input]]),outputs:new Map(),onstatechange:null}); window.__mockMidi=(b)=>input.onmidimessage&&input.onmidimessage({data:new Uint8Array(b)}); })();"""
fails=[]
P="[...window.__cdj.deckPanels.values()][0]"
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome') if name=='chromium' else p.webkit.launch()
    pg=b.new_page(viewport={'width':1440,'height':900}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    if name=='chromium': pg.add_init_script(MOCK)
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); pg.wait_for_timeout(2500)
    deck=pg.locator('section.deck').first
    def click(loc):
      bb=loc.bounding_box(); pg.mouse.click(bb['x']+bb['width']/2, bb['y']+bb['height']/2); pg.wait_for_timeout(200)
    sel=deck.locator('.rotary-dial').first; sb=sel.bounding_box(); sc=(sb['x']+sb['width']/2, sb['y']+sb['height']/2)
    def turn(n):
      pg.mouse.move(*sc)
      for _ in range(abs(n)): pg.mouse.wheel(0, 100 if n>0 else -100); pg.wait_for_timeout(120)
    menu=deck.locator('button.screen-key', has_text='MENU').first; back=deck.locator('button', has_text='BACK').first
    def hold(loc, ms=1150):
      bb=loc.bounding_box(); pg.mouse.move(bb['x']+bb['width']/2, bb['y']+bb['height']/2); pg.mouse.down(); pg.wait_for_timeout(ms); pg.mouse.up(); pg.wait_for_timeout(200)
    scr=lambda: pg.evaluate(f"{P}.screen")
    def chk(c, m):
      print(('ok ' if c else 'FAIL ')+name+': '+m)
      if not c: fails.append(name+': '+m)
    # MENU/UTILITY (p.36, p.73): short press = HISTORY, hold ~1 s = UTILITY, MENU closes from any level.
    click(menu); chk(scr()=='HISTORY', f'MENU short press opens HISTORY ({scr()})')
    click(menu); chk(pg.evaluate(f"{P}.historyMenu")==True, 'MENU on HISTORY opens its deletion menu (p.41)')
    click(back); click(back)
    while scr()!='WAVE' and scr()!='BROWSE': click(back)
    hold(menu, 600); chk(scr()!='UTILITY', 'a 0.6 s press does not open UTILITY')
    while scr()=='HISTORY': click(back)
    hold(menu); chk(scr()=='UTILITY', f'MENU held 1 s opens UTILITY ({scr()})')
    click(sel); click(sel); click(menu); chk(scr()!='UTILITY', 'MENU closes UTILITY from a deeper level')
    # touch: same hold through pointer events with pointerType touch
    pg.evaluate(f"(()=>{{const b={P}.utilityButton.root; b.setPointerCapture=()=>{{}}; b.dispatchEvent(new PointerEvent('pointerdown',{{bubbles:true,pointerType:'touch',pointerId:7}}));}})()"); pg.wait_for_timeout(1150)
    pg.evaluate(f"{P}.utilityButton.root.dispatchEvent(new PointerEvent('pointerup',{{bubbles:true,pointerType:'touch',pointerId:7}}))"); pg.wait_for_timeout(150)
    chk(scr()=='UTILITY', 'touch hold opens UTILITY'); click(menu)
    if name=='chromium':
      mid=pg.evaluate(f"(()=>{{window.__cdj.midiMapMode.learn.devices={{}}; window.__cdj.midiMapMode.reindex(); return {P}.utilityButton.root.dataset.midiId;}})()")
      pg.evaluate("id=>{window.__cdj.midiMapMode.setActive(true); window.__cdj.midiMapMode.select(id); window.__mockMidi([0x90,40,127]); window.__cdj.midiMapMode.setActive(false);}", mid)
      pg.evaluate("window.__mockMidi([0x90,40,127])"); pg.wait_for_timeout(1150); pg.evaluate("window.__mockMidi([0x80,40,0])"); pg.wait_for_timeout(150)
      chk(scr()=='UTILITY', 'mapped MIDI note held 1 s opens UTILITY')
      pg.evaluate("window.__mockMidi([0x90,40,127])"); pg.evaluate("window.__mockMidi([0x80,40,0])"); pg.wait_for_timeout(150)
      chk(scr()!='UTILITY', 'mapped MIDI note tap closes UTILITY')
      pg.evaluate("window.__mockMidi([0x90,40,127])"); pg.evaluate("window.__mockMidi([0x80,40,0])"); pg.wait_for_timeout(150)
      chk(scr()=='HISTORY', 'mapped MIDI note tap opens HISTORY')
    else:
      pg.evaluate(f"{P}.utilityButton.root.__midi.press()"); pg.wait_for_timeout(1150); pg.evaluate(f"{P}.utilityButton.root.__midi.release()")
      chk(scr()=='UTILITY', 'MIDI-path hold opens UTILITY (no Web MIDI here)'); click(menu)
    while scr() not in ('WAVE','BROWSE'): click(back)
    cats=pg.evaluate(f"(()=>{{const p={P}; return [0,1,2,3,4].map(c=>[c,p.utilityItemsFor(c).map(i=>[i.label,i.values.length,i.current])]);}})()")
    results={}
    for c,items in cats:
      for i,(label,n,cur) in enumerate(items):
        if n<2: continue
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
        for _ in range(5):
          turn(1); pg.wait_for_timeout(150)
          if pg.evaluate(f"{P}.utilityCursor[2]") != start: break
        after=pg.evaluate(f"(()=>{{const p={P}; return p.utilityItemsFor({c})[{i}].current;}})()")
        results[f"{c}:{label}"]=(cur,after,'OK' if str(after)!=str(cur) else 'NO CHANGE')
        if pg.evaluate("window.__cdj.midiMapMode.active"): pg.evaluate("window.__cdj.midiMapMode.setActive(false)")
        click(menu)  # close
    bad={k:v for k,v in results.items() if v[2]!='OK'}
    for k in ['3:PLAYER No.','3:DUPLICATION','3:MIDI CHANNEL','3:LINK (BROWSER)','3:MIDI MAP (EXTRA)']: chk(results.get(k,('','','MISSING'))[2]=='OK', f'{k} changed through MENU + selector {results.get(k)}')
    pd=pg.evaluate(f"(()=>{{const p={P}; return [p.deck.playerNumber, p.deck.midiChannel, window.__cdj.proLink.enabled, window.__cdj.playerMidi.get(p.deck.id).channel()];}})()")
    chk(str(pd[3])==str(pd[1]), f'MIDI CHANNEL reaches the MIDI engine {pd}')
    chk(pd[2] is True, 'LINK row turned PRO DJ LINK on')
    f=pg.evaluate("JSON.stringify(window.__cdj.settingsFile.build().decks)")
    chk('playerNumber' not in f and 'midiChannel' not in f and 'duplication' not in f, 'PRO DJ LINK items (no dagger) are not in MY SETTINGS')
    chk(not errs, f'no page errors {errs[:2]}')
    print(name, len(results),'items changed via real controls; not changed:', bad, 'screen', pg.evaluate(f"{P}.screen"), 'errors', errs[:3]); b.close()

print('FAILED' if fails else 'ALL OK', fails); sys.exit(1 if fails else 0)
