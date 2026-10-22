"""Native helper power respects later OFF and restores desired capture through both ON paths."""
from browser_support import APP_URL,CHROME
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch();page=browser.new_page(viewport={'width':1440,'height':900});page.goto(APP_URL);page.wait_for_function('window.__cdj?.samplerRack')
  page.evaluate('''()=>{const button=document.createElement('button');button.textContent='TEST APP POWER HELPER';button.id='test-app-power';button.style.cssText='position:fixed;left:5px;top:5px;z-index:9999';button.onclick=()=>{window.helperDone=false;window.helperResult=undefined;__cdj.powerOn().then(v=>{helperResult=v;helperDone=true;});};document.body.append(button);}''')
  def press(selector):
   loc=page.locator(selector);loc.scroll_into_view_if_needed();r=loc.bounding_box();page.mouse.move(r['x']+r['width']/2,r['y']+r['height']/2);page.mouse.down();page.wait_for_timeout(110);page.mouse.up()
  press('#test-app-power');page.wait_for_function('window.helperDone && __cdj.engine.ready')
  # Actual MediaStreams and MediaStreamAudioSources, using a deterministic local tone instead of physical devices.
  page.evaluate('''async()=>{const e=__cdj.engine;window.captureStreams=[];navigator.mediaDevices.getUserMedia=async()=>{const destination=e.ctx.createMediaStreamDestination(),tone=e.ctx.createOscillator();tone.connect(destination);tone.start();captureStreams.push(destination.stream);return destination.stream;};await e.setReturnInput('own-return');await e.setBluetoothInput('own-bluetooth');await e.openMic();}''')
  for selector in ['#test-app-power','[data-control=power-on-rig]']:
   press('[data-control=power-off-rig]');page.wait_for_function('__cdj.samplerRack.patch.poweredOff && __cdj.engine.ctx.state!=="running"')
   assert page.evaluate('captureStreams.every(s=>s.getTracks().every(t=>t.readyState==="ended"))'),(name,'OFF retained live capture')
   before=page.evaluate('__cdj.samplerRack.patch.powerGeneration');press(selector)
   page.wait_for_function('!__cdj.engine.inputsPaused && __cdj.engine.returnCapture && __cdj.engine.bluetoothCapture && __cdj.engine.micCapture')
   assert page.evaluate('__cdj.samplerRack.patch.powerGeneration')==before+1,(name,'nested helper stole generation')
   assert page.evaluate('__cdj.engine.inputIntent.return==="own-return" && __cdj.engine.inputIntent.bluetooth==="own-bluetooth" && __cdj.engine.inputIntent.mic'),(name,'desired inputs lost')
  for method in ['init','resume']:
   press('[data-control=power-off-rig]');page.wait_for_function('__cdj.samplerRack.patch.poweredOff && __cdj.engine.ctx.state!=="running"')
   page.evaluate('''method=>{const target=method==='init'?__cdj.engine:__cdj.engine.ctx,key=method,original=target[key].bind(target);window.gateEntered=false;window.releasePowerGate=null;target[key]=async(...args)=>{gateEntered=true;await new Promise(resolve=>releasePowerGate=resolve);return original(...args);};window.restorePowerGate=()=>{target[key]=original;};}''',method)
   press('#test-app-power');page.wait_for_function('window.gateEntered');press('[data-control=power-off-rig]');page.evaluate('releasePowerGate()');page.wait_for_function('window.helperDone');page.evaluate('restorePowerGate()');page.wait_for_timeout(200)
   assert page.evaluate('__cdj.samplerRack.patch.poweredOff && __cdj.engine.ctx.state!=="running" && __cdj.engine.inputsPaused && !__cdj.engine.returnCapture && !__cdj.engine.bluetoothCapture && !__cdj.engine.micCapture && helperResult===false'),(name,method,'stale helper restarted audio or input')
  page.evaluate('__cdj.engine.ctx.close()');page.close();browser.close();print(name,'native helper/master input restore + delayed init/resume superseded by OFF PASS',flush=True)
