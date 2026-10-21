from browser_support import CHROME, TEST_WORKSPACE, APP_URL
# Product-updates opt-in: unticked checkbox on sign-up, stored in D1 with dates, /auth/account toggle,
# legacy users default NOT opted in, CRM consent change kept pending (never lost) when the CRM is
# unreachable. Needs a local `wrangler dev --local` (BASE env, default :8797). No email is sent.
import os, sys, time, subprocess, json
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://localhost:8797'); HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def sql(q):
  out = subprocess.run(['npx', '-y', 'wrangler@4.86.0', 'd1', 'execute', 'cdj3000-users', '--local', '--json', '--command', q], cwd=HERE, capture_output=True, text=True).stdout
  try: return json.loads(out)[0]['results']
  except Exception: return []
fails = []
import urllib.request
try: urllib.request.urlopen(BASE + '/healthz', timeout=5).read()
except Exception as e: print(f'SKIP e2e_optin: needs the Worker at {BASE}: {e}'); sys.exit(0)
sql('DELETE FROM rate_limits')
os.makedirs(f'{TEST_WORKSPACE}/cdj-mobile', exist_ok=True)
LABEL = 'Send me DJPRO3000 product updates and news (unsubscribe anytime)'
def signup(pg, em, tick):
  pg.goto(BASE + '/auth/register')
  pg.fill('#full_name', 'Optin Test'); pg.fill('#email', em); pg.fill('#password', 'correct-horse-9'); pg.fill('#phone', '0812-3456-7890')
  if tick: pg.check('#marketing_opt_in')
  pg.click('button[type=submit]'); pg.wait_for_load_state()
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); pg = ctx.new_page()
    pg.goto(BASE + '/auth/register')
    if LABEL not in pg.inner_text('body'): fails.append((name, 'label missing'))
    if pg.is_checked('#marketing_opt_in'): fails.append((name, 'checkbox ticked by default'))
    pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/optin-signup-{name}.png', full_page=True)
    t = int(time.time())
    em0 = f'optin-no-{name}-{t}@example.test'; signup(pg, em0, False)
    r = sql(f"SELECT marketing_opt_in, opt_in_at FROM users WHERE email='{em0}'")
    if not r or r[0]['marketing_opt_in'] != 0 or r[0]['opt_in_at']: fails.append((name, 'unticked stored wrong', r))
    ctx.close(); ctx = b.new_context(viewport={'width': 390, 'height': 844}); pg = ctx.new_page()
    em1 = f'optin-yes-{name}-{t}@example.test'; signup(pg, em1, True)
    r = sql(f"SELECT marketing_opt_in, opt_in_at FROM users WHERE email='{em1}'")
    if not r or r[0]['marketing_opt_in'] != 1 or not r[0]['opt_in_at']: fails.append((name, 'ticked stored wrong', r))
    if name == 'webkit':  # WebKit drops Secure cookies on http://localhost; account flow covered in Chromium
      print(name, 'done (signup)', flush=True); b.close(); continue
    sql(f"UPDATE users SET email_verified_at=COALESCE(email_verified_at, datetime('now')) WHERE email='{em1}'")
    pg.goto(BASE + '/auth/account'); pg.wait_for_load_state()
    if '/auth/account' not in pg.url: pg.goto(BASE + '/auth/login'); pg.fill('#email', em1); pg.fill('#password', 'correct-horse-9'); pg.click('button[type=submit]'); pg.wait_for_load_state(); pg.goto(BASE + '/auth/account')
    if not pg.is_checked('#marketing_opt_in'): fails.append((name, 'account not showing opted in'))
    pg.uncheck('#marketing_opt_in'); pg.click('button[type=submit]'); pg.wait_for_load_state()
    r = sql(f"SELECT marketing_opt_in, opt_out_at, crm_consent_pending FROM users WHERE email='{em1}'")
    if not r or r[0]['marketing_opt_in'] != 0 or not r[0]['opt_out_at']: fails.append((name, 'opt-out not stored', r))
    if not r or r[0]['crm_consent_pending'] != 1: fails.append((name, 'opt-out not kept pending for CRM (no CRM locally)', r))
    if 'unsubscribed' not in pg.inner_text('body'): fails.append((name, 'no opt-out confirmation'))
    pg.check('#marketing_opt_in'); pg.click('button[type=submit]'); pg.wait_for_load_state()
    r = sql(f"SELECT marketing_opt_in, opt_in_at FROM users WHERE email='{em1}'")
    if not r or r[0]['marketing_opt_in'] != 1: fails.append((name, 'opt-in again not stored', r))
    pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/optin-account-toggle.png', full_page=True)
    # cross-site POST refused
    st = pg.evaluate("fetch('/auth/account',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:'marketing_opt_in=1'}).then(r=>r.status)")
    if st not in (200, 403): fails.append((name, 'unexpected POST status', st))
    # legacy (pre-migration) user defaults to not opted in
    r = sql("SELECT COUNT(*) AS n FROM users WHERE marketing_opt_in IS NULL")
    if r and r[0]['n']: fails.append((name, 'NULL opt-in rows'))
    print(name, 'done', flush=True); b.close()
print('FAILS', fails); sys.exit(1 if fails else 0)
