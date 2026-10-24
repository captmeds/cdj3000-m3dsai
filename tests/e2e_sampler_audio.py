"""Sampler integration: local file/project roundtrip, CH3 routing and FX return.
Uses a generated fixture and native held mouse input, Chromium and WebKit.
"""
from navigation_support import open_navigation
from browser_support import CHROME, TEST_WORKSPACE, APP_URL
from pathlib import Path
from playwright.sync_api import sync_playwright
import io, wave, struct, math, json
fixture=Path(TEST_WORKSPACE)/'sampler-own-tone.wav'
with wave.open(str(fixture),'wb') as w:
 w.setparams((1,2,48000,48000,'NONE','not compressed'))
 w.writeframes(b''.join(struct.pack('<h',int(10000*math.sin(i*2*math.pi*220/48000))) for i in range(48000)))
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  context=browser.new_context(viewport={'width':1440,'height':900},accept_downloads=True);pg=context.new_page();errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  pg.goto(APP_URL);pg.wait_for_function('window.__cdj?.samplerRack')
  def press(sel):
   open_navigation(pg,pg.locator(sel).first)
   loc=pg.locator(sel).first;loc.scroll_into_view_if_needed()
   # The fitted panel may still be settling after initialisation or a view switch.
   # Wait for a stable native hit target; retain the centre-point assertion below.
   for attempt in range(30):
    bb=loc.bounding_box();pg.wait_for_timeout(100);after=loc.bounding_box()
    if bb and after and all(abs(bb[k]-after[k])<.5 for k in ['x','y','width','height']) and loc.evaluate('(n)=>{const b=n.getBoundingClientRect();return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}'):
     bb=after;break
   x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
   assert loc.evaluate('(n,[x,y])=>{const t=document.elementFromPoint(x,y);return n===t||n.contains(t)}',[x,y]),f'{name} covered {sel}'
   pg.mouse.move(x,y);pg.mouse.down();pg.wait_for_timeout(120);pg.mouse.up();pg.wait_for_timeout(100)
  press('[data-view=djs]');pg.wait_for_timeout(700)
  with pg.expect_file_chooser() as chooser:press('.djs-unit [data-control="load-sample"]')
  chooser.value.set_files(fixture);pg.wait_for_function('__cdj.samplerRack.djs.tracks[0].sample.toString().startsWith("local:")')
  sample=pg.evaluate('__cdj.samplerRack.djs.tracks[0].sample');pg.wait_for_function('__cdj.samplerRack.audio.ready')
  pg.evaluate("""(()=>{const e=__cdj.engine,r=__cdj.samplerRack;window.meters={};for(const [k,n]of[['master',e.masterSum],['channel',r.audio.channel.meter],['cue',e.cueSumA],['send',e.insertSendSum]]){const a=e.ctx.createAnalyser();a.fftSize=1024;n.connect(a);meters[k]=a;}})()""")
  def measure():
   peak={k:0 for k in ['master','channel','cue','send']}
   for _ in range(5):
    pg.wait_for_timeout(30)
    r=pg.evaluate("(()=>{const r={};for(const [k,a]of Object.entries(meters)){const d=new Float32Array(1024);a.getFloatTimeDomainData(d);r[k]=Math.sqrt(d.reduce((s,v)=>s+v*v,0)/d.length)}return r})()")
    for k in peak:peak[k]=max(peak[k],r[k])
   return peak
  press('.djs-unit [data-control="pad-0"]');normal=measure();assert normal['master']>0.01 and normal['channel']>0.01,(name,'normal',normal);pg.wait_for_timeout(1100)
  pg.evaluate('__cdj.rig.mixer.channels[2].setFader(0);__cdj.rig.mixer.channels[2].cueA=true');pg.wait_for_timeout(150)
  press('.djs-unit [data-control="pad-0"]');cue=measure();assert cue['master']<0.0001 and cue['channel']>0.01 and cue['cue']>0.01,(name,'cue',cue);pg.wait_for_timeout(1100)
  pg.evaluate("__cdj.rig.mixer.channels[2].setFader(1);__cdj.rig.mixer.setInsertSendChannel('CH3');__cdj.rig.mixer.setInsertSendLevel(1)");pg.wait_for_timeout(150)
  press('.djs-unit [data-control="pad-0"]');send=measure();assert send['send']>0.01,(name,'send',send);pg.wait_for_timeout(1100)
  press('.djs-unit [data-control="project"]')
  with pg.expect_download() as saved:press('dialog button:has-text("EXPORT PROJECT")')
  payload=json.loads(Path(saved.value.path()).read_text());assert len(payload['samples'])==1,(name,payload.keys())
  assert payload['project']['tracks'][0]['sample']==sample
  pg.evaluate('__cdj.samplerRack.djs.name="Changed";__cdj.samplerRack.djs.setTrack(0,{sample:1})')
  exported=Path(TEST_WORKSPACE)/f'sampler-{name}.m3djs.json';exported.write_text(json.dumps(payload))
  with pg.expect_file_chooser() as chooser:press('dialog button:has-text("IMPORT PROJECT")')
  chooser.value.set_files(exported);pg.wait_for_function('id=>__cdj.samplerRack.djs.tracks[0].sample===id',arg=sample)
  pg.wait_for_function('!document.querySelector("dialog.sampler-dialog")');assert pg.evaluate('__cdj.samplerRack.djs.name')==payload['project']['name']
  prefs=pg.evaluate('__cdj.settingsFile.build().samplers');assert 'planes' not in json.dumps(prefs) and 'local:' not in json.dumps(prefs)
  pg.evaluate('p=>{__cdj.samplerRack.ignite.colorFx="FILTER";__cdj.settingsFile.loadText(JSON.stringify({...__cdj.settingsFile.build(),samplers:p}))}',prefs);assert pg.evaluate('__cdj.samplerRack.ignite.colorFx')==prefs['ignite']['colorFx']
  press('[data-view=ignite]');pg.wait_for_timeout(700)
  if pg.locator('.ignite-unit .sampler-route button').is_visible():press('.ignite-unit .sampler-route button')
  press('.ignite-unit [data-control="pad-0"]');fx=measure();assert fx['master']>0.01,(name,'ignite return',fx)
  pg.wait_for_timeout(1000);pg.reload();pg.wait_for_function('window.__cdj?.samplerRack');assert pg.evaluate('__cdj.samplerRack.djs.tracks[0].sample')==sample
  press('[data-view=djs]');pg.wait_for_timeout(700);press('.djs-unit [data-control="pad-0"]');pg.wait_for_function('__cdj.samplerRack.audio.ready');assert pg.evaluate('id=>__cdj.samplerRack.audio.samples.has(id)',sample)
  assert not errors,(name,errors);print(name,'local project/PCM and CH3/cue/send/IGNITE audio PASS',flush=True);browser.close()
