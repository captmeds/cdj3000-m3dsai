import sys
from playwright.sync_api import sync_playwright
import fixture_tracks
URL=sys.argv[1] if len(sys.argv)>1 else 'http://localhost:8766/index.html'
ST="(()=>{const p=[...window.__cdj.deckPanels.values()][IDX]; return [p.screen,p.utilityLevel,[...p.utilityCursor]];})()"
def run(pg, idx):
    st=lambda: pg.evaluate(ST.replace('IDX',str(idx)))
    panel=pg.locator('section.deck').nth(idx) if pg.locator('section.deck').count()>1 else None
    scope = panel if panel else pg
    def click(loc):
        bb=loc.bounding_box(); pg.mouse.click(bb['x']+bb['width']/2, bb['y']+bb['height']/2); pg.wait_for_timeout(250)
    log=[]
    menu=scope.locator('button.screen-key', has_text='MENU').first
    # MENU held ~1 s opens UTILITY (CDJ-3000 p.73); a short press is HISTORY (p.36).
    mb=menu.bounding_box(); pg.mouse.move(mb['x']+mb['width']/2, mb['y']+mb['height']/2); pg.mouse.down(); pg.wait_for_timeout(1150); pg.mouse.up(); pg.wait_for_timeout(250); log.append(('MENU',st()))
    sel=scope.locator('.rotary-dial').first; bb=sel.bounding_box(); pg.mouse.move(bb['x']+bb['width']/2, bb['y']+bb['height']/2)
    pg.mouse.wheel(0,100); pg.wait_for_timeout(250); log.append(('turn',st()))
    click(sel); log.append(('push',st()))
    pg.mouse.move(bb['x']+bb['width']/2, bb['y']+bb['height']/2); pg.mouse.wheel(0,100); pg.wait_for_timeout(250); log.append(('turn item',st()))
    click(sel); log.append(('push item',st()))
    pg.mouse.move(bb['x']+bb['width']/2, bb['y']+bb['height']/2); pg.mouse.wheel(0,100); pg.wait_for_timeout(250); log.append(('turn value',st()))
    back=scope.locator('button', has_text='BACK').first; click(back); log.append(('BACK',st()))
    # touch: tap first category row on the display canvas
    cv=scope.locator('canvas.display-canvas').first; cb=cv.bounding_box()
    r=pg.evaluate(f"(()=>{{const p=[...window.__cdj.deckPanels.values()][{idx}]; const g=p.regions.filter(r=>r.id==='row'&&r.payload&&r.payload.list==='UTILITY'); return g.map(r=>[r.x,r.y,r.w,r.h,r.payload.index]);}})()")
    if r:
        x,y,w,h,_=r[0]; pg.mouse.click(cb['x']+(x+w/2)/960*cb['width'], cb['y']+(y+h/2)/540*cb['height']); pg.wait_for_timeout(250); log.append(('touch row0',st()))
    click(menu); log.append(('MENU close',st()))
    return log
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome') if name=='chromium' else p.webkit.launch()
    for w,h in [(1440,900),(1024,768)]:
      ctx=b.new_context(viewport={'width':w,'height':h}); pg=ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig', timeout=30000); fixture_tracks.load(pg); pg.wait_for_timeout(2500)
      for idx in (0,1): print(name,w,'deck',idx+1,run(pg,idx))
      print('errors',errs[:3]); ctx.close()
    b.close()
# mixer UTILITY (DJM p.75): press and hold QUANTIZE/UTILITY opens, a press closes
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome') if name=='chromium' else p.webkit.launch()
    pg=b.new_context(viewport={'width':1440,'height':900}).new_page(); pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.wait_for_timeout(2500)
    bb=pg.evaluate("(()=>{const r=window.__cdj.mixerPanel.fxQuantize.root.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()")
    pg.mouse.move(bb['x'],bb['y']); pg.mouse.down(); pg.wait_for_timeout(1500); pg.mouse.up(); pg.wait_for_timeout(300)
    a=pg.evaluate("window.__cdj.mixerPanel.utilityOpen")
    pg.mouse.click(bb['x'],bb['y']); pg.wait_for_timeout(300)
    print('mixer', name, 'hold->open', a, 'press->', pg.evaluate("window.__cdj.mixerPanel.utilityOpen")); b.close()
