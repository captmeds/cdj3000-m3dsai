"""Local HTTPS real Worker: restricted trial/free player, server deadlines, legacy/paid access."""
from navigation_support import open_navigation
from browser_support import CHROME,TEST_WORKSPACE
from local_d1 import sql as d1_sql
from playwright.sync_api import sync_playwright
from pathlib import Path
import base64,hashlib,http.client,json,math,os,secrets,signal,ssl,struct,subprocess,tempfile,time
ROOT=Path(__file__).resolve().parent.parent
STATE=Path(tempfile.mkdtemp(prefix='trial-sessions-',dir=TEST_WORKSPACE))
BASE='https://localhost:8837';TLS=ssl._create_unverified_context()
def sql(query):return d1_sql(query,persist_to=STATE)
setup='\n'.join((ROOT/f).read_text() for f in ['schema.sql','migrate-003.sql','migrate-004.sql','migrate-005.sql','migrate-006.sql','migrate-007.sql','migrate-008.sql','migrate-009.sql','migrate-010.sql','migrate-011.sql'])
users={};at=int(time.time())
for uid in ['legacy','trial','free','paid','expired','short_chromium','short_webkit']:
 token=secrets.token_hex(32);digest=hashlib.sha256(token.encode()).hexdigest();users[uid]=(token,digest)
 setup+=f"\nINSERT INTO users(id,email,full_name,phone,pw_hash,pw_salt,pw_iter,email_verified_at) VALUES('{uid}','{uid}@example.invalid','Local Trial Fixture','+628123456789','fixture','fixture',100000,CURRENT_TIMESTAMP);INSERT INTO sessions(id_hash,user_id,expires_at) VALUES('{digest}','{uid}',{at+3600});"
setup+=f"INSERT INTO app_free_accounts(user_id) VALUES('legacy');INSERT INTO app_trials VALUES('free',{at-1}),('expired',{at-1});INSERT INTO app_free_sessions VALUES('{users['expired'][1]}','expired',{at-1});INSERT INTO app_subscriptions(user_id,status,paid_until) VALUES('paid','active',{at+86400});"
salt=base64.b64encode(b'local-trial-salt!').decode();password='local-trial-passphrase';pw=base64.b64encode(hashlib.pbkdf2_hmac('sha256',password.encode(),b'local-trial-salt!',100000)).decode();setup+=f"UPDATE users SET pw_hash='{pw}',pw_salt='{salt}';"
sql(setup)
cfg=json.loads((ROOT/'wrangler.jsonc').read_text());cfg.pop('build',None);cfg['vars']={'APP_BILLING_ENABLED':'1','APP_TRIAL_ENABLED':'1'}
config=ROOT/'wrangler.trial-test.json';config.write_text(json.dumps(cfg));log=open(STATE/'worker.log','w')
server=subprocess.Popen(['npx','-y','wrangler@4.86.0','dev','-c',str(config),'--local','--local-protocol','https','--port','8837','--inspector-port','0','--persist-to',str(STATE)],cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
def req(path,uid='trial',accept='application/json'):
 c=http.client.HTTPSConnection('localhost',8837,context=TLS,timeout=20);c.request('GET',path,headers={'Cookie':'__Host-m3sess='+users[uid][0],'Accept':accept});r=c.getresponse();data=r.read();headers=dict(r.getheaders());status=r.status;c.close();return status,headers,data
rate=8000;pcm=b''.join(struct.pack('<h',int(1000*math.sin(2*math.pi*220*i/rate)))for i in range(rate*8));wav=b'RIFF'+struct.pack('<I',36+len(pcm))+b'WAVEfmt '+struct.pack('<IHHIIHH',16,1,1,rate,rate*2,2,16)+b'data'+struct.pack('<I',len(pcm))+pcm
try:
 for _ in range(150):
  if server.poll() is not None:raise RuntimeError((STATE/'worker.log').read_text()[-3000:])
  try:
   if req('/healthz')[0]==200:break
  except OSError:time.sleep(.2)
 else:raise RuntimeError('Worker did not start')
 for uid,mode,full in [('legacy','legacy',True),('paid','paid',True),('trial','trial',False),('free','free',False)]:
  status,_,body=req('/api/access',uid);assert status==200,(uid,status,body);a=json.loads(body);assert(a['mode'],a['full'])==(mode,full),(uid,a)
 for uid in ['trial','free']:
  body=req('/',uid,'text/html')[2].decode();assert '/src/ui/free-app.js' in body and '/src/ui/sampler-rack.js' not in body and 'modulepreload' not in body
  for path in ['/api/music','/api/cloud/settings','/api/cloud/midi-map','/api/rekordbox/meta','/mp/ws?room=ABCDEF','/link/ws?room=me','/src/ui/sampler-rack.js','/src/audio/stream-recorder.js','/src/ui/mix-moments.js']:assert req(path,uid)[0]==403,(uid,path)
  flags=json.loads(req('/api/flags',uid)[2]);assert not flags['multiplayer'] and not flags['cloudSettings']
 assert req('/api/access','expired')[0]==401
 assert req('/api/boot','expired')[0]==302
 before=json.loads(req('/api/access','free')[2]);after=json.loads(req('/api/access','free')[2]);assert before['freeEndsAt']==after['freeEndsAt']
 # Actual form registration enters the restricted trial without checkout or a card.
 from urllib.parse import urlencode
 conn=http.client.HTTPSConnection('localhost',8837,context=TLS,timeout=20);body=urlencode({'full_name':'New Trial Fixture','email':'new-trial@example.invalid','phone_cc':'62','phone':'81234567890','password':password});conn.request('POST','/auth/register',body=body,headers={'Origin':BASE,'Content-Type':'application/x-www-form-urlencoded'});response=conn.getresponse();response.read();assert response.status==303 and response.getheader('Location')=='/';token=response.getheader('Set-Cookie').split(';')[0].split('=',1)[1];conn.close();users['registered']=(token,hashlib.sha256(token.encode()).hexdigest());new=json.loads(req('/api/access','registered')[2]);assert new['mode']=='trial' and not new['full'] and 259190<new['trialEndsAt']-new['serverNow']<=259200;assert b'No card required' in req('/auth/register')[2]
 print('Server: native-form registration starts restricted trial; restricted APIs, paid/legacy full access, immutable deadline, expired cookie revoked PASS',flush=True)
 with sync_playwright() as p:
  for name in os.environ.get('TRIAL_ENGINES','chromium,webkit').split(','):
   browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required'])if name=='chromium' else p.webkit.launch()
   for w,h in [(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]:
    c=browser.new_context(viewport={'width':w,'height':h},ignore_https_errors=True,has_touch=True,is_mobile=name=='chromium' and w<900);c.add_cookies([{'name':'__Host-m3sess','value':users['free'][0],'url':BASE,'secure':True,'httpOnly':True,'sameSite':'Lax'}]);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));requests=[];g.on('request',lambda r:requests.append(r.url));g.goto(BASE);g.wait_for_function('()=>window.__cdj?.access?.mode==="free"')
    assert g.locator('#rec-toggle').is_disabled();assert g.locator('#mp-toggle').is_disabled();assert g.locator('[data-view=efx]').is_disabled();assert g.locator('[data-view=rmx]').is_disabled()
    assert g.evaluate('!__cdj.startRecording&&!__cdj.mixRecorder&&!__cdj.performanceView&&!__cdj.samplerRack&&!__cdj.musicLibrary')
    assert not any(x in url for url in requests for x in ['/stream-recorder.js','/mix-moments.js','/sampler-rack.js','/performance-view.js'])
    def press(loc):
     open_navigation(g,loc)
     loc.scroll_into_view_if_needed();bb=loc.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2;assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,'covered',bb)
     g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up();g.wait_for_timeout(150)
    assert g.evaluate('__cdj.mixerPanel.micButton.root.disabled'), 'restricted player cannot enable microphone capture';press(g.locator('[data-view=A]'));g.locator('.deck[data-midi-scope=deckA] input[type=file]').set_input_files({'name':'own-tone.wav','mimeType':'audio/wav','buffer':wav});g.wait_for_function('()=>__cdj.rig.deckA.loaded');press(g.locator('.deck[data-midi-scope=deckA] .transport-play'));g.wait_for_function('()=>__cdj.rig.deckA.position>.15');assert g.evaluate('__cdj.engine.ctx.state==="running"')
    g.evaluate("()=>{const e=__cdj.engine;window.testMeter=e.ctx.createAnalyser();e.masterSum.connect(testMeter);}");g.wait_for_function("()=>{const a=new Float32Array(testMeter.fftSize);testMeter.getFloatTimeDomainData(a);return a.some(x=>Math.abs(x)>.001);}")
    press(g.locator('[data-view=mixer]'));assert g.locator('.mixer').is_visible();assert 'Free session' in g.locator('.membership-status').inner_text();assert not errors,(name,w,errors)
    g.evaluate('__cdj.engine.ctx.close()');c.close();print(name,w,h,'restricted player native WAV playback, mixer, recording/tools absent PASS',flush=True)
   # Trial and free player use the same restricted coordinator; assert trial disclosure.
   c=browser.new_context(ignore_https_errors=True);c.add_cookies([{'name':'__Host-m3sess','value':users['trial'][0],'url':BASE,'secure':True}]);g=c.new_page();g.goto(BASE);g.wait_for_function('()=>window.__cdj?.access?.mode==="trial"');assert g.locator('#rec-toggle').is_disabled();assert 'CDJ + mixer trial' in g.locator('.membership-status').inner_text();g.evaluate('__cdj.engine.ctx.close()');c.close()
   # Expire an open player, verify logout, then authenticate for a new 30-minute session.
   uid='short_'+name;until=int(time.time())+12;sql(f"INSERT INTO app_trials VALUES('{uid}',unixepoch()-100) ON CONFLICT(user_id) DO UPDATE SET ends_at=excluded.ends_at;INSERT INTO app_free_sessions VALUES('{users[uid][1]}','{uid}',unixepoch()+12) ON CONFLICT(session_hash) DO UPDATE SET ends_at=excluded.ends_at;")
   c=browser.new_context(ignore_https_errors=True);c.add_cookies([{'name':'__Host-m3sess','value':users[uid][0],'url':BASE,'secure':True}]);g=c.new_page();g.goto(BASE);g.wait_for_function('()=>window.__cdj?.access?.mode==="free"');g.wait_for_url('**/auth/login?session=expired',timeout=20000);assert not any(x['name']=='__Host-m3sess' for x in c.cookies());g.locator('#email').fill(uid+'@example.invalid');g.locator('#password').fill(password);g.get_by_role('button',name='Sign in',exact=True).click();g.wait_for_function('()=>window.__cdj?.access?.mode==="free"');a=g.evaluate('__cdj.access');assert 1790<a['freeEndsAt']-a['serverNow']<=1800;g.evaluate('__cdj.engine.ctx.close()');c.close()
   for uid in ['paid','legacy']:
    c=browser.new_context(ignore_https_errors=True);c.add_cookies([{'name':'__Host-m3sess','value':users[uid][0],'url':BASE,'secure':True}]);g=c.new_page();g.goto(BASE);g.wait_for_function('()=>window.__cdj?.samplerRack');assert g.evaluate('!!__cdj.startRecording&&!!__cdj.performanceView&&!!__cdj.samplerRack');assert not g.locator('#rec-toggle').is_disabled();g.evaluate('__cdj.engine.ctx.close()');c.close()
   print(name,'trial restriction, timed logout, genuine re-login, paid/legacy full tools PASS',flush=True);browser.close()
 print('PASS; evidence '+str(STATE),flush=True)
finally:
 os.killpg(server.pid,signal.SIGTERM);server.wait(timeout=30);log.close();config.unlink(missing_ok=True)
