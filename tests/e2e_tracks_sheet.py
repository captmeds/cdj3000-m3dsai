"""TRACKS sheet: real click/tap opens it fully visible; nothing covers its header, rows or load buttons."""
from navigation_support import open_navigation
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
import os
from pathlib import Path
SIZES=[(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900),(1512,982)]
FIXTURES=Path(__file__).parent/'fixtures'
fails=[]
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  for w,h in SIZES:
   touch=w<900;c=b.new_context(viewport={'width':w,'height':h},has_touch=touch,is_mobile=touch and name=='chromium');g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.rig');g.wait_for_timeout(900)
   g.evaluate('''()=>{const m=__cdj.rig.deck('A').media;if(!m.entries.length){for(let i=0;i<12;i++)m.push({name:'Fixture track '+i,bpm:120+i});}}''')
   t=open_navigation(g,'#tracks-toggle');t.scroll_into_view_if_needed();bb=t.bounding_box();x,y=bb['x']+bb['width']/2,bb['y']+bb['height']/2
   assert t.evaluate('(n,[x,y])=>n.contains(document.elementFromPoint(x,y))',[x,y]),(name,w,h,'toggle covered')
   if touch:g.touchscreen.tap(x,y)
   else:g.mouse.move(x,y);g.mouse.down();g.wait_for_timeout(120);g.mouse.up()
   g.wait_for_timeout(400)
   r=g.evaluate('''()=>{const s=document.getElementById('tracks-sheet');if(s.hidden)return{open:false};const box=s.getBoundingClientRect(),bad=[];
    const targets=[s.querySelector('.tracks-head'),s.querySelector('.tracks-close'),...s.querySelectorAll('.tracks-list li .tracks-name,.tracks-list li .tracks-load')];
    if(!s.querySelector('.tracks-list li'))targets.push(s.querySelector('.tracks-list'));
    for(const n of targets){if(!n)continue;const b=n.getBoundingClientRect();if(b.bottom>box.bottom-1||b.top<box.top)continue;
     for(const [fx,fy] of [[.15,.5],[.5,.5],[.85,.5]]){const x=b.left+b.width*fx,y=b.top+b.height*fy;if(y<0||y>innerHeight||x<0||x>innerWidth){bad.push('offscreen '+n.className);continue;}const hit=document.elementFromPoint(x,y);if(!(hit===n||n.contains(hit)||s.contains(hit)&&n.contains(hit)))bad.push(n.className+' covered by '+(hit?.className||hit?.tagName)+' @'+Math.round(x)+','+Math.round(y));}}
    return{open:true,top:box.top,bottom:box.bottom,inView:box.top>=0&&box.bottom<=innerHeight+1,rows:s.querySelectorAll('.tracks-list li').length,bad:[...new Set(bad)].slice(0,6)};}''')
   ok=r.get('open') and r['inView'] and r['rows']>=12 and not r['bad'] and not errors
   print(('PASS' if ok else 'FAIL'),name,w,h,r,errors[:2],flush=True)
   if not ok:fails.append((name,w,h));g.screenshot(path=f'/tmp/tracks-{name}-{w}.png')
   c.close()
  g=b.new_page(viewport={'width':1440,'height':900});errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
  g.goto(APP_URL);g.wait_for_function('window.__cdj?.navigation')
  open_navigation(g,'#rbx-toggle').click()
  g.locator('#rbx-xml-input').set_input_files(str(FIXTURES/'sample-rekordbox.xml'))
  g.wait_for_function('__cdj.rig.deckA.media.entries.length===3')
  g.locator('#rbx-close').click()
  sheet=g.locator('#tracks-sheet')
  open_navigation(g,'#tracks-toggle').click()
  sheet.locator('li').filter(has_text='Deep & Low').locator('[data-load=A]').click()
  g.wait_for_function('document.querySelector(".tracks-status").textContent.includes("Reconnect the music folder")')
  assert sheet.is_visible() and not g.evaluate('__cdj.rig.deckA.loaded'),(name,'missing audio was reported as loaded')
  sheet.locator('.tracks-close').click()
  g.locator('.deck[data-midi-scope=deckA] input[type=file]').set_input_files(str(FIXTURES/'s3/audio/a.mp3'))
  g.wait_for_function('__cdj.rig.deckA.loaded')
  open_navigation(g,'#tracks-toggle').click()
  sheet.locator('li').last.locator('[data-load=B]').click()
  sheet.wait_for(state='hidden')
  assert g.evaluate('__cdj.rig.deckB.loaded && __cdj.rig.deckB.track.name===__cdj.rig.deckA.track.name'),(name,'connected track did not load')
  assert not errors,errors
  print('PASS',name,'Tracks reconnect feedback and connected file loading',flush=True)
  g.close()
  b.close()
print('FAILS',len(fails));assert not fails
