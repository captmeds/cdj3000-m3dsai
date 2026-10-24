"""Restored tempo handle zero alignment and native fader input on both decks."""
from browser_support import CHROME,APP_URL
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for w,h in [(390,844),(844,390),(1440,900)]:
   g=b.new_page(viewport={'width':w,'height':h});g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack');g.locator('[data-control=power-on-rig]').click()
   for deck in ['A','B']:
    open_navigation(g,g.locator('[data-view='+deck+']')).click();g.wait_for_timeout(200)
    root=g.locator('[data-midi-scope=deck'+deck+']');f=root.locator('.tempo-slider');cap=f.locator('.slider-cap')
    def check_zero():
     g.wait_for_timeout(60);r=cap.bounding_box();lamp=root.locator('.tempo-reset-lamp').bounding_box();assert abs(r['y']+r['height']/2-lamp['y']-lamp['height']/2)<2,(name,w,deck,r,lamp)
     assert g.evaluate('__cdj.rig.deck'+deck+'.tempo.tempoPercent')==0
    check_zero()
    for sign in [-1,1]:
     r=cap.bounding_box();rail=f.bounding_box();x=r['x']+r['width']/2;g.mouse.move(x,r['y']+r['height']/2);g.mouse.down();g.mouse.move(x,rail['y']+(5 if sign<0 else rail['height']-5),steps=8);g.mouse.up();g.wait_for_timeout(60);assert sign*g.evaluate('__cdj.rig.deck'+deck+'.tempo.tempoPercent')>0
     r=cap.bounding_box();rail=f.bounding_box();assert rail['y']<=r['y'] and r['y']+r['height']<=rail['y']+rail['height']
    f.dblclick();check_zero()
    r=cap.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2;travel=f.bounding_box()['height']*.2
    g.mouse.move(x,y);g.mouse.down();g.mouse.move(x,y+travel,steps=8);g.mouse.up();assert g.evaluate('__cdj.rig.deck'+deck+'.tempo.tempoPercent')>0
    f.dblclick();check_zero()
   print(name,w,'both decks zero/endpoints/native drag/reset PASS',flush=True);g.close()
  b.close()
