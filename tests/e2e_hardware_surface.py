"""Actual licensed historical faces over rewritten audio/model bindings."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from playwright.sync_api import sync_playwright
from pathlib import Path
import os
SIZES=[tuple(map(int,size.split('x'))) for size in os.environ.get('HARDWARE_SIZES','390x844,430x932,844x390,820x1180,1180x820,1440x900').split(',')]
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium,webkit').split(','):
  b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=w<600);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
   g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack');g.wait_for_timeout(700)
   assert g.get_by_role('button',name='ALL',exact=True).get_attribute('data-view')=='all'
   assert g.locator('.efx1000').is_visible()
   open_navigation(g,g.locator('.view-switch [data-view=booth]')).click();g.wait_for_timeout(250)
   assert g.locator('.stage.classic-booth').count()==1
   assert g.locator('.deck.legacy-deck-face .housing').count()==2
   assert g.locator('.mixer.legacy-mixer-face > .chassis').count()==1
   assert not g.locator('.rig-playback').is_visible()
   boxes=[g.locator(sel).bounding_box() for sel in ['.deck[data-midi-scope=deckA]','.mixer','.deck[data-midi-scope=deckB]']]
   assert boxes[0]['x']+boxes[0]['width']<boxes[1]['x'] and boxes[1]['x']+boxes[1]['width']<boxes[2]['x'],boxes
   assert boxes[1]['width']>boxes[0]['width']*1.2
   g.locator('[data-control=power-on-rig]').click()
   for view,selector in [('A','.deck[data-midi-scope=deckA]'),('mixer','.mixer')]:
    open_navigation(g,g.locator('.view-switch [data-view="'+view+'"]')).click();g.wait_for_timeout(350);panel=g.locator(selector)
    if view=='A':
     assert panel.locator('.legacy-jog').bounding_box()['width']/panel.bounding_box()['width']>.65
     assert panel.locator('[data-legacy-control=auto-cue]').is_visible()
     assert panel.locator('.transport-play').evaluate("n=>getComputedStyle(n).borderTopLeftRadius")=="50%"
     assert panel.get_by_role('button',name='SD — load music from this computer').count() or panel.locator('.sd-slot').is_visible()
    else:
     circles=panel.locator('.face-knob .knob-dial').evaluate_all("nodes=>nodes.map(n=>n.getBoundingClientRect()).filter(r=>r.width&&r.height).map(r=>r.width/r.height)")
     assert circles and all(abs(r-1)<.03 for r in circles),('historical round knobs must not inherit generic panel minimum widths',circles)
     assert panel.locator('.channel-fader').count()==4
     for i in range(4):
      f=panel.locator('.channel-fader').nth(i);f.focus();g.keyboard.press('Home');g.wait_for_timeout(40)
      assert abs(g.evaluate(f'__cdj.rig.mixer.channels[{i}].fader'))<.01
      g.keyboard.press('End');g.wait_for_timeout(40)
      assert abs(g.evaluate(f'__cdj.rig.mixer.channels[{i}].fader')-1)<.01
      r=f.bounding_box();g.mouse.move(r['x']+r['width']/2,r['y']+r['height']*.2);g.mouse.down();g.mouse.move(r['x']+r['width']/2,r['y']+r['height']*.7,steps=8);g.mouse.up()
      assert g.evaluate(f'__cdj.rig.mixer.channels[{i}].fader')<.9
     settings=panel.locator('[data-control=mixer-settings]');settings.tap() if w<600 else settings.click(delay=120)
     dialog=g.get_by_role('dialog',name='DJM-A9 settings');dialog.wait_for(state='visible')
     assert dialog.locator('.mixer-utility-items select').count()>0
     r=dialog.bounding_box();assert r['x']>=0 and r['y']>=0 and r['x']+r['width']<=w+1 and r['y']+r['height']<=h+1,r
     g.get_by_role('button',name='EXIT UTILITY',exact=True).click();assert not dialog.is_visible()
     settings.tap() if w<600 else settings.click(delay=120);g.keyboard.press('Escape');assert not dialog.is_visible()
     cross=panel.locator('.cross-fader');cross.focus();g.keyboard.press('Home');g.wait_for_timeout(40);assert g.evaluate('__cdj.rig.mixer.crossfader')<-.99
     g.keyboard.press('End');g.wait_for_timeout(40);assert g.evaluate('__cdj.rig.mixer.crossfader')>.99
     cap=cross.locator('.slider-cap').bounding_box();rail=cross.bounding_box()
     assert cap['y']>=rail['y'] and cap['y']+cap['height']<=rail['y']+rail['height']+1,(cap,rail)
     g.keyboard.press('Home');g.keyboard.press('ArrowRight');g.wait_for_timeout(40)
     assert g.evaluate('__cdj.rig.mixer.crossfader')<-.9
    Path(TEST_WORKSPACE).mkdir(parents=True,exist_ok=True);g.screenshot(path=str(Path(TEST_WORKSPACE)/f'exact-theme-{name}-{w}-{view}.png'))
   open_navigation(g,g.locator('.view-switch [data-view=all]')).click();g.wait_for_timeout(250);assert g.locator('.efx1000').is_visible()
   open_navigation(g,g.locator('.view-switch [data-view=booth]')).click();g.wait_for_timeout(250);assert not g.locator('.rig-playback').is_visible()
   open_navigation(g,g.locator('[data-control=arrange-gear]')).click();g.get_by_role('dialog',name='Arrange DJ gear').wait_for(state='visible')
   assert g.locator('.gear-card').evaluate_all("""cards=>cards.every(card=>{const b=card.getBoundingClientRect(),r=card.querySelector('.gear-content>*').getBoundingClientRect();return r.width<=b.width+1&&r.height+44<=b.height+2})""")
   g.get_by_role('button',name='CLOSE ARRANGEMENT',exact=True).click();g.wait_for_timeout(250);assert g.locator('.stage.classic-booth').count()==1
   assert not errors,errors
   print(name,w,h,'exact theme / native pointer+keyboard faders / views / arrangement PASS',flush=True)
   g.evaluate('__cdj.engine.ctx.close()');c.close()
  b.close()
