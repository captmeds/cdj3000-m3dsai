"""Native master-only retrospective capture and real vertical file export."""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE, scroll_control_into_view
from playwright.sync_api import sync_playwright, Error as BrowserError, expect
from pathlib import Path
import os,json,math,struct,wave,subprocess
ART=Path(os.environ.get('MOMENTS_ARTIFACT_DIR',Path(TEST_WORKSPACE)/'mix-moments'));ART.mkdir(parents=True,exist_ok=True)
FIX=Path(TEST_WORKSPACE)/'moment-fixtures';FIX.mkdir(exist_ok=True)
for name,hz in [('Master',220),('CueOnly',660)]:
 path=FIX/(name+'.wav')
 if not path.exists():
  with wave.open(str(path),'wb') as f:
   f.setnchannels(1);f.setsampwidth(2);f.setframerate(16000)
   f.writeframes(b''.join(struct.pack('<h',int(12000*math.sin(2*math.pi*hz*i/16000))) for i in range(16000*75)))
results=[]
with sync_playwright() as p:
 for engine in os.environ.get('BROWSERS','chromium webkit').split():
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if engine=='chromium' else p.webkit.launch()
  for w,h in json.loads(os.environ.get('MOMENTS_SIZES','[[320,568],[390,844],[430,932],[844,390],[820,1180],[1180,820],[1440,900]]')):
   ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=True,accept_downloads=True)
   ctx.route('**/auth/me',lambda r:r.fulfill(status=200,json={'signedIn':True,'hasPhone':True,'email':'a-long-signed-in-dj-account@example.test'}))
   def signed_header(route):
    response=route.fetch();badge='<span class="m3-user" style="margin-left:12px;font-size:11px;white-space:nowrap">performer.with.long.address@example.test · Account · Sign out</span>'
    route.fulfill(response=response,body=response.text().replace('</h1>',badge+'</h1>',1))
   ctx.route('**/index.html',signed_header)
   ctx.add_init_script('''window.shareCalls=[];Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false});Object.defineProperty(navigator,'share',{configurable:true,value:async d=>{shareCalls.push({name:d.files[0].name,size:d.files[0].size,title:d.title,text:d.text});}});''')
   page=ctx.new_page();errors=[];writes=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:writes.append(r.url) if r.method in ['POST','PUT','DELETE'] else None)
   def press(loc,touch=False):
    expect(loc).to_be_enabled(timeout=8000)
    for attempt in range(3):
     try:
      scroll_control_into_view(page,loc);b=loc.bounding_box()
      if b is not None:break
     except BrowserError as error:
      if 'not attached' not in str(error) or attempt==2:raise
     page.wait_for_timeout(80)
    assert b is not None,('detached control',engine,w,h,str(loc))
    x=b['x']+b['width']/2;y=b['y']+b['height']/2
    assert loc.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y]),('covered',engine,w,h,str(loc))
    if touch:page.touchscreen.tap(x,y)
    else:page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(120);page.mouse.up()
    page.wait_for_timeout(100)
   page.goto(APP_URL);page.wait_for_function('window.__cdj?.performanceView?.moments');press(page.locator('#performance-toggle'))
   toggle=page.get_by_label('Toggle performance library',exact=True)
   if toggle.get_attribute('aria-expanded')!='true':press(toggle,True)
   page.get_by_label('Add performance tracks',exact=True).set_input_files([str(FIX/'Master.wav'),str(FIX/'CueOnly.wav')]);page.wait_for_timeout(400)
   press(page.locator('.perf-track-row').filter(has_text='Master.wav').locator('[data-load=A]'),True);page.wait_for_function('window.__cdj?.rig.deck("A").loaded',timeout=60000)
   press(page.locator('.perf-track-row').filter(has_text='CueOnly.wav').locator('[data-load=B]'),True);page.wait_for_function('__cdj.rig.deck("B").loaded',timeout=60000)
   page.evaluate('''()=>{const r=__cdj.rig;r.mixer.channels[r.deck('A').mixerChannel].setFader(.8);const b=r.mixer.channels[r.deck('B').mixerChannel];b.setFader(0);b.setCue(true);r.mixer.setCrossfader(0);}''')
   press(page.get_by_label('Quick Deck 1 play or pause',exact=True),True);press(page.get_by_label('Quick Deck 2 play or pause',exact=True),True)
   page.wait_for_function('__cdj.performanceView.moments.capture.seconds>=5 && __cdj.rig.decks.every(d=>d.position>=4.5)',timeout=20000)
   if os.environ.get('MOMENTS_FULL_ROLL','1')=='1' and engine=='chromium' and w==1440:page.wait_for_function('__cdj.performanceView.moments.capture.seconds===30',timeout=40000)
   positions=page.evaluate('__cdj.rig.decks.map(d=>d.position)')
   press(page.get_by_label('Save last 30 seconds as a Mix Moment',exact=True),True);page.wait_for_function('__cdj.performanceView.moments.clip')
   assert page.evaluate('__cdj.performanceView.moments.clip.duration<=30 && __cdj.performanceView.moments.clip.duration>=5')
   if os.environ.get('MOMENTS_FULL_ROLL','1')=='1' and engine=='chromium' and w==1440:assert page.evaluate('__cdj.performanceView.moments.clip.duration===30')
   spectrum=page.evaluate('''()=>{const c=__cdj.performanceView.moments.clip,d=c.planes[0],n=Math.min(d.length,16384),out={};for(const f of [220,660]){let re=0,im=0;for(let i=0;i<n;i++){const v=d[d.length-n+i]*(.5-.5*Math.cos(2*Math.PI*i/(n-1))),p=2*Math.PI*f*i/c.rate;re+=v*Math.cos(p);im+=v*Math.sin(p)}out[f]=4*Math.hypot(re,im)/n}return out}''')
   assert spectrum['220']>.01 and spectrum['660']<.001,(engine,w,h,spectrum)
   page.get_by_label('DJ name',exact=True).fill('DJ Neo');page.get_by_label('Moment title',exact=True).fill('Midnight transition');page.get_by_label('Moment brand color',exact=True).select_option('Blue')
   trim_start=page.get_by_label('Moment trim start',exact=True);trim_start.scroll_into_view_if_needed();trim_start.focus();trim_start.press('End')
   for _ in range(35):trim_start.press('ArrowLeft')
   selection=page.get_by_label('Moment trim end',exact=True).input_value()
   assert 1.95<float(selection)-float(trim_start.input_value())<2.1
   sound=page.get_by_label('Moment preview headphone audio',exact=True)
   press(sound,True);press(page.get_by_role('button',name='PREVIEW CLIP',exact=True),True)
   assert 'HEADPHONE SETUP' in page.locator('.mm-status').inner_text()
   if w in [390,1440]:
    press(page.locator('.perf-library-sources>summary'),True);press(page.locator('.perf-library-sources').get_by_role('button',name='HEADPHONE SETUP',exact=True),True)
    box=page.locator('.cue-setup');box.get_by_label('Routing mode',exact=True).select_option('split')
    box.get_by_label('CUE to MASTER mix',exact=True).press('Home');box.get_by_label('Headphone level',exact=True).press('End')
    press(box.get_by_role('button',name='APPLY CUE SETUP',exact=True));page.wait_for_function('__cdj.cueSetup.setup.active');press(box.get_by_role('button',name='DONE',exact=True),True)
    press(page.get_by_role('button',name='PREVIEW CLIP',exact=True),True);assert 'headphone CUE' in page.locator('.mm-status').inner_text()
    press(page.get_by_role('button',name='STOP PREVIEW',exact=True))
   press(sound,True)
   press(page.get_by_role('button',name='PREVIEW CLIP',exact=True),True);assert page.get_by_role('button',name='STOP PREVIEW',exact=True).is_visible();press(page.get_by_role('button',name='STOP PREVIEW',exact=True))
   press(page.get_by_role('button',name='EXPORT VERTICAL VIDEO',exact=True),True)
   press(page.get_by_label('Quick Deck 2 headphone cue',exact=True),True)
   fader=page.get_by_label('Quick crossfader',exact=True);fader.focus();fader.press('ArrowRight');fader.press('ArrowLeft')
   page.wait_for_function('!__cdj.performanceView.moments.exporting',timeout=20000)
   assert page.evaluate('!!__cdj.performanceView.moments.blob'),(page.locator('.mm-status').inner_text(),errors)
   after=page.evaluate('__cdj.rig.decks.map(d=>({position:d.position,playing:d.playing}))');assert all(d['playing'] and d['position']>positions[i] for i,d in enumerate(after))
   video=page.get_by_label('Exported Mix Moment video preview (starts muted)',exact=True)
   page.wait_for_function('document.querySelector(".mm-video").videoWidth===720',timeout=10000)
   assert video.evaluate('(v)=>v.videoHeight===1280 && v.muted')
   assert not page.locator('.performance-view').evaluate('(n)=>n.scrollWidth>innerWidth')
   with page.expect_download() as info:press(page.get_by_role('button',name='DOWNLOAD VIDEO',exact=True))
   file=ART/f'{engine}-{w}x{h}.{info.value.suggested_filename.split(".")[-1]}';info.value.save_as(str(file))
   probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(file)]))
   vs=next(s for s in probe['streams'] if s['codec_type']=='video');assert(vs['width'],vs['height'])==(720,1280)
   assert 1.6<float(probe['format']['duration'])<3.2,probe['format']['duration']
   raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(file),'-map','0:a:0','-ar','16000','-ac','1','-f','f32le','-'])
   samples=struct.unpack('<'+'f'*(len(raw)//4),raw);n=min(16000,len(samples));samples=samples[len(samples)//4:len(samples)//4+n]
   def amplitude(hz):
    re=im=0
    for i,v in enumerate(samples):
     v*=.5-.5*math.cos(2*math.pi*i/(len(samples)-1));p=2*math.pi*hz*i/16000;re+=v*math.cos(p);im+=v*math.sin(p)
    return 4*math.hypot(re,im)/len(samples)
   audio={'master':amplitude(220),'cue':amplitude(660)};assert audio['master']>.01 and audio['cue']<.001,(engine,w,h,audio)
   if os.environ.get('MOMENTS_FULL_ROLL','1')=='1' and engine=='chromium' and w==1440:
    trim_start.focus();trim_start.press('Home');press(page.get_by_role('button',name='EXPORT VERTICAL VIDEO',exact=True))
    page.wait_for_function('!__cdj.performanceView.moments.exporting',timeout=45000)
    assert page.evaluate('!!__cdj.performanceView.moments.blob'),page.locator('.mm-status').inner_text()
    with page.expect_download() as full_info:press(page.get_by_role('button',name='DOWNLOAD VIDEO',exact=True))
    full_file=ART/'full-30-seconds.mp4';full_info.value.save_as(str(full_file))
    full_probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(full_file)]))
    assert 29.5<float(full_probe['format']['duration'])<31
    assert page.evaluate('__cdj.rig.decks.every(d=>d.playing)')
    trim_start.focus();trim_start.press('End')
    for _ in range(35):trim_start.press('ArrowLeft')
    press(page.get_by_role('button',name='EXPORT VERTICAL VIDEO',exact=True));page.wait_for_function('!__cdj.performanceView.moments.exporting',timeout=20000)
   # Unsupported share downloads; supported share fixture receives only the rendered file after a native click.
   with page.expect_download():press(page.get_by_role('button',name='SHARE VIDEO',exact=True),True)
   page.evaluate("Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true})")
   press(page.get_by_role('button',name='SHARE VIDEO',exact=True),True);assert page.evaluate('shareCalls.length===1 && shareCalls[0].title==="Midnight transition"')
   press(page.get_by_label('Quick Deck 1 headphone cue',exact=True),True)
   page.get_by_role('button',name='EXPORT VERTICAL VIDEO',exact=True).scroll_into_view_if_needed();page.screenshot(path=str(ART/f'{engine}-{w}x{h}.png'))
   # A constructor/encoder failure leaves the saved PCM and live decks intact.
   page.evaluate("""()=>{window.RealMomentRecorder=globalThis.MediaRecorder;window.RealMomentToBlob=HTMLCanvasElement.prototype.toBlob;if(globalThis.MediaRecorder&&['video/mp4','video/webm;codecs=vp8,opus','video/webm'].some(t=>MediaRecorder.isTypeSupported(t))){window.MediaRecorder=class {static isTypeSupported(t){return RealMomentRecorder.isTypeSupported(t)}constructor(){throw Error('Controlled encoder failure')}};}else HTMLCanvasElement.prototype.toBlob=function(){throw Error('Controlled encoder failure')};}""")
   press(page.get_by_role('button',name='EXPORT VERTICAL VIDEO',exact=True))
   page.wait_for_function('!__cdj.performanceView.moments.exporting');assert 'Controlled encoder failure' in page.locator('.mm-status').inner_text()
   assert page.evaluate('!!__cdj.performanceView.moments.clip && __cdj.rig.decks.every(d=>d.playing)')
   page.evaluate('()=>{window.MediaRecorder=RealMomentRecorder;HTMLCanvasElement.prototype.toBlob=RealMomentToBlob;}')
   # Edit invalidates the stale download, then cancel a real second encoder.
   page.get_by_label('Moment title',exact=True).fill('Second take');assert page.get_by_role('button',name='DOWNLOAD VIDEO',exact=True).is_disabled()
   press(page.get_by_role('button',name='EXPORT VERTICAL VIDEO',exact=True));press(page.get_by_role('button',name='CANCEL EXPORT',exact=True),True)
   page.wait_for_function('!__cdj.performanceView.moments.exporting');assert page.evaluate('!__cdj.performanceView.moments.blob')
   press(page.locator('[data-control="power-off-rig"]'),True);page.wait_for_function('__cdj.performanceView.moments.capture.seconds===0 && __cdj.engine.ctx.state==="suspended"')
   assert page.get_by_role('button',name='EXPORT VERTICAL VIDEO',exact=True).is_disabled()
   assert page.evaluate('!!__cdj.performanceView.moments.clip')
   press(page.locator('[data-view="all"]'));press(page.locator('#performance-toggle'));assert page.evaluate('__cdj.samplerRack.patch.poweredOff')
   page.reload();page.wait_for_function('window.__cdj?.performanceView?.moments');assert page.evaluate('!__cdj.performanceView.moments.clip && __cdj.rig.decks.every(d=>!d.playing)')
   saved=page.evaluate('__cdj.performanceView.session.settings.momentBrand');assert saved['dj']=='DJ Neo' and saved['title']=='Second take' and saved['color']=='Blue'
   assert not errors,errors;assert not writes,writes
   page.evaluate('async()=>{__cdj.rig.stopAll();await __cdj.engine.ctx?.suspend()}');ctx.close();results.append({'engine':engine,'size':[w,h],'pass':True,'audio':audio,'ringSpectrum':spectrum,'video':{'width':720,'height':1280,'duration':probe['format']['duration']}});print(results[-1],flush=True)
  browser.close()
(ART/'results.json').write_text(json.dumps(results,indent=2))
