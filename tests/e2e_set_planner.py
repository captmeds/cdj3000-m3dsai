"""Native explainable planning, local analysis, explicit queueing and no audio/transport side effects."""
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
from pathlib import Path
import os,json,math,wave,struct
ART=Path(TEST_WORKSPACE)/'planner';ART.mkdir(parents=True,exist_ok=True)
tracks=[]
for name,bpm,gain in [('Reference',128,.7),('Compatible',126,1),('Contrast',155,.6)]:
 path=ART/(name+'.wav')
 if not path.exists():
  with wave.open(str(path),'wb') as f:
   f.setparams((1,2,8000,0,'NONE','not compressed'));data=bytearray()
   for i in range(8000*64):
    t=i/8000;phase=(t-.173)%(60/bpm);v=gain*(sum(.065*math.sin(2*math.pi*hz*t) for hz in [220,261.626,329.628])+(.6*math.exp(-phase*50)*math.sin(2*math.pi*63*phase) if t>=.173 else 0));data.extend(struct.pack('<h',int(v*32767)))
   f.writeframes(data)
 tracks.append(path)
with sync_playwright() as p:
 for engine in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if engine=='chromium' else p.webkit.launch()
  for w,h in json.loads(os.environ.get('PLANNER_SIZES','[[320,568],[390,844],[430,932],[844,390],[820,1180],[1180,820],[1440,900]]')):
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True);g=c.new_page();errors=[];requests=[];g.on('pageerror',lambda e:errors.append(str(e)));g.on('request',lambda r:requests.append((r.method,r.url)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.studio&&window.__cdj?.performanceView')
   def press(loc):
    open_navigation(g, loc)
    loc.scroll_into_view_if_needed();r=loc.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
    assert 0<=x<=w and 0<=y<=h,(engine,w,h,loc.inner_text(),r)
    assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(engine,w,h,loc.inner_text(),r)
    g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up();g.wait_for_timeout(80)
   press(g.locator('[data-control=power-off-rig]'));press(g.locator('#performance-toggle'))
   toggle=g.get_by_label('Toggle performance library',exact=True)
   if toggle.get_attribute('aria-expanded')!='true':press(toggle)
   g.get_by_label('Add performance tracks',exact=True).set_input_files([str(f) for f in tracks]);g.wait_for_function('__cdj.performanceView.session.catalog.length===3');press(g.get_by_label('Open smart set planner',exact=True));root=g.get_by_role('region',name='Smart set planner')
   ids=g.evaluate('Object.fromEntries(__cdj.performanceView.session.catalog.map(r=>[r.fileName.replace(".wav",""),r.rowId]))');root.get_by_label('Plan from',exact=True).select_option('track:'+ids['Reference']);press(root.locator('.planner-editor>summary'))
   def edit(name,bpm,key,energy,markers=False,analyse=False):
    root.get_by_label('Track to edit',exact=True).select_option(ids[name])
    if analyse:
     press(root.get_by_role('button',name='ANALYSE SELECTED TRACK',exact=True));g.wait_for_function('document.querySelector(".planner-status").textContent.startsWith("Analysis saved")',timeout=90000)
     record=g.evaluate('id=>__cdj.performanceView.session.catalog.find(r=>r.rowId===id).planningAnalysis',ids[name]);assert 1<=record['energy']<=10 and abs(record['duration']-64)<.01;assert abs(record['bpm']-bpm)<.3,(engine,record)
    root.get_by_label('Planning BPM',exact=True).fill(str(bpm));root.get_by_label('Planning key',exact=True).select_option(key);root.get_by_label('Planning energy',exact=True).fill(str(energy))
    if markers:root.get_by_label('Mix-in marker (seconds)',exact=True).fill('.173');root.get_by_label('Mix-out marker (seconds)',exact=True).fill('32.173');root.get_by_label('Blend phrase length',exact=True).select_option('8')
    press(root.get_by_role('button',name='SAVE PLANNING NOTES',exact=True));assert 'Planning notes saved' in root.locator('.planner-status').inner_text()
   edit('Reference',128,'8A',6,True,True);edit('Compatible',126,'9A',7,True,True);edit('Contrast',155,'2B',2)
   assert g.evaluate('__cdj.samplerRack.patch.poweredOff&&__cdj.rig.decks.every(d=>!d.loaded&&!d.playing)')
   root.get_by_label('Energy direction',exact=True).select_option('build');card=root.locator('[data-plan-id="'+ids['Compatible']+'"]');assert card.count()==1;assert 'Neighbouring keys' in card.inner_text() and 'target 7.0' in card.inner_text() and 'your marker' in card.inner_text();assert root.locator('[data-plan-id="'+ids['Contrast']+'"]').count()==0
   root.get_by_label('Maximum tempo change',exact=True).select_option('1');assert card.count()==0;root.get_by_label('Maximum tempo change',exact=True).select_option('6');assert card.count()==1
   root.get_by_label('Compatible keys only',exact=True).check();assert card.count()==1;press(card.get_by_role('button',name='DISMISS',exact=True));assert card.count()==0;press(root.get_by_role('button',name='RESTORE DISMISSED',exact=True));assert card.count()==1
   assert g.evaluate('__cdj.performanceView.session.queue.length')==0;press(card.locator('button[aria-label^="Plan next:"]'));assert g.evaluate('__cdj.performanceView.session.queue')==[ids['Compatible']];assert g.evaluate('__cdj.rig.decks.every(d=>!d.playing&&!d.loaded)')
   root.get_by_label('Plan from',exact=True).select_option('queue');assert 'Compatible' in root.locator('.planner-summary').inner_text();back=root.locator('[data-plan-id="'+ids['Reference']+'"]');assert back.count()==1;press(back.locator('button[aria-label^="Plan next:"]'));assert g.evaluate('__cdj.performanceView.session.queue')==[ids['Compatible'],ids['Reference']]
   payload=g.evaluate('__cdj.studio.capture()');assert payload['set']['settings']['planner']['reference']=='queue';assert payload['set']['catalog'][0]['plan']['energy']==6;assert 'planes' not in json.dumps(payload)
   g.reload();g.wait_for_function('window.__cdj?.studio');assert g.evaluate('__cdj.performanceView.session.queue')==[ids['Compatible'],ids['Reference']];assert g.evaluate('__cdj.rig.decks.every(d=>!d.playing)')
   if not g.evaluate('__cdj.performanceView.opened'):press(g.locator('#performance-toggle'))
   if toggle.get_attribute('aria-expanded')!='true':press(toggle)
   root=g.get_by_role('region',name='Smart set planner');assert root.is_visible();assert root.get_by_label('Energy direction',exact=True).input_value()=='build';assert root.get_by_label('Plan from',exact=True).input_value()=='queue'
   g.get_by_label('Add performance tracks',exact=True).set_input_files([str(f) for f in tracks]);g.wait_for_timeout(300);assert g.evaluate('__cdj.performanceView.session.catalog.length')==3
   press(root.locator('.planner-editor>summary'));root.get_by_label('Track to edit',exact=True).select_option(ids['Reference']);assert root.get_by_label('Planning energy',exact=True).input_value()=='6';assert root.get_by_label('Mix-out marker (seconds)',exact=True).input_value()=='32.173'
   root.get_by_label('Mix-in marker (seconds)',exact=True).fill('40');root.get_by_label('Mix-out marker (seconds)',exact=True).fill('10');press(root.get_by_role('button',name='SAVE PLANNING NOTES',exact=True));assert 'Mix-out must follow' in root.locator('.planner-status').inner_text();assert g.evaluate('id=>__cdj.performanceView.session.catalog.find(r=>r.rowId===id).plan.mixOut',ids['Reference'])==32.173
   root.get_by_label('Mix-in marker (seconds)',exact=True).fill('.173');root.get_by_label('Mix-out marker (seconds)',exact=True).fill('32.173');root.get_by_label('Planning energy',exact=True).fill('9');press(root.get_by_role('button',name='SAVE PLANNING NOTES',exact=True));assert g.evaluate('id=>__cdj.performanceView.session.catalog.find(r=>r.rowId===id).plan.energy',ids['Reference'])==9
   g.evaluate('async value=>{await __cdj.studio.restore(value)}',payload);assert g.evaluate('__cdj.performanceView.session.queue')==[ids['Compatible'],ids['Reference']];press(root.locator('.planner-editor>summary'));root.get_by_label('Track to edit',exact=True).select_option(ids['Reference']);assert root.get_by_label('Planning energy',exact=True).input_value()=='6';assert g.evaluate('__cdj.samplerRack.patch.poweredOff&&__cdj.rig.decks.every(d=>!d.playing)')
   g.screenshot(path=str(ART/f'planner-{engine}-{w}.png'));assert not errors,errors;assert not any(method=='POST' and ('/api/music' in url or '/upload' in url) for method,url in requests),requests
   g.evaluate('__cdj.engine.ctx?.close()');c.close();print(engine,w,h,'native energy analysis / explained rank / manual notes / limits / dismiss / queue chain / reload / no autoplay PASS',flush=True)
  b.close()
