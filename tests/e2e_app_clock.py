"""Actual application frame: native PLAY advances model/display; PAUSE and suspended audio do not."""
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
import base64,math,struct
rate=8000
pcm=b''.join(struct.pack('<h',int(1200*math.sin(2*math.pi*220*i/rate))) for i in range(rate*12))
wav=b'RIFF'+struct.pack('<I',36+len(pcm))+b'WAVEfmt '+struct.pack('<IHHIIHH',16,1,1,rate,rate*2,2,16)+b'data'+struct.pack('<I',len(pcm))+pcm
encoded=base64.b64encode(wav).decode()
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in [(390,844),(1440,900)]:
   page=browser.new_page(viewport={'width':w,'height':h},has_touch=True);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(APP_URL);page.wait_for_function('window.__cdj?.samplerRack')
   page.evaluate('''async text=>{const bytes=Uint8Array.from(atob(text),x=>x.charCodeAt(0));await __cdj.loadFile('A',new File([bytes],'clock-tone.wav',{type:'audio/wav'}));__cdj.rig.deckA.quantize=false;__cdj.rig.deckA.seek(.5);}''',encoded)
   def press(selector):
    node=page.locator(selector);node.scroll_into_view_if_needed();r=node.bounding_box();x,y=r['x']+r['width']/2,r['y']+r['height']/2
    page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(120);page.mouse.up();page.wait_for_timeout(90)
   press('[data-view=A]');page.wait_for_timeout(200)
   before=page.evaluate("async()=>new Promise(resolve=>requestAnimationFrame(()=>resolve({position:__cdj.rig.deckA.position,time:__cdj.engine.ctx.currentTime,rate:__cdj.rig.deckA.rate,pixels:__cdj.deckPanels.get('A').display.toDataURL()})))")
   press('[data-midi-scope=deckA] .transport-play');before=page.evaluate("async()=>new Promise(resolve=>requestAnimationFrame(()=>resolve({position:__cdj.rig.deckA.position,time:__cdj.engine.ctx.currentTime,rate:__cdj.rig.deckA.rate,pixels:__cdj.deckPanels.get('A').display.toDataURL()})))");page.wait_for_timeout(900)
   after=page.evaluate("async()=>new Promise(resolve=>requestAnimationFrame(()=>resolve({position:__cdj.rig.deckA.position,time:__cdj.engine.ctx.currentTime,rate:__cdj.rig.deckA.rate,pixels:__cdj.deckPanels.get('A').display.toDataURL()})))")
   assert .65<after['position']-before['position']<1.8,(name,w,before['position'],after['position'])
   assert abs((after['position']-before['position'])-(after['time']-before['time'])*after['rate'])<.08,(name,w,'audio/model elapsed mismatch',before['position'],after['position'],before['time'],after['time'],after['rate'])
   assert before['pixels']!=after['pixels'],(name,'display did not follow transport')
   assert page.evaluate("()=>{const p=__cdj.deckPanels.get('A'),data=p.displayCtx.getImageData(20,190,920,150).data;let n=0;for(let i=0;i<data.length;i+=4)if(data[i]<150&&data[i+1]>170&&data[i+2]>150)n++;return n>500}"),(name,'decoded waveform was not rendered')
   press('[data-midi-scope=deckA] .transport-play');paused=page.evaluate('__cdj.rig.deckA.position');page.wait_for_timeout(400)
   assert abs(page.evaluate('__cdj.rig.deckA.position')-paused)<.01,(name,'paused model advanced')
   press('[data-midi-scope=deckA] .cue-pad >> nth=0');captured=page.evaluate('__cdj.rig.deckA.cues.at(0)');assert abs(captured-paused)<.03,(name,'cue capture',captured,paused)
   press('[data-midi-scope=deckA] .screen-key:has-text("PERFORMANCE")');page.get_by_label('Grid BPM',exact=True).fill('130');page.get_by_label('Grid BPM',exact=True).press('Tab');assert page.evaluate('__cdj.rig.deckA.grid.bpm')==130
   press('.player-dialog-tabs button:has-text("KEY")');page.get_by_label('Key shift (semitones)',exact=True).fill('2');page.get_by_label('Key shift (semitones)',exact=True).press('Tab');assert page.evaluate('__cdj.rig.deckA.tempo.keyShift')==2;press('.player-dialog-head button')
   page.evaluate('__cdj.engine.ctx.suspend()');page.wait_for_timeout(200);page.evaluate('__cdj.rig.deckA.play()');at=page.evaluate('__cdj.rig.deckA.position');page.wait_for_timeout(500)
   assert abs(page.evaluate('__cdj.rig.deckA.position')-at)<.01,(name,'suspended audio advanced model')
   page.evaluate('__cdj.rig.deckA.pause()');page.evaluate('__cdj.engine.ctx.resume()');page.wait_for_timeout(200);assert abs(page.evaluate('__cdj.rig.deckA.position')-at)<.01
   assert not errors,errors;page.evaluate('__cdj.engine.ctx.close()');page.close();print(name,w,h,'native play / waveform / pause / cue capture / suspended clock PASS',flush=True)
  browser.close()
