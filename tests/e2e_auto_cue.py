"""Auto Cue state feedback and actual memory seek; generated local PCM, no shipped music."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
import base64,math,struct
rate=8000
pcm=b''.join(struct.pack('<h',int(1000*math.sin(2*math.pi*220*i/rate))) for i in range(rate*12))
wav=b'RIFF'+struct.pack('<I',36+len(pcm))+b'WAVEfmt '+struct.pack('<IHHIIHH',16,1,1,rate,rate*2,2,16)+b'data'+struct.pack('<I',len(pcm))+pcm
encoded=base64.b64encode(wav).decode()
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in [(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=name=='chromium' and w<900);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack')
   g.evaluate('''async text=>{const bytes=Uint8Array.from(atob(text),x=>x.charCodeAt(0));await __cdj.loadFile('A',new File([bytes],'original-cue-tone.wav',{type:'audio/wav'}));__cdj.rig.deckA.quantize=false;}''',encoded)
   def press(loc,touch=False,hold=False):
    open_navigation(g,loc)
    loc.scroll_into_view_if_needed();bb=loc.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
    assert 0<x<w and 0<y<h,(name,w,h,bb)
    assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,'covered')
    if touch:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(1100 if hold else 120);g.mouse.up()
    g.wait_for_timeout(80)
   press(g.locator('[data-control=power-on-rig]'));g.wait_for_function('__cdj.engine.ctx.state==="running"');press(g.locator('.view-switch [data-view=A]'));g.wait_for_timeout(500)
   button=g.locator('.deck[data-midi-scope=deckA] [data-legacy-control=auto-cue]')
   assert button.get_attribute('aria-pressed')=='false'
   g.evaluate("__cdj.rig.deckA.track.memoryCues=[{at:2}];__cdj.rig.deckA.seek(5)")
   mode=g.evaluate('__cdj.rig.deckA.timeMode');press(button,True);assert g.evaluate('__cdj.rig.deckA.timeMode')!=mode;assert not g.evaluate('__cdj.rig.deckA.autoCue');press(button,hold=True)
   assert g.evaluate('__cdj.rig.deckA.autoCue')
   assert abs(g.evaluate('__cdj.rig.deckA.position')-2)<.02
   assert button.get_attribute('aria-pressed')=='true'
   assert 'on' in button.get_attribute('class').split()
   assert 'AUTO CUE ON' in g.locator('.deck[data-midi-scope=deckA] .player-status').inner_text()
   g.evaluate('__cdj.rig.deckA.seek(5)')
   press(button,hold=True)
   assert not g.evaluate('__cdj.rig.deckA.autoCue')
   assert abs(g.evaluate('__cdj.rig.deckA.position')-5)<.02
   assert button.get_attribute('aria-pressed')=='false'
   assert 'on' not in button.get_attribute('class').split()
   button.focus();g.keyboard.down('Enter');g.wait_for_timeout(1100);g.keyboard.up('Enter');g.wait_for_timeout(100)
   assert button.get_attribute('aria-pressed')=='true'
   assert abs(g.evaluate('__cdj.rig.deckA.position')-2)<.02
   assert not errors,(name,w,h,errors)
   print(name,w,h,'Auto Cue native touch/mouse/keyboard feedback and memory seek PASS',flush=True)
   g.evaluate('__cdj.engine.ctx.close()');c.close()
  b.close()
