"""Portable browser and artifact paths for local macOS and Linux CI."""
import os, shutil, tempfile
from pathlib import Path
CHROME = os.environ.get('CHROME') or shutil.which('google-chrome') or '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
TEST_WORKSPACE = os.environ.get('CDJ_TEST_WORKSPACE', str(Path(tempfile.gettempdir()) / 'djpro3000-tests'))
Path(TEST_WORKSPACE, 'cdj-mobile').mkdir(parents=True, exist_ok=True)
Path(TEST_WORKSPACE, 'cdjw', 'fixtures').mkdir(parents=True, exist_ok=True)
shutil.copyfile(Path(__file__).parent / 'fixtures' / 'own-wall.png', Path(TEST_WORKSPACE, 'cdjw', 'fixtures', 'own-wall.png'))
APP_URL = os.environ.get('APP_URL', 'http://localhost:8766/index.html')
