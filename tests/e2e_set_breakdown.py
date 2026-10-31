"""Set Breakdown: demo clip timeline, spectrogram, mixer highlight, and an audio upload."""
from browser_support import CHROME, APP_URL, TEST_WORKSPACE
from navigation_support import open_navigation
from playwright.sync_api import sync_playwright
from pathlib import Path
import math, os, struct, wave
ART = Path(os.environ.get('BREAKDOWN_ARTIFACT_DIR', Path(TEST_WORKSPACE) / 'set-breakdown'))
ART.mkdir(parents=True, exist_ok=True)
WAV = ART / 'clicks.wav'
if not WAV.exists():
    rate = 22050
    raw = bytearray()
    beat = int(rate * 0.5)
    for i in range(rate * 4):
        v = 0.25 * math.sin(2 * math.pi * 90 * i / rate)
        if i % beat < int(rate * 0.02):
            v += 0.55 * math.sin(2 * math.pi * 80 * (i % beat) / rate)
        raw += struct.pack('<h', max(-32767, min(32767, int(v * 28000))))
    with wave.open(str(WAV), 'wb') as handle:
        handle.setnchannels(1); handle.setsampwidth(2); handle.setframerate(rate); handle.writeframes(raw)
with sync_playwright() as p:
    for engine in os.environ.get('BROWSERS', 'chromium webkit').split():
        browser = p.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required']) if engine == 'chromium' else p.webkit.launch()
        page = browser.new_page(viewport={'width': 1280, 'height': 800})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(APP_URL)
        page.wait_for_function('window.__cdj && window.__cdj.setBreakdown', timeout=60000)
        open_navigation(page, '#breakdown-toggle').click()
        page.wait_for_selector('#set-breakdown:not([hidden])')
        page.locator('#set-breakdown-demo').click()
        page.wait_for_function(
            'window.__cdj.setBreakdown.report && window.__cdj.setBreakdown.report.events.some(e => e.agreement === "confirmed")',
            timeout=20000,
        )
        bpm = float(page.locator('.sb-bpm-value').inner_text())
        assert 110 < bpm < 130, (engine, bpm)
        assert page.locator('.sb-event[data-agreement=confirmed]').count() >= 3, engine
        assert page.locator('.sb-event[data-agreement=unconfirmed]').count() >= 1, engine
        assert 'AUDIO AGREES' in page.locator('.sb-events').inner_text()
        assert '?' in page.locator('.sb-events').inner_text()
        colored = page.evaluate('''() => {
          const c = document.querySelector('.sb-spec');
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 16) if (d[i] + d[i + 1] + d[i + 2] > 40) n++;
          return n;
        }''')
        assert colored > 20, (engine, colored)
        page.locator('.sb-event[data-agreement=confirmed][data-control="ch1.color"]').click()
        page.wait_for_function('document.querySelector("[data-breakdown=\\"ch1.color\\"]").classList.contains("breakdown-hot")')
        page.locator('#set-breakdown-play').click()
        page.wait_for_timeout(400)
        assert page.locator('#set-breakdown-play').inner_text() == 'PAUSE', engine
        page.locator('#set-breakdown-play').click()
        shot = ART / f'{engine}.png'
        page.screenshot(path=str(shot), full_page=False)
        assert not errors, (engine, errors)
        page.locator('#set-breakdown-file').set_input_files(str(WAV))
        page.wait_for_function('window.__cdj.setBreakdown.report && window.__cdj.setBreakdown.report.events.every(e => e.agreement === "audio")', timeout=20000)
        uploaded = float(page.locator('.sb-bpm-value').inner_text().replace('~', ''))
        assert 110 < uploaded < 130, (engine, uploaded)
        assert 'No picture' in page.locator('.sb-status').inner_text()
        page.locator('#set-breakdown-close').click()
        assert page.locator('#set-breakdown').get_attribute('hidden') is not None
        assert page.locator('.breakdown-hot').count() == 0
        browser.close()
print('set breakdown ok')
