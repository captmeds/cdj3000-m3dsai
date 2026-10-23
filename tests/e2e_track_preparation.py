"""Native held mouse and touch, both engines and six layouts; local preparation and deck metadata."""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from playwright.sync_api import sync_playwright
import os, math, wave, struct, subprocess, json
RATE=22050
FIX=os.path.join(TEST_WORKSPACE,'prep-fixtures');os.makedirs(FIX,exist_ok=True)
wav=os.path.join(FIX,'Studio - Preparation.wav')
if not os.path.exists(wav):
 data=bytearray()
 for i in range(RATE*16):
  t=i/RATE;beat=(t-.173)%(60/126.43);kick=.6*math.exp(-beat*50)*math.sin(2*math.pi*63*beat) if t>=.173 else 0
  root=[9,14,16,9][min(3,int(t/4))];third=4 if int(t/4)==2 else 3
  tone=sum(.065*math.sin(2*math.pi*440*2**((48+root+d-69)/12)*t) for d in [0,third,7])
  data.extend(struct.pack('<h',int(max(-1,min(1,kick+tone))*32767)))
 with wave.open(wav,'wb') as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(RATE);f.writeframes(data)
mp3=os.path.join(FIX,'Studio - Compressed.mp3')
subprocess.run(['ffmpeg','-y','-loglevel','error','-i',wav,mp3],check=True)
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
results=[]
with sync_playwright() as p:
 for engine in os.environ.get('BROWSERS','chromium webkit').split():
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if engine=='chromium' else p.webkit.launch()
  for width,height in SIZES:
   context=browser.new_context(viewport={'width':width,'height':height},has_touch=True)
   page=context.new_page();errors=[];requests=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append((r.method,r.url)))
   context.route('**/auth/me',lambda route:route.fulfill(status=401,json={'signedIn':False}))
   def press(locator,touch=False):
    locator.scroll_into_view_if_needed();r=locator.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
    if touch:page.touchscreen.tap(x,y)
    else:page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(120);page.mouse.up()
   page.goto(APP_URL);page.wait_for_function('window.__cdj?.preparationLibrary')
   press(page.locator('[data-control=prep-library]'))
   dialog=page.locator('.prep-library');dialog.locator('input[type=file]').set_input_files([wav,mp3]);page.wait_for_function('window.__cdj.preparationLibrary.library.records.length===2 && !window.__cdj.preparationLibrary.library.busy',timeout=90000)
   records=page.evaluate('window.__cdj.preparationLibrary.library.records.map(({bpm,key,duration})=>({bpm,key,duration}))');assert all(abs(r['bpm']-126.43)<.15 for r in records),records
   search=dialog.get_by_label('Search tracks',exact=True);search.fill('compressed');assert dialog.locator('article').count()==1
   search.fill('nonsense');assert dialog.locator('article').count()==0
   search.fill('preparation');row=dialog.locator('article');assert row.count()==1
   row.get_by_label('BPM',exact=True).fill('130.5');row.get_by_label('Grid offset (seconds)',exact=True).fill('.123');row.get_by_label('Detected / corrected key',exact=True).select_option('8A')
   press(row.get_by_role('button',name='SAVE CORRECTIONS',exact=True),True);page.wait_for_function("document.querySelector('.prep-library [role=status]').textContent.includes('Corrections saved')")
   row=dialog.locator('article');press(row.get_by_role('button',name='LOAD A',exact=True))
   page.wait_for_function("document.querySelector('.prep-library [role=status]').textContent.includes('loaded on deck A')",timeout=60000)
   metadata=page.evaluate("(()=>{const d=window.__cdj.rig.decks.find(d=>d.id==='A');return {bpm:d.bpm,offset:d.grid.offset,key:d.track.key}})()")
   assert metadata=={'bpm':130.5,'offset':.123,'key':'8A'},metadata
   press(row.get_by_role('button',name='LOAD B',exact=True),True);page.wait_for_function("document.querySelector('.prep-library [role=status]').textContent.includes('loaded on deck B')",timeout=60000)
   assert page.evaluate("window.__cdj.rig.decks.find(d=>d.id==='B').track.key")=='8A'
   assert dialog.evaluate('(d)=>d.scrollWidth<=d.clientWidth+2'),'dialog overflow'
   press(dialog.get_by_role('button',name='DONE',exact=True),True);page.wait_for_load_state('networkidle');page.reload();page.wait_for_load_state('networkidle');page.wait_for_function('window.__cdj?.preparationLibrary');press(page.locator('[data-control=prep-library]'),True);page.wait_for_function('window.__cdj.preparationLibrary.library.records.length===2')
   assert dialog.locator('article').count()==2
   assert page.evaluate('window.__cdj.preparationLibrary.library.records[0].bpm')==130.5
   search=dialog.get_by_label('Search tracks',exact=True);search.fill('compressed');press(dialog.get_by_role('button',name='REMOVE LOCAL TRACK',exact=True));page.wait_for_function("document.querySelectorAll('.prep-library article').length===0");assert dialog.locator('article').count()==0
   search.fill('');assert dialog.locator('article').count()==1
   # Private cloud search filters the authenticated listing; billing remains unavailable.
   press(dialog.get_by_role('button',name='DONE',exact=True),True)
   page.route('**/api/music',lambda route:route.fulfill(json={'tracks':[{'id':'one','name':'Sunrise.mp3','bytes':1000},{'id':'two','name':'Night Mix.mp3','bytes':2000}],'usedBytes':3000,'quotaBytes':100000000,'plan':'free','storageReady':True,'billingReady':False,'hasSubscription':False}))
   press(page.locator('[data-control=cloud-music]'));cloud=page.locator('.music-library');cloud.get_by_role('button',name='UPLOAD MP3',exact=True).wait_for();page.wait_for_function("document.querySelectorAll('.music-library-list li').length===2")
   cloud.get_by_label('Search MP3 library').fill('night');assert cloud.locator('li:visible').count()==1
   assert cloud.get_by_role('button',name='1 GB — USD $5/month',exact=True).is_disabled();assert cloud.evaluate('(d)=>d.scrollWidth<=d.clientWidth+2'),'cloud dialog overflow'
   page.route('**/api/music/two',lambda route:route.fulfill(path=mp3,content_type='audio/mpeg'));press(cloud.get_by_role('button',name='PREPARE TRACK',exact=True),True);page.wait_for_function('window.__cdj.preparationLibrary.library.records.length===2 && !window.__cdj.preparationLibrary.library.busy',timeout=60000);search=dialog.get_by_label('Search tracks',exact=True);search.fill('night');assert dialog.locator('article').count()==1;assert abs(page.evaluate("window.__cdj.preparationLibrary.library.records.find(r=>r.name==='Night Mix.mp3').bpm")-126.43)<.15;press(dialog.get_by_role('button',name='REMOVE LOCAL TRACK',exact=True),True);page.wait_for_function('window.__cdj.preparationLibrary.library.records.length===1');search.fill('')
   # Native cancellation and recovery, with no incomplete record left behind.
   # Hold the real post-analysis file read so a fast worker cannot finish the
   # import while WebKit scrolls the native CANCEL button into view.
   page.evaluate('''()=>{window.prepRead=File.prototype.arrayBuffer;File.prototype.arrayBuffer=async function(){const bytes=await prepRead.call(this);await new Promise(resolve=>window.releasePrepRead=resolve);return bytes;};}''')
   dialog.locator('input[type=file]').set_input_files(mp3);page.wait_for_function('typeof window.releasePrepRead==="function"',timeout=60000)
   press(dialog.get_by_role('button',name='CANCEL ANALYSIS',exact=True),True);assert page.evaluate('window.__cdj.preparationLibrary.library.cancelled')
   page.evaluate('''()=>{File.prototype.arrayBuffer=prepRead;releasePrepRead();delete window.releasePrepRead;delete window.prepRead;}''');page.wait_for_function('!window.__cdj.preparationLibrary.library.busy');assert page.evaluate('window.__cdj.preparationLibrary.library.records.length')==1
   # Hold the real worker's completed analysis at its delivery boundary. A short
   # fixture can finish before Playwright resolves a button; this gate guarantees
   # actual in-flight work without delaying the product or replacing the decoder.
   # Exercise both held native mouse and real touch, plus an immediate retry.
   for touch in [False,True]:
    page.evaluate("""()=>{const Native=Worker;window.__prepNativeWorker=Native;window.__prepCancelGate=null;
      globalThis.Worker=class extends Native{constructor(url,options){super(url,options);
        if(String(url).includes('track-preparation-worker.js')){const gate=window.__prepCancelGate={worker:this,result:null,progress:false};
          this.addEventListener('message',event=>{if(event.data.progress>0)gate.progress=true;
            if(event.data.result){event.stopImmediatePropagation();gate.result=event.data;}});}}};} """)
    dialog.locator('input[type=file]').set_input_files(mp3)
    page.wait_for_function('window.__prepCancelGate?.result && window.__cdj.preparationLibrary.library.busy',timeout=60000)
    assert page.evaluate('window.__prepCancelGate.progress && Math.abs(window.__prepCancelGate.result.result.bpm-126.43)<.15')
    press(dialog.get_by_role('button',name='CANCEL ANALYSIS',exact=True),touch)
    page.wait_for_function('!window.__cdj.preparationLibrary.library.busy')
    # Deliver an already-queued completion after cancellation: it must stay inert.
    page.evaluate("""async()=>{globalThis.Worker=window.__prepNativeWorker;const gate=window.__prepCancelGate;
      gate.worker.onmessage?.({data:gate.result});await Promise.resolve();
      const library=__cdj.preparationLibrary.library,saved=await library.store.get('prep:index');
      if(library.records.length!==1||saved.records.length!==1||(await library.store.list('prep:')).length!==2)throw Error('Cancelled preparation retained partial data');}""")
    dialog.locator('input[type=file]').set_input_files(mp3)
    page.wait_for_function('window.__cdj.preparationLibrary.library.records.length===2 && !window.__cdj.preparationLibrary.library.busy',timeout=60000)
    search.fill('compressed');press(dialog.get_by_role('button',name='REMOVE LOCAL TRACK',exact=True),touch)
    page.wait_for_function('window.__cdj.preparationLibrary.library.records.length===1');search.fill('')

   assert not errors,errors
   assert not any('/api/music-billing/' in url or (method=='POST' and '/api/music' in url) for method,url in requests),requests
   results.append({'engine':engine,'size':[width,height],'records':records,'metadata':metadata});print(engine,width,height,'PASS',flush=True);context.close()
  browser.close()
print(json.dumps(results))
