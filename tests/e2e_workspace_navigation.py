"""Native keyboard, focus, modal return, outside dismissal and cold navigation."""
from browser_support import CHROME, APP_URL
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for width in [390,1440]:
   c=b.new_context(viewport={'width':width,'height':900});g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
   g.goto(APP_URL);g.wait_for_function('window.__cdj?.navigation && window.__cdj?.samplerRack && window.__cdj?.cueSetup');g.wait_for_function('document.querySelector("[data-view=ignite]")')
   # Start from the document itself: Tab must enter native keyboard navigation,
   # rather than only changing the rig's hidden deck-focus state.
   assert g.evaluate('document.activeElement===document.body')
   g.evaluate('window.addEventListener("keydown",e=>{if(e.key==="Tab")window.initialNavigationTabPrevented=e.defaultPrevented;})')
   g.keyboard.press('Tab');assert g.evaluate('initialNavigationTabPrevented===false && document.activeElement!==document.body'),(name,width,'initial Tab did not enter keyboard navigation')
   equipment=g.locator('[data-nav-toggle=equipment]');equipment.focus();g.keyboard.press('ArrowDown')
   assert g.locator('[data-view=A]').evaluate('(n)=>document.activeElement===n')
   g.keyboard.press('End');assert g.locator('[data-view=ignite]').evaluate('(n)=>document.activeElement===n')
   g.keyboard.press('Home');g.keyboard.press('Tab');assert g.locator('[data-view=mixer]').evaluate('(n)=>document.activeElement===n')
   g.keyboard.press('Escape');assert equipment.evaluate('(n)=>document.activeElement===n');assert equipment.get_attribute('aria-expanded')=='false'
   equipment.click();g.locator('[data-nav-toggle=music]').click();assert equipment.get_attribute('aria-expanded')=='false';assert g.locator('[data-nav-toggle=music]').get_attribute('aria-expanded')=='true'
   g.locator('.wordmark').click();assert g.locator('[data-nav-toggle=music]').get_attribute('aria-expanded')=='false'
   g.locator('#help-menu-btn').click();g.keyboard.press('Escape');assert not g.locator('#help-menu-list').is_visible()
   g.locator('#help-menu-btn').click();g.locator('#wallpaper-btn').click();g.get_by_role('dialog',name='Wallpaper',exact=True).wait_for();g.keyboard.press('Escape');assert not g.locator('.wall-picker').count()
   # A selected view is reflected in the closed Equipment disclosure.
   open_navigation(g,'[data-view=mixer]').click();assert g.locator('[data-view=mixer]').get_attribute('aria-pressed')=='true'
   assert 'has-current' in equipment.get_attribute('class')
   open_navigation(g,'#audio-toggle').click();d=g.get_by_role('dialog',name='Audio settings');d.wait_for();g.keyboard.press('Escape');assert g.locator('[data-nav-toggle=setup]').evaluate('(n)=>document.activeElement===n')
   # Navigation keys must not start playback and remain usable when master is off.
   g.locator('[data-control=power-off-rig]').click();g.wait_for_function('__cdj.samplerRack.patch.poweredOff')
   equipment.focus();g.keyboard.press('Space');assert equipment.get_attribute('aria-expanded')=='true'
   assert g.evaluate('__cdj.rig.decks.every(d=>!d.playing) && __cdj.engine.ctx.state!=="running"')
   g.keyboard.press('ArrowDown');g.keyboard.press('Enter');assert g.evaluate('__cdj.mobile.current==="A"')
   # The existing toolbar travels into Arrange Gear, keeping presets usable there.
   open_navigation(g,'[data-control=arrange-gear]').click();g.get_by_role('dialog',name='Arrange DJ gear').wait_for()
   g.locator('.gear-workspace [data-control=rig-presets]').click();g.get_by_role('dialog',name='Rig presets').wait_for();g.keyboard.press('Escape');g.keyboard.press('Escape')
   g.locator('[data-nav-toggle=setup]').click();assert g.locator('#nav-setup-panel [data-control=rig-presets]').is_visible();g.keyboard.press('Escape')
   g.locator('[data-view=all]').click()
   legal=g.locator('.workspace-legal');legal.locator('summary').click();assert legal.locator('a[href="/THIRD-PARTY-NOTICES.md"]').is_visible()
   panel=legal.locator('.workspace-legal-panel')
   hit=panel.evaluate('(n)=>{const r=n.getBoundingClientRect(),p=[r.x+r.width/2,r.bottom-12],hit=document.elementFromPoint(...p);return {ok:n.contains(hit),point:p,rect:r.toJSON(),hit:hit?.className,footerZ:getComputedStyle(n.closest("footer")).zIndex}}')
   assert hit['ok'],(name,width,'legal panel covered',hit)
   g.keyboard.press('Escape');assert not legal.evaluate('(n)=>n.open')
   assert not errors,errors;print(name,width,'keyboard / focus / cold controls / arrangement / legal PASS',flush=True);c.close()
  b.close()
