"""Measure the independent microphone read-head pitch shift with a generated tone."""
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch();page=browser.new_page();page.route('**/index.html',lambda r:r.fulfill(content_type='text/html',body='<title>Pitch DSP measurement</title>'));page.goto(APP_URL)
  rows=page.evaluate('''async()=>{const{MicChannel}=await import('/src/audio/effects.js'),rows=[];for(const tone of [110,223,441])for(const parameter of [0,.5,1]){const rate=44100,c=new OfflineAudioContext(1,rate*3,rate),m=new MicChannel(c),source=c.createOscillator();source.frequency.value=tone;source.connect(m.mic1);m.setLevels({mic1:.2});m.setLowCut(false);m.setFx('PITCH',parameter);m.output.connect(c.destination);source.start();const data=(await c.startRendering()).getChannelData(0);const power=hz=>{let re=0,im=0;for(let i=rate*2;i<rate*3;i++){const phase=2*Math.PI*hz*i/rate,w=.5-.5*Math.cos(2*Math.PI*(i-rate*2)/rate);re+=data[i]*Math.cos(phase)*w;im+=data[i]*Math.sin(phase)*w;}return Math.hypot(re,im)/rate;};const expected=tone*2**((parameter-.5)*2);let best={hz:0,power:0};for(let hz=expected-expected*.04-2;hz<=expected+expected*.04+2;hz+=.25){const level=power(hz);if(level>best.power)best={hz,power:level};}rows.push({tone,parameter,expected,best,unshifted:power(tone)});}return rows;}''')
  for row in rows:
   assert abs(row['best']['hz']-row['expected'])<row['expected']*.03+1 and row['best']['power']>.001,(name,row)
   if row['parameter']!=.5:assert row['best']['power']>row['unshifted']*3,(name,row)
  print(name,rows,flush=True);browser.close()
