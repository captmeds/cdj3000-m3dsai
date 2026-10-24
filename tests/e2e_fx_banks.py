"""Portable local banks: native import/export, exact PCM, reload and audible return."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,base64,struct,math,wave,os
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
root=Path(TEST_WORKSPACE);tone=[.2*math.sin(i*.1) for i in range(8000)];pcm=struct.pack('<8000f',*tone);wav=root/'own-bank-tone.wav'
with wave.open(str(wav),'wb') as f:f.setparams((1,2,8000,8000,'NONE','not compressed'));f.writeframes(struct.pack('<8000h',*[round(v*32767) for v in tone]))
rmxfile=root/'own-rmx-bank.json';rmxfile.write_text(json.dumps({'format':'m3ds-fx-bank','version':1,'unit':'rmx1000','slots':[{'name':'Own bank tone','sample':'local:own-tone','duration':1,'mode':'oneshot'},None,None,None],'samples':[{'id':'local:own-tone','rate':8000,'encoding':'float32le','planes':[base64.b64encode(pcm).decode()]}]}))
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   if os.environ.get('BANK_DESKTOP_ONLY') and w!=1440:continue
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=name=='chromium' and w<900,accept_downloads=True);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack?.banks');g.wait_for_timeout(800)
   def press(sel,touch=False):
    open_navigation(g,g.locator(sel).first)
    n=g.locator(sel).first;n.scroll_into_view_if_needed();g.wait_for_timeout(100);bb=n.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
    assert 0<=x<=w and 0<=y<=h,(name,w,h,sel,bb)
    assert n.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,'covered',sel)
    if touch:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
    g.wait_for_timeout(130)
   def view(which):press('[data-view='+which+']',True);g.wait_for_timeout(650)
   def utility():
    if g.locator('.ignite-unit [data-control=phone-setup]').is_visible():press('.ignite-unit [data-control=phone-setup]',True)
    press('.ignite-unit [data-control=utility]')
   press('[data-control=power-on-rig]');press('[data-control=connect-full-rig]');view('ignite')
   if g.locator('.ignite-unit [data-control=phone-setup]').is_visible():press('.ignite-unit [data-control=phone-setup]',True)
   press('.ignite-unit [data-control=browse]');g.wait_for_selector('dialog.ignite-browse')
   with g.expect_file_chooser() as chosen:press('dialog button:has-text("LOAD AUDIO FILE")')
   chosen.value.set_files(wav);g.wait_for_function('__cdj.samplerRack.ignite.slots[0].sample.startsWith("local:")');old=g.evaluate('__cdj.samplerRack.ignite.slots[0].sample')
   utility()
   with g.expect_download() as saved:press('dialog button:has-text("EXPORT IGNITE BANK")',True)
   data=json.loads(Path(saved.value.path()).read_text());assert data['format']=='m3ds-fx-bank' and data['unit']=='ignite' and len(data['samples'])==1
   bank=root/('ignite-bank-'+name+'.json');bank.write_text(json.dumps(data));press('dialog button:has-text("DONE")');g.evaluate('__cdj.samplerRack.ignite.assign(0,{sample:"ignite-0",duration:.5})');utility()
   with g.expect_file_chooser() as chosen:press('dialog button:has-text("IMPORT IGNITE BANK")',True)
   chosen.value.set_files(bank);g.wait_for_function('!document.querySelector("dialog.sampler-dialog")');new=g.evaluate('__cdj.samplerRack.ignite.slots[0].sample');assert new!=old and new.startswith('local:')
   if w==1440:
    press('.ignite-unit [data-control=pad-0]');g.wait_for_function('__cdj.samplerRack.audio.ready');level=g.evaluate('''async()=>{const c=__cdj.engine.ctx,a=c.createAnalyser();a.fftSize=1024;__cdj.engine.masterSum.connect(a);let peak=0;for(let i=0;i<12;i++){await new Promise(r=>setTimeout(r,25));const d=new Float32Array(1024);a.getFloatTimeDomainData(d);for(const v of d)peak=Math.max(peak,Math.abs(v));}return peak;}''');assert level>.01,(name,'IGNITE imported audio',level)
   view('rmx');press('.rmx1000 [data-control=bank-files]',True);g.get_by_label('Bank file destination',exact=True).select_option('2')
   with g.expect_file_chooser() as chosen:press('dialog button:has-text("IMPORT RMX BANK")')
   chosen.value.set_files(rmxfile);g.wait_for_function('__cdj.rmx.bankData[1][0]?.data.length===8000');g.wait_for_function('!document.querySelector("dialog.sampler-dialog")')
   press('.rmx1000 [data-control=bank-files]');g.get_by_label('Bank file destination',exact=True).select_option('2')
   if w==1440:
    invalid=root/('invalid-bank-'+name+'.json');payload=json.loads(rmxfile.read_text());payload['samples']=[];invalid.write_text(json.dumps(payload))
    with g.expect_file_chooser() as chosen:press('dialog button:has-text("IMPORT RMX BANK")',True)
    chosen.value.set_files(invalid);g.wait_for_function('document.querySelector("dialog .fx-bank-status")?.textContent.includes("missing")');assert g.evaluate('__cdj.rmx.bankData[1][0].data.length')==8000
   with g.expect_download() as saved:press('dialog button:has-text("EXPORT RMX BANK")',True)
   rmx=json.loads(Path(saved.value.path()).read_text());assert base64.b64decode(rmx['samples'][0]['planes'][0])==pcm;press('dialog button:has-text("DONE")');g.evaluate('__cdj.samplerRack.banks.flush()')
   g.reload();g.wait_for_function('window.__cdj?.samplerRack?.banks');assert not g.evaluate('__cdj.samplerRack.audio.ready'),'Restoring saved banks must not start audio';assert g.evaluate('__cdj.samplerRack.ignite.slots[0].sample')==new;assert g.evaluate('__cdj.rmx.bankData[1][0].data.length')==8000
   if w==1440:
    press('[data-control=power-on-rig]');press('[data-control=connect-full-rig]');view('rmx');g.evaluate('''()=>{const e=__cdj.engine,a=e.ctx.createAnalyser();a.fftSize=16384;e.masterSum.connect(a);window.bankMeter=a;__cdj.rmx.bank=2;}''');press('.rmx1000 button:has-text("KICK")');g.wait_for_timeout(350)
    measured=g.evaluate('''()=>{const a=new Float32Array(16384);bankMeter.getFloatTimeDomainData(a);let peak=0,cross=0;for(let i=1;i<a.length;i++){peak=Math.max(peak,Math.abs(a[i]));if(a[i-1]<=0&&a[i]>0)cross++;}return{peak,hz:cross*__cdj.engine.ctx.sampleRate/a.length};}''');assert measured['peak']>.01 and abs(measured['hz']-8000*.1/(2*math.pi))<12,(name,'restored RMX bank audio pitch',measured);print(name,'restored RMX return',measured,flush=True)
    press('[data-control=arrange-gear]',True);g.get_by_label('Focus gear',exact=True).select_option('rmx');press('.gear-card[data-gear=rmx] [data-control=bank-files]');g.get_by_label('Bank file destination',exact=True).select_option('2')
    with g.expect_download() as saved:press('dialog button:has-text("EXPORT RMX BANK")',True)
    assert base64.b64decode(json.loads(Path(saved.value.path()).read_text())['samples'][0]['planes'][0])==pcm;press('dialog button:has-text("DONE")');press('.gear-workspace button:has-text("CLOSE ARRANGEMENT")',True)
   assert not errors,(name,w,h,errors);print(name,w,h,'native bank import/export/exact PCM/reload PASS',flush=True)
   if g.evaluate('!!__cdj.engine.ctx'):g.evaluate('__cdj.engine.ctx.close()')
   c.close()
  b.close()
