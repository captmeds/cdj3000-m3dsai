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
cfg=json.loads((ROOT/'wrangler.jsonc').read_text());cfg.pop('build',None);cfg['vars']={'APP_BILLING_ENABLED':'0','APP_TRIAL_ENABLED':'0'}
config=ROOT/'wrangler.free-membership-test.json';config.write_text(json.dumps(cfg));log=open(STATE/'worker.log','w')
server=subprocess.Popen(['npx','-y','wrangler@4.86.0','dev','-c',str(config),'--local','--local-protocol','https','--port','8837','--inspector-port','0','--persist-to',str(STATE)],cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
def req(path,uid='trial',accept='application/json'):
 c=http.client.HTTPSConnection('localhost',8837,context=TLS,timeout=20);c.request('GET',path,headers={'Cookie':'__Host-m3sess='+users[uid][0],'Accept':accept});r=c.getresponse();data=r.read();headers=dict(r.getheaders());status=r.status;c.close();return status,headers,data
rate=8000;pcm=b''.join(struct.pack('<h',int(1000*math.sin(2*math.pi*220*i/rate)))for i in range(rate*8));wav=b'RIFF'+struct.pack('<I',36+len(pcm))+b'WAVEfmt '+struct.pack('<IHHIIHH',16,1,1,rate,rate*2,2,16)+b'data'+struct.pack('<I',len(pcm))+pcm
try:
 for _ in range(150):
  try:
   if req('/healthz')[0]==200:break
  except OSError:time.sleep(.2)
 else:raise RuntimeError('Worker unavailable')
 for uid in ['trial','free','expired','legacy','paid']:
  a=json.loads(req('/api/access',uid)[2]);assert a['full'] and a['allowed'],(uid,a)
  for path in ['/src/ui/sampler-rack.js','/src/audio/stream-recorder.js','/api/music','/api/cloud/settings']:
   assert req(path,uid)[0]==200,(uid,path)
 assert b'Free membership with full platform access' in req('/auth/register')[2]
 assert b'Full platform access is free' in req('/auth/subscription')[2]
 assert b'free full platform access' in req('/terms')[2]
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']);c=b.new_context(ignore_https_errors=True,viewport={'width':1440,'height':900})
  c.add_cookies([{'name':'__Host-m3sess','value':users['expired'][0],'url':BASE,'secure':True}]);g=c.new_page();g.goto(BASE);g.wait_for_function('()=>window.__cdj?.performanceView',timeout=60000)
  assert g.locator('#rec-toggle').is_enabled()
  assert g.evaluate('!!__cdj.samplerRack && !!__cdj.musicLibrary && !!__cdj.performanceView')
  result=g.evaluate("async()=>{const {MixRecorder}=await import('/src/audio/engine.js');const r=new MixRecorder(__cdj.engine);await r.start();await new Promise(resolve=>setTimeout(resolve,1200));const out=await r.stop();return {recorded:!!out};}")
  assert result['recorded'],result
  g.screenshot(path=str(STATE/'free-full-access.png'));b.close()
 print(json.dumps({'passed':True,'expired_trial_full_access':True,'recording':True,'tools':True,'evidence':str(STATE)}))
finally:
 os.killpg(server.pid,signal.SIGTERM);server.wait(timeout=15);config.unlink(missing_ok=True);log.close()
