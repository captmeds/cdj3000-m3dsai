# WhatsApp number: signup requires + normalises it; legacy account gets a one-time dismissible prompt
# and can add it at /auth/phone. Needs a local `wrangler dev --local` (BASE env, default :8797).
import os, sys, time, subprocess
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://localhost:8797'); HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = 'cdj3000-users'
def sql(q):
  return subprocess.run(['npx', 'wrangler', 'd1', 'execute', DB, '--local', '--json', '--command', q], cwd=HERE, capture_output=True, text=True).stdout
fails = []
sql('DELETE FROM rate_limits')
with sync_playwright() as p:
  for name in ['chromium', 'webkit']:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome') if name == 'chromium' else p.webkit.launch()
    ctx = b.new_context(); pg = ctx.new_page()
    em = f'phone-{name}-{int(time.time())}@example.test'
    pg.goto(BASE + '/auth/register')
    assert pg.get_attribute('#phone', 'required') is not None
    assert pg.input_value('#phone_cc') == '62' and 'Used for verification and password resets' in pg.inner_text('body')
    pg.fill('#full_name', 'Phone Test'); pg.fill('#email', em); pg.fill('#password', 'correct-horse-9'); pg.fill('#phone', '021 555 1234')
    pg.click('button[type=submit]'); txt = pg.inner_text('.err')
    if 'Indonesian' not in txt: fails.append((name, 'junk accepted', txt))
    pg.fill('#password', 'correct-horse-9'); pg.fill('#phone', '0812-3456-7890'); pg.click('button[type=submit]'); pg.wait_for_load_state()
    out = sql(f"SELECT phone FROM users WHERE email='{em}'")
    if '+6281234567890' not in out: fails.append((name, 'not stored E.164', out[-200:]))
    if name == 'webkit':  # WebKit drops Secure session cookies on http://localhost; session flow covered in Chromium
      print(name, 'done (form + server validation)', flush=True); b.close(); continue
    # legacy account: clear phone, prompt appears once, dismiss, then add via /auth/phone
    sql(f"UPDATE users SET phone=NULL WHERE email='{em}'")
    ctx.close(); ctx = b.new_context(); pg = ctx.new_page()
    pg.goto(BASE + '/auth/login'); pg.fill('#email', em); pg.fill('#password', 'correct-horse-9'); pg.click('button[type=submit]'); pg.wait_for_load_state()
    pg.wait_for_selector('.phone-prompt', state='attached', timeout=30000); pg.screenshot(path=f'/tmp/phone-prompt-{name}.png')
    pg.eval_on_selector('.phone-prompt button', 'b => b.click()'); assert pg.query_selector('.phone-prompt') is None
    pg.reload(); pg.wait_for_timeout(2500)
    if pg.query_selector('.phone-prompt'): fails.append((name, 'prompt shown twice'))
    pg.goto(BASE + '/auth/phone'); pg.select_option('#phone_cc', '61'); pg.fill('#phone', '0412 345 679'); pg.click('button[type=submit]'); pg.wait_for_load_state()
    out = sql(f"SELECT phone FROM users WHERE email='{em}'")
    if '+61412345679' not in out: fails.append((name, 'phone add failed', out[-200:]))
    if name == 'chromium':
      pg.set_viewport_size({'width': 390, 'height': 844}); pg.goto(BASE + '/auth/register'); pg.screenshot(path='/tmp/phone-signup-390.png', full_page=True)
    print(name, 'done', flush=True); b.close()
print('FAILS', fails); sys.exit(1 if fails else 0)
