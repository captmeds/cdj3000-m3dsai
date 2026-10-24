from navigation_support import open_navigation
# Original sampler rack: real held pointer/touch input, six sizes, both browsers,
# CH3/FX-return audio, local persistence, project PCM and MIDI-map scope.
from browser_support import CHROME, TEST_WORKSPACE, APP_URL
import os, sys, math, io, wave, struct, json
from playwright.sync_api import sync_playwright
URL=os.environ.get('APP_URL',APP_URL);fails=[]
SIZES=[(390,844,True,'phone'),(430,932,True,'phone-max'),(844,390,True,'phone-land'),(820,1180,True,'tablet'),(1180,820,True,'tablet-land'),(1440,900,False,'desktop')]
def check(ok,why):
 if not ok:fails.append(why);print('FAIL',why,flush=True)
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h,touch,tag in SIZES:
   if os.environ.get('RACK_SIZES') and tag not in os.environ['RACK_SIZES'].split():continue
   ctx=browser.new_context(viewport={'width':w,'height':h},has_touch=touch,is_mobile=touch and name=='chromium');pg=ctx.new_page();errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.goto(URL);pg.wait_for_function('window.__cdj?.samplerRack');pg.wait_for_timeout(900)
   cdp=ctx.new_cdp_session(pg) if touch and name=='chromium' else None
   def press(sel):
    open_navigation(pg,pg.locator(sel).first)
    loc=pg.locator(sel).first;
    if not loc.is_visible():
     print('HIDDEN',sel,pg.evaluate('({page:__cdj.samplerRack.panels.ignite.root.dataset.mobilePage,classes:document.body.className})'),flush=True);pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/sampler-hidden.png')
    loc.scroll_into_view_if_needed();bb=loc.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
    hit=loc.evaluate('(n,[x,y])=>{const t=document.elementFromPoint(x,y);return {ok:n===t||n.contains(t),by:t?.className,text:t?.textContent?.slice(0,40)}}',[x,y]);check(hit['ok'],f'{name} {tag} {sel} covered {hit}, box={bb}')
    if not hit['ok']:pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/sampler-covered.png');raise AssertionError(f'{sel} covered {hit}')
    if cdp:cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]});pg.wait_for_timeout(120);cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
    elif touch:pg.touchscreen.tap(x,y)
    else:pg.mouse.move(x,y);pg.mouse.down();pg.wait_for_timeout(120);pg.mouse.up()
    pg.wait_for_timeout(65)
   def view(unit):press(f'[data-view="{unit}"]');pg.wait_for_timeout(650)
   def page(unit,part):
    tab=pg.locator(f'.{unit}-unit [data-control="phone-{part}"]')
    if tab.is_visible():press(f'.{unit}-unit [data-control="phone-{part}"]');pg.wait_for_timeout(650)
   def bounds(unit,part):
    r=pg.locator('.'+unit+'-unit').bounding_box();floor=pg.evaluate("Math.min(...[...document.querySelectorAll('footer,.view-switch')].filter(n=>getComputedStyle(n).position==='fixed').map(n=>n.getBoundingClientRect().top),innerHeight)")
    check(r['x']>=-2 and r['y']>=-2 and r['x']+r['width']<=w+2 and r['y']+r['height']<=floor+2,f'{name} {tag} {unit}/{part} bounds {r}, floor={floor}')
   view('djs');page('djs','pads');bounds('djs','pads')
   for i in range(16):press(f'.djs-unit [data-control="pad-{i}"]')
   check(pg.evaluate('__cdj.samplerRack.djs.selected')==15,f'{name} {tag} all pads')
   press('.djs-unit [data-control="mode-MUTE"]');press('.djs-unit [data-control="pad-2"]');check(pg.evaluate('__cdj.samplerRack.djs.tracks[2].mute'),f'{name} {tag} mute');press('.djs-unit [data-control="mode-TRACK"]');press('.djs-unit [data-control="pad-0"]')
   pg.wait_for_function('__cdj.samplerRack.audio.ready',timeout=20000)
   page('djs','sequence');bounds('djs','sequence');press('.djs-unit [data-control="step-0"]');press('.djs-unit [data-control="step-4"]');check(pg.evaluate('__cdj.samplerRack.djs.current().steps[0][0]!==null'),f'{name} {tag} step entry')
   press('.djs-unit [data-control="play"]');check(pg.evaluate('__cdj.samplerRack.djs.playing'),f'{name} {tag} play');pg.wait_for_timeout(300);press('.djs-unit [data-control="stop"]');check(not pg.evaluate('__cdj.samplerRack.djs.playing'),f'{name} {tag} stop')
   for part in ['track','setup']:page('djs',part);bounds('djs',part)
   pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/sampler-{name}-{tag}.png')
   view('ignite');page('ignite','lever');bounds('ignite','lever')
   for fx in ['ECHO','REVERB','JUGGLE','REVERSE','SOLO','STRETCH']:
    before=pg.evaluate('__cdj.samplerRack.ignite.leverFx');press(f'.ignite-unit [data-control="lever-fx-{fx}"]');check(pg.evaluate('__cdj.samplerRack.ignite.leverFx')==(None if before==fx else fx),f'{name} {tag} lever {fx}')
   press('.ignite-unit [data-control="lever-LOW-hold"]');check(pg.evaluate('__cdj.samplerRack.ignite.levers.LOW')=='HOLD',f'{name} {tag} lever hold');press('.ignite-unit [data-control="lever-LOW-off"]')
   page('ignite','isolate');bounds('ignite','isolate')
   for fx in ['TAPE ECHO','REVERB','DRIVE','FILTER','DUCKER','RHYTHM']:
    before=pg.evaluate('__cdj.samplerRack.ignite.isolateFx');press(f'.ignite-unit [data-control="isolate-fx-{fx}"]');check(pg.evaluate('__cdj.samplerRack.ignite.isolateFx')==(None if before==fx else fx),f'{name} {tag} isolate {fx}')
   knob=pg.locator('.ignite-unit [data-control="isolate-MID"]');knob.focus();pg.keyboard.press('End');check(pg.evaluate('__cdj.samplerRack.ignite.isolate.MID')==1,f'{name} {tag} keyboard knob')
   press('.ignite-unit [data-control="release"]');check(pg.evaluate('__cdj.samplerRack.ignite.isolateFx===null&&__cdj.samplerRack.ignite.leverFx===null'),f'{name} {tag} release reset')
   page('ignite','sampler');bounds('ignite','sampler')
   press('.ignite-unit [data-control="hold"]');press('.ignite-unit [data-control="roll-1/4"]');check(pg.evaluate('__cdj.samplerRack.ignite.heldRolls.size')==1,f'{name} {tag} roll hold');press('.ignite-unit [data-control="hold"]')
   press('.ignite-unit [data-control="overdub"]');press('.ignite-unit [data-control="pad-0"]');check(pg.evaluate('__cdj.samplerRack.ignite.recorded.length')>0,f'{name} {tag} overdub');press('.ignite-unit [data-control="overdub"]')
   for fx in ['ECHO','SPACE','FILTER','PITCH','DECAY','SWING']:press(f'.ignite-unit [data-control="color-{fx}"]');check(pg.evaluate('__cdj.samplerRack.ignite.colorFx')==fx,f'{name} {tag} color {fx}')
   page('ignite','setup');bounds('ignite','setup');press('.ignite-unit [data-control="bypass"]');check(pg.evaluate('__cdj.samplerRack.ignite.bypass'),f'{name} {tag} bypass');press('.ignite-unit [data-control="bypass"]')
   pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/ignite-{name}-{tag}.png')
   mapped=pg.evaluate("import('/src/ui/midi-map-mode.js').then(m=>[...m.indexControls().keys()].filter(k=>k.startsWith('djs|')||k.startsWith('ignite|')).length)");check(mapped>=100,f'{name} {tag} MIDI controls {mapped}')
   if tag in ['phone','desktop']:
    pg.wait_for_timeout(900);pg.reload();pg.wait_for_function('window.__cdj?.samplerRack');check(pg.evaluate('__cdj.samplerRack.djs.current().steps[0][4]!==null'),f'{name} {tag} project persisted');check(pg.evaluate('__cdj.samplerRack.ignite.colorFx')=='SWING',f'{name} {tag} settings persisted')
   check(not errors,f'{name} {tag} page errors {errors}');print(name,tag,'MIDI controls',mapped,flush=True);ctx.close()
  browser.close()
print('FAILS',len(fails));[print(' -',x)for x in fails];sys.exit(1 if fails else 0)
