"""Native cue setup and prepared hot cues/loops, Chromium/WebKit at six sizes."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from playwright.sync_api import sync_playwright
import os,json,wave,math,struct
fixture=os.path.join(TEST_WORKSPACE,'prepared-marker-tone.wav')
with wave.open(fixture,'wb') as f:
 f.setparams((1,2,22050,22050*12,'NONE','not compressed'));f.writeframes(b''.join(struct.pack('<h',int(9000*math.sin(2*math.pi*220*i/22050))) for i in range(22050*12)))
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
with sync_playwright() as p:
 for engine in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if engine=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True);c.route('**/auth/me',lambda r:r.fulfill(status=401,json={'signedIn':False}));g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.cueSetup && window.__cdj?.preparationLibrary')
   def press(n,touch=False):
    open_navigation(g,n)
    n.scroll_into_view_if_needed();bb=n.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2;assert n.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y])
    if touch:g.touchscreen.tap(x,y)
    else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
   press(g.locator('[data-control=power-on-rig]'));press(g.locator('[data-control=cue-setup]'),True);box=g.locator('.cue-setup');box.get_by_label('Routing mode',exact=True).select_option('split');press(box.get_by_role('button',name='APPLY CUE SETUP',exact=True));g.wait_for_function('window.__cdj.cueSetup.setup.active',timeout=10000)
   assert g.evaluate('__cdj.rig.mixer.headphones.A.monoSplit')
   press(box.get_by_role('button',name='TEST CUE',exact=True),True);assert g.evaluate('__cdj.engine.lastTestTone')=='phones'
   press(box.get_by_role('button',name='TEST MASTER',exact=True));assert g.evaluate('__cdj.engine.lastTestTone')=='master'
   assert box.evaluate('(n)=>n.scrollWidth<=n.clientWidth+2');press(box.get_by_role('button',name='DONE',exact=True),True)
   press(g.locator('[data-control=prep-library]'));lib=g.locator('.prep-library');lib.locator('input[type=file]').set_input_files(fixture);g.wait_for_function('window.__cdj.preparationLibrary.library.records.length===1 && !window.__cdj.preparationLibrary.library.busy',timeout=60000)
   row=lib.locator('article');press(row.locator('summary'),True);row.get_by_label('Cue / loop start (seconds)',exact=True).fill('1.234');row.get_by_label('Cue / loop name',exact=True).fill('Intro');press(row.get_by_role('button',name='SAVE SLOT',exact=True));g.wait_for_function('window.__cdj.preparationLibrary.library.records[0].performance?.slots[0]?.at===1.234 && !document.querySelector(".prepared-performance").open')
   row=lib.locator('article');press(row.locator('summary'));row.get_by_label('Saved slot',exact=True).select_option('2');row.get_by_label('Slot type',exact=True).select_option('loop');row.get_by_label('Cue / loop start (seconds)',exact=True).fill('4');row.get_by_label('Loop end (seconds)',exact=True).fill('6');row.get_by_label('Cue / loop name',exact=True).fill('Build');press(row.get_by_role('button',name='SAVE SLOT',exact=True),True);g.wait_for_function('window.__cdj.preparationLibrary.library.records[0].performance?.slots[2]?.out===6 && !document.querySelector(".prepared-performance").open')
   row=lib.locator('article');press(row.get_by_role('button',name='LOAD B',exact=True));g.wait_for_function("document.querySelector('.prep-library [role=status]').textContent.includes('loaded on deck B')",timeout=60000)
   assert g.evaluate("(()=>{const d=__cdj.rig.decks[1];return d.cues.at(0)===1.234&&d.cues.isLoop(2)&&d.cues.values[2].out===6&&d.cues.nameFor(2)==='Build'})()")
   press(lib.get_by_role('button',name='DONE',exact=True),True);press(g.locator('[data-control=cue-setup]'));box=g.locator('.cue-setup');press(box.get_by_role('button',name='CUE ONLY DECK B',exact=True),True);assert g.evaluate("(()=>{const d=__cdj.rig.decks[1],ch=__cdj.rig.mixer.channels[d.mixerChannel];return ch.fader===0&&ch.cueA})()")
   press(box.get_by_role('button',name='DONE',exact=True));g.evaluate('__cdj.rig.decks[1].recallHotCue(2)');assert g.evaluate('__cdj.rig.decks[1].loops.active');g.evaluate('__cdj.rig.decks[1].pause()')
   # Capture a live edit only from the matching prepared file.
   g.evaluate('__cdj.rig.decks[1].cues.set(7,9.75)');press(g.locator('[data-control=prep-library]'),True);press(lib.locator('summary'));press(lib.get_by_role('button',name='CAPTURE CUES FROM B',exact=True));g.wait_for_function('window.__cdj.preparationLibrary.library.records[0].performance.slots[7]?.at===9.75 && !document.querySelector(".prepared-performance").open')
   press(lib.locator('summary'),True);lib.get_by_label('Saved slot',exact=True).select_option('3');press(lib.get_by_role('button',name='CAPTURE LOOP FROM B',exact=True),True);g.wait_for_function('window.__cdj.preparationLibrary.library.records[0].performance.slots[3]?.out===6 && !document.querySelector(".prepared-performance").open');press(lib.get_by_role('button',name='DONE',exact=True));g.wait_for_load_state('networkidle');g.reload();g.wait_for_load_state('networkidle');g.wait_for_function('window.__cdj?.preparationLibrary');press(g.locator('[data-control=prep-library]'),True);g.wait_for_function('window.__cdj.preparationLibrary.library.records.length===1');press(lib.get_by_role('button',name='LOAD A',exact=True));g.wait_for_function("document.querySelector('.prep-library [role=status]').textContent.includes('loaded on deck A')",timeout=60000);assert g.evaluate('__cdj.rig.decks[0].cues.at(7)===9.75 && __cdj.rig.decks[0].cues.isLoop(2) && __cdj.rig.decks[0].cues.isLoop(3)')
   assert not errors,errors;print(engine,w,h,'cue route / saved cues and loops PASS',flush=True);c.close()
  b.close()
