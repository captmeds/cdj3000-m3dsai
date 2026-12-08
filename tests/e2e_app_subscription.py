"""Disposable local HTTPS Worker: grandfathering, payment gate and responsive signup.
No real Stripe calls, payment methods, accounts or production data are used.
"""
from browser_support import CHROME, TEST_WORKSPACE
from local_d1 import sql as d1_sql
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
import hashlib, http.client, json, os, re, secrets, signal, ssl, subprocess, tempfile, time

ROOT = Path(__file__).resolve().parent.parent
STATE = Path(tempfile.mkdtemp(prefix='app-subscription-', dir=TEST_WORKSPACE))
BASE = 'https://localhost:8827'
TLS = ssl._create_unverified_context()  # Generated localhost development certificate only.
def sql(query): return d1_sql(query, persist_to=STATE)
for name in ['schema.sql', 'migrate-003.sql', 'migrate-004.sql', 'migrate-005.sql', 'migrate-006.sql', 'migrate-007.sql', 'migrate-008.sql']:
    sql('\n'.join(line for line in (ROOT/name).read_text().splitlines() if not line.lstrip().startswith('--')))
users = []
def user(uid):
    token = secrets.token_hex(32)
    digest = hashlib.sha256(token.encode()).hexdigest()
    sql(f"INSERT INTO users(id,email,full_name,phone,pw_hash,pw_salt,pw_iter,email_verified_at) VALUES('{uid}','{uid}@example.invalid','Local Subscription Fixture','+628123456789','fixture','fixture',100000,CURRENT_TIMESTAMP); INSERT INTO sessions(id_hash,user_id,expires_at) VALUES('{digest}','{uid}',{int(time.time())+3600});")
    users.append((uid, token))
user('old_fixture')
for name in ['migrate-009.sql', 'migrate-010.sql', 'migrate-011.sql']:
    sql('\n'.join(line for line in (ROOT/name).read_text().splitlines() if not line.lstrip().startswith('--')))
sql("INSERT INTO app_subscriptions(user_id,stripe_customer) VALUES('old_fixture','cus_local_legacy');")
user('new_fixture')
user('paid_fixture')
sql(f"INSERT INTO app_subscriptions(user_id,status,paid_until) VALUES('paid_fixture','active',{int(time.time())+3600});")
cfg = json.loads(re.sub(r'^\s*//.*$', '', (ROOT/'wrangler.jsonc').read_text(), flags=re.M))
cfg.pop('build', None)
cfg['vars'] = {'APP_BILLING_ENABLED': '1'}
config = ROOT/'wrangler.subscription-test.json'
config.write_text(json.dumps(cfg))
log = open(STATE/'worker.log', 'w')
server = subprocess.Popen(['npx','-y','wrangler@4.86.0','dev','-c',str(config),'--local','--local-protocol','https','--port','8827','--inspector-port','0','--persist-to',str(STATE)], cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
def req(path, who=1, accept='application/json', method='GET', origin=BASE):
    conn = http.client.HTTPSConnection('localhost', 8827, context=TLS, timeout=15)
    conn.request(method, path, headers={'Cookie':'__Host-m3sess='+users[who][1], 'Accept':accept, 'Origin':origin})
    response = conn.getresponse(); data = response.read(); headers = {key.lower():value for key,value in response.getheaders()}; status = response.status; conn.close()
    return status, headers, data
results = []
try:
    for _ in range(100):
        if server.poll() is not None: raise RuntimeError((STATE/'worker.log').read_text()[-2000:])
        try:
            if req('/healthz')[0] == 200: break
        except OSError: time.sleep(.2)
    else: raise RuntimeError('Local Worker did not start')
    assert req('/', accept='text/html')[0] == 302
    assert req('/', accept='text/html')[1]['location'] == '/auth/subscription'
    for path in ['/api/boot','/api/music','/src/app.js','/version.json','/mp/ws?room=ABCDEF','/link/ws?room=me']:
        assert req(path)[0] == 402, (path, req(path))
    for who in [0, 2]:
        assert req('/version.json', who=who)[0] == 200
        assert req('/api/music', who=who)[0] == 200
    assert req('/api/app-billing/checkout', method='POST')[0] == 503
    assert req('/api/app-billing/checkout', method='POST', origin='https://other.example')[0] == 403
    assert b'Your payment is being verified' in req('/auth/subscription?payment=processing')[2]
    assert req('/subscription.js')[0] == 200
    assert req('/api/subscription')[0] == 200
    assert req('/api/subscription/checkout', method='POST')[0] == 503
    assert 'https://checkout.stripe.com' not in req('/auth/register')[1]['content-security-policy']
    assert req('/version.json')[0] == 402  # Success query is not an entitlement.
    # Native form registration ends at the payment step; no paid access is granted.
    from urllib.parse import urlencode
    conn = http.client.HTTPSConnection('localhost', 8827, context=TLS, timeout=15)
    body = urlencode({'full_name':'New Local Fixture','email':'registered-fixture@example.invalid','phone_cc':'62','phone':'81234567890','password':'local-fixture-passphrase-123'})
    conn.request('POST','/auth/register',body=body,headers={'Origin':BASE,'Content-Type':'application/x-www-form-urlencoded'})
    response = conn.getresponse(); response.read()
    assert response.status == 303 and response.getheader('Location') == '/auth/subscription'
    conn.close()
    assert sql("SELECT id FROM users WHERE email='registered-fixture@example.invalid'")
    assert req('/api/app-billing/checkout', method='POST', accept='text/html')[0] == 503
    assert b'Back to subscription' in req('/api/app-billing/checkout', method='POST', accept='text/html')[2]

    with sync_playwright() as playwright:
        for engine in ['chromium','webkit']:
            browser = playwright.chromium.launch(executable_path=CHROME) if engine == 'chromium' else playwright.webkit.launch()
            for width, height in [(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]:
                context = browser.new_context(viewport={'width':width,'height':height}, ignore_https_errors=True, has_touch=True, is_mobile=engine=='chromium' and width<900)
                page = context.new_page(); errors=[]; page.on('pageerror', lambda error: errors.append(str(error)))
                page.goto(BASE+'/auth/register')
                assert '$3 USD per month' in page.locator('body').inner_text()
                assert page.get_by_role('button',name='Create account',exact=True).is_visible()
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                context.add_cookies([{'name':'__Host-m3sess','value':users[1][1],'url':BASE+'/','secure':True,'httpOnly':True,'sameSite':'Lax'}])
                page.goto(BASE+'/'); page.wait_for_url('**/auth/subscription')
                assert 'Online checkout is being connected' in page.locator('body').inner_text()
                assert page.get_by_role('link',name='Account',exact=True).is_visible()
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                page.screenshot(path=str(STATE/f'{engine}-{width}.png'))
                context.add_cookies([{'name':'__Host-m3sess','value':users[0][1],'url':BASE+'/','secure':True,'httpOnly':True,'sameSite':'Lax'}])
                page.goto(BASE+'/auth/subscription'); assert 'Your app access stays free' in page.locator('body').inner_text()
                manage=page.get_by_role('button',name='Manage billing account',exact=True)
                manage.scroll_into_view_if_needed()
                box=manage.bounding_box(); x=box['x']+box['width']/2; y=box['y']+box['height']/2
                if width<900: page.touchscreen.tap(x,y)
                else: page.mouse.move(x,y); page.mouse.down(); page.wait_for_timeout(120); page.mouse.up()
                expect(page.locator('#subscription-message')).to_contain_text('not available')
                assert manage.is_enabled()
                assert page.get_by_role('link',name='Back to decks',exact=True).is_visible()
                assert not errors, errors
                results.append({'browser':engine,'width':width,'height':height,'pass':True})
                context.close()
            browser.close()
    print(json.dumps({'cases':results,'artifacts':str(STATE),'gate':'app, API, assets and WebSockets protected; legacy/paid allowed; forged return denied'},indent=2),flush=True)
finally:
    os.killpg(server.pid, signal.SIGTERM)
    log.close()
    config.unlink(missing_ok=True)
