"""CDJ menu flows from the manufacturer's pp.18–25, 35–45, 73 and 79–80.

All actions use the rendered hardware controls/canvas. Test-only WAVs and metadata install the library;
JavaScript inspection reads resulting screen/model state and hit-test coordinates only.
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from navigation_support import open_navigation
import fixture_tracks

P = '[...window.__cdj.deckPanels.values()][0]'
out = Path(TEST_WORKSPACE) / 'cdj-menu-audit'
out.mkdir(exist_ok=True)

with sync_playwright() as pw:
    for browser_name in os.environ.get('CDJ_MENU_BROWSERS', 'chromium,webkit').split(','):
        browser = pw.chromium.launch(executable_path=CHROME) if browser_name == 'chromium' else pw.webkit.launch()
        page = browser.new_page(viewport={'width': 1440, 'height': 1000})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(APP_URL)
        page.wait_for_function('window.__cdj?.deckPanels')
        fixture_tracks.load(page)
        open_navigation(page, '[data-view="A"]').click()
        deck = page.locator('section.deck').first
        canvas = deck.locator('canvas.display-canvas')

        def read(expr):
            return page.evaluate(f'(()=>{{const p={P};return ({expr});}})()')

        def check(expr):
            assert read(expr), expr

        def press(label):
            deck.get_by_role('button', name=label, exact=True).click()

        def hold(label, condition):
            control = deck.get_by_role('button', name=label, exact=True)
            control.scroll_into_view_if_needed()
            r = control.bounding_box()
            page.mouse.move(r['x'] + r['width']/2, r['y'] + r['height']/2)
            page.mouse.down()
            page.wait_for_function(f'(()=>{{const p={P};return ({condition});}})()')
            page.mouse.up()

        def region(predicate):
            r = read(f'p.regions.find(r=>({predicate}))')
            assert r, predicate
            b = canvas.bounding_box()
            page.mouse.click(b['x']+(r['x']+r['w']/2)*b['width']/960,
                             b['y']+(r['y']+r['h']/2)*b['height']/540)

        def rotary():
            deck.locator('.rotary-dial').click()

        # Source is an actual source chooser; choosing a source does not load a track.
        press('SOURCE')
        check("p.screen==='SOURCE' && p.activeList().length===2")
        region("r.id==='row' && r.payload.index===0")
        rotary()
        check("p.screen==='BROWSE' && p.deck.browseLevel==='TRACKS' && p.activeList().length===2")
        canvas.screenshot(path=str(out / f'{browser_name}-browse.png'))

        # Query results stay isolated from the previous screen; returning restores tracks.
        press('SEARCH')
        search = deck.get_by_role('textbox', name='Search tracks', exact=True)
        # Extra metadata is fixture setup only; no action loads these entries.
        page.evaluate(f"""() => {{ const p={P}; for(let i=0;i<12;i++) p.deck.media.push({{
            id:'menu-search-'+i, name:'Search audit '+String(i).padStart(2,'0'), artist:'FIXTURE'
        }}); }}""")
        search.fill('Search audit')
        check("p.activeList().length===12")
        for size in ['MEDIUM', 'LARGE']:
            check(f"p.browseFontSize==={size!r}")
            canvas.focus()
            for _ in range(11):
                page.keyboard.press('ArrowDown')
            check("p.cursor===11 && p.regions.some(r=>r.id==='row'&&r.payload.index===11)")
            rows = read("p.regions.filter(r=>r.id==='row')")
            assert rows and rows[0]['payload']['index'] > 0, rows
            assert all(r['y'] >= 94 and r['y']+r['h'] <= 421 for r in rows), rows
            bounds, field = canvas.bounding_box(), search.bounding_box()
            strip_top = bounds['y']+421*bounds['height']/540
            strip_bottom = bounds['y']+483*bounds['height']/540
            assert strip_top <= field['y'] < field['y']+field['height'] <= strip_bottom, (bounds, field)
            check("(() => {const r=p.searchInput.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===p.searchInput;})()")
            canvas.screenshot(path=str(out / f'{browser_name}-search-{size.lower()}.png'))
            region("r.id==='menu-command' && r.label==='A / A'")
        # Restore the fixture library before the remaining track-action checks.
        page.evaluate(f"() => {{const p={P};p.deck.media.entries=p.deck.media.entries.filter(e=>!e.id.startsWith('menu-search-'));}}")
        search.fill('128')
        check("p.screen==='SEARCH' && p.deck.browseLevel==='SEARCH' && p.activeList().length===1 && p.activeList()[0].name.includes('128')")
        press('BROWSE')
        check("p.deck.browseLevel==='TRACKS' && p.activeList().length===2")

        # Tag applies to the highlighted row, not the currently loaded track.
        region("r.id==='row' && r.payload.index===1")
        press('TAG TRACK')
        check("p.taggedEntries().length===1 && p.taggedEntries()[0].name.includes('126')")
        press('TAG LIST')
        press('MENU')
        check("p.contextMenu && p.menuItems().map(x=>x.label).includes('CREATE PLAYLIST')")
        region("r.id==='menu-action' && r.payload===1")
        check("p.playlists().length===1 && p.playlists()[0].entryIds.length===1")
        hold('TAG TRACK', 'p.taggedEntries().length===0')
        check('p.taggedEntries().length===0')

        # Playlist opens its tracks, BACK returns one level, a held BACK returns to top.
        press('PLAYLIST'); rotary()
        check("p.playlistLevel===1 && p.activeList().length===1")
        press('BACK'); check('p.playlistLevel===0')
        hold('BACK', "p.screen==='BROWSE'")
        check("p.screen==='BROWSE' && p.deck.browseLevel==='TRACKS'")

        # Filter short/hold paths and the editor are usable without undefined lists.
        press('TRACK FILTER'); check('p.filterOn() && Array.isArray(p.activeList())')
        hold('TRACK FILTER', "p.screen==='FILTER EDIT'")
        before_filter_track = read('p.deck.loadedEntryId')
        check('p.activeList().length===0')
        # Rotary and keyboard operate the visible editor, never the hidden browse list.
        deck.locator('.rotary-dial').hover()
        page.mouse.wheel(0, 100)
        page.wait_for_function(f"{P}.filterControlCursor===1")
        rotary()
        check(f"p.screen==='FILTER EDIT' && p.filterTab==='MY TAG' && p.deck.loadedEntryId==={before_filter_track!r}")
        canvas.focus(); page.keyboard.press('ArrowUp'); page.keyboard.press('Enter')
        check(f"p.screen==='FILTER EDIT' && p.filterTab==='BPM/KEY' && p.deck.loadedEntryId==={before_filter_track!r}")
        canvas.screenshot(path=str(out / f'{browser_name}-filter.png'))
        press('BACK'); press('TRACK FILTER'); check('!p.filterOn()')

        # Three visible Utility columns; touch selects a real deck setting.
        hold('MENU', "p.screen==='UTILITY'")
        check("[0,1,2].every(column=>p.regions.some(r=>r.id==='utility-column'&&r.payload.column===column))")
        region("r.id==='utility-column' && r.payload.column===1 && r.payload.index===0")
        region("r.id==='utility-column' && r.payload.column===2 && r.payload.index===1")
        check("p.deck.loadLock==='LOCK' && p.loadLockOn()")
        canvas.screenshot(path=str(out / f'{browser_name}-utility.png'))
        press('MENU'); check("p.screen==='WAVE'")
        check("p.display.getAttribute('aria-label').includes('WAVE') && !p.display.getAttribute('aria-label').includes('UTILITY')")
        # Actual LOAD LOCK protects the currently playing track, not just a display label.
        press('PLAY / PAUSE'); check('p.deck.playing')
        before = read('p.deck.loadedEntryId')
        press('BROWSE'); region("r.id==='row' && r.payload.index===1")
        region("r.id==='menu-command' && r.x===796")
        check(f"p.deck.loadedEntryId==={before!r} && p.screen==='BROWSE' && p.message.includes('LOAD LOCK')")
        press('PLAY / PAUSE'); check('!p.deck.playing')
        region("r.id==='menu-command' && r.x===796")
        page.wait_for_function(f"{P}.screen==='WAVE' && {P}.deck.track.name.includes('126')")

        # Short MENU from Waveform opens recent tracks, pressing again closes it.
        press('MENU'); check("p.screen==='HISTORY' && p.recentList")
        press('MENU'); check("p.screen==='WAVE' && !p.historyMenu")

        # SHORT CUT is a setting grid, not tracks; its actual transport/display controls work.
        press('SHORTCUT'); check("p.screen==='SHORTCUT' && p.shortcutItems().length===8")
        region("r.id==='menu-setting' && r.payload.item===4 && r.payload.value==='1/2'")
        check('p.deck.quantizeBeats===0.5')
        region("r.id==='menu-setting' && r.payload.item===6 && r.payload.value==='3 BAND'")
        check("p.waveColor==='3 BAND'")
        region("r.id==='menu-setting' && r.payload.item===7 && r.payload.value==='LEFT'")
        check("p.wavePosition==='LEFT'")
        region("r.id==='menu-setting' && r.payload.item===0 && r.payload.value==='WAVEFORM'")
        region("r.id==='menu-command' && r.x===787 && r.y===386")
        region("r.id==='menu-setting' && r.payload.item===0 && r.payload.value==='PHASE'")
        region("r.id==='menu-setting' && r.payload.item===6 && r.payload.value==='BLUE'")
        region("r.id==='menu-command' && r.x===615 && r.y===386")
        check("p.meterMode==='WAVEFORM' && p.waveColor==='3 BAND' && p.wavePosition==='LEFT' && p.deck.quantizeBeats===0.5")
        canvas.screenshot(path=str(out / f'{browser_name}-shortcut.png'))
        press('SHORTCUT'); check("p.screen==='WAVE'")

        # Keyboard hold works on the hardware MENU cap too.
        menu = deck.get_by_role('button', name='MENU', exact=True)
        menu.focus(); page.keyboard.down('Enter')
        page.wait_for_function(f"{P}.screen==='UTILITY'")
        page.keyboard.up('Enter'); press('MENU')
        # A key held while focus moves away must neither tap nor open Utility later.
        menu.focus(); page.keyboard.down('Enter'); page.keyboard.press('Tab')
        page.wait_for_timeout(1150); page.keyboard.up('Enter')
        check("p.screen==='WAVE'")
        assert not errors, errors
        print(f'{browser_name}: CDJ source/search/tag/playlist/filter/utility/shortcut/keyboard PASS', flush=True)
        browser.close()
