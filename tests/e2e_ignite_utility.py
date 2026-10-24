"""IGNITE UTILITY: native real-input settings, panel brightness, MIDI tempo/clock fixture, mono output audio and reload persistence."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
import os
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=name=='chromium' and w<900);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack?.banks');g.wait_for_timeout(800)
   def press(sel,touch=False):
    open_navigation(g,g.locator(sel).first)
    n=g.locator(sel).first;n.scroll_into_view_if_needed();g.wait_for_timeout(100);bb=n.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
    assert 0<=x<=w and 0<=y<=h,(name,w,h,sel,bb)
    assert n.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,'covered',sel)
    if touch:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
    g.wait_for_timeout(130)
   touch=w<900
   press('[data-control=power-on-rig]');press('[data-control=connect-full-rig]');press('[data-view=ignite]',True);g.wait_for_timeout(650)
   def setup():
    if g.locator('.ignite-unit [data-control=phone-setup]').is_visible():press('.ignite-unit [data-control=phone-setup]',True)
   setup();press('.ignite-unit [data-control=utility]',touch)
   for label,value in [('BRIGHTNESS DISPLAY','WHITE'),('BRIGHTNESS INDICATOR','1'),('MIDI CH','5'),('ANALOG OUT TUNE','WARM'),('OUTPUT MONO/STEREO','true'),('AUTO REF. PLAYER','2'),('MIXER DELAY SYNC','false')]:
    sel=g.get_by_label('IGNITE '+label,exact=True);sel.scroll_into_view_if_needed();sel.select_option(value)
   u=g.evaluate('__cdj.samplerRack.ignite.utility');assert u['display']=='WHITE' and u['led']==1 and u['midiChannel']==5 and u['analogTune']=='WARM' and u['monoOut'] and u['reference']==2 and not u['mixerDelaySync'],(name,w,h,u)
   press('dialog button:has-text("DONE")',touch);g.wait_for_function('document.querySelector(".ignite-unit").dataset.display==="WHITE"&&document.querySelector(".ignite-unit").dataset.led==="1"')
   bg=g.evaluate('getComputedStyle(document.querySelector(".ignite-screen")).backgroundColor');assert bg=='rgb(233, 241, 238)',(name,w,h,bg)
   setup()
   press('.ignite-unit [data-control=midi]',touch);assert g.evaluate('__cdj.samplerRack.ignite.bpmMode')=='MIDI'
   g.wait_for_function('document.querySelector(".ignite-bpm").textContent.includes("MIDI WAIT")')
   g.evaluate('()=>{const m=__cdj.samplerRack.igniteMidi,s=60000/(132*24);m.handle([0xfa],0);for(let k=0;k<72;k++)m.handle([0xf8],k*s);m.handle([0x94,36,100]);}')
   assert g.evaluate('__cdj.samplerRack.ignite.bpm')==132;g.wait_for_function('document.querySelector(".ignite-bpm").textContent.includes("132.0")&&!document.querySelector(".ignite-bpm").textContent.includes("WAIT")')
   if w==1440:
    g.wait_for_function('__cdj.samplerRack.audio.ready');g.wait_for_timeout(200)
    diff=g.evaluate('''async()=>{const a=__cdj.samplerRack.audio,c=__cdj.engine.ctx,sp=c.createChannelSplitter(2),L=c.createAnalyser(),R=c.createAnalyser();L.fftSize=R.fftSize=2048;a.igniteNode.connect(sp);sp.connect(L,0);sp.connect(R,1);const src=c.createOscillator(),pan=c.createStereoPanner();pan.pan.value=-1;src.connect(pan);pan.connect(a.igniteNode,0,0);src.start();await new Promise(r=>setTimeout(r,300));const l=new Float32Array(2048),r=new Float32Array(2048);L.getFloatTimeDomainData(l);R.getFloatTimeDomainData(r);src.stop();let peak=0,d=0;for(let i=0;i<2048;i++){peak=Math.max(peak,Math.abs(l[i]));d=Math.max(d,Math.abs(l[i]-r[i]));}return{peak,d};}''')
    assert diff['peak']>.01 and diff['d']<1e-4,(name,'mono output',diff)
   g.wait_for_timeout(1500);g.reload();g.wait_for_function('window.__cdj?.samplerRack?.banks');u2=g.evaluate('__cdj.samplerRack.ignite.utility')
   assert u2['display']=='WHITE' and u2['midiChannel']==5 and u2['monoOut'] and u2['reference']==2,(name,w,h,'persist',u2)
   assert not errors,(name,w,h,errors);print(name,w,h,'IGNITE utility/MIDI clock/mono PASS',flush=True)
   if g.evaluate('!!__cdj.engine.ctx'):g.evaluate('__cdj.engine.ctx.close()')
   c.close()
  b.close()
