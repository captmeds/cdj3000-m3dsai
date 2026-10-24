"""Native cold hardware isolation, explicit ON PCM, and raw context resume lifecycle."""
from browser_support import CHROME, APP_URL
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  try:
   for width in [390,430,1440]:
    c=b.new_context(viewport={'width':width,'height':900},has_touch=True)
    try:
     g=c.new_page();g.goto(APP_URL);g.wait_for_function('window.__cdj?.engine.ready');g.wait_for_timeout(400)
     def state():return g.evaluate('()=>({state:__cdj.engine.ctx.state,time:__cdj.engine.ctx.currentTime,edges:[__cdj.engine.localOut,__cdj.engine.splitMerger,__cdj.engine.boothMonitor,__cdj.engine.digitalMonitor,__cdj.engine.phonesBus].map(n=>__cdj.engine.outputGates.has(n))})')
     cold=state();assert cold['state']=='suspended' and cold['time']==0 and not any(cold['edges']),(name,width,cold)
     # A genuine unrelated UI gesture must not unlock policy-suspended audio.
     open_navigation(g,'[data-view=mixer]').click();g.wait_for_timeout(200);assert state()==cold,(name,width,'view gesture',state())
     g.locator('[data-control=power-off-rig]').click();g.wait_for_timeout(200);assert state()==cold,(name,width,state())
     g.locator('[data-control=power-on-rig]').click();g.wait_for_function('__cdj.engine.ctx.state==="running"');g.wait_for_timeout(150)
     assert all(state()['edges']),(name,width,state())
     g.evaluate('()=>{const e=__cdj.engine;window.meter=e.ctx.createAnalyser();meter.fftSize=2048;e.localOut.connect(meter);e.playTestTone("master",2);}')
     # Native processing/envelopes may start after a wall-clock 150 ms on CI.
     # Require the same measured signal instead of lowering the PCM threshold.
     try:g.wait_for_function('()=>{const d=new Float32Array(2048);meter.getFloatTimeDomainData(d);window.coldAudioRms=Math.sqrt(d.reduce((s,v)=>s+v*v,0)/d.length);return coldAudioRms>.005;}',timeout=5000)
     except Exception:
      print(name,width,'ON PCM readiness failed',state(),'last RMS',g.evaluate('window.coldAudioRms'),flush=True);raise
     rms=g.evaluate('window.coldAudioRms');assert rms>.005,(name,width,rms)
     g.locator('[data-control=power-off-rig]').click();g.wait_for_function('__cdj.engine.ctx.state==="suspended"');g.wait_for_timeout(100);off=state();g.wait_for_timeout(250);assert state()==off and not any(off['edges']),(name,width,off,state())
     # A public raw context resume must also reattach hardware, without a UI helper.
     g.evaluate('()=>{__cdj.samplerRack.patch.poweredOff=false;return __cdj.engine.ctx.resume();}');g.wait_for_function('__cdj.engine.ctx.state==="running"');g.wait_for_timeout(100)
     assert all(state()['edges']),(name,width,state())
    finally:
     try:g.evaluate('()=>window.__cdj?.engine.ctx.close()')
     finally:c.close()
    print(name,width,'cold clock0 / ON PCM / OFF frozen PASS',flush=True)
  finally:b.close()
