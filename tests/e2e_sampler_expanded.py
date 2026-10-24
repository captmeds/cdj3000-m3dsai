"""Expanded sampler native dialogs, live THROUGH/capture and local PCM24 render."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,struct
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=name=='chromium' and w<900,accept_downloads=True);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack');open_navigation(g,'[data-view=djs]').click();g.wait_for_timeout(600)
   def press(sel,touch=False):
    open_navigation(g,g.locator(sel).first)
    loc=g.locator(sel).first;loc.scroll_into_view_if_needed();bb=loc.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
    assert 0<=x<=w and 0<=y<=h,(name,w,h,sel,bb)
    assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,'covered',sel)
    if touch:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(110);g.mouse.up()
    g.wait_for_timeout(120)
   def utility():
    if g.locator('.djs-unit [data-control=phone-setup]').is_visible():press('.djs-unit [data-control=phone-setup]')
    press('.djs-unit [data-control=utility]')
   utility();press('dialog button:has-text("TRACK PARAMETERS")',True);g.get_by_label('Insert effect',exact=True).select_option('FILTER');g.get_by_label('Insert cutoff Hz',exact=True).fill('80');g.get_by_label('Insert cutoff Hz',exact=True).press('Tab');g.get_by_label('LFO target',exact=True).select_option('PAN');g.get_by_label('LFO depth',exact=True).fill('.5');g.get_by_label('LFO depth',exact=True).press('Tab');press('dialog button:has-text("DONE")');assert g.evaluate('__cdj.samplerRack.djs.tracks[0].fx.cutoff')==80
   utility();press('dialog button:has-text("TEMPO / INPUT")',True);g.get_by_label('Tempo range',exact=True).select_option('100');g.get_by_label('Tempo percent',exact=True).fill('10');g.get_by_label('Tempo percent',exact=True).press('Tab');assert g.evaluate('__cdj.samplerRack.djs.bpm')==132;press('dialog button:has-text("RESET TEMPO")');assert g.evaluate('__cdj.samplerRack.djs.bpm')==120;g.get_by_label('Sync alignment',exact=True).select_option('BAR');assert g.evaluate('__cdj.samplerRack.djs.syncMode')=='BAR';g.get_by_label('Recording source',exact=True).select_option('MASTER');assert g.evaluate('__cdj.samplerRack.djs.recordSource')=='MASTER';g.get_by_label('Recording source',exact=True).select_option('INPUT');press('dialog button:has-text("DONE")')
   if w==1440:
    press('[data-control=power-on-rig]');g.wait_for_function('__cdj.samplerRack.audio.ready')
    press('[data-control=connect-full-rig]');g.evaluate("()=>{const a=__cdj;Object.defineProperty(a.rig.masterDeck,'bpm',{value:128,configurable:true});a.samplerRack.djs.setBpm(137);a.samplerRack.djs.play();}");g.wait_for_timeout(250)
    tempi=g.evaluate('()=>[__cdj.samplerRack.djs.bpm,__cdj.efx.bpm,__cdj.rmx.bpm,__cdj.samplerRack.ignite.bpm]');assert all(abs(x-137)<.01 for x in tempi),(name,'standalone sampler tempo',tempi)
    g.evaluate("()=>{const a=__cdj;a.samplerRack.djs.stop();delete a.rig.masterDeck.bpm;a.samplerRack.djs.syncOn=false;a.samplerRack.djs.setBpm(120);}")
    g.evaluate("()=>{const a=__cdj,e=a.engine,c=e.ctx,r=a.samplerRack;window.osc=c.createOscillator();osc.frequency.value=440;window.input=c.createGain();input.gain.value=.1;osc.connect(input).connect(e.chains.get('A').fader);osc.start();r.djs.setTrack(0,{type:'THROUGH',volume:1,fx:{type:'OFF'},lfo:{target:'OFF',depth:0}});window.meter=c.createAnalyser();meter.fftSize=2048;r.audio.djsNode.connect(meter);}");g.wait_for_timeout(500)
    def rms():return g.evaluate('()=>{const x=new Float32Array(2048);meter.getFloatTimeDomainData(x);return Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length)}')
    dry=rms();assert dry>.01,(name,'through dry',dry);g.evaluate("__cdj.samplerRack.djs.setTrack(0,{fx:{type:'FILTER',depth:1,cutoff:80}})");g.wait_for_timeout(500);wet=rms();assert wet<dry*.2,(name,dry,wet)
    g.evaluate("__cdj.samplerRack.djs.recordLength=.25;__cdj.samplerRack.djs.setTrack(0,{fx:{type:'OFF'}})");utility();press('dialog button:has-text("START LIVE SAMPLE")',True);g.wait_for_function('__cdj.samplerRack.djs.tracks[0].sample.toString().startsWith("local:")');assert g.evaluate('()=>{const a=__cdj.samplerRack;return a.audio.samples.get(a.djs.tracks[0].sample).planes[0].some(x=>Math.abs(x)>.01)}');press('dialog button:has-text("DONE")')
    master_sample=g.evaluate('''async()=>{const r=__cdj.samplerRack;r.djs.selected=1;r.djs.recordSource='MASTER';const sample=await r.audio.capture();return Math.max(...sample.planes[0].map(Math.abs));}''');assert master_sample>.01,(name,'master capture',master_sample)
    resample=g.evaluate('''async()=>{const r=__cdj.samplerRack;r.djs.setTrack(0,{playback:'loop'});r.djs.pad(0);r.djs.selected=2;r.djs.recordSource='RESAMPLE';const sample=await r.audio.capture();r.djs.stop();return Math.max(...sample.planes[0].map(Math.abs));}''');assert resample>.001,(name,'internal resample',resample)
    g.evaluate('osc.stop();__cdj.samplerRack.djs.selected=0;__cdj.samplerRack.djs.setStep(0,0,true);__cdj.samplerRack.djs.setLength(1)')
    utility();press('dialog button:has-text("RENDER PATTERN")',True)
    with g.expect_download() as download:press('dialog button:has-text("RENDER WAV")')
    data=Path(download.value.path()).read_bytes();assert data[:4]==b'RIFF' and struct.unpack_from('<I',data,24)[0]==44100 and struct.unpack_from('<H',data,34)[0]==24;press('dialog button:has-text("DONE")');print(name,'THROUGH DSP, local capture and WAV render PASS',flush=True)
    press('[data-control=arrange-gear]',True);g.get_by_label('Focus gear',exact=True).select_option('djs');utility();press('dialog button:has-text("TRACK PARAMETERS")',True);g.get_by_label('LFO target',exact=True).select_option('PITCH');press('dialog button:has-text("DONE")');assert g.evaluate('__cdj.samplerRack.djs.tracks[0].lfo.target')=='PITCH';press('.gear-workspace button:has-text("CLOSE ARRANGEMENT")',True);print(name,'sampler tools in gear workspace PASS',flush=True)
   assert not errors,errors;print(name,w,h,'expanded native dialogs PASS',flush=True)
   if g.evaluate('!!__cdj.engine.ctx'):g.evaluate('__cdj.engine.ctx.close()')
   c.close()
  b.close()
