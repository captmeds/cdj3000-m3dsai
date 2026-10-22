from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# WhatsApp number: signup requires + normalises it; legacy account gets a one-time dismissible prompt
# is held at /auth/phone (server-enforced, not dismissible; logout works). Needs a local `wrangler dev --local` (BASE env, default :8797).
import os, sys, time, subprocess
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://localhost:8797'); HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = 'cdj3000-users'
from local_d1 import sql

fails = []
import urllib.request
try: urllib.request.urlopen(BASE + '/healthz', timeout=5).read()
except Exception as e:
  print(f'SKIP e2e_phone: needs the Worker (wrangler dev --local) at {BASE}: {e}'); sys.exit(0)
sql('DELETE FROM rate_limits')
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
    ctx = b.new_context(); pg = ctx.new_page()
    em = f'phone-{name}-{int(time.time())}@example.test'
    pg.goto(BASE + '/auth/register')
    assert pg.get_attribute('#phone', 'required') is not None
    assert pg.input_value('#phone_cc') == '62' and 'never send codes by WhatsApp' in pg.inner_text('body')
    pg.fill('#full_name', 'Phone Test'); pg.fill('#email', em); pg.fill('#password', 'correct-horse-9'); pg.fill('#phone', '021 555 1234')
    pg.click('button[type=submit]'); txt = pg.inner_text('.err')
    if 'Indonesian' not in txt: fails.append((name, 'junk accepted', txt))
    pg.fill('#password', 'correct-horse-9'); pg.fill('#phone', '0812-3456-7890'); pg.click('button[type=submit]'); pg.wait_for_load_state()
    out = sql(f"SELECT phone FROM users WHERE email='{em}'")
    if not out or out[0].get('phone') != '+6281234567890': fails.append((name, 'not stored E.164', out[-200:]))
    if name == 'webkit':  # WebKit drops Secure session cookies on http://localhost; session flow covered in Chromium
      print(name, 'done (form + server validation)', flush=True); b.close(); continue
    # This phase explicitly models a grandfathered legacy account. New-signup paid access
    # is tested separately by e2e_app_subscription in its own disposable HTTPS database.
    sql(f"INSERT INTO app_free_accounts(user_id) SELECT id FROM users WHERE email='{em}' ON CONFLICT(user_id) DO NOTHING")
    # legacy account without a number: held at /auth/phone, app blocked on the server, no dismiss, logout works
    sql(f"UPDATE users SET phone=NULL, email_verified_at=COALESCE(email_verified_at, datetime('now')) WHERE email='{em}'")
    ctx.close(); ctx = b.new_context(); pg = ctx.new_page()
    pg.goto(BASE + '/auth/login'); pg.fill('#email', em); pg.fill('#password', 'correct-horse-9'); pg.click('button[type=submit]'); pg.wait_for_load_state()
    if '/auth/phone' not in pg.url: fails.append((name, 'login did not land on /auth/phone', pg.url))
    if 'Not now' in pg.inner_text('body'): fails.append((name, 'prompt is dismissible'))
    if 'never send codes by WhatsApp' not in pg.inner_text('body'): fails.append((name, 'no-WhatsApp-codes note missing'))
    pg.goto(BASE + '/'); pg.wait_for_load_state()
    if '/auth/phone' not in pg.url: fails.append((name, 'app not blocked', pg.url))
    st = pg.evaluate("fetch('/version.json').then(r=>r.status)")
    if st != 403: fails.append((name, 'asset not blocked on server', st))
    pg.select_option('#phone_cc', '62'); pg.fill('#phone', '021 555 1234'); pg.click('button[type=submit]'); pg.wait_for_load_state()
    if '/auth/phone' not in pg.url or not pg.query_selector('.err'): fails.append((name, 'invalid number accepted'))
    pg.goto(BASE + '/auth/phone'); pg.select_option('#phone_cc', '61'); pg.fill('#phone', '0412 345 679'); pg.click('button[type=submit]'); pg.wait_for_load_state()
    out = sql(f"SELECT phone FROM users WHERE email='{em}'")
    if not out or out[0].get('phone') != '+61412345679': fails.append((name, 'phone add failed', out[-200:]))
    pg.goto(BASE + '/'); pg.wait_for_load_state()
    if '/auth/' in pg.url: fails.append((name, 'app still blocked after save', pg.url))
    # logout still works while blocked
    sql(f"UPDATE users SET phone=NULL WHERE email='{em}'"); pg.goto(BASE + '/auth/phone'); pg.click('a[href="/auth/logout"]'); pg.wait_for_load_state()
    if '/auth/login' not in pg.url: fails.append((name, 'logout from phone page failed', pg.url))
    if name == 'chromium':
      pg.set_viewport_size({'width': 390, 'height': 844}); pg.goto(BASE + '/auth/register'); pg.screenshot(path='/tmp/phone-signup-390.png', full_page=True)
    print(name, 'done', flush=True); b.close()
print('FAILS', fails); sys.exit(1 if fails else 0)
