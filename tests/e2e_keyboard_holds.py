"""Held transport keys release their original deck across focus/blur/power boundaries."""
from browser_support import APP_URL,CHROME
from playwright.sync_api import sync_playwright
import fixture_tracks
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  context=browser.new_context(viewport={'width':1440,'height':900});page=context.new_page();page.goto(APP_URL);page.wait_for_function('window.__cdj?.samplerRack');fixture_tracks.load(page)
  def press(selector):
   loc=page.locator(selector);loc.scroll_into_view_if_needed();r=loc.bounding_box();page.mouse.move(r['x']+r['width']/2,r['y']+r['height']/2);page.mouse.down();page.wait_for_timeout(110);page.mouse.up()
  def ready_a():
   press('[data-view=A]');page.evaluate('()=>{for(const d of __cdj.rig.decks){d.pause();d.setSlip(false);d.seek(d.cuePoint);}}')
  ready_a();page.keyboard.down('c');page.wait_for_function('__cdj.rig.deckA.cueSampler && __cdj.rig.deckA.playing');page.keyboard.press('Tab');page.keyboard.up('c')
  assert page.evaluate('!__cdj.rig.deckA.cueSampler && !__cdj.rig.deckA.playing && !__cdj.rig.deckB.playing'),(name,'Tab changed cue release owner')
  ready_a();page.keyboard.down('c');page.wait_for_function('__cdj.rig.deckA.cueSampler');press('[data-view=B]');page.get_by_label('Touch preview position (seconds)',exact=True).last.click();page.keyboard.up('c')
  assert page.evaluate('!__cdj.rig.deckA.cueSampler && !__cdj.rig.deckA.playing'),(name,'input focus swallowed owned release')
  ready_a();page.evaluate('()=>{const d=__cdj.rig.deckA;d.cues.toggle(0,1);d.setSlip(true);d.play();}');page.keyboard.down('1');page.wait_for_function('__cdj.rig.deckA.playhead.slipping');page.keyboard.press('Tab');page.keyboard.up('1')
  assert page.evaluate('!__cdj.rig.deckA.playhead.slipping && !__cdj.rig.deckB.playhead.slipping'),(name,'hotcue release owner changed')
  ready_a();page.keyboard.down('c');page.wait_for_function('__cdj.rig.deckA.cueSampler')
  if name=='chromium':
   # Playwright pins focus by default: disable that fixture before testing real window focus.
   session=context.new_cdp_session(page);session.send('Emulation.setFocusEmulationEnabled',{'enabled':False});page.bring_to_front();page.keyboard.up('c');ready_a();page.keyboard.down('c');page.wait_for_function('__cdj.rig.deckA.cueSampler');assert page.evaluate('document.hasFocus()'),(name,'native focused precondition missing')
   other=context.new_page();other.goto('about:blank');other.bring_to_front();page.wait_for_function('!document.hasFocus()')
   assert page.evaluate('!__cdj.rig.deckA.cueSampler && !__cdj.rig.deckA.playing'),(name,'actual native focus loss left cue held')
   print(name,'actual focus true→false released held cue PASS',flush=True);other.close();page.bring_to_front();page.keyboard.up('c')
  else:
   # WebKit's runner forces active/focused; native navigation can still test a real hide lifecycle.
   snapshots=[];page.expose_binding('heldNavigationSnapshot',lambda source,value:snapshots.append(value))
   page.evaluate("document.addEventListener('visibilitychange',()=>{if(document.hidden)heldNavigationSnapshot({cue:__cdj.rig.deckA.cueSampler,playing:__cdj.rig.deckA.playing})})")
   page.goto('about:blank')
   if snapshots:
    assert all(not state['cue'] and not state['playing'] for state in snapshots),(name,'real navigation hide left cue held')
    print(name,'actual navigation visibility snapshot released held cue PASS',flush=True)
   else:print(name,'headless window blur/navigation hidden callback unavailable; no native blur claim',flush=True)
   page.goto(APP_URL);page.wait_for_function('window.__cdj?.samplerRack');fixture_tracks.load(page);page.keyboard.up('c')
  ready_a();page.keyboard.down('c');page.wait_for_function('__cdj.rig.deckA.cueSampler');press('[data-control=power-off-rig]');page.wait_for_function('__cdj.samplerRack.patch.poweredOff && !__cdj.rig.deckA.cueSampler');page.keyboard.up('c');page.wait_for_timeout(250)
  assert page.evaluate('__cdj.samplerRack.patch.poweredOff && !__cdj.rig.deckA.playing && !__cdj.rig.deckB.playing && __cdj.engine.ctx.state!=="running"'),(name,'release restarted powered-off audio')
  assert not page.evaluate('__cdj.samplerRack.audio.ready'),(name,'cleanup woke sampler audio')
  page.evaluate('__cdj.engine.ctx.close()');context.close();browser.close();print(name,'native cue/hotcue ownership / input / cold OFF PASS; focus lifecycle result reported above',flush=True)
