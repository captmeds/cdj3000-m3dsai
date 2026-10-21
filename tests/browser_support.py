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
