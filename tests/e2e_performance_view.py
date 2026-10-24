"""Native held input and real audio files in both views, desktop and mobile."""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
from pathlib import Path
import json, math, os, struct, wave

ART = Path(os.environ.get('PERFORMANCE_ARTIFACT_DIR', Path(TEST_WORKSPACE) / 'cdj-mobile' / 'performance-view'))
ART.mkdir(parents=True, exist_ok=True)
FIX = Path(TEST_WORKSPACE) / 'performance-fixtures'
FIX.mkdir(exist_ok=True)
for name, hz in [('Sunrise', 220), ('Midnight', 330)]:
    path = FIX / (name + '.wav')
    if not path.exists():
        with wave.open(str(path), 'wb') as f:
            f.setnchannels(1); f.setsampwidth(2); f.setframerate(16000)
            f.writeframes(b''.join(struct.pack('<h', int(12000 * math.sin(2 * math.pi * hz * i / 16000) * (.25 + .75 * math.exp(-((i / 16000) % .5) * 25)))) for i in range(16000 * 30)))
BAD = FIX / 'Broken.wav'
BAD.write_bytes(b'not an audio file')
SIZES = [(320,568),(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]
SIZES = json.loads(os.environ.get('PERFORMANCE_SIZES',json.dumps(SIZES)))
results = []
with sync_playwright() as p:
    for browser_name in os.environ.get('BROWSERS', 'chromium webkit').split():
        browser = p.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required']) if browser_name == 'chromium' else p.webkit.launch()
        for w,h in SIZES:
            context = browser.new_context(viewport={'width':w,'height':h}, has_touch=True)
            context.route('**/auth/me', lambda route: route.fulfill(status=401, json={'signedIn':False}))
            page = context.new_page(); errors=[]; writes=[]
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('request', lambda request: writes.append(request.url) if request.method in ['POST','PUT','DELETE'] else None)
            def press(locator, touch=False):
                open_navigation(page, locator)
                locator.scroll_into_view_if_needed(); box=locator.bounding_box()
                x,y=box['x']+box['width']/2,box['y']+box['height']/2
                assert 0<=x<=w and 0<=y<=h,(browser_name,w,h,'outside screen',box)
                assert locator.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[x,y]),(browser_name,w,h,'covered',locator)
                if touch: page.touchscreen.tap(x,y)
                else:
                    page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(120);page.mouse.up()
                page.wait_for_timeout(100)
            def open_library():
                button=page.get_by_label('Toggle performance library',exact=True)
                if button.get_attribute('aria-expanded')!='true': press(button,True)
            def close_library():
                if page.locator('.perf-workspace-scroll').evaluate('(n)=>n.hidden'):
                    press(page.get_by_label('Toggle performance library',exact=True),True)
            def find(query):
                open_library();page.get_by_label('Search performance tracks',exact=True).fill(query)
            def slider(label, key, steps=1):
                close_library();loc=page.locator(".performance-view").get_by_label(label,exact=True);loc.scroll_into_view_if_needed();loc.focus()
                for _ in range(steps): loc.press(key)
                page.wait_for_timeout(100)
            page.goto(APP_URL);page.wait_for_function('window.__cdj?.performanceView && window.__cdj?.samplerRack?.recorder')
            press(page.locator('#performance-toggle'),w<900)
            assert page.evaluate('__cdj.performanceView.opened && document.querySelector("#stage").inert')
            assert page.locator('.perf-deck').count()==2
            if w<=600:
                press(page.get_by_role('button',name='Jump to TRACKS',exact=True),True)
                assert page.locator('.perf-library-header').bounding_box()['y']<h
                close_library();press(page.get_by_role('button',name='Jump to DECK 1',exact=True),True)
            assert page.evaluate('document.querySelector(".performance-view").scrollWidth<=innerWidth')
            assert 'NaN' not in page.locator('.performance-view').inner_text()
            # Adding audio is an explicit listing action: neither deck starts.
            page.get_by_label('Add performance tracks',exact=True).set_input_files([str(FIX/'Sunrise.wav'),str(FIX/'Midnight.wav'),str(BAD)])
            assert page.locator('.perf-track-row').count()==3
            page.get_by_label('Add performance tracks',exact=True).set_input_files([
                {'name':'Same name.wav','mimeType':'audio/wav','buffer':(FIX/'Sunrise.wav').read_bytes()},
                {'name':'Same name.wav','mimeType':'audio/wav','buffer':(FIX/'Midnight.wav').read_bytes()}])
            assert page.locator('.perf-track-row').count()==5
            assert page.evaluate('__cdj.rig.decks.every(d=>!d.loaded&&!d.playing)')
            search=page.get_by_label('Search performance tracks',exact=True)
            find('missing');assert page.locator('.perf-track-row').count()==0
            find('sunrise');assert page.locator('.perf-track-row').count()==1
            press(page.locator('.perf-track-row [data-load=A]'),True)
            page.wait_for_function('__cdj.rig.deck("A").loaded && !document.querySelector(".perf-track-row [data-load=A]").disabled',timeout=60000)
            find('midnight');press(page.locator('.perf-track-row [data-load=B]'))
            page.wait_for_function('__cdj.rig.deck("B").loaded && !document.querySelector(".perf-track-row [data-load=B]").disabled',timeout=60000)
            page.evaluate('__cdj.rig.stopAll()')
            assert page.evaluate('__cdj.rig.deck("A").track.name.includes("Sunrise") && __cdj.rig.deck("B").track.name.includes("Midnight")')
            # A bad decode leaves the existing track usable and reports the failure.
            previous=page.evaluate('__cdj.rig.deck("A").track.pcmId')
            find('broken');press(page.locator('.perf-track-row [data-load=A]'))
            page.wait_for_function('!document.querySelector(".perf-track-row [data-load=A]").disabled',timeout=60000)
            assert page.evaluate('__cdj.rig.deck("A").track.pcmId')==previous
            find('')
            close_library()
            # Native keyboard ranges change just their own shared mixer parameter.
            slider('Deck 1 HI','Home');assert page.evaluate('__cdj.rig.mixer.channels[0].eq.high')==-26
            slider('Deck 1 HI','End');assert page.evaluate('__cdj.rig.mixer.channels[0].eq.high')==6
            slider('Deck 1 HI','Home');slider('Deck 1 HI','ArrowRight',52)
            slider('Deck 1 level','Home');assert page.evaluate('__cdj.rig.mixer.channels[0].fader')==0
            press(page.get_by_label('Deck 1 headphone cue',exact=True),True);assert page.evaluate('__cdj.rig.mixer.channels[0].cueA')
            slider('Deck 1 level','End');slider('Crossfader','End');assert page.evaluate('__cdj.rig.mixer.crossfader')==1
            slider('Crossfader','Home');assert page.evaluate('__cdj.rig.mixer.crossfader')==-1
            slider('Crossfader','ArrowRight',100);assert page.evaluate('__cdj.rig.mixer.crossfader')==0
            page.evaluate('__cdj.rig.patchDeck("A",3)')
            slider('Deck 1 level','Home');assert page.evaluate('__cdj.rig.mixer.channels[3].fader')==0
            slider('Deck 1 level','End');page.evaluate('__cdj.rig.patchDeck("A",0)')
            slider('Deck 1 tempo','End');assert page.evaluate('__cdj.rig.deck("A").tempo.tempoPercent')>0
            slider('Deck 1 tempo','Home');assert page.evaluate('__cdj.rig.deck("A").tempo.tempoPercent')<0
            # Reset fixture tempo for the transport/sync cases. Native range track
            # clicks have different page-step behavior in Chromium and WebKit.
            page.evaluate('__cdj.rig.deck("A").tempo.setSlider(0)')
            # Hot cues share the deck's recall behavior; CUE auditions while held
            # and stops on release, including when the pointer leaves the button.
            press(page.locator('.perf-deck[data-deck=A] .perf-deck-tools[data-tool=cues]>summary'))
            hot=page.get_by_label('Deck 1 hot cue A',exact=True)
            press(hot,True);assert page.evaluate('__cdj.rig.deck("A").cues.at(0)!==null')
            page.evaluate('__cdj.rig.stopAll()')
            page.evaluate('__cdj.rig.deck("A").seek(2)')
            press(hot);assert page.evaluate('__cdj.rig.deck("A").position')<.1
            cue=page.get_by_label('Deck 1 cue',exact=True)
            cue.scroll_into_view_if_needed();bb=cue.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
            page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(160)
            assert page.evaluate('__cdj.rig.deck("A").playing')
            page.mouse.move(2,2);page.mouse.up();page.wait_for_timeout(120)
            assert not page.evaluate('__cdj.rig.deck("A").playing')
            hot.focus();hot.press('Enter');assert not page.evaluate('__cdj.rig.deck("A").playing')
            # Genuine touch drag cancels scrolling on held controls (Chromium).
            if browser_name=='chromium' and w==390:
                cue=page.get_by_label('Deck 1 cue',exact=True);cue.scroll_into_view_if_needed();bb=cue.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
                cdp=context.new_cdp_session(page);cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y,'id':1}]});page.wait_for_timeout(140)
                cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+10,'y':y-20,'id':1}]});cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});page.wait_for_timeout(120)
                assert not page.evaluate('__cdj.rig.deck("A").playing')
            a=page.locator('.perf-deck[data-deck=A]')
            press(a.get_by_role('button',name='4 BEAT LOOP',exact=True));assert page.evaluate('__cdj.rig.deck("A").loops.active')
            press(a.get_by_role('button',name='EXIT LOOP',exact=True));assert not page.evaluate('__cdj.rig.deck("A").loops.active')
            press(page.get_by_label('Deck 1 play or pause',exact=True),True);page.wait_for_function('__cdj.rig.deck("A").playing')
            # LOAD LOCK must refuse file loads as well as existing library rows.
            page.evaluate('__cdj.rig.deck("A").loadLock="LOCK"')
            find('midnight');press(page.locator('.perf-track-row [data-load=A]'),True)
            assert page.evaluate('__cdj.rig.deck("A").track.pcmId')==previous
            assert 'LOAD LOCK' in page.locator('.perf-note').inner_text()
            page.evaluate('__cdj.rig.deck("A").loadLock="UNLOCK"');find('')
            # Changing views retains the real track, running transport and mixer.
            before=page.evaluate('({pos:__cdj.rig.deck("A").position,pcm:__cdj.rig.deck("A").track.pcmId,xf:__cdj.rig.mixer.crossfader,ctx:__cdj.engine.ctx.currentTime})')
            press(page.locator('[data-view=all]'),True)
            assert not page.evaluate('__cdj.performanceView.opened')
            page.wait_for_timeout(250)
            assert page.locator('[data-view=all]').get_attribute('aria-pressed')=='true', page.evaluate('({opened:__cdj.performanceView.opened,classes:document.body.className,views:[...document.querySelectorAll(".view-switch button")].map(b=>[b.textContent,b.getAttribute("aria-pressed")]),stage:document.querySelector("#stage").style.transform})')
            assert page.evaluate('__cdj.rig.deck("A").playing && __cdj.rig.deck("A").track.pcmId')==before['pcm']
            assert page.evaluate('__cdj.rig.deck("A").position')>before['pos']
            assert page.evaluate('!document.querySelector("#stage").inert && document.querySelectorAll("#stage>.deck").length===2')
            press(page.locator('#performance-toggle'));assert page.evaluate('__cdj.rig.mixer.crossfader')==before['xf']
            close_library()
            # SYNC/MASTER and compact Beat FX use their existing shared models.
            if page.evaluate('__cdj.rig.deck("A").master'):
                press(page.get_by_label('Deck 2 tempo master',exact=True))
            press(page.get_by_label('Deck 1 tempo master',exact=True));press(page.get_by_label('Deck 2 sync',exact=True),True)
            assert page.evaluate('__cdj.rig.deck("B").sync'),page.evaluate('__cdj.rig.syncBlocker("B")')
            press(page.get_by_role('button',name='Jump to FX',exact=True),True)
            press(page.locator('.perf-effects summary'),True)
            page.get_by_label('Effect',exact=True).select_option('ECHO');page.get_by_label('FX channel',exact=True).select_option('CH1')
            slider('FX level / depth','End');press(page.get_by_role('button',name='FX ON / OFF',exact=True))
            assert page.evaluate('__cdj.rig.mixer.beatFx.type==="ECHO" && __cdj.rig.mixer.beatFx.active')
            press(page.get_by_role('button',name='FX ON / OFF',exact=True));press(page.locator('.perf-effects summary'))
            # A running deck produces genuine meter activity (not synthetic UI).
            page.wait_for_function('__cdj.rig.mixer.channelMeters[0]>.001',timeout=10000)
            # Every visible workspace action has a useful target and can be scrolled
            # into the viewport, including portrait and short landscape screens.
            for selector in ['.perf-deck-controls button','.perf-mixer-controls button','.perf-range input','.perf-track-row button']:
                for control in page.locator(selector).all():
                    if not control.is_visible(): continue
                    assert control.bounding_box()['height']>=27
                    control.scroll_into_view_if_needed();bb=control.bounding_box();cx,cy=bb['x']+bb['width']/2,bb['y']+bb['height']/2
                    assert 0<=cx<=w and 0<=cy<=h,(browser_name,w,h,'unreachable',selector,bb)
                    assert control.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))',[cx,cy]),(browser_name,w,h,'obscured',selector,bb)
            assert page.evaluate('document.querySelector(".performance-view").scrollWidth<=innerWidth')
            # View changes cannot undo explicit MASTER OFF or wake output devices.
            press(page.locator('[data-control=power-off-rig]'),True)
            page.wait_for_function('__cdj.samplerRack.patch.poweredOff && __cdj.engine.ctx.state==="suspended"')
            press(page.locator('[data-view=all]'));press(page.locator('#performance-toggle'),True)
            assert page.evaluate('__cdj.samplerRack.patch.poweredOff && __cdj.engine.ctx.state==="suspended" && __cdj.rig.decks.every(d=>!d.playing)')
            assert page.locator('.perf-deck-controls').first.evaluate('(n)=>n.inert')
            assert page.locator('.perf-track-row button').first.is_disabled()
            press(page.locator('[data-control=power-on-rig]'))
            page.wait_for_function('__cdj.engine.ctx.state==="running" && !document.querySelector(".perf-deck-controls").inert')
            # Arrange Gear remains an actual full-rig workspace, with all devices.
            press(page.locator('[data-control=arrange-gear]'),True);page.wait_for_selector('.gear-workspace[open]')
            assert not page.evaluate('__cdj.performanceView.opened')
            assert page.locator('.gear-card').count()==7
            press(page.get_by_role('button',name='CLOSE ARRANGEMENT',exact=True));press(page.locator('#performance-toggle'))
            page.locator('.perf-workspace-scroll').evaluate('(n)=>n.scrollTop=0');page.wait_for_timeout(160)
            page.screenshot(path=str(ART/f'{browser_name}-{w}x{h}.png'))
            if w==390:
                page.locator('.perf-mixer').scroll_into_view_if_needed();page.screenshot(path=str(ART/f'{browser_name}-mobile-mixer.png'))
            assert not errors,(browser_name,w,h,errors)
            assert not writes,(browser_name,w,h,writes)
            result={'browser':browser_name,'viewport':[w,h],'passed':True};results.append(result);print(json.dumps(result),flush=True)
            context.close()
        browser.close()
(ART/'results.json').write_text(json.dumps(results,indent=2)+'\n')
