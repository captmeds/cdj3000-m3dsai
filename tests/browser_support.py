"""Portable browser and artifact paths for local macOS and Linux CI."""
import os, shutil, tempfile
from importlib.metadata import version as _version
# CI pins playwright==1.58.0 (WebKit build 2248). Newer Playwright WebKit builds (e.g. 1.60 / 2287)
# deliver synthetic touch taps without a following click, which falsely fails held-input tests.
PLAYWRIGHT_PIN = '1.58.0'
if _version('playwright') != PLAYWRIGHT_PIN and not os.environ.get('ALLOW_PLAYWRIGHT_MISMATCH'):
    raise SystemExit(f'playwright {_version("playwright")} found; e2e tests require playwright=={PLAYWRIGHT_PIN} (see HANDOFF.md section 3). Set ALLOW_PLAYWRIGHT_MISMATCH=1 to override.')
from pathlib import Path
CHROME = os.environ.get('CHROME') or shutil.which('google-chrome') or '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
TEST_WORKSPACE = os.environ.get('CDJ_TEST_WORKSPACE', str(Path(tempfile.gettempdir()) / 'djpro3000-tests'))
Path(TEST_WORKSPACE, 'cdj-mobile').mkdir(parents=True, exist_ok=True)
Path(TEST_WORKSPACE, 'cdjw', 'fixtures').mkdir(parents=True, exist_ok=True)
shutil.copyfile(Path(__file__).parent / 'fixtures' / 'own-wall.png', Path(TEST_WORKSPACE, 'cdjw', 'fixtures', 'own-wall.png'))
APP_URL = os.environ.get('APP_URL', 'http://localhost:8766/index.html')

def scroll_control_into_view(page, locator):
    """Reacquire a metadata row if a completed file load replaces it mid-scroll."""
    from playwright.sync_api import Error as BrowserError
    for attempt in range(3):
        try:
            return _scroll_control_into_view_once(page, locator)
        except BrowserError as error:
            if not any(word in str(error) for word in ('not attached', 'detached')) or attempt == 2:
                raise
            page.wait_for_timeout(80)

def _scroll_control_into_view_once(page, locator):
    """Do not wait for WebKit's scroll stability when the click point is already visible.

    Callers still obtain a fresh box, verify the hit target and send native input.
    Off-screen or clipped controls scroll immediately without requiring stable
    animation geometry; callers still verify the final native hit target.
    """
    locator.wait_for(state='visible', timeout=8000)
    box = locator.bounding_box()
    viewport = page.viewport_size
    if box and viewport:
        x = box['x'] + box['width'] / 2
        y = box['y'] + box['height'] / 2
        if 0 <= x < viewport['width'] and 0 <= y < viewport['height'] and locator.evaluate(
            '(node,[x,y])=>node.contains(document.elementFromPoint(x,y))', [x,y]
        ):
            return
    locator.evaluate("node=>node.scrollIntoView({block:'center',inline:'center',behavior:'instant'})")
    page.wait_for_function("""node=>{
      const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return x>=0&&x<innerWidth&&y>=0&&y<innerHeight&&node.contains(document.elementFromPoint(x,y));
    }""", arg=locator.element_handle(), timeout=8000)

def close_audio_context(page):
    """Request audio shutdown without hanging a completed case on WebKit's close promise.

    The caller still closes its isolated browser context immediately afterwards.
    Audio assertions and power-off/suspend checks belong before this cleanup.
    """
    settled = page.evaluate("""async () => {
      const ctx = window.__cdj?.engine?.ctx;
      if (!ctx) return true;
      return await Promise.race([
        ctx.close().then(() => true, () => true),
        new Promise(resolve => setTimeout(() => resolve(false), 1000))
      ]);
    }""")
    if not settled:
        print('AudioContext.close is still pending after 1 s; closing the isolated browser context.', flush=True)
