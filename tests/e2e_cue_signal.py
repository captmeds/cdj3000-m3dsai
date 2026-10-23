"""Actual PCM cue isolation and split-mono channel spectra, not a physical-output claim."""
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from playwright.sync_api import sync_playwright
import os,wave,math,struct
path=os.path.join(TEST_WORKSPACE,'cue-isolation.wav')
with wave.open(path,'wb') as f:
 f.setparams((1,2,22050,22050*8,'NONE','not compressed'));f.writeframes(b''.join(struct.pack('<h',int(9000*math.sin(2*math.pi*220*i/22050))) for i in range(22050*8)))
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch();g=b.new_page();g.route('**/cue-isolation.wav',lambda r:r.fulfill(path=path,content_type='audio/wav'));g.goto(APP_URL);g.wait_for_function('window.__cdj?.cueSetup');loc=g.locator('[data-control=power-on-rig]');loc.scroll_into_view_if_needed();bb=loc.bounding_box();g.mouse.move(bb['x']+bb['width']/2,bb['y']+bb['height']/2);g.mouse.down();g.wait_for_timeout(120);g.mouse.up();g.wait_for_function('__cdj.engine.ready')
  g.evaluate("""async()=>{const file=new File([await(await fetch('/cue-isolation.wav')).blob()],'cue.wav',{type:'audio/wav'});await __cdj.loadFile('B',file);await __cdj.cueSetup.setup.apply({mode:'split',master:'',phones:'',mix:0,level:.6});__cdj.cueSetup.setup.preview('B');const e=__cdj.engine;window.cueMeters={};for(const[k,n]of[['master',e.masterSum],['cue',e.cueSumA]]){const a=e.ctx.createAnalyser();a.fftSize=4096;n.connect(a);cueMeters[k]=a;}const split=e.ctx.createChannelSplitter(2);e.splitMerger.connect(split);for(let i=0;i<2;i++){const a=e.ctx.createAnalyser();a.fftSize=4096;split.connect(a,i);cueMeters[i===0?'left':'right']=a;}__cdj.rig.decks[1].play();}""")
  g.wait_for_function("""()=>{window.cueReadyRms=Object.fromEntries(Object.entries(cueMeters).map(([k,a])=>{const d=new Float32Array(4096);a.getFloatTimeDomainData(d);return[k,Math.sqrt(d.reduce((s,v)=>s+v*v,0)/d.length)];}));return cueReadyRms.cue>.005&&cueReadyRms.master<.0001;}""",timeout=5000)
  rms=g.evaluate('window.cueReadyRms');assert rms['cue']>.005 and rms['master']<.0001,(name,rms)
  g.evaluate("""()=>{const e=__cdj.engine,o=e.ctx.createOscillator(),gain=e.ctx.createGain();o.frequency.value=660;gain.gain.value=.08;o.connect(gain).connect(e.masterSum);o.start();window.cueTestOscillator=o;}""");g.wait_for_timeout(500)
  spectra=g.evaluate("""()=>{const result={};for(const k of['left','right']){const d=new Float32Array(4096);cueMeters[k].getFloatTimeDomainData(d);result[k]={};for(const f of[220,660]){let re=0,im=0;for(let i=0;i<d.length;i++){const phase=2*Math.PI*f*i/__cdj.engine.ctx.sampleRate;const v=d[i]*(.5-.5*Math.cos(2*Math.PI*i/(d.length-1)));re+=v*Math.cos(phase);im+=v*Math.sin(phase);}result[k][f]=4*Math.hypot(re,im)/d.length;}}return result;}""")
  assert spectra['left']['220']>.003 and spectra['right']['660']>.003,(name,spectra)
  assert spectra['right']['220']<.001 and spectra['left']['660']<.001,(name,spectra)
  g.evaluate('cueTestOscillator.stop();__cdj.rig.decks[1].pause()');print(name,'PCM cue isolation',rms,'split spectra',spectra,flush=True);b.close()
