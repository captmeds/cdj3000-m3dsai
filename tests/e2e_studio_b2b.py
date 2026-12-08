"""Disposable local HTTPS Worker: real authenticated room claims and reconnect.
No production users, email, payment or external accounts. Local forced socket loss.
"""
from navigation_support import open_navigation
from browser_support import CHROME,TEST_WORKSPACE
from playwright.sync_api import sync_playwright
from pathlib import Path
import os,json,re,subprocess,tempfile,time,secrets,hashlib,ssl,urllib.request,signal,shutil
import fixture_tracks
ROOT=Path(__file__).resolve().parent.parent
STATE=Path(tempfile.mkdtemp(prefix='studio-b2b-',dir=TEST_WORKSPACE));BASE='https://localhost:8837'
cfg=json.loads(re.sub(r'^\s*//.*$','',(ROOT/'wrangler.jsonc').read_text(),flags=re.M));cfg.pop('build',None);cfg['main']=str(ROOT/cfg['main']);cfg['assets']['directory']=str(ROOT/os.environ.get('STUDIO_ASSETS','dist'));cfg.pop('triggers',None);cfg.pop('routes',None);cfg['vars']={'APP_BILLING_ENABLED':'1','APP_TRIAL_ENABLED':'1'}
config=STATE/'studio-local.json';config.write_text(json.dumps(cfg))
pinned=Path('/Users/neo/.npm/_npx/0367877225b26254/node_modules/.bin/wrangler')
exe=[os.environ['WRANGLER_BIN']] if os.environ.get('WRANGLER_BIN') else [str(pinned)] if pinned.exists() else [shutil.which('npx') or 'npx','--yes','wrangler@4.86.0']
queries=[]
for name in ['schema.sql','migrate-003.sql','migrate-004.sql','migrate-005.sql','migrate-006.sql','migrate-007.sql','migrate-008.sql','migrate-009.sql','migrate-010.sql','migrate-011.sql']:queries.append((ROOT/name).read_text())
users=[]
for uid in ['studio-host','studio-guest']:
 token=secrets.token_hex(32);digest=hashlib.sha256(token.encode()).hexdigest();users.append((uid,token));queries.append(f"INSERT INTO users(id,email,full_name,phone,pw_hash,pw_salt,pw_iter,email_verified_at) VALUES('{uid}','{uid}@example.invalid','{uid}','+62800000000','fixture','fixture',100000,CURRENT_TIMESTAMP); INSERT INTO sessions(id_hash,user_id,expires_at) VALUES('{digest}','{uid}',{int(time.time())+7200}); INSERT INTO app_free_accounts(user_id) VALUES('{uid}');")
seed=STATE/'fixture.sql';seed.write_text('\n'.join(queries));r=subprocess.run([*exe,'d1','execute','cdj3000-users','-c',str(config),'--local','--persist-to',str(STATE),'--file',str(seed),'--yes'],cwd=ROOT,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-2000:];seed.unlink()
log=open(STATE/'worker.log','w');server=subprocess.Popen([*exe,'dev','-c',str(config),'--local','--local-protocol','https','--port','8837','--inspector-port','0','--persist-to',str(STATE)],cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
def wait(page,expression,timeout=30000):
 end=time.monotonic()+timeout/1000
 while time.monotonic()<end:
  if page.evaluate('() => Boolean('+expression+')'):return
  page.wait_for_timeout(100)
 raise AssertionError('Timed out: '+expression+' '+str(page.evaluate('()=>({state:__cdj.mpPanel.client?.state,me:__cdj.mpPanel.client?.me,error:__cdj.mpPanel.client?.error,people:__cdj.mpPanel.client?.people,button:document.querySelector("[data-mp=claimB]")?.outerHTML,trace:window.testTrace})')))
try:
 for i in range(80):
  try:
   assert urllib.request.urlopen(BASE+'/healthz',context=ssl._create_unverified_context(),timeout=1).read()==b'ok';break
  except Exception:time.sleep(.5)
 else:raise RuntimeError((STATE/'worker.log').read_text()[-2000:])
 with sync_playwright() as p:
  for name in os.environ.get('BROWSERS','chromium webkit').split():
   b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch();contexts=[];pages=[];errors=[]
   for uid,token in users:
    c=b.new_context(viewport={'width':1440,'height':1000},ignore_https_errors=True,bypass_csp=True);c.add_cookies([{'name':'__Host-m3sess','value':token,'url':BASE+'/','secure':True,'httpOnly':True,'sameSite':'Lax'}]);contexts.append(c);g=c.new_page();g.on('pageerror',lambda e:errors.append(str(e)));g.goto(BASE);wait(g,'window.__cdj?.studio');fixture_tracks.load(g);pages.append(g)
   h,g=pages
   for page in pages:page.evaluate('''()=>{window.testTrace=[];for(const type of ['mousedown','mouseup','click'])document.addEventListener(type,e=>{testTrace.push({type,target:e.target.dataset.mp,x:e.clientX,y:e.clientY});if(testTrace.length>30)testTrace.shift();},true);}''')
   def press(page,sel):
    open_navigation(page,page.locator(sel))
    if sel=='[data-mp=claimB]':page.evaluate('''()=>{const c=__cdj.mpPanel.client;if(c.traceWrapped)return;c.traceWrapped=true;const send=c.send;c.send=function(m){if(m.t==='claim')testTrace.push({send:m,state:this.ws?.readyState});return send.call(this,m);};}''')
    loc=page.locator(sel);loc.wait_for(state='visible');loc.scroll_into_view_if_needed()
    from playwright.sync_api import expect
    expect(loc).to_be_enabled();r=loc.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
    assert loc.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),sel
    if sel=='[data-mp=claimB]':loc.evaluate('n=>window.testLabel=n.firstChild')
    page.mouse.move(x,y);page.mouse.down()
    if sel=='[data-mp=claimB]':
     page.evaluate('__cdj.mpPanel.client.emit("status")');assert loc.evaluate('n=>n.firstChild===testLabel'),'Status refresh replaced the pressed control label'
    page.wait_for_timeout(120);after=loc.bounding_box();page.evaluate('r=>testTrace.push({bounds:r})',after);page.mouse.up()
   press(h,'#mp-toggle');press(h,'[data-mp=create]');wait(h,'__cdj.mpPanel.client?.state==="open"');press(h,'[data-mp=claimA]');wait(h,'__cdj.mpPanel.client.myDeck()==="A"');code=h.evaluate('__cdj.mpPanel.client.code')
   press(g,'#mp-toggle');g.locator('[data-mp=joincode]').fill(code);press(g,'[data-mp=join]');wait(g,'__cdj.mpPanel.client?.state==="open"');press(g,'[data-mp=claimB]');wait(g,'__cdj.mpPanel.client.myDeck()==="B"');wait(h,'__cdj.mpPanel.client.people.length===2')
   assert g.locator('[data-mp=claimA]').is_disabled();assert g.locator('.deck.mp-locked').count()==1
   g.evaluate('__cdj.mpPanel.client.claim("A")');wait(g,'__cdj.mpPanel.client.error==="deck_taken"');g.evaluate('__cdj.mpPanel.client.send({t:"deck",deck:"A",action:"play"})');wait(g,'__cdj.mpPanel.client.error==="not_your_deck"');
   h.evaluate('__cdj.rig.mixer.setCrossfader(.33)');wait(g,'Math.abs(__cdj.rig.mixer.crossfader-.33)<.001')
   wait(h,'["stream","fallback"].includes(__cdj.mpPanel.state.mode)',timeout=45000);wait(g,'["stream","fallback"].includes(__cdj.mpPanel.state.mode)',timeout=20000)
   mode=h.evaluate('__cdj.mpPanel.state.mode');g.evaluate('__cdj.rig.deckB.play()')
   if mode=='stream':
    level=h.evaluate("""async()=>{const e=__cdj.engine,a=e.ctx.createAnalyser();a.fftSize=2048;e.chains.get('B').extIn.connect(a);await new Promise(r=>setTimeout(r,1500));const d=new Float32Array(2048);let sum=0;for(let k=0;k<5;k++){a.getFloatTimeDomainData(d);for(const n of d)sum+=n*n;await new Promise(r=>setTimeout(r,60));}return Math.sqrt(sum/(5*2048));}""")
    assert level>.001,(name,'guest PCM absent',level);assert g.evaluate('__cdj.engine.localMuted')
   else:
    wait(h,'__cdj.rig.deckB.playing');g.evaluate('__cdj.rig.deckB.pause()');wait(h,'!__cdj.rig.deckB.playing')
   print(name,'B2B actual audio mode',mode,flush=True)
   # A real socket is closed, with no direct manipulation of client/roster state.
   g.evaluate('__cdj.mpPanel.client.ws.close(4001,"fixture connection loss")');wait(g,'__cdj.mpPanel.client?.state==="closed"');assert g.evaluate('__cdj.mpPanel.client.myDeck()===null');assert g.locator('.deck.mp-locked').count()==0;assert g.locator('[data-mp=retry]').is_visible();assert g.locator('[data-mp=claimB]').is_disabled()
   wait(h,'__cdj.mpPanel.client.people.length===1');g.evaluate('__cdj.rig.mixer.setCrossfader(-.8)');press(g,'[data-mp=retry]');wait(g,'__cdj.mpPanel.client?.state==="open"');wait(g,'Math.abs(__cdj.rig.mixer.crossfader-.33)<.001');assert g.evaluate('__cdj.mpPanel.client.myDeck()===null');assert abs(h.evaluate('__cdj.rig.mixer.crossfader')-.33)<.001
   press(g,'[data-mp=claimB]');wait(g,'__cdj.mpPanel.client.myDeck()==="B"');wait(h,'__cdj.mpPanel.client.people.length===2&&__cdj.mpPanel.client.people.some(p=>p.deck==="B")');assert len(h.evaluate('__cdj.mpPanel.client.people'))==2
   uid=g.evaluate('__cdj.mpPanel.client.me');h.evaluate('uid=>__cdj.mpPanel.client.kick(uid)',uid);wait(g,'__cdj.mpPanel.client?.state==="closed"');assert 'removed' in g.evaluate('__cdj.mpPanel.client.error');assert not g.locator('[data-mp=retry]').is_visible();press(g,'[data-mp=leave]');press(h,'[data-mp=leave]');assert not errors,errors
   for page in pages:page.evaluate('__cdj.engine.ctx.close()')
   for c in contexts:c.close()
   b.close();print(name,'real local authenticated B2B / ownership / socket loss / explicit reconnect / no stale mixer replay PASS',flush=True)
finally:
 os.killpg(server.pid,signal.SIGTERM);server.wait(timeout=20);log.close();config.unlink(missing_ok=True)
