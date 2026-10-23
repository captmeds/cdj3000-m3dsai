"""Full studio row geometry in both native engines; retain narrow-screen stacking."""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for w,h in [(820,1180),(1180,820),(1440,900),(390,844)]:
   g=b.new_page(viewport={'width':w,'height':h});g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack?.workspace');g.wait_for_timeout(700)
   boxes=g.evaluate('''()=>Object.fromEntries(['deckA','deckB','mixer','efx','rmx','djs','ignite'].map(k=>{const r=document.querySelector('.stage [data-midi-scope='+k+']').getBoundingClientRect();return[k,{x:r.x,y:r.y,w:r.width,h:r.height}]}))''')
   if w>760:
    for a,c in [('efx','rmx'),('djs','ignite')]:
     assert abs(boxes[a]['y']-boxes[c]['y'])<2,(name,w,boxes)
     assert boxes[a]['x']+boxes[a]['w']<=boxes[c]['x']+1,(name,w,boxes)
    left=boxes['deckA']['x'];right=boxes['deckB']['x']+boxes['deckB']['w']
    for a,c in [('efx','rmx'),('djs','ignite')]:
     assert abs(boxes[a]['x']-left)<2,(name,w,a,'left edge',boxes)
     assert abs(boxes[c]['x']+boxes[c]['w']-right)<2,(name,w,c,'right edge',boxes)
     assert abs(boxes[a]['w']-boxes[c]['w'])<2,(name,w,'equal halves',boxes)
    assert boxes['efx']['y']>=max(boxes[k]['y']+boxes[k]['h'] for k in ['deckA','deckB','mixer'])-1
    assert boxes['djs']['y']>=max(boxes[k]['y']+boxes[k]['h'] for k in ['efx','rmx'])-1
   else:
    assert boxes['rmx']['y']>boxes['efx']['y']
   assert g.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
   g.screenshot(path=str(Path(TEST_WORKSPACE)/('studio-rows-'+name+'-'+str(w)+'.png')))
   print(name,w,'PASS',flush=True);g.close()
  b.close()
