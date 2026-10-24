"""Native navigation regression for the progressively disclosed mixing workspace.
Uses real local audio and the shared deck model; no physical device claims.
"""
from browser_support import APP_URL, CHROME, TEST_WORKSPACE
from playwright.sync_api import sync_playwright, Error as BrowserError
from pathlib import Path
import json, math, os, struct, wave

ART = Path(os.environ.get('CLEANUP_ARTIFACT_DIR', Path(TEST_WORKSPACE) / 'performance-cleanup'))
ART.mkdir(parents=True, exist_ok=True)
TRACKS = [Path(TEST_WORKSPACE) / 'cleanup-deck-a.wav', Path(TEST_WORKSPACE) / 'cleanup-deck-b.wav']
for track, frequency in zip(TRACKS, [220, 330]):
    if not track.exists():
        with wave.open(str(track), 'wb') as audio:
            audio.setparams((1, 2, 8000, 8000 * 60, 'NONE', 'not compressed'))
            audio.writeframes(b''.join(struct.pack('<h', int(5000 * math.sin(2 * math.pi * frequency * i / 8000))) for i in range(8000 * 60)))

results = []
with sync_playwright() as p:
    for engine in os.environ.get('BROWSERS', 'chromium webkit').split():
        browser = p.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required', '--mute-audio']) if engine == 'chromium' else p.webkit.launch()
        for width, height in json.loads(os.environ.get('CLEANUP_SIZES', '[[320,568],[390,844],[844,390],[820,1180],[1440,900]]')):
            context = browser.new_context(viewport={'width': width, 'height': height}, has_touch=True)
            context.route('**/auth/me', lambda route: route.fulfill(status=401, json={'signedIn': False}))
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(APP_URL)
            page.wait_for_function('window.__cdj?.performanceView')

            def press(locator):
                # Audio analysis may replace a library row after its metadata arrives.
                for attempt in range(3):
                    try:
                        locator.scroll_into_view_if_needed()
                        box = locator.bounding_box()
                        if box is not None: break
                    except BrowserError as error:
                        if 'not attached' not in str(error) or attempt == 2: raise
                    page.wait_for_timeout(80)
                assert box is not None
                point = [box['x'] + box['width'] / 2, box['y'] + box['height'] / 2]
                assert 0 <= point[0] <= width and 0 <= point[1] <= height, (engine, width, height, box)
                assert locator.evaluate('(n,p)=>n.contains(document.elementFromPoint(...p))', point), (engine, width, height, str(locator))
                page.touchscreen.tap(*point)
                page.wait_for_timeout(100)

            def tool(deck, name):
                return page.locator(f'.perf-deck[data-deck={deck}] .perf-deck-tools[data-tool={name}]')

            press(page.locator('#performance-toggle'))
            assert page.locator('.perf-deck-tools[open],.perf-tool-panel[open]').count() == 0
            assert page.get_by_label('Toggle performance library', exact=True).get_attribute('aria-expanded') == 'false'
            # The advanced actions are discoverable through real keyboard controls.
            summary = tool('A', 'match').locator('summary')
            summary.scroll_into_view_if_needed(); summary.focus(); summary.press('Enter')
            assert tool('A', 'match').get_attribute('open') is not None
            assert page.get_by_label('Deck 1 nudge faster', exact=True).is_visible()
            summary.press('Space')
            assert not page.get_by_label('Deck 1 nudge faster', exact=True).is_visible()
            press(page.get_by_label('Open performance library', exact=True))
            assert page.get_by_label('Search performance tracks', exact=True).evaluate('(n)=>n===document.activeElement')
            sources = page.locator('.perf-library-sources')
            press(sources.locator('summary'))
            press(sources.get_by_role('button', name='HEADPHONE SETUP', exact=True))
            assert page.get_by_role('dialog', name='Headphone cue setup', exact=True).is_visible()
            press(page.get_by_label('Close headphone setup', exact=True))
            assert sources.locator('summary').evaluate('(n)=>n===document.activeElement')
            page.get_by_label('Add performance tracks', exact=True).set_input_files([str(track) for track in TRACKS])
            page.wait_for_selector('.perf-track-row')
            for deck, track in zip(['A', 'B'], TRACKS):
                press(page.locator('.perf-track-row').filter(has_text=track.name).locator(f'[data-load={deck}]'))
                page.wait_for_function('(id)=>__cdj.rig.deck(id).loaded && !document.querySelector(".perf-track-row [data-load]").disabled', arg=deck, timeout=60000)
            for number in [1, 2]:
                press(page.get_by_label(f'Quick Deck {number} play or pause', exact=True))
            page.wait_for_function('__cdj.rig.decks.every(d=>d.playing) && __cdj.rig.mixer.masterMeter.left>.001')
            # The visual ladder is dB-scaled actual RMS, rather than an idle/linear sliver.
            page.wait_for_function('document.querySelector(".perf-stereo-meter meter").value>.3')
            assert page.get_by_label('Quick crossfader', exact=True).is_visible()
            press(page.get_by_label('Toggle performance library', exact=True))
            page.locator('.perf-workspace-scroll').evaluate('(n)=>n.scrollTop=0')
            page.wait_for_timeout(150)
            if width >= 1001 and height >= 700:
                assert page.locator('.perf-quick-controls').is_hidden()
                for number in [1, 2]:
                    assert page.get_by_label(f'Deck {number} play or pause', exact=True).is_visible()
            page.screenshot(path=str(ART / f'{engine}-{width}x{height}-mixing.png'))
            # Cues and loops keep functioning, and an active loop remains indicated
            # while its controls are folded. This is not a second deck state.
            press(tool('A', 'cues').locator('summary'))
            press(page.get_by_label('Deck 1 hot cue A', exact=True))
            press(tool('A', 'cues').get_by_role('button', name='4 BEAT LOOP', exact=True))
            page.wait_for_function('__cdj.rig.deckA.loops.active')
            press(tool('A', 'cues').locator('summary'))
            assert 'LOOP ON' in tool('A', 'cues').locator('summary').inner_text()
            assert not page.get_by_label('Deck 1 hot cue A', exact=True).is_visible()
            assert page.evaluate('__cdj.rig.deckA.loops.active && __cdj.rig.decks.every(d=>d.playing)')
            # FX route opens the containing panel before scrolling. Closing it
            # releases the owned effect and leaves the audio transports playing.
            press(page.get_by_role('button', name='Jump to FX', exact=True))
            assert page.locator('.perf-tool-panel[data-tool=fx]').get_attribute('open') is not None
            press(page.locator('[data-fx-pad="3"]'))
            assert page.evaluate('__cdj.rig.mixer.beatFx.active')
            press(page.locator('.perf-tool-panel[data-tool=fx]>summary'))
            page.wait_for_function('!__cdj.rig.mixer.beatFx.active')
            # The persistent transport becomes available after scrolling away from
            # the main deck controls, and remains reachable while browsing music.
            for name in ['match', 'cues']:
                if tool('A', name).get_attribute('open') is None: press(tool('A', name).locator('summary'))
            page.locator('.perf-tool-panel[data-tool=moments]>summary').scroll_into_view_if_needed()
            page.wait_for_function('!document.querySelector(".perf-quick-controls").hidden')
            assert page.get_by_label('Quick Deck 1 cue', exact=True).is_visible()
            press(page.get_by_role('button', name='Jump to MOMENTS', exact=True))
            assert page.locator('.mix-moments').is_visible()
            press(page.get_by_label('Open performance set planner', exact=True))
            assert page.locator('.set-planner').is_visible()
            assert page.get_by_label('Quick Deck 2 play or pause', exact=True).is_visible()
            assert page.evaluate('__cdj.rig.decks.every(d=>d.playing)')
            assert page.locator('.performance-view').evaluate('(n)=>n.scrollWidth<=innerWidth')
            page.screenshot(path=str(ART / f'{engine}-{width}x{height}-planning.png'))
            assert not errors, errors
            page.evaluate('async()=>{__cdj.rig.stopAll();await __cdj.engine.ctx?.suspend()}')
            context.close()
            result = {'browser': engine, 'size': [width, height], 'passed': True}
            results.append(result); print(json.dumps(result), flush=True)
        browser.close()
(ART / 'results.json').write_text(json.dumps(results, indent=2) + '\n')
