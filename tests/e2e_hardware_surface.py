"""Original hardware skin: bounded controls and real native mixer faders."""
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for w,h in [(1440,1100),(390,844)]:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=w<600);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
   g.goto(APP_URL);g.wait_for_function('window.__cdj && __cdj.rig');g.wait_for_timeout(700)
   for view,selector in [('A','.deck[data-midi-scope=deckA]'),('mixer','.mixer')]:
    g.locator('.view-switch [data-view="'+view+'"]').click();g.wait_for_timeout(350)
    panel=g.locator(selector)
    outside=panel.evaluate('''r=>{const b=r.getBoundingClientRect();return [...r.querySelectorAll('button,select,input:not([type=file]),.knob-dial,.jog')].filter(n=>{const s=getComputedStyle(n),a=n.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&a.width&&a.height&&(a.left<b.left-1||a.right>b.right+1||a.top<b.top-1||a.bottom>b.bottom+1)}).map(n=>n.getAttribute('aria-label')||n.textContent)}''')
    assert not outside,(name,w,view,'controls escape chassis',outside)
    if view=='mixer':
     assert panel.locator('.channel-strip').count()==4
     assert panel.locator('.hardware-phones .mixer-section').count()==2
     for i in range(4):
      f=panel.locator('.channel-strip input[type=range]').nth(i);f.scroll_into_view_if_needed();f.focus();g.keyboard.press('Home');g.wait_for_timeout(40)
      assert abs(g.evaluate(f'__cdj.rig.mixer.channels[{i}].fader'))<.01
      g.keyboard.press('End');g.wait_for_timeout(40)
      assert abs(g.evaluate(f'__cdj.rig.mixer.channels[{i}].fader')-1)<.01
      assert f.evaluate('n=>getComputedStyle(n).writingMode')=='vertical-lr'
     fx=panel.locator('.beat-fx-hardware').bounding_box();ch=panel.locator('.mixer-channels').bounding_box();assert fx['x']>=ch['x']+ch['width']-1
    Path(TEST_WORKSPACE).mkdir(parents=True,exist_ok=True);g.screenshot(path=str(Path(TEST_WORKSPACE)/f'hardware-{name}-{w}-{view}.png'))
   assert not errors,errors
   print(name,w,h,'chassis bounds, four native vertical faders, right-side effects PASS',flush=True);c.close()
  b.close()
