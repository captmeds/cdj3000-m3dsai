"""IGNITE SAMPLE BROWSE: real input; load file, save/favorite bank, temporary bank, built-in bank, reload persistence."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from pathlib import Path
from playwright.sync_api import sync_playwright
import os,math,struct,wave
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
wav=Path(TEST_WORKSPACE)/'browse-tone.wav';tone=[.2*math.sin(i*.1) for i in range(8000)]
with wave.open(str(wav),'wb') as f:f.setparams((1,2,8000,8000,'NONE','not compressed'));f.writeframes(struct.pack('<8000h',*[round(v*32767) for v in tone]))
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   touch=w<900;c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=name=='chromium' and touch);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack?.banks');g.wait_for_timeout(800)
   def press(sel,t=touch):
    open_navigation(g,g.locator(sel).first)
    n=g.locator(sel).first;n.scroll_into_view_if_needed();g.wait_for_timeout(100);bb=n.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
    assert 0<=x<=w and 0<=y<=h,(name,w,h,sel,bb)
    assert n.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,'covered',sel)
    if t:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
    g.wait_for_timeout(150)
   def browse():
    if g.locator('.ignite-unit [data-control=phone-setup]').is_visible():press('.ignite-unit [data-control=phone-setup]',True)
    press('.ignite-unit [data-control=browse]');g.wait_for_selector('dialog.ignite-browse')
   press('[data-control=power-on-rig]');press('[data-view=ignite]',True);g.wait_for_timeout(650)
   browse()
   with g.expect_file_chooser() as ch:press('dialog button:has-text("LOAD AUDIO FILE")')
   ch.value.set_files(wav);g.wait_for_function('__cdj.samplerRack.ignite.slots[0].sample.startsWith("local:")');sid=g.evaluate('__cdj.samplerRack.ignite.slots[0].sample')
   browse();g.get_by_label('Bank name',exact=True).fill('Test bank '+name);press('dialog [aria-label="Save as favorite"]');press('dialog button:has-text("SAVE BANK")');g.wait_for_selector('dialog.ignite-browse')
   assert g.locator('dialog.ignite-browse').inner_text().count('Test bank '+name)>=2,'favorite+bank listed'
   press('dialog [aria-label="Load bank BUILT-IN"]');g.wait_for_function('__cdj.samplerRack.ignite.slots[0].sample==="ignite-0"')
   browse();press(f'dialog [aria-label="Load favorite bank Test bank {name}"]');g.wait_for_function(f'__cdj.samplerRack.ignite.slots[0].sample==="{sid}"')
   g.evaluate('__cdj.samplerRack.ignite.selected=2');browse();press('dialog [aria-label="Set browse-tone.wav on selected slot"]');g.wait_for_function(f'__cdj.samplerRack.ignite.slots[2].sample==="{sid}"')
   g.wait_for_timeout(1500);g.reload();g.wait_for_function('window.__cdj?.samplerRack?.banks');g.wait_for_timeout(500)
   assert g.evaluate('__cdj.samplerRack.ignite.slots[0].sample')==sid,'persist'
   press('[data-view=ignite]',True);g.wait_for_timeout(650);browse();assert 'Test bank '+name in g.locator('dialog.ignite-browse').inner_text()
   assert not errors,(name,w,h,errors);print(name,w,h,'IGNITE browse PASS',flush=True)
   if g.evaluate('!!__cdj.engine.ctx'):g.evaluate('__cdj.engine.ctx.close()')
   c.close()
  b.close()
