import sys
from playwright.sync_api import sync_playwright
URL=sys.argv[1] if len(sys.argv)>1 else 'http://localhost:8766/index.html'
P="[...window.__cdj.deckPanels.values()][0]"
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome') if name=='chromium' else p.webkit.launch()
    pg=b.new_page(viewport={'width':1440,'height':900}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); pg.wait_for_timeout(2500)
    deck=pg.locator('section.deck').first
    def click(loc):
      bb=loc.bounding_box(); pg.mouse.click(bb['x']+bb['width']/2, bb['y']+bb['height']/2); pg.wait_for_timeout(200)
    sel=deck.locator('.rotary-dial').first; sb=sel.bounding_box(); sc=(sb['x']+sb['width']/2, sb['y']+sb['height']/2)
    def turn(n):
      pg.mouse.move(*sc)
      for _ in range(abs(n)): pg.mouse.wheel(0, 100 if n>0 else -100); pg.wait_for_timeout(120)
    menu=deck.locator('button.screen-key', has_text='MENU').first; back=deck.locator('button', has_text='BACK').first
    cats=pg.evaluate(f"(()=>{{const p={P}; return [0,1,2,4].map(c=>[c,p.utilityItemsFor(c).map(i=>[i.label,i.values.length,i.current])]);}})()")
    results={}
    for c,items in cats:
      for i,(label,n,cur) in enumerate(items):
        if n<2: continue
        click(menu)  # open (from WAVE)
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
        click(menu)  # close
    bad={k:v for k,v in results.items() if v[2]!='OK'}
    print(name, len(results),'items changed via real controls; not changed:', bad, 'screen', pg.evaluate(f"{P}.screen"), 'errors', errs[:3]); b.close()
