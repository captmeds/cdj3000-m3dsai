"""Native held touch cue plays a separate headphone read head while paused main stays quiet."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
import base64,math,struct
rate=8000
pcm=b''.join(struct.pack('<h',int(9000*math.sin(2*math.pi*220*i/rate))) for i in range(rate*8))
wav=b'RIFF'+struct.pack('<I',36+len(pcm))+b'WAVEfmt '+struct.pack('<IHHIIHH',16,1,1,rate,rate*2,2,16)+b'data'+struct.pack('<I',len(pcm))+pcm
encoded=base64.b64encode(wav).decode()
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for touch in [False,True]:
   page=browser.new_page(viewport={'width':390 if touch else 1440,'height':844 if touch else 900},has_touch=touch);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(APP_URL);page.wait_for_function('window.__cdj?.samplerRack')
   page.evaluate('''async text=>{const bytes=Uint8Array.from(atob(text),x=>x.charCodeAt(0));await __cdj.loadFile('A',new File([bytes],'preview-tone.wav',{type:'audio/wav'}));const d=__cdj.rig.deckA;d.pause();d.seek(.4);for(const c of __cdj.rig.mixer.channels){c.cueA=false;c.cueB=false;}const e=__cdj.engine;window.previewMeters={};for(const[k,n]of[['master',e.masterSum],['cue',e.cueSumA]]){const a=e.ctx.createAnalyser();a.fftSize=4096;n.connect(a);previewMeters[k]=a;}}''',encoded)
   def point(loc):
    open_navigation(page,loc)
    loc.scroll_into_view_if_needed();r=loc.bounding_box();return r['x']+r['width']/2,r['y']+r['height']/2
   x,y=point(page.locator('[data-view=A]'));page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(110);page.mouse.up();page.wait_for_timeout(200)
   page.get_by_label('Touch preview position (seconds)',exact=True).first.fill('3')
   button=page.locator('[data-midi-scope=deckA] [data-control=touch-cue]');x,y=point(button)
   before=page.evaluate('__cdj.rig.deckA.position')
   session=page.context.new_cdp_session(page) if touch and name=='chromium' else None
   if touch and name=='chromium':session.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
   elif touch:
    # WebKit Playwright exposes native touchscreen tap only; hold through the accessible keyboard as a second held input below.
    page.touchscreen.tap(x,y);button.focus();page.keyboard.down('Space')
   else:page.mouse.move(x,y);page.mouse.down()
   page.wait_for_timeout(650)
   state=page.evaluate('''()=>({active:__cdj.touchPreview.active,point:__cdj.rig.deckA.touchCue,position:__cdj.rig.deckA.position,playing:__cdj.rig.deckA.playing,rms:Object.fromEntries(Object.entries(previewMeters).map(([k,a])=>{const d=new Float32Array(a.fftSize);a.getFloatTimeDomainData(d);return[k,Math.sqrt(d.reduce((s,v)=>s+v*v,0)/d.length)];}))})''')
   assert state['active'] and state['point']==3 and not state['playing'] and abs(state['position']-before)<.01,(name,touch,state)
   assert state['rms']['cue']>.005 and state['rms']['master']<.0001,(name,touch,state)
   if touch and name=='chromium':session.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
   elif touch:page.keyboard.up('Space')
   else:page.mouse.up()
   page.wait_for_timeout(250)
   released=page.evaluate('''()=>{const a=previewMeters.cue,d=new Float32Array(a.fftSize);a.getFloatTimeDomainData(d);return {active:__cdj.touchPreview.active,point:__cdj.rig.deckA.touchCue,rms:Math.sqrt(d.reduce((s,v)=>s+v*v,0)/d.length)}}''')
   assert not released['active'] and released['point'] is None and released['rms']<.0001,(name,touch,released)
   assert not errors,errors;page.evaluate('__cdj.engine.ctx.close()');page.close();print(name,'touch/keyboard' if touch else 'mouse','paused preview / cue PCM isolation / held release PASS',state,flush=True)
  browser.close()
