"""Isolated local HTTPS Worker/R2 ownership, quota and native deck-loading checks.
Only disposable fixture users/audio in a unique local persistence directory are used.
"""
from navigation_support import open_navigation
from browser_support import CHROME,TEST_WORKSPACE
from local_d1 import sql as d1_sql
from playwright.sync_api import sync_playwright
from pathlib import Path
import os,time,uuid,secrets,hashlib,http.client,json,shutil,concurrent.futures,ssl,urllib.request,urllib.parse,subprocess,signal,tempfile
ROOT=Path(__file__).resolve().parent.parent
state=Path(tempfile.mkdtemp(prefix='music-local-',dir=TEST_WORKSPACE))
BASE='https://localhost:'+os.environ.get('MUSIC_TEST_PORT','8819')
parsed=urllib.parse.urlparse(BASE)
assert parsed.hostname=='localhost' and parsed.scheme=='https','Fixture accounts are local-only'
local_tls=ssl._create_unverified_context() # Generated localhost dev certificate only.
def sql(query):return d1_sql(query,persist_to=state)
for file in ['schema.sql','migrate-003.sql','migrate-004.sql','migrate-005.sql','migrate-006.sql','migrate-007.sql','migrate-008.sql']:
 sql('\n'.join(line for line in (ROOT/file).read_text().splitlines() if not line.lstrip().startswith('--')))
fixture=state/'music-own-tone.mp3'
shutil.copyfile(Path(__file__).parent/'fixtures'/'music-tone.mp3',fixture)
audio=fixture.read_bytes();users=[]
for i in range(2):
 uid=str(uuid.uuid4());token=secrets.token_hex(32);digest=hashlib.sha256(token.encode()).hexdigest();users.append((uid,token))
 sql(f"INSERT INTO users(id,email,full_name,phone,pw_hash,pw_salt,pw_iter,email_verified_at) VALUES('{uid}','fixture-{uid}@example.invalid','Local Music Fixture','+628123456780{i}','fixture','fixture',100000,CURRENT_TIMESTAMP); INSERT INTO sessions(id_hash,user_id,expires_at) VALUES('{digest}','{uid}',{int(time.time())+86400});")
# These two existing-account fixtures precede the disposable launch snapshot.
# No provider calls or paid-storage settings are introduced by membership setup.
for file in ['migrate-009.sql','migrate-010.sql','migrate-011.sql']:
 sql('\n'.join(line for line in (ROOT/file).read_text().splitlines() if not line.lstrip().startswith('--')))
def req(path,method='GET',body=None,user=0,origin=BASE,extra=None):
 h={'Cookie':'__Host-m3sess='+users[user][1],'Origin':origin};h.update(extra or {});conn=http.client.HTTPSConnection(parsed.hostname,parsed.port,context=local_tls,timeout=30);conn.request(method,path,body=body,headers=h);r=conn.getresponse();data=r.read();headers={k.lower():v for k,v in r.getheaders()};status=r.status;conn.close();return status,headers,data
def obj(path='/api/music',**kw):
 status,headers,data=req(path,**kw);return status,json.loads(data)
# Regenerate the ignored local config from wrangler.jsonc exactly as CI does, so a stale copy
# (e.g. one made before the MUSIC R2 binding existed) cannot report storageReady=false.
import re as _re
_cfg=json.loads(_re.sub(r'^\s*//.*$','',(ROOT/'wrangler.jsonc').read_text(),flags=_re.M));_cfg.pop('build',None);(ROOT/'wrangler.ci.json').write_text(json.dumps(_cfg))
server_log=open(Path(TEST_WORKSPACE)/'music-https-worker.log','w')
owned=subprocess.Popen(['npx','-y','wrangler@4.86.0','dev','-c','wrangler.ci.json','--local','--local-protocol','https','--port',str(parsed.port),'--inspector-port','0','--persist-to',str(state)],cwd=ROOT,stdout=server_log,stderr=subprocess.STDOUT,start_new_session=True)
try:
 for _ in range(100):
  if owned.poll() is not None:raise RuntimeError('Local HTTPS music Worker stopped: '+(Path(TEST_WORKSPACE)/'music-https-worker.log').read_text()[-2000:])
  try:
   if urllib.request.urlopen(BASE+'/healthz',context=local_tls,timeout=2).read()==b'ok':break
  except Exception:time.sleep(.2)
 else:raise RuntimeError('Local HTTPS music Worker did not start')
 status,listing=obj();assert status==200 and listing['quotaBytes']==100000000 and listing['storageReady'] and not listing['billingReady'],(status,listing)
 status,result=obj('/api/music?name=own-tone.mp3',method='POST',body=audio);assert status==201,(status,result);track=result['track'];track_id=track['id']
 status,headers,body=req('/api/music/'+track_id);assert status==200 and body==audio and headers['cache-control']=='private, no-store',(status,headers,len(body),len(audio))
 status,headers,body=req('/api/music/'+track_id,extra={'Range':'bytes=0-99'});assert status==206 and body==audio[:100],(status,headers,len(body))
 assert req('/api/music/'+track_id,user=1)[0]==404;assert req('/api/music/'+track_id,method='DELETE',user=1)[0]==404
 assert req('/api/music?name=blocked.mp3',method='POST',body=audio,origin='https://other.example')[0]==403
 assert obj('/api/music?name=not-mp3.mp3',method='POST',body=b'not audio')[0]==400
 assert obj('/api/music?name=other.wav',method='POST',body=audio)[0]==415
 status,listing=obj();assert listing['usedBytes']==len(audio),(status,listing)
 uid=users[0][0];fake=str(uuid.uuid4());remaining=len(audio)+10;used=100000000-len(audio)-remaining
 sql(f"INSERT INTO music_tracks(id,user_id,name,object_key,bytes,status,created_at) VALUES('{fake}','{uid}','local-quota-fixture.mp3','fixture/{fake}',{used},'pending',{int(time.time())});")
 with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
  results=list(pool.map(lambda n:obj('/api/music?name=concurrent.mp3',method='POST',body=audio),range(2)))
 assert sorted(r[0] for r in results)==[201,409],results
 sql(f"DELETE FROM music_tracks WHERE id='{fake}'; UPDATE music_accounts SET paid_until={int(time.time())+3600} WHERE user_id='{uid}';")
 assert obj()[1]['quotaBytes']==1000000000
 sql(f"UPDATE music_accounts SET paid_until=0 WHERE user_id='{uid}';")
 assert obj()[1]['quotaBytes']==100000000
 assert obj('/api/music-billing/checkout',method='POST')[0]==503
 print('private MP3 bytes/range, owner isolation, malformed upload release, concurrent quota and plan expiry PASS',flush=True)
 with sync_playwright() as p:
  for name in ['chromium','webkit']:
   b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
   for w,h in [(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]:
    c=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=name=='chromium' and w<900,ignore_https_errors=True);c.add_cookies([{'name':'__Host-m3sess','value':users[0][1],'url':BASE+'/','secure':True,'httpOnly':True,'sameSite':'Lax'}]);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(BASE+'/');g.wait_for_selector('[data-control=cloud-music]',state='attached')
    def press(sel,touch=False):
     open_navigation(g,g.locator(sel).first)
     loc=g.locator(sel).first;loc.scroll_into_view_if_needed();bb=loc.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
     assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,sel,bb)
     if touch:g.touchscreen.tap(x,y)
     else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(110);g.mouse.up()
     g.wait_for_timeout(150)
    press('[data-control=cloud-music]',True);g.wait_for_selector('.music-library-list li');assert g.get_by_role('button',name='1 GB — USD $5/month',exact=True).is_disabled()
    if w==1440:
     with g.expect_file_chooser() as chooser:press('.music-library button:has-text("UPLOAD MP3")')
     chooser.value.set_files(fixture);g.get_by_role('status').filter(has_text='MP3 upload complete.').wait_for();press('.music-library-list li:first-child button:has-text("LOAD A")',True);g.get_by_role('status').filter(has_text='loaded on deck A.').wait_for(timeout=30000)
     assert g.evaluate('()=>__cdj.rig.deckA.track.duration')>0
     press('.music-library-list li:first-child button:has-text("LOAD B")');g.get_by_role('status').filter(has_text='loaded on deck B.').wait_for(timeout=30000);assert g.evaluate('()=>__cdj.rig.deckB.track.duration')>0
     mixer_signal=g.evaluate('''async()=>{const e=__cdj.engine,ctx=e.ctx,an=ctx.createAnalyser();an.fftSize=1024;e.masterSum.connect(an);await ctx.resume();__cdj.rig.deckA.play();let peak=0;for(let i=0;i<7;i++){await new Promise(r=>setTimeout(r,60));const x=new Float32Array(1024);an.getFloatTimeDomainData(x);peak=Math.max(peak,Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length));}__cdj.rig.stopAll();e.masterSum.disconnect(an);return peak;}''');assert mixer_signal>.005,(name,'stored MP3 mixer signal',mixer_signal)
    if w==1440:
     before=g.locator('.music-library-list li').count();press('.music-library-list li:first-child button:has-text("REMOVE")');press('.music-confirm button:has-text("REMOVE THIS TRACK")',True);g.locator('.music-library-list li').nth(before-1).wait_for(state='detached')
    press('.music-library>button:has-text("DONE")');assert not errors,(name,w,h,errors);print(name,w,h,'private library native controls/deck load PASS',flush=True)
    if g.evaluate('()=>!!__cdj.engine.ctx'):g.evaluate('()=>__cdj.engine.ctx.close()')
    c.close()
   b.close()
finally:
 try:os.killpg(owned.pid,signal.SIGTERM)
 except ProcessLookupError:pass
 try:owned.wait(timeout=10)
 except subprocess.TimeoutExpired:
  try:os.killpg(owned.pid,signal.SIGKILL)
  except ProcessLookupError:pass
  owned.wait(timeout=10)
 server_log.close()
