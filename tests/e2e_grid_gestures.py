"""Native tap tempo and transient alignment, with independent timestamp/phase checks."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from playwright.sync_api import sync_playwright
from pathlib import Path
import os,wave,math,struct
path=Path(TEST_WORKSPACE)/'grid-gesture.wav'
with wave.open(str(path),'wb') as f:
 f.setnchannels(1);f.setsampwidth(2);f.setframerate(8000);f.writeframes(b''.join(struct.pack('<h',int(15000*math.sin(i*2*math.pi*100/8000)*math.exp(-((i/8000)%0.5)*20))) for i in range(8000*16)))
with sync_playwright() as p:
 for engine in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME) if engine=='chromium' else p.webkit.launch()
  for w,h in [(390,844),(1440,900)]:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=True);g=c.new_page();g.goto(APP_URL);g.wait_for_function('window.__cdj?.preparationLibrary')
   def press(loc):
    open_navigation(g,loc)
    loc.scroll_into_view_if_needed();r=loc.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
    assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]);g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(60);g.mouse.up()
   press(g.locator('[data-control=prep-library]'));d=g.locator('.prep-library');d.locator('input[type=file]').set_input_files(str(path));g.wait_for_function('__cdj.preparationLibrary.library.records.length===1&&!__cdj.preparationLibrary.library.busy',timeout=90000)
   row=d.locator('article');bpm=row.get_by_label('BPM',exact=True);bpm.fill('120');canvas=row.locator('canvas');initial=canvas.evaluate('n=>n.toDataURL()');press(row.get_by_role('button',name='HALF BPM',exact=True));assert float(bpm.input_value())==60;assert canvas.evaluate('n=>n.toDataURL()')!=initial
   press(row.get_by_role('button',name='DOUBLE BPM',exact=True));assert float(bpm.input_value())==120
   tap=row.get_by_role('button',name='TAP BPM',exact=True);tap.evaluate("n=>{window.taps=[];n.addEventListener('click',()=>taps.push(performance.now()));}")
   for i in range(4):
    press(tap)
    if i<3:g.wait_for_timeout(440)
   times=g.evaluate('taps');expected=60000/((times[-1]-times[0])/3);assert abs(float(bpm.input_value())-expected)<.5,(engine,times,bpm.input_value())
   canvas.evaluate('n=>n.addEventListener("click",e=>{const r=n.getBoundingClientRect();window.gridClick=(e.clientX-r.left)/r.width;})');canvas.scroll_into_view_if_needed();r=canvas.bounding_box();x=r['x']+r['width']*.43;y=r['y']+50;g.mouse.click(x,y)
   record=g.evaluate('__cdj.preparationLibrary.library.records[0]');expected=(record['previewStart']+g.evaluate('gridClick')*record['previewDuration'])%(60/float(bpm.input_value()));actual=float(row.get_by_label('Grid offset (seconds)',exact=True).input_value());assert abs(actual-expected)<.001,(actual,expected)
   press(row.get_by_role('button',name='SAVE CORRECTIONS',exact=True));g.wait_for_function('document.querySelector(".prep-library [role=status]").textContent.includes("Corrections saved")');saved=g.evaluate('__cdj.preparationLibrary.library.records[0]');assert abs(saved['offset']-actual)<.001;assert saved['manual']
   press(d.get_by_role('button',name='LOAD A',exact=True));g.wait_for_function('__cdj.rig.deckA.track?.preparedTrackId');checkpoint=g.evaluate('__cdj.studio.capture()');assert checkpoint['decks'][0]['rowId']==saved['id'];assert checkpoint['decks'][0]['preparedId']==saved['id']
   g.evaluate('async checkpoint=>{await __cdj.studio.restore(checkpoint)}',checkpoint);assert g.evaluate('__cdj.rig.deckA.track.preparedTrackId')==saved['id'];assert not g.evaluate('__cdj.rig.deckA.playing')
   c.close();print(engine,w,'native half/double redraw, timed taps, transient alignment/save PASS',flush=True)
  b.close()
