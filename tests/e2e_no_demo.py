# Owner request 2026-10-21: no bundled/demo tracks. A fresh page boots with empty decks,
# no demo rows in browse/media, no DEMO artist, and a clear load hint on each deck.
import os, sys
from playwright.sync_api import sync_playwright
URL = os.environ.get('APP_URL', 'http://localhost:8766/index.html'); fails = []
with sync_playwright() as p:
  for name, launch in (('chromium', lambda: p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--autoplay-policy=no-user-gesture-required'])), ('webkit', lambda: p.webkit.launch())):
    b = launch(); pg = b.new_page()
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig', timeout=30000); pg.mouse.click(5, 500); pg.wait_for_timeout(3000)
    r = pg.evaluate("""() => { const decks = window.__cdj.rig.decks; return {
      loaded: decks.map(d => !!d.loaded || !!d.track),
      media: decks.map(d => (d.media ? d.media.entries : []).map(e => e.source + ':' + e.artist)),
      demoText: /DEMO DECK|SUN LOOP|DEEP ROOM/.test(document.body.innerText),
      hint: [...document.querySelectorAll('.load-label')].map(n => n.textContent) }; }""")
    print(name, r)
    if any(r['loaded']): fails.append(name + ' deck loaded at boot')
    if any(any('demo' in e.lower() for e in m) for m in r['media']): fails.append(name + ' demo media rows')
    if r['demoText']: fails.append(name + ' demo text on page')
    if not r['hint'] or not all('LOAD A TRACK' in h for h in r['hint']): fails.append(name + ' no load hint ' + str(r['hint']))
    b.close()
print('FAILS', fails) if fails else print('OK no demo tracks')
sys.exit(1 if fails else 0)
