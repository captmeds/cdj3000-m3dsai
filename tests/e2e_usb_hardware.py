"""Browser MIDI fixture: verifies input routing, not physical hardware compatibility."""
import os
from playwright.sync_api import sync_playwright
from browser_support import CHROME, APP_URL
MOCK = '''(() => {
let notify=()=>{}; const a={id:'a',name:'USB Controller',state:'connected'}, b={id:'b',name:'Other Controller',state:'connected'};
const access={inputs:new Map([['a',a],['b',b]]),outputs:new Map(),addEventListener(t,f){notify=f},removeEventListener(){}};
window.requests=0;navigator.requestMIDIAccess=async()=>{requests++;if(window.deny)throw Error('Permission denied');return access};
window.send=(id,data)=>access.inputs.get(id).onmidimessage?.({data:new Uint8Array(data)});
window.unplug=()=>{a.state='disconnected';notify()};window.replug=()=>{a.state='connected';notify()};
})()'''
with sync_playwright() as p:
 for engine in ['chromium','webkit']:
  for width,height in [(390,844),(1440,900)]:
   b=p.chromium.launch(executable_path=CHROME) if engine=='chromium' else p.webkit.launch()
   page=b.new_page(viewport={'width':width,'height':height}); errors=[]
   page.on('pageerror',lambda e:errors.append(str(e)))
   page.add_init_script(MOCK)
   page.goto(os.environ.get('CDJ_URL',APP_URL));page.wait_for_function('window.__cdj?.hardware')
   assert page.evaluate('requests')==0
   page.get_by_role('button',name='HARDWARE',exact=True).click()
   page.evaluate('window.deny=true');page.get_by_role('button',name='CONNECT / REFRESH DEVICES').click()
   page.get_by_text('Cannot connect: Permission denied',exact=True).wait_for()
   page.evaluate('window.deny=false');page.get_by_role('button',name='CONNECT / REFRESH DEVICES').click()
   page.get_by_label('Hardware input',exact=True).select_option('a')
   before=page.evaluate('__cdj.rig.mixer.crossfader')
   page.evaluate("send('a',[0xb0,8,127])")
   assert page.evaluate('__cdj.rig.mixer.crossfader')==before
   page.get_by_label('Live MIDI activity').filter(has_text='b0 08 7f').wait_for()
   page.get_by_label('Hardware mode',exact=True).select_option('control')
   page.get_by_label('Control profile',exact=True).select_option('generic')
   page.evaluate("send('b',[0xb0,8,127])")
   assert page.evaluate('__cdj.rig.mixer.crossfader')==before
   page.evaluate("send('a',[0xb0,8,127])")
   assert page.evaluate('__cdj.rig.mixer.crossfader')==1
   page.get_by_label('Hardware mode',exact=True).select_option('off')
   page.evaluate("send('a',[0xb0,8,0])")
   assert page.evaluate('__cdj.rig.mixer.crossfader')==1
   page.get_by_label('Hardware mode',exact=True).select_option('control')
   page.evaluate('unplug()');page.get_by_label('Hardware input',exact=True).select_option('')
   page.evaluate('replug()');page.wait_for_timeout(200)
   page.evaluate("send('a',[0xb0,8,0])")
   assert page.evaluate('__cdj.rig.mixer.crossfader')==1
   page.get_by_label('Hardware input',exact=True).select_option('a')
   page.evaluate("send('a',[0xb0,8,0])")
   assert page.evaluate('__cdj.rig.mixer.crossfader')==-1
   # Learned mapping drives the real UI handle after pickup, and releases on mode change.
   page.get_by_label('Control profile',exact=True).select_option('learned')
   page.evaluate('''() => { const m=__cdj.midiMapMode; m.reindex();
     const n=[...document.querySelectorAll('[data-midi-scope=mixer] .midi-mappable')].find(n=>n.__midi.kind==='fader');
     window.testFader=n;n.__midi.setNorm(.3);m.learn.bind('USB Controller','cc:1:70',n.dataset.midiId,'absolute');
   }''')
   page.evaluate("send('a',[0xb0,70,127])")
   assert abs(page.evaluate('testFader.__midi.norm')-.3)<.01
   page.evaluate("()=>{send('a',[0xb0,70,38]);send('a',[0xb0,70,127])}")
   assert page.evaluate('testFader.__midi.norm')>.99
   page.evaluate('''()=>{const l=__cdj.midiMapMode.learn;const orig=l.resolve;window.released=0;
    l.resolve=id=>id==='held-test'?{kind:'button',press(){},release(){released++}}:orig(id);
    l.bind('USB Controller','note:1:90','held-test','button');send('a',[0x90,90,127]);}''')
   page.get_by_label('Hardware mode',exact=True).select_option('monitor')
   assert page.evaluate('released')==1
   page.screenshot(path=f'/tmp/hardware-{engine}-{width}.png')
   page.keyboard.press('Escape');assert page.get_by_role('button',name='HARDWARE',exact=True).evaluate('(n)=>n===document.activeElement')
   assert not errors,errors
   page.close();b.close();print('PASS',engine,width,flush=True)
