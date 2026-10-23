"""Native sampler-master, rig preset and final-master recording flows."""
from browser_support import close_audio_context,CHROME,APP_URL,TEST_WORKSPACE,scroll_control_into_view
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import fixture_tracks,json,os,subprocess,struct,math,faulthandler
if os.environ.get('CI'):faulthandler.dump_traceback_later(90,repeat=True)
def decode(path):
 return subprocess.run(['/opt/homebrew/bin/ffmpeg' if Path('/opt/homebrew/bin/ffmpeg').exists() else 'ffmpeg','-v','error','-i',str(path),'-f','f32le','-ac','1','-ar','48000','pipe:1'],capture_output=True,check=True,timeout=30).stdout
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  for w,h in SIZES:
   print('starting case',name,w,h,flush=True)
   if os.environ.get('CI'):faulthandler.dump_traceback_later(90,repeat=True)
   if os.environ.get('SESSION_DESKTOP') and w!=1440:continue
   if os.environ.get('SESSION_WIDTH') and w!=int(os.environ['SESSION_WIDTH']):continue
   b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=name=='chromium' and w<900,accept_downloads=True);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack?.recorder');g.wait_for_timeout(800)
   def trace():g.evaluate('''()=>{window.inputTrace=[];for(const name of ['pointerdown','pointerup','click'])document.addEventListener(name,e=>inputTrace.push([name,e.target.dataset.control||e.target.textContent.slice(0,24)]),true);}''')
   trace()
   def press(sel,touch=False):
    n=g.locator(sel).first
    try:expect(n).to_be_enabled(timeout=8000)
    except Exception:
     print('recording control diagnostics',sel,g.evaluate("""()=>({take:__cdj.samplerRack.recorder.take,error:__cdj.samplerRack.recorder.error,active:__cdj.samplerRack.recorder.active,stopping:__cdj.samplerRack.recorder.stopping,audio:__cdj.engine.ctx.state,recorder:__cdj.samplerRack.recorder.recorder?.state,message:document.querySelector('dialog [role=status]')?.textContent})"""),errors,flush=True)
     raise
    try:scroll_control_into_view(g,n)
    except Exception:
     g.screenshot(path=str(Path(TEST_WORKSPACE)/'cdj-mobile'/('rig-session-missing-'+name+'.png')));print('missing control',sel,'errors',errors,'dialogs',g.locator('dialog').all_text_contents(),'trace',g.evaluate('window.inputTrace'),'note',g.locator('.sampler-view-note').text_content(),flush=True);raise
    g.wait_for_timeout(100);bb=n.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
    assert 0<x<w and 0<y<h,(name,w,h,sel,bb)
    if not n.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]):g.screenshot(path=str(Path(TEST_WORKSPACE)/'cdj-mobile'/('rig-session-covered-'+name+'.png')))
    assert n.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,'covered',sel)
    if touch:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
    g.wait_for_timeout(120)
   press('[data-control=power-on-rig]');press('[data-control=connect-full-rig]',True);fixture_tracks.load(g);press('[data-view=djs]',True);g.wait_for_timeout(600)
   if g.locator('.djs-unit [data-control=phone-setup]').is_visible():press('.djs-unit [data-control=phone-setup]',True)
   g.evaluate('__cdj.samplerRack.djs.setBpm(128);__cdj.samplerRack.djs.play()');press('.djs-unit [data-control=master]',True);g.evaluate('__cdj.rig.decks.forEach(d=>d.play())');g.wait_for_timeout(1600)
   # Worklet reports and the render-driven phase lock settle asynchronously.
   # Keep the exact precision requirement, with a bounded readiness wait.
   try:g.wait_for_function('''()=>__cdj.samplerRack.master.enabled&&__cdj.rig.decks.every(d=>__cdj.engine.reports?.get(d.id)?.rate>0&&Math.abs(d.bpm-128)<.01&&Math.abs(__cdj.samplerRack.master.error(d))<.008)''',timeout=5000)
   except Exception:
    print(name,w,h,'sampler sync startup',g.evaluate('''()=>({audio:__cdj.engine.ctx?.state,now:__cdj.engine.ctx?.currentTime,beat:__cdj.samplerRack.master.beat,decks:__cdj.rig.decks.map(d=>({id:d.id,playing:d.playing,sync:d.sync,position:d.position,error:__cdj.samplerRack.master.error(d),report:__cdj.engine.reports?.get(d.id)}))})'''),flush=True);raise
   result=g.evaluate('''()=>({enabled:__cdj.samplerRack.master.enabled,decks:__cdj.rig.decks.map(d=>({bpm:d.bpm,error:__cdj.samplerRack.master.error(d)})),fx:[__cdj.efx.bpm,__cdj.rmx.bpm,__cdj.samplerRack.ignite.bpm]})''');assert result['enabled'] and all(abs(d['bpm']-128)<.01 and abs(d['error'])<.008 for d in result['decks']),result;assert all(abs(n-128)<.01 for n in result['fx']),result
   g.evaluate('__cdj.samplerRack.djs.setBpm(135)');g.wait_for_timeout(1200)
   try:g.wait_for_function('__cdj.rig.decks.every(d=>Math.abs(d.bpm-135)<.01)',timeout=5000)
   except Exception:
    print(name,w,h,'sampler tempo follow',g.evaluate('''()=>({enabled:__cdj.samplerRack.master.enabled,bpm:__cdj.samplerRack.djs.bpm,audio:__cdj.engine.ctx?.state,decks:__cdj.rig.decks.map(d=>({id:d.id,bpm:d.bpm,grid:d.grid.bpm,sync:d.sync,range:d.tempo.range,blocker:__cdj.samplerRack.master.blocker(d),report:__cdj.engine.reports?.get(d.id)}))})'''),'page errors',errors,flush=True);raise
   assert g.evaluate('__cdj.rig.decks.every(d=>Math.abs(d.bpm-135)<.01)')
   if w==1440:
    press('[data-view=B]');g.wait_for_timeout(600);press('.deck[data-midi-scope=deckB] .master-key');press('[data-view=djs]',True);g.wait_for_timeout(600)
   else:g.evaluate('__cdj.rig.pressMaster("B")')
   assert g.evaluate('!__cdj.samplerRack.master.enabled&&__cdj.rig.masterDeckId==="B"');press('.djs-unit [data-control=master]')
   g.evaluate('''()=>{const r=__cdj.samplerRack;__cdj.rmx.pressScene('ECHO');__cdj.rmx.setKnob('sceneLevel',.4);__cdj.rig.mixer.setMasterLevel(.65);__cdj.rig.mixer.channels[0].setFader(.72);r.workspace.load({version:1,zoom:.8,gear:{deckA:{x:73,y:81,width:340}}});}''')
   press('[data-control=rig-presets]',True);g.get_by_label('Preset name',exact=True).fill('My full rig');press('dialog button:has-text("SAVE RIG PRESET")');g.wait_for_function('document.querySelector("dialog [role=status]").textContent.includes("saved")')
   with g.expect_download() as saved:press('dialog button:has-text("EXPORT PRESET")')
   data=json.loads(Path(saved.value.path()).read_text());assert data['format']=='m3ds-rig-preset' and data['samplerMaster'];assert 'planes' not in json.dumps(data)
   exported=Path(TEST_WORKSPACE)/('rig-preset-'+name+'.json');exported.write_text(json.dumps(data));press('dialog button:has-text("DELETE PRESET")');g.wait_for_function('__cdj.samplerRack.presets.list().then(x=>x.length===0)')
   with g.expect_file_chooser() as chosen:press('dialog button:has-text("IMPORT PRESET")',True)
   chosen.value.set_files(exported);g.wait_for_function('document.querySelector("dialog [role=status]").textContent.includes("imported")')
   g.evaluate('__cdj.rmx.pressScene("NOISE");__cdj.rmx.setKnob("sceneLevel",.8);__cdj.rig.mixer.setMasterLevel(.1);__cdj.rig.mixer.channels[0].setFader(.2);__cdj.samplerRack.workspace.load({})');press('dialog button:has-text("LOAD RIG PRESET")',True);g.wait_for_function('document.querySelector("dialog [role=status]").textContent.includes("Playback is stopped")');assert g.evaluate('__cdj.rmx.scene==="ECHO"&&Math.abs(__cdj.rmx.sceneLevel-.4)<.001&&Math.abs(__cdj.rig.mixer.masterLevel-.65)<.001&&Math.abs(__cdj.rig.mixer.channels[0].fader-.72)<.001&&__cdj.samplerRack.workspace.settings().gear.deckA.x===73&&!__cdj.rig.deckA.playing&&!__cdj.samplerRack.djs.playing');press('dialog button:has-text("CLOSE")')
   if w==1440:
    restored=g.evaluate("""async()=>{const a=__cdj,r=a.samplerRack;a.rig.pressMaster('B');if(!a.rig.deckA.sync)a.rig.pressSync('A');const saved=r.presets.capture('Deck B master');r.master.set(true);await r.presets.apply(saved);return{master:a.rig.masterDeckId,sampler:r.master.enabled,sync:a.rig.deckA.sync};}""");assert restored=={'master':'B','sampler':False,'sync':True},restored
   # Record a local test tone through the final master. A loud cue-only tone must be absent.
   g.evaluate('''()=>{__cdj.rmx.pressScene('ECHO');const e=__cdj.engine,c=e.ctx;window.mixTone=c.createOscillator();mixTone.frequency.value=440;window.mixLevel=c.createGain();mixLevel.gain.value=.05;mixTone.connect(mixLevel).connect(e.masterSum);mixTone.start();window.cueTone=c.createOscillator();cueTone.frequency.value=2000;window.cueLevel=c.createGain();cueLevel.gain.value=.3;cueTone.connect(cueLevel).connect(e.cueSumA);cueTone.start();}''')
   press('[data-control=record-full-mix]',True);press('dialog button:has-text("START MIX RECORDING")')
   g.wait_for_function('__cdj.samplerRack.recorder.active || __cdj.samplerRack.recorder.error')
   recording_state=g.evaluate("""()=>({active:__cdj.samplerRack.recorder.active,error:__cdj.samplerRack.recorder.error,audio:__cdj.engine.ctx?.state,ready:__cdj.samplerRack.audio.ready,poweredOff:__cdj.samplerRack.patch.poweredOff,take:__cdj.samplerRack.recorder.take,codecs:Object.fromEntries(['audio/webm;codecs=opus','audio/mp4','audio/webm','audio/ogg;codecs=opus'].map(t=>[t,!!globalThis.MediaRecorder?.isTypeSupported(t)]))})""")
   assert recording_state['active'],(name,w,h,'recording startup failed',recording_state)
   g.wait_for_timeout(2200);press('dialog button:has-text("STOP MIX RECORDING")',True);g.wait_for_function('__cdj.samplerRack.recorder.take?.status==="complete"');g.wait_for_timeout(600)
   with g.expect_download() as recording:press('dialog button:has-text("DOWNLOAD MIX")')
   path=Path(recording.value.path());assert path.stat().st_size>1000
   if w==1440:
    raw=decode(path)
    samples=struct.unpack('<'+str(len(raw)//4)+'f',raw);segment=samples[24000:72000]
    def power(hz):return math.hypot(sum(v*math.cos(2*math.pi*hz*i/48000) for i,v in enumerate(segment)),sum(v*math.sin(2*math.pi*hz*i/48000) for i,v in enumerate(segment)))/len(segment)
    analysis={'duration':len(samples)/48000,'master':power(440),'cue':power(2000)};assert analysis['duration']>1.5 and analysis['master']>.005 and analysis['cue']<analysis['master']*.05,(name,analysis);print(name,'recorded master/cue isolation',analysis,flush=True)
   press('dialog button:has-text("CLOSE")');g.evaluate('mixTone.stop();cueTone.stop()');g.reload();g.wait_for_function('window.__cdj?.samplerRack?.recorder');trace();assert g.evaluate('__cdj.samplerRack.recorder.take.chunks>0');assert g.evaluate('__cdj.samplerRack.presets.list().then(x=>x.length)')==1
   press('[data-control=record-full-mix]');press('dialog button:has-text("DELETE TAKE")');g.wait_for_function('!__cdj.samplerRack.recorder.take');press('dialog button:has-text("CLOSE")')
   if w==1440:
    press('[data-control=power-off-rig]',True)
    press('[data-control=rig-presets]');press('dialog button:has-text("LOAD RIG PRESET")');g.wait_for_function('document.querySelector("dialog [role=status]").textContent.includes("Playback is stopped")');assert g.evaluate('__cdj.samplerRack.patch.poweredOff&&__cdj.engine.ctx.state!=="running"');press('dialog button:has-text("CLOSE")')
    press('[data-control=power-on-rig]');press('[data-control=record-full-mix]');press('dialog button:has-text("START MIX RECORDING")');g.wait_for_timeout(1300);press('dialog button:has-text("CLOSE")');press('[data-control=power-off-rig]');g.wait_for_function('__cdj.engine.ctx.state==="suspended"&&__cdj.samplerRack.recorder.take.status==="complete"');assert g.evaluate('__cdj.samplerRack.recorder.take.chunks>0');press('[data-control=record-full-mix]')
    expect(g.get_by_role('button',name='DOWNLOAD MIX',exact=True)).to_be_enabled(timeout=8000)
    g.get_by_role('button',name='DOWNLOAD MIX',exact=True).focus()
    with g.expect_download() as cold_download:g.keyboard.press('Enter')
    assert len(decode(Path(cold_download.value.path())))>48000*4;press('dialog button:has-text("DELETE TAKE")');press('dialog button:has-text("CLOSE")')
   if w==1440:
    press('[data-control=power-on-rig]');press('[data-control=record-full-mix]');press('dialog button:has-text("START MIX RECORDING")');g.wait_for_function('__cdj.samplerRack.recorder.take.chunks>0');g.reload();g.wait_for_function('window.__cdj?.samplerRack?.recorder');trace();assert g.evaluate('!__cdj.samplerRack.recorder.active&&["recovered","complete"].includes(__cdj.samplerRack.recorder.take.status)&&__cdj.samplerRack.recorder.take.chunks>0');press('[data-control=record-full-mix]')
    with g.expect_download() as recovered:press('dialog button:has-text("DOWNLOAD MIX")')
    assert len(decode(Path(recovered.value.path())))>4000;press('dialog button:has-text("DELETE TAKE")');press('dialog button:has-text("CLOSE")')
   press('[data-control=arrange-gear]',True);press('[data-control=rig-presets]');assert g.get_by_role('dialog',name='Rig presets',exact=True).is_visible();press('dialog[aria-label="Rig presets"] button:has-text("CLOSE")');press('[data-control=record-full-mix]',True);assert g.get_by_role('dialog',name='Full mix recording',exact=True).is_visible();press('dialog[aria-label="Full mix recording"] button:has-text("CLOSE")');press('.gear-workspace button:has-text("CLOSE ARRANGEMENT")')
   assert not errors,(name,w,h,errors);print(name,w,h,'master/preset/recording/reload PASS',flush=True)
   print("closing audio context",name,w,h,flush=True);close_audio_context(g);print("closed audio context",name,w,h,flush=True)
   print("disposing isolated context",name,w,h,flush=True);c.close();print("disposed isolated context",name,w,h,flush=True)
   print("disposing browser",name,flush=True);b.close();print("disposed browser",name,flush=True)
