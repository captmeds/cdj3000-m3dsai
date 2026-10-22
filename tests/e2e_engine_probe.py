"""AudioEngine's probe pitchRatio is absolute, independent of transport rate."""
from browser_support import CHROME, APP_URL
from playwright.sync_api import sync_playwright
with sync_playwright() as playwright:
    for name in ['chromium', 'webkit']:
        browser = playwright.chromium.launch(executable_path=CHROME) if name == 'chromium' else playwright.webkit.launch()
        page = browser.new_page()
        page.goto(APP_URL)
        rows = page.evaluate('''async()=>{
          const {AudioEngine}=await import('/src/audio/engine.js');
          const engine=new AudioEngine({decks:[],mixer:{}}), rows=[];
          for(const [rate,pitchRatio] of [[1.25,1],[.8,1],[1.25,1.25]]) {
            const result=await engine.renderProbe({seconds:.5,signal:'tone',toneHz:440,rate,pitchRatio});
            rows.push({rate,pitchRatio,measuredHz:result.measuredHz,rms:result.rms,peak:result.peak});
          }
          return rows;
        }''')
        for row in rows:
            assert abs(row['measuredHz'] - 440 * row['pitchRatio']) <= 2, (name, row)
            assert row['rms'] > .2 and row['peak'] < .6, (name, row)
        print(name, 'absolute probe pitch ratio', rows, flush=True)
        browser.close()
