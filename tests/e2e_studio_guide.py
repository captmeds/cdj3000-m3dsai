"""Native first-mix workflow: cold power, explicit listening, safe starter pattern."""
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
import os
with sync_playwright() as p:
 for engine in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME) if engine=='chromium' else p.webkit.launch()
  for w,h in [(390,844),(1440,900)]:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True);g=c.new_page();g.goto(APP_URL);g.wait_for_function('window.__cdj?.studio')
   def press(text):
    scope=g.locator('.studio-dialog') if g.locator('.studio-dialog').count() else g;n=scope.get_by_role('button',name=text,exact=True);n.scroll_into_view_if_needed();r=n.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
    assert n.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]);g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up();g.wait_for_timeout(100)
   g.evaluate('()=>document.querySelector("[data-control=power-off-rig]").click()');press('STUDIO');press('I HEARD BOTH TEST OUTPUTS');assert 'Turn MASTER ON' in g.locator('.studio-message').inner_text();assert not g.evaluate('localStorage.getItem("djpro3000:headphones-heard")')
   press('MASTER ON');g.wait_for_function('__cdj.engine.ctx?.state==="running"');press('STUDIO');press('I HEARD BOTH TEST OUTPUTS');assert 'listening check' in g.locator('.studio-message').inner_text()
   press('CREATE STARTER GROOVE');g.wait_for_function('document.querySelector(".studio-message").textContent.includes("Starter groove created")');steps=g.evaluate('__cdj.samplerRack.djs.current().steps');assert sum(sum(bool(v) for v in row) for row in steps)==10;assert not g.evaluate('__cdj.samplerRack.djs.playing')
   press('CREATE STARTER GROOVE');assert 'already has steps' in g.locator('.studio-message').inner_text();assert g.evaluate('__cdj.samplerRack.djs.current().steps')==steps
   press('OPEN MIX MOMENTS');assert g.evaluate('__cdj.performanceView.opened&&!__cdj.performanceView.libraryOpen');assert g.locator('.mix-moments').is_visible();assert g.evaluate('__cdj.performanceView.moments.clip===null')
   g.evaluate('__cdj.engine.ctx.close()');c.close();print(engine,w,'native cold/listening confirmation / non-destructive starter / Moments shortcut PASS',flush=True)
  b.close()
