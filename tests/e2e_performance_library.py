"""Docked library, persistent transport and genuine CUE-only audio audition."""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
from pathlib import Path
import json, math, os, struct, wave, subprocess
ART=Path(os.environ.get('LIBRARY_ARTIFACT_DIR',Path(TEST_WORKSPACE)/'cdj-mobile'/'performance-library'));ART.mkdir(parents=True,exist_ok=True)
FIX=Path(TEST_WORKSPACE)/'library-fixtures';FIX.mkdir(exist_ok=True)
for name,hz in [('Deck A',220),('Deck B',330),('Audition',997)]:
 path=FIX/(name+'.wav')
 if not path.exists():
  with wave.open(str(path),'wb') as f:
   f.setparams((1,2,16000,16000*60,'NONE','not compressed'))
   f.writeframes(b''.join(struct.pack('<h',int(6000*math.sin(2*math.pi*hz*i/16000))) for i in range(16000*60)))
CODEC=os.environ.get('LIBRARY_PREVIEW_CODEC','wav')
assert CODEC in ['wav','mp3']
if CODEC=='mp3':
 subprocess.run(['ffmpeg','-y','-loglevel','error','-i',str(FIX/'Audition.wav'),str(FIX/'Audition.mp3')],check=True)
AUDITION='Audition.'+CODEC
BAD=FIX/'Broken.wav';BAD.write_bytes(b'not an audio file')
SIZES=json.loads(os.environ.get('PERFORMANCE_SIZES','[[320,568],[390,844],[430,932],[844,390],[820,1180],[1180,820],[1440,900]]'))
results=[]
with sync_playwright() as p:
 for browser_name in os.environ.get('BROWSERS','chromium webkit').split():
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required','--mute-audio']) if browser_name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   context=browser.new_context(viewport={'width':w,'height':h},has_touch=True)
   context.route('**/auth/me',lambda route:route.fulfill(status=401,json={'signedIn':False}))
   def signed_in_header(route):
    response=route.fetch();badge='<span class="m3-user" style="margin-left:12px;font-size:11px;white-space:nowrap">performer.with.long.address@example.test · Account · Sign out</span>'
    route.fulfill(response=response,body=response.text().replace('</h1>',badge+'</h1>',1))
   context.route('**/index.html',signed_in_header)
   page=context.new_page();errors=[];writes=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:writes.append(r.url) if r.method in ['POST','PUT','DELETE'] else None)
   def press(loc,touch=False):
    open_navigation(page, loc)
    loc.scroll_into_view_if_needed();bb=loc.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
    assert 0<=x<w and 0<=y<h,(browser_name,w,h,'outside',bb)
    assert loc.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y]),(browser_name,w,h,'covered',loc,bb)
    if touch:page.touchscreen.tap(x,y)
    else:page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(120);page.mouse.up()
    page.wait_for_timeout(100)
   def open_library():
    b=page.get_by_label('Toggle performance library',exact=True)
    if b.get_attribute('aria-expanded')!='true':press(b,True)
   def find(name):
    open_library();page.get_by_label('Search performance tracks',exact=True).fill(name)
   def preview(name=None):
    find(name or AUDITION);press(page.locator('.perf-track-row [data-preview]').first,True)
   def wait_playing():page.wait_for_function('__cdj.performanceView.preview.state.status==="playing"',timeout=30000)
   def snapshot():return page.evaluate('({tracks:__cdj.rig.decks.map(d=>d.track.pcmId),faders:__cdj.rig.mixer.channels.map(c=>c.fader),positions:__cdj.rig.decks.map(d=>d.position),tempo:__cdj.rig.decks.map(d=>d.bpm),cues:__cdj.rig.decks.map(d=>JSON.stringify(d.cues.values))})')
   def controls_accessible():
    for label in ['Quick Deck 1 play or pause','Quick Deck 1 cue','Quick Deck 2 play or pause','Quick Deck 2 cue','Quick crossfader']:
     loc=page.get_by_label(label,exact=True);loc.scroll_into_view_if_needed();assert loc.is_visible(),(browser_name,w,h,label,'hidden')
     bb=loc.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
     assert bb['height']>=35 and 0<=x<w and 0<=y<h,(browser_name,w,h,label,bb)
     assert loc.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y]),(browser_name,w,h,label,'covered')
   page.goto(APP_URL);page.wait_for_function('window.__cdj?.performanceView && window.__cdj?.cueSetup && window.__cdj?.samplerRack?.recorder')
   press(page.locator('#performance-toggle'),True);open_library()
   page.get_by_label('Add performance tracks',exact=True).set_input_files([str(FIX/'Deck A.wav'),str(FIX/'Deck B.wav'),str(FIX/AUDITION),str(BAD)])
   page.get_by_label('Add performance tracks',exact=True).set_input_files([{'name':f'Scroll track {i:02}.wav','mimeType':'audio/wav','buffer':b'listing only; never decoded'} for i in range(20)])
   assert page.locator('.perf-track-row').count()==24
   controls_accessible()
   bounds=page.locator('.perf-quick-controls').bounding_box();workspace_top=page.locator('.perf-workspace-scroll').evaluate('(n)=>n.scrollTop')
   page.locator('.perf-track-list').evaluate('(n)=>n.scrollTop=n.scrollHeight');page.wait_for_timeout(80)
   assert page.locator('.perf-track-list').evaluate('(n)=>n.scrollTop>0 && n.scrollHeight>n.clientHeight')
   assert page.locator('.perf-workspace-scroll').evaluate('(n)=>n.scrollTop')==workspace_top
   assert abs(page.locator('.perf-quick-controls').bounding_box()['y']-bounds['y'])<1
   controls_accessible()
   # Two real tracks are loaded through the UI, then kept running during audition.
   find('Deck A.wav');press(page.locator('.perf-track-row [data-load=A]'));page.wait_for_function('__cdj.rig.deck("A").loaded && !document.querySelector(".perf-track-row button[data-load]").disabled',timeout=60000)
   find('Deck B.wav');press(page.locator('.perf-track-row [data-load=B]'),True);page.wait_for_function('__cdj.rig.deck("B").loaded && !document.querySelector(".perf-track-row button[data-load]").disabled',timeout=60000)
   press(page.get_by_label('Quick Deck 1 play or pause',exact=True),True);press(page.get_by_label('Quick Deck 2 play or pause',exact=True))
   assert page.evaluate('__cdj.rig.decks.every(d=>d.playing)')
   # PLAY sets model state synchronously; require the real audio clock to move both decks.
   page.wait_for_function('__cdj.engine.ctx.state==="running" && __cdj.rig.decks.every(d=>d.playing && d.position>0)',timeout=5000)
   # Native disclosure keyboard behavior must not trigger deck shortcuts.
   summary=page.locator('.perf-library-sources>summary');summary.focus();summary.press('Space')
   assert page.locator('.perf-library-sources').evaluate('(n)=>n.open')
   assert page.evaluate('__cdj.rig.decks.every(d=>d.playing)')
   summary.press('Space');assert not page.locator('.perf-library-sources').evaluate('(n)=>n.open')
   # Unconfigured headphone routing fails closed, with no new source or deck load.
   before=snapshot();preview();assert page.evaluate('__cdj.performanceView.preview.source===null')
   assert 'HEADPHONE SETUP' in page.locator('.perf-preview-message').inner_text()
   assert snapshot()['tracks']==before['tracks']
   press(page.locator('.perf-library-sources>summary'),True);press(page.locator('.perf-library-sources').get_by_role('button',name='HEADPHONE SETUP',exact=True),True);box=page.locator('.cue-setup');box.get_by_label('Routing mode',exact=True).select_option('split')
   box.get_by_label('CUE to MASTER mix',exact=True).press('Home');box.get_by_label('Headphone level',exact=True).press('End')
   press(box.get_by_role('button',name='APPLY CUE SETUP',exact=True));page.wait_for_function('__cdj.cueSetup.setup.active');press(box.get_by_role('button',name='DONE',exact=True),True)
   before=snapshot()
   page.evaluate('''()=>{const e=__cdj.engine;window.libraryMeters={};for(const[key,node]of [['master',e.masterFormat],['cue',e.cueSumA]]){const a=e.ctx.createAnalyser();a.fftSize=4096;node.connect(a);libraryMeters[key]=a;}const split=e.ctx.createChannelSplitter(2);e.splitMerger.connect(split);for(const[i,key]of ['left','right'].entries()){const a=e.ctx.createAnalyser();a.fftSize=4096;split.connect(a,i);libraryMeters[key]=a;}}''')
   preview();wait_playing();page.wait_for_timeout(250)
   # A fixed settling interval alone cannot establish uninterrupted deck playback.
   page.wait_for_function('positions=>__cdj.engine.ctx.state==="running" && __cdj.rig.decks.every((d,i)=>d.playing && d.position>positions[i])',arg=before['positions'],timeout=5000)
   assert page.locator('.perf-track-list').bounding_box()['height']>=44,(browser_name,w,h,'list too short')
   after=snapshot();assert after['tracks']==before['tracks'] and after['faders']==before['faders'] and after['tempo']==before['tempo'] and after['cues']==before['cues']
   assert all(after['positions'][i]>before['positions'][i] for i in range(2)),(before,after)
   assert page.evaluate('__cdj.rig.decks.every(d=>d.playing)')
   spectra=page.evaluate('''()=>{const result={};for(const[key,a]of Object.entries(libraryMeters)){const d=new Float32Array(a.fftSize);a.getFloatTimeDomainData(d);result[key]={};for(const f of [220,330,997]){let re=0,im=0;for(let i=0;i<d.length;i++){const phase=2*Math.PI*f*i/__cdj.engine.ctx.sampleRate,v=d[i]*(.5-.5*Math.cos(2*Math.PI*i/(d.length-1)));re+=v*Math.cos(phase);im+=v*Math.sin(phase);}result[key][f]=4*Math.hypot(re,im)/d.length;}}return result;}''')
   assert spectra['cue']['997']>.03 and spectra['left']['997']>.03,(browser_name,w,h,spectra)
   assert spectra['master']['997']<.0003 and spectra['right']['997']<.0003,(browser_name,w,h,spectra)
   assert max(spectra['master']['220'],spectra['master']['330'])>.003,(browser_name,w,h,spectra)
   # These controls remain real hit targets while the list is scrolled/filtered.
   controls_accessible();press(page.get_by_label('Quick Deck 1 play or pause',exact=True),True);assert not page.evaluate('__cdj.rig.deck("A").playing')
   press(page.get_by_label('Quick Deck 1 play or pause',exact=True));assert page.evaluate('__cdj.rig.deck("A").playing')
   cf=page.get_by_label('Quick crossfader',exact=True);cf.press('End');assert page.evaluate('__cdj.rig.mixer.crossfader')==1;cf.press('Home');assert page.evaluate('__cdj.rig.mixer.crossfader')==-1
   page.evaluate('__cdj.rig.mixer.setCrossfader(0)')
   press(page.get_by_label('Stop headphone preview',exact=True),True);assert page.evaluate('__cdj.performanceView.preview.source===null')
   page.wait_for_timeout(150);cue_rms=page.evaluate('''()=>{const d=new Float32Array(4096);libraryMeters.cue.getFloatTimeDomainData(d);return Math.sqrt(d.reduce((s,x)=>s+x*x,0)/d.length)}''');assert cue_rms<.00001,(browser_name,w,h,cue_rms)
   # Corrupt audio cannot replace either loaded track.
   preview('Broken.wav');page.wait_for_function('__cdj.performanceView.preview.state.status==="error"');assert snapshot()['tracks']==before['tracks']
   # Cancel a real decode after it completes asynchronously but before it may play.
   page.evaluate('''()=>{const p=__cdj.performanceView.preview,e=__cdj.engine;p.stop('',true);window.libraryDecode=e.ctx.decodeAudioData.bind(e.ctx);e.ctx.decodeAudioData=async(...args)=>{const b=await libraryDecode(...args);await new Promise(resolve=>window.releaseLibraryDecode=resolve);return b;};}''')
   preview();page.wait_for_function('typeof releaseLibraryDecode==="function"',timeout=30000);press(page.get_by_label('Stop headphone preview',exact=True),True)
   page.evaluate('releaseLibraryDecode()');page.wait_for_timeout(120);assert page.evaluate('__cdj.performanceView.preview.source===null')
   page.evaluate('()=>{__cdj.engine.ctx.decodeAudioData=libraryDecode;}')
   # Device-change fixture and MASTER OFF invalidate running/pending audition.
   preview();wait_playing();page.evaluate('navigator.mediaDevices.dispatchEvent(new Event("devicechange"))');page.wait_for_function('__cdj.performanceView.preview.source===null')
   preview();wait_playing();press(page.locator('[data-control=power-off-rig]'),True)
   page.wait_for_function('__cdj.samplerRack.patch.poweredOff && __cdj.engine.ctx.state==="suspended"')
   assert page.evaluate('__cdj.performanceView.preview.source===null && __cdj.performanceView.preview.cache===null')
   press(page.locator('[data-view=all]'));press(page.locator('#performance-toggle'),True)
   assert page.evaluate('__cdj.engine.ctx.state==="suspended" && __cdj.samplerRack.patch.poweredOff')
   open_library();assert page.locator('.perf-track-row [data-preview]').first.is_disabled()
   assert page.evaluate('document.querySelector(".performance-view").scrollWidth<=innerWidth')
   press(page.locator('[data-control=power-on-rig]'));page.wait_for_function('__cdj.engine.ctx.state==="running"')
   # Closing the drawer and switching to the full rig both stop audition.
   preview();wait_playing();press(page.get_by_label('Toggle performance library',exact=True),True);assert page.evaluate('__cdj.performanceView.preview.source===null')
   open_library();preview();wait_playing();press(page.locator('[data-view=all]'));assert page.evaluate('__cdj.performanceView.preview.source===null && !__cdj.performanceView.opened')
   press(page.locator('#performance-toggle'));open_library();find('');controls_accessible()
   page.screenshot(path=str(ART/f'{browser_name}-{w}x{h}.png'))
   assert not errors,(browser_name,w,h,errors)
   assert not writes,(browser_name,w,h,writes)
   result={'browser':browser_name,'viewport':[w,h],'codec':CODEC,'passed':True,'spectra':spectra};results.append(result);print(json.dumps(result),flush=True)
   context.close()
  browser.close()
(ART/'results.json').write_text(json.dumps(results,indent=2)+'\n')
