"""Native docked set preparation, CUE scrub isolation and non-playing recall.
Prepared metadata/output devices are controlled fixtures, not detection/hardware proof.
"""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
from pathlib import Path
import json, math, os, struct, wave
ART=Path(os.environ.get('SET_ARTIFACT_DIR',Path(TEST_WORKSPACE)/'cdj-mobile'/'set-preparation'));ART.mkdir(parents=True,exist_ok=True)
FIX=Path(TEST_WORKSPACE)/'set-fixtures';FIX.mkdir(exist_ok=True)
for name,hz,seconds in [('Low',220,80),('High',330,80),('Signal',997,80)]:
 path=FIX/(name+'.wav')
 if not path.exists():
  with wave.open(str(path),'wb') as f:
   f.setparams((1,2,16000,16000*seconds,'NONE','not compressed'))
   f.writeframes(b''.join(struct.pack('<h',int(6000*math.sin(2*math.pi*(1403 if name=='Signal' and i>=16000*40 else hz)*i/16000))) for i in range(16000*seconds)))
BAD=FIX/'Broken.wav';BAD.write_bytes(b'not audio')
LOOSE=FIX/'Reconnect.wav';LOOSE.write_bytes((FIX/'Low.wav').read_bytes())
SIZES=json.loads(os.environ.get('PERFORMANCE_SIZES','[[320,568],[390,844],[430,932],[844,390],[820,1180],[1180,820],[1440,900]]'))
results=[]
with sync_playwright() as p:
 for browser_name in os.environ.get('BROWSERS','chromium webkit').split():
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required','--mute-audio']) if browser_name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   context=browser.new_context(viewport={'width':w,'height':h},has_touch=True)
   context.route('**/auth/me',lambda route:route.fulfill(status=401,json={'signedIn':False}))
   def fixture_audio(route):route.fulfill(status=200,content_type='audio/wav',body=(FIX/route.request.url.split('/')[-1]).read_bytes())
   context.route('**/set-audio/*.wav',fixture_audio)
   def signed_in_header(route):
    response=route.fetch();badge='<span class="m3-user" style="margin-left:12px;font-size:11px;white-space:nowrap">performer.with.long.address@example.test · Account · Sign out</span>'
    route.fulfill(response=response,body=response.text().replace('</h1>',badge+'</h1>',1))
   context.route('**/index.html',signed_in_header)
   context.add_init_script('''window.deviceReads=0;if(navigator.mediaDevices){const enumerate=navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);navigator.mediaDevices.enumerateDevices=(...a)=>{deviceReads++;return enumerate(...a);};}''')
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
   def row(name):return page.locator('.perf-track-row').filter(has=page.locator('strong',has_text=name))
   def tracks():press(page.locator('.perf-set-tools>button').first,True)
   def queue():press(page.get_by_label('Show Up Next queue',exact=True),True)
   def reset_filters():
    summary=page.locator('.perf-set-filters>summary')
    if not page.locator('.perf-set-filters').evaluate('(n)=>n.open'):press(summary,True)
    press(page.get_by_role('button',name='RESET FILTERS',exact=True));press(page.locator('.perf-filter-fields').get_by_role('button',name='DONE',exact=True),True)
   def controls():
    for label in ['Quick Deck 1 play or pause','Quick Deck 1 cue','Quick Deck 2 play or pause','Quick Deck 2 cue','Quick crossfader']:
     loc=page.get_by_label(label,exact=True);loc.scroll_into_view_if_needed();bb=loc.bounding_box();assert loc.is_visible() and bb['height']>=35 and 0<=bb['y'] and bb['y']+bb['height']<=h,(browser_name,w,h,label,bb)
     assert loc.evaluate('(n)=>{const b=n.getBoundingClientRect();return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));}'),label
   def snapshot():return page.evaluate('({tracks:__cdj.rig.decks.map(d=>d.track?.pcmId),faders:__cdj.rig.mixer.channels.map(c=>c.fader),positions:__cdj.rig.decks.map(d=>d.position),tempo:__cdj.rig.decks.map(d=>d.bpm),cues:__cdj.rig.decks.map(d=>JSON.stringify(d.cues.values))})')
   page.goto(APP_URL);page.wait_for_function('window.__cdj?.performanceView && window.__cdj?.cueSetup')
   # Seed actual local audio with known, manually prepared metadata. The existing
   # preparation suite separately validates analysis and editing.
   page.evaluate('''async()=>{const {PreparationLibrary}=await import('/src/audio/track-preparation.js');const library=new PreparationLibrary();
    for(const [id,name,title,bpm,key]of [['a','Low','Pulse',124,'8A'],['b','High','Horizon',128,'9A'],['s','Signal','Signal',126,'8A']]){
     const bytes=await(await fetch('/set-audio/'+name+'.wav')).arrayBuffer();const record={id:'prep:set-'+id,name:name+'.wav',title,artist:'Fixture artist',bytes:bytes.byteLength,modified:1,bpm,key,keyName:key,duration:80,offset:.125,tempoConfidence:1,keyConfidence:1,previewStart:0,previewDuration:80,wave:[],performance:{version:1,slots:[{at:12,out:16,name:'Intro loop'},null,null,null,null,null,null,null]}};
     await library.store.put({id:record.id,bytes,type:'audio/wav'});library.records.push(record);
    }await library.save();}''')
   press(page.locator('#performance-toggle'),True);open_library();page.wait_for_function('document.querySelectorAll(".perf-track-row").length===3')
   # Native edits in the existing preparation editor refresh the dock on close.
   press(page.locator('.perf-library-sources>summary'),True);press(page.locator('.perf-library-sources').get_by_role('button',name='PREP LIBRARY',exact=True),True)
   prep=page.locator('.prep-library');prepared_row=prep.locator('[data-track-id="prep:set-a"]');prepared_row.get_by_label('Artist',exact=True).fill('Updated artist')
   press(prepared_row.get_by_role('button',name='SAVE CORRECTIONS',exact=True));page.wait_for_function('document.querySelector(".prep-library [role=status]").textContent.includes("Corrections saved")')
   press(prep.get_by_role('button',name='DONE',exact=True),True);page.wait_for_function('document.querySelector(".perf-track-info").textContent.includes("Updated artist")')
   page.get_by_label('Add performance tracks',exact=True).set_input_files([str(LOOSE),str(BAD)])
   assert page.locator('.perf-track-row').count()==5
   press(page.locator('.perf-set-filters>summary'),True)
   page.get_by_label('Minimum set BPM',exact=True).fill('125');page.get_by_label('Maximum set BPM',exact=True).fill('127');page.get_by_label('Set key',exact=True).select_option('8A')
   assert page.locator('.perf-track-row').count()==1 and 'Signal' in page.locator('.perf-track-info strong').inner_text()
   controls();press(page.locator('.perf-filter-fields').get_by_role('button',name='DONE',exact=True),True)
   reset_filters()
   for name in ['Pulse','Horizon','Signal','Reconnect.wav']:press(row(name).locator('[data-enqueue]'),True)
   assert page.evaluate('__cdj.performanceView.session.queue.length')==4
   # Filtering never reorders or hides items from the manual queue.
   page.get_by_label('Search performance tracks',exact=True).fill('not a track');queue();assert page.locator('.perf-track-row').count()==4
   press(row('Horizon').get_by_label('Move earlier: Horizon · Fixture artist',exact=True),True)
   assert page.evaluate('__cdj.performanceView.session.queue[0]')=='prep:set-b'
   press(row('Reconnect.wav').get_by_label('Remove Reconnect.wav from Up Next',exact=True),True)
   assert page.locator('.perf-track-row').count()==3
   tracks();reset_filters();press(row('Reconnect.wav').locator('[data-enqueue]'),True);press(row('Broken.wav').locator('[data-enqueue]'));queue()
   # Failure retains the queued item and existing deck identity.
   before=snapshot();press(row('Broken.wav').locator('[data-load=A]'));page.wait_for_function('document.querySelector(".perf-note").textContent.includes("DECODE FAILED")',timeout=60000)
   assert snapshot()['tracks']==before['tracks'] and page.evaluate('__cdj.performanceView.session.queue.includes(__cdj.performanceView.session.catalog.find(r=>r.name==="Broken.wav").rowId)')
   press(row('Broken.wav').get_by_label('Remove Broken.wav from Up Next',exact=True))
   for name,deck_id in [('Horizon','B'),('Pulse','A')]:
    press(row(name).locator('[data-load='+deck_id+']'),True);page.wait_for_function('(id)=>__cdj.rig.deck(id).track?.preparedTrackId && !document.querySelector(".perf-track-row [data-load]").disabled',arg=deck_id,timeout=60000)
    assert row(name).count()==0
   prepared=page.evaluate('__cdj.rig.decks.map(d=>({bpm:d.grid.bpm,offset:d.grid.offset,key:d.track.key,cue:d.cues.at(0),name:d.cues.nameFor(0)}))')
   assert prepared[0]=={'bpm':124,'offset':.125,'key':'8A','cue':12,'name':'Intro loop'} and prepared[1]['bpm']==128,prepared
   press(page.get_by_label('Quick Deck 1 play or pause',exact=True),True);press(page.get_by_label('Quick Deck 2 play or pause',exact=True))
   press(page.locator('.perf-library-sources>summary'),True);press(page.locator('.perf-library-sources').get_by_role('button',name='HEADPHONE SETUP',exact=True),True)
   box=page.locator('.cue-setup');box.get_by_label('Routing mode',exact=True).select_option('split');box.get_by_label('CUE to MASTER mix',exact=True).press('Home');box.get_by_label('Headphone level',exact=True).press('End')
   press(box.get_by_role('button',name='APPLY CUE SETUP',exact=True));press(box.get_by_role('button',name='DONE',exact=True),True)
   before=snapshot();press(row('Signal').locator('[data-preview]'),True);page.wait_for_function('__cdj.performanceView.preview.state.status==="playing"',timeout=30000)
   scrub=page.get_by_label('Headphone preview position',exact=True);scrub.scroll_into_view_if_needed();bb=scrub.bounding_box()
   x,y=bb['x']+bb['width']*.7,bb['y']+bb['height']/2
   if w<=600:page.touchscreen.tap(x,y)
   else:page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(120);page.mouse.up()
   page.wait_for_timeout(200);position=page.evaluate('__cdj.performanceView.preview.position');assert 40<position<75,(browser_name,w,h,position)
   # Arrow keys operate the scrubber, without touching deck tempo/transport.
   scrub.focus();scrub.press('ArrowLeft');page.wait_for_timeout(80)
   after=snapshot();assert after['tracks']==before['tracks'] and after['tempo']==before['tempo'] and after['cues']==before['cues'] and after['faders']==before['faders']
   assert all(after['positions'][i]>before['positions'][i] for i in range(2)) and page.evaluate('__cdj.rig.decks.every(d=>d.playing)'),(before,after)
   spectra=page.evaluate('''async()=>{const e=__cdj.engine,meters={};for(const[key,node]of [['master',e.masterFormat],['cue',e.cueSumA]]){const a=e.ctx.createAnalyser();a.fftSize=4096;node.connect(a);meters[key]=a;}await new Promise(r=>setTimeout(r,120));const result={};for(const[key,a]of Object.entries(meters)){const d=new Float32Array(a.fftSize);a.getFloatTimeDomainData(d);result[key]={};for(const f of [220,330,1403]){let re=0,im=0;for(let i=0;i<d.length;i++){const phase=2*Math.PI*f*i/e.ctx.sampleRate,v=d[i]*(.5-.5*Math.cos(2*Math.PI*i/(d.length-1)));re+=v*Math.cos(phase);im+=v*Math.sin(phase);}result[key][f]=4*Math.hypot(re,im)/d.length;}a.disconnect();}return result;}''')
   assert spectra['cue']['1403']>.03 and spectra['master']['1403']<.0003,(browser_name,w,h,spectra)
   page.evaluate('__cdj.rig.deck("A").setLoadLock("LOCK")');press(row('Signal').locator('[data-load=A]'),True)
   assert 'LOAD LOCK' in page.locator('.perf-note').inner_text() and page.evaluate('__cdj.performanceView.session.queue.includes("prep:set-s")')
   assert snapshot()['tracks']==before['tracks'];page.evaluate('__cdj.rig.deck("A").setLoadLock("UNLOCK")')
   controls();page.screenshot(path=str(ART/f'{browser_name}-{w}x{h}-queue.png'))
   # Preserve filters and the queue across view switches, then restore the preferred
   # view/open drawer after reload with no file reads, autoplay or device probing.
   press(page.get_by_label('Stop headphone preview',exact=True),True);tracks();press(page.locator('.perf-set-filters>summary'),True)
   page.get_by_label('Minimum set BPM',exact=True).fill('123');page.get_by_label('Maximum set BPM',exact=True).fill('127');page.get_by_label('Set key',exact=True).select_option('8A');page.get_by_label('Sort set tracks',exact=True).select_option('BPM')
   press(page.locator('.perf-filter-fields').get_by_role('button',name='DONE',exact=True),True);queue()
   saved_queue=page.evaluate('[...__cdj.performanceView.session.queue]');assert len(saved_queue)==2
   press(page.locator('[data-view=all]'),True);assert page.evaluate('__cdj.rig.decks.every(d=>d.playing)')
   press(page.locator('#performance-toggle'),True);assert page.evaluate('__cdj.performanceView.libraryOpen')
   page.reload();page.wait_for_function('window.__cdj?.performanceView?.opened && window.__cdj?.samplerRack?.audio && document.querySelectorAll(".perf-track-row").length===2')
   assert page.evaluate('__cdj.performanceView.session.queue')==saved_queue
   assert page.get_by_label('Minimum set BPM',exact=True).input_value()=='123' and page.get_by_label('Set key',exact=True).input_value()=='8A'
   # Graph readiness is structural at boot; cold recall must leave the real clock stopped.
   def recalled_cold_state():return page.evaluate('''()=>({decks:__cdj.rig.decks.map(d=>({loaded:d.loaded,playing:d.playing})),ready:__cdj.engine.ready,contextState:__cdj.engine.ctx?.state,audioTime:__cdj.engine.ctx?.currentTime,audioRequested:__cdj.engine.audioRequested,outputEdges:__cdj.engine.outputGates.size,samplerReady:__cdj.samplerRack?.audio.ready,deviceReads,previewActive:__cdj.performanceView.preview.source!==null})''')
   cold=recalled_cold_state()
   assert all(not d['playing'] and not d['loaded'] for d in cold['decks']) and cold['contextState']=='suspended' and cold['audioRequested'] is False and cold['outputEdges']==0 and cold['samplerReady'] is False and cold['deviceReads']==0 and cold['previewActive'] is False,(browser_name,w,h,'metadata recall cold state',cold)
   page.wait_for_timeout(250)
   settled_cold=recalled_cold_state()
   assert settled_cold==cold,(browser_name,w,h,'metadata recall clock/state changed while idle',cold,settled_cold)
   assert row('Reconnect.wav').locator('[data-load=A]').is_disabled() and 'RECONNECT AUDIO' in row('Reconnect.wav').inner_text()
   # Metadata-only recall requires an explicit reconnect of the original audio.
   page.get_by_label('Add performance tracks',exact=True).set_input_files(str(LOOSE));assert not row('Reconnect.wav').locator('[data-load=A]').is_disabled()
   assert page.evaluate('__cdj.performanceView.session.queue')==saved_queue
   controls();assert page.evaluate('document.querySelector(".performance-view").scrollWidth<=innerWidth')
   # Native keyboard browse controls do not start a recalled deck.
   q=page.get_by_label('Show Up Next queue',exact=True);q.focus();q.press('Space');assert page.evaluate('__cdj.rig.decks.every(d=>!d.playing)')
   assert not errors,(browser_name,w,h,errors);assert not writes,(browser_name,w,h,writes)
   result={'browser':browser_name,'viewport':[w,h],'passed':True,'scrub_seconds':position,'spectra':spectra,'recall_no_autoplay':True};results.append(result);print(json.dumps(result),flush=True)
   context.close()
  browser.close()
(ART/'results.json').write_text(json.dumps(results,indent=2)+'\n')
