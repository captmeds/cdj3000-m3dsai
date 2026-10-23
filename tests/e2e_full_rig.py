"""Native full-rig power/patch controls plus signal continuity in both engines."""
from browser_support import close_audio_context,CHROME,APP_URL,scroll_control_into_view
from playwright.sync_api import sync_playwright
import os,faulthandler
if os.environ.get('CI'):faulthandler.dump_traceback_later(90,repeat=True)
import time
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
completed=0
CLOSE_AUDIO="""async()=>{
 const c=window.__cdj?.engine?.ctx;if(!c||c.state==='closed')return 'already closed';
 let timer;try{return await Promise.race([
  c.close().then(()=>'closed',error=>'close rejected: '+error.name),
  new Promise(resolve=>{timer=setTimeout(()=>resolve('close deadline; disposing context'),1500);})
 ]);}finally{clearTimeout(timer);}
}"""
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  for w,h in SIZES:
   started=time.monotonic()
   print('starting case',name,w,h,flush=True)
   if os.environ.get('CI'):faulthandler.dump_traceback_later(90,repeat=True)
   b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
   print("browser ready",name,w,h,flush=True)
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=name=='chromium' and w<900)
   print("context ready",name,w,h,flush=True)
   g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));print("page ready",name,w,h,flush=True);g.goto(APP_URL);print("navigation ready",name,w,h,flush=True);g.wait_for_function('window.__cdj?.samplerRack')
   def press(control,touch=False):
    print("press begin",name,w,h,control,flush=True)
    loc=g.locator(control if control.startswith('[') else '[data-control="'+control+'"]');scroll_control_into_view(g,loc);print('press target visible',name,w,h,control,flush=True);box=loc.bounding_box();x,y=box['x']+box['width']/2,box['y']+box['height']/2
    assert 0<=x<=w and 0<=y<=h,(name,w,h,control,box)
    assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,'covered',control)
    if touch:print('native tap begin',name,w,h,control,flush=True);g.touchscreen.tap(x,y);print('native tap complete',name,w,h,control,flush=True)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(110);g.mouse.up()
    g.wait_for_timeout(150);print("press complete",name,w,h,control,flush=True)
   press('[data-view=djs]');g.wait_for_timeout(700)
   press('power-off-rig');g.wait_for_function('__cdj.engine.ctx?.state==="suspended"');assert not g.evaluate('__cdj.samplerRack.audio.ready'), 'cold power off must not initialize sampler voices';assert g.locator('[data-control=connect-full-rig]').get_attribute('aria-pressed')=='false'
   # Start from the disconnected settings visible in the owner's screenshots.
   g.evaluate("()=>{const a=__cdj;a.rmx.setFxLoop('RMX');a.rmx.fxInput=false;a.efx.bpmMode='TAP';a.efx.setBpm(155.6,'TAP');a.samplerRack.ignite.bypass=true;}")
   press('connect-full-rig',True);press('power-on-rig',True);g.wait_for_function('__cdj.samplerRack.audio.ready')
   state=g.evaluate("()=>({text:__cdj.samplerRack.patch.describe(),loop:__cdj.rmx.fxLoop,efx:__cdj.efx.bpmMode,ignite:__cdj.samplerRack.ignite.bypass})")
   assert g.locator('[data-control=connect-full-rig]').get_attribute('aria-pressed')=='true'
   assert state['loop']=='EFX>RMX' and state['efx']=='AUTO' and not state['ignite'],state
   g.evaluate("()=>{const r=__cdj.samplerRack;r.ignite.hold=true;r.ignite.slots[0].playing=true;r.ignite.heldRolls.set('test',{slot:0});__cdj.rmx.hold=true;__cdj.rmx.heldPos=.5;r.djs.heldPads.set(0,{track:0});}")
   press('power-off-rig');g.wait_for_function('__cdj.engine.ctx.state==="suspended"&&document.body.classList.contains("rig-powered-off")&&document.querySelector(".djs-unit").inert');assert not g.evaluate('__cdj.samplerRack.djs.playing');assert g.evaluate('document.body.classList.contains("rig-powered-off")&&document.querySelector(".djs-unit").inert')
   g.keyboard.press('Space');g.wait_for_timeout(250);assert g.evaluate('__cdj.engine.ctx.state==="suspended"&&!__cdj.rig.deckA.playing&&!__cdj.rig.deckB.playing')
   assert g.evaluate('!__cdj.rmx.padActive&&!__cdj.samplerRack.ignite.slots.some(s=>s.playing)&&!__cdj.samplerRack.ignite.heldRolls.size&&!__cdj.samplerRack.djs.heldPads.size')
   press('power-on-rig',True);g.wait_for_function('__cdj.engine.ctx.state==="running"&&!document.body.classList.contains("rig-powered-off")')
   assert g.evaluate('!document.body.classList.contains("rig-powered-off")')
   press('disconnect-full-rig',True);assert g.evaluate('__cdj.samplerRack.patch.disconnected&&!__cdj.samplerRack.audio.connected');press('connect-full-rig');assert g.evaluate('!__cdj.samplerRack.patch.disconnected&&__cdj.samplerRack.audio.connected')
   if w==1440:
    result=g.evaluate("""async()=>{const a=__cdj,e=a.engine,r=a.samplerRack,c=e.ctx,meters={};for(const[k,node]of [['send',e.insertSendSum],['efx',e.efx.node],['rmx',e.rmx.node],['ignite',r.audio.igniteNode],['master',e.masterSum]]){const an=c.createAnalyser();an.fftSize=2048;node.connect(an);meters[k]=an;}const osc=c.createOscillator(),gain=c.createGain();gain.gain.value=.05;osc.frequency.value=330;osc.connect(gain);gain.connect(r.audio.channel.input);osc.start();await new Promise(r=>setTimeout(r,700));const result={};for(const[k,an]of Object.entries(meters)){const data=new Float32Array(2048);an.getFloatTimeDomainData(data);result[k]=Math.sqrt(data.reduce((s,x)=>s+x*x,0)/data.length);}osc.stop();return result;}""")
    assert all(.001<v<1 for v in result.values()),(name,result)
    print(name,'signal through CH3, EFX, RMX, IGNITE, master',result,flush=True)
   assert not errors,errors;print(name,w,h,'power/connect native mouse + touch PASS',flush=True)
   completed+=1;verified=time.monotonic();print(name,w,h,'assertion seconds',round(verified-started,2),flush=True)
   disposal=g.evaluate(CLOSE_AUDIO);print(name,w,h,'audio disposal',disposal,'seconds',round(time.monotonic()-verified,2),flush=True)
   c.close();print(name,w,h,'context disposed seconds',round(time.monotonic()-verified,2),flush=True)
   print("disposing browser",name,flush=True);b.close();print("disposed browser",name,flush=True)

assert completed==2*len(SIZES),f'Only {completed}/{2*len(SIZES)} full-rig cases completed'
