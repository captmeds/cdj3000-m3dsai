"""Native modal focus, close and stale-output-list handling across setup/help screens."""
from browser_support import CHROME, APP_URL
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
from pathlib import Path

MUSIC_FIXTURE = Path(__file__).parent / 'fixtures' / 'music-tone.mp3'
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for w,h in [(390,844),(1440,900)]:
   g=browser.new_page(viewport={'width':w,'height':h});errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
   g.goto(APP_URL);g.wait_for_function('window.__cdj?.audioPanel && window.__cdj?.samplerRack');g.wait_for_timeout(300)
   open_navigation(g,'[data-view=B]').click()
   with g.expect_file_chooser() as chooser:
    g.get_by_role('button',name='Load music',exact=True).click()
   chooser.value.set_files(MUSIC_FIXTURE)
   g.wait_for_function("__cdj.rig.deck('B').loaded && !__cdj.rig.deck('A').loaded")
   tracks=open_navigation(g,'#tracks-toggle')
   tracks.focus();g.keyboard.press('Enter')
   assert g.locator('.tracks-close').evaluate('(button)=>button===document.activeElement')
   g.keyboard.press('Escape')
   assert g.locator('#tracks-sheet').is_hidden()
   assert g.evaluate('document.activeElement.id==="nav-music-toggle"')
   def audio():
    open_navigation(g,g.locator('#audio-toggle')).click();d=g.get_by_role('dialog',name='Audio settings',exact=True);d.wait_for();return d
   def focus_inside(d):
    for _ in range(30):
     g.keyboard.press('Tab');assert d.evaluate('(n)=>n.contains(document.activeElement)'),(name,w,'modal focus escaped')
   d=audio();g.wait_for_timeout(1700)
   for label in ['Master output device','Headphone output device','Headphone cue to master mix','Headphone output level']:
    assert d.get_by_label(label,exact=True).count()==1
   focus_inside(d);g.keyboard.press('Escape');assert g.locator('.audio-panel').count()==0
   assert g.evaluate('document.activeElement.getClientRects().length>0 && document.activeElement.closest(".app-header")'),(name,w,'return focus invisible')
   # Cancel immediately while output discovery is pending, then reopen.
   g.evaluate('''()=>{const a=__cdj.engine;window.__originalOutputs=a.listOutputDevices.bind(a);a.listOutputDevices=()=>new Promise(r=>setTimeout(()=>r([]),500));}''')
   d=audio();g.keyboard.press('Escape');g.wait_for_timeout(650);assert g.locator('.audio-panel').count()==0
   d=audio();g.wait_for_timeout(650);assert d.is_visible();d.get_by_role('button',name='Close audio settings',exact=True).click();g.evaluate('__cdj.engine.listOutputDevices=__originalOutputs')
   for trigger,label,selector in [('#about-btn','About PRODJ3000','.about-modal'),('#changelog-btn','Changelog','.changelog-modal')]:
    g.locator('#help-menu-btn').click();g.locator(trigger).click();d=g.get_by_role('dialog',name=label,exact=True);d.wait_for();focus_inside(d);g.keyboard.press('Escape');g.wait_for_timeout(100);assert g.locator(selector).count()==0
    assert g.evaluate('document.activeElement.id==="help-menu-btn"')
   # Slow metadata cannot recreate a dismissed About dialog or create duplicates.
   g.evaluate('''async()=>{const m=await import('/src/ui/about.js');const slow=async()=>{await new Promise(r=>setTimeout(r,500));return {json:async()=>({version:'test'})}};m.openAbout(slow);m.openAbout(slow);}''')
   assert g.locator('.about-modal').count()==1
   g.keyboard.press('Escape');g.wait_for_timeout(650);assert g.locator('.about-modal').count()==0
   assert not errors,errors
   print(name,w,'Audio/About/Changelog labels, focus, Escape, delayed discovery PASS',flush=True);g.close()
  browser.close()
