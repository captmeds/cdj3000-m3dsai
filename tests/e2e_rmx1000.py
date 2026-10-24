"""RMX real held mouse/native touch matrix, model/DSP attachment and serial loop changes."""
from navigation_support import open_navigation
from browser_support import CHROME, TEST_WORKSPACE, APP_URL
from playwright.sync_api import sync_playwright
import re,os
SIZES=[(390,844,True,'phone'),(430,932,True,'phone-max'),(844,390,True,'phone-land'),(820,1180,True,'tablet'),(1180,820,True,'tablet-land'),(1440,900,False,'desktop')]
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h,touch,tag in SIZES:
   if os.environ.get('RACK_SIZES') and tag not in os.environ['RACK_SIZES'].split():continue
   c=b.new_context(viewport={'width':w,'height':h},has_touch=touch,is_mobile=touch and name=='chromium');pg=c.new_page();errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.goto(APP_URL);pg.wait_for_function('window.__cdj?.rmxPanel');pg.wait_for_timeout(900)
   cdp=c.new_cdp_session(pg) if touch and name=='chromium' else None
   def press(loc):
    open_navigation(pg,loc)
    bb=loc.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
    assert 0<x<w and 0<y<h,(name,tag,'outside',loc.inner_text(),bb)
    assert loc.evaluate('(n,[x,y])=>{const t=document.elementFromPoint(x,y);return n===t||n.contains(t)}',[x,y]),(name,tag,'covered',loc.inner_text(),bb)
    if cdp:cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]});pg.wait_for_timeout(120);cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
    elif touch:pg.touchscreen.tap(x,y)
    else:pg.mouse.move(x,y);pg.mouse.down();pg.wait_for_timeout(120);pg.mouse.up()
    pg.wait_for_timeout(60)
   def button(text):return pg.locator('.rmx1000 button').filter(has_text=re.compile('^\\s*'+re.escape(text)+'\\s*$')).first
   press(pg.locator('[data-view=rmx]'));pg.wait_for_timeout(800)
   box=pg.locator('.rmx1000').bounding_box();floor=pg.evaluate("Math.min(innerHeight,...[...document.querySelectorAll('footer,.view-switch')].filter(n=>getComputedStyle(n).position==='fixed').map(n=>n.getBoundingClientRect().top))")
   assert box['x']>=-2 and box['y']>=-2 and box['x']+box['width']<=w+2 and box['y']+box['height']<=floor+2,(name,tag,box,floor)
   press(button('QUANTIZE'));assert pg.evaluate('__cdj.rmx.quantize')
   for src,key in [('INPUT','fxInput'),('X-PAD','fxXpad')]:
    press(button(src));assert not pg.evaluate('__cdj.rmx.'+key);press(button(src));assert pg.evaluate('__cdj.rmx.'+key)
   for fx in ['BPF ECHO','ECHO','NOISE','SPIRAL UP','REVERB UP','HPF ECHO','LPF ECHO','CRUSH ECHO','SPIRAL DOWN','REVERB DOWN']:
    press(pg.locator('.rmx-scene').filter(has_text=re.compile('^'+re.escape(fx)+'$')));assert pg.evaluate('__cdj.rmx.scene')==fx,(name,tag,fx)
   for fx in ['ISOLATOR','CUT / ADD','TRANS / ROLL','GATE / DRIVE']:
    press(button(fx));assert pg.evaluate('__cdj.rmx.isolate')==fx.replace(' / ','/'),(name,tag,fx)
   knob=pg.locator('.rmx1000 [role=slider][aria-label=LOW]');knob.focus();pg.keyboard.press('End');assert pg.evaluate('__cdj.rmx.low')==1
   for sound in ['KICK','SNARE','CLAP','HI HAT']:press(button(sound));assert pg.evaluate('__cdj.rmx.sound')==sound
   pg.wait_for_function('__cdj.engine.rmx',timeout=20000)
   press(button('HOLD'));press(pg.locator('.rmx-xpad'));assert pg.evaluate('__cdj.rmx.padActive&&!__cdj.rmx.padTouch');press(button('HOLD'));assert not pg.evaluate('__cdj.rmx.padActive')
   press(pg.locator('.rmx1000 [aria-label="OVERDUB DELETE"]'));assert pg.evaluate('__cdj.rmx.overdub')=='STANDBY';press(button('KICK'));assert pg.evaluate('__cdj.rmx.overdub')=='PLAY';press(pg.locator('.rmx1000 [aria-label="OVERDUB DELETE"]'));assert pg.evaluate('__cdj.rmx.overdub')=='OFF'
   lever=pg.locator('.rmx1000 [aria-label="Release lever"]');lever.focus();pg.keyboard.press('End');assert pg.evaluate('__cdj.rmx.release')==1;pg.keyboard.press('Home');assert pg.evaluate('__cdj.rmx.release===0&&__cdj.rmx.scene===null&&__cdj.rmx.isolate===null')
   press(button('MIDI SETUP'));assert pg.evaluate('!!__cdj.rmx.setup');press(button('MIDI SETUP'));assert not pg.evaluate('!!__cdj.rmx.setup')
   if tag=='desktop':
    # The external meter measures the final bus through every loop reorder, including
    # two successive orders with the same final unit (the previous double-return bug).
    pg.evaluate('__cdj.samplerRack.audio.ensure()');pg.wait_for_function('__cdj.samplerRack.audio.ready');pg.evaluate("()=>{__cdj.rig.mixer.setInsert(true);const r=__cdj.samplerRack,c=__cdj.engine.ctx,a=c.createAnalyser();a.fftSize=1024;__cdj.engine.masterSum.connect(a);window.returnMeter=a;const tone=Float32Array.from({length:Math.round(c.sampleRate*.2)},(_,i)=>.05*Math.sin(2*Math.PI*440*i/c.sampleRate));r.audio.install('ci-return-tone',[tone,tone],c.sampleRate,'ignite');r.ignite.assign(0,{sample:'ci-return-tone',duration:.2,mode:'loop'});}");levels=[]
    for loop in ['EFX>RMX','RMX','RMX>EFX','EFX','EFX>RMX']:
     pg.locator('.rmx-loop-select').select_option(loop);pg.wait_for_timeout(200);assert pg.evaluate('__cdj.engine.fxLoop')==loop
     # A continuous local loop cannot expire between the pad and a delayed runner poll.
     peak=pg.evaluate('''async()=>{const r=__cdj.samplerRack,e=__cdj.engine;await e.ctx.resume();const readyUntil=performance.now()+5000;while(!e.efxMeter||!e.rmxMeter){if(performance.now()>readyUntil)throw Error('External effect DSP did not report ready');await new Promise(resolve=>setTimeout(resolve,25));}r.ignite.pad(0);let peak=0;const until=performance.now()+5000;try{for(let i=0;i<20||(peak<=.01&&performance.now()<until);i++){await new Promise(r=>setTimeout(r,25));const d=new Float32Array(1024);returnMeter.getFloatTimeDomainData(d);for(const x of d)peak=Math.max(peak,Math.abs(x));}return peak;}finally{if(r.ignite.slots[0].playing)r.ignite.pad(0);}}''');assert .01<peak<1,(name,loop,peak);levels.append(peak)
    assert all(abs(x/levels[0]-1)<.1 for x in levels),(name,'return continuity between loop orders',levels)
    print(name,'all return loop levels',levels,flush=True)
    settings=pg.evaluate('__cdj.settingsFile.build()');pg.evaluate('s=>{__cdj.rmx.setKnob("outputLevel",1);__cdj.settingsFile.loadText(JSON.stringify(s))}',settings);assert pg.evaluate('__cdj.rmx.outputLevel')==settings['rmx1000']['outputLevel']
   pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/rmx-{name}-{tag}.png');assert not errors,(name,tag,errors);print(name,tag,'RMX PASS',flush=True);c.close()
  b.close()
