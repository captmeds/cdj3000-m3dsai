"""Original hardware skin: bounded controls and real native mixer faders."""
from browser_support import CHROME,APP_URL,TEST_WORKSPACE
from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  for w,h in [(1440,1100),(390,844)]:
   c=b.new_context(viewport={'width':w,'height':h},has_touch=w<600);g=c.new_page();errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
   g.goto(APP_URL);g.wait_for_function('window.__cdj && __cdj.rig');g.wait_for_timeout(700)
   assert g.locator('.stage.classic-booth').count()==1
   assert g.locator('.view-switch [data-view=booth]').get_attribute('aria-pressed')=='true'
   assert not g.locator('.rig-playback').is_visible()
   frame=g.locator('.classic-booth-frame').bounding_box()
   panels=[g.locator(sel).bounding_box() for sel in ['.deck[data-midi-scope=deckA]','.mixer','.deck[data-midi-scope=deckB]']]
   assert all(p['width']>0 and 0<=p['x'] and p['x']+p['width']<=w+1 for p in panels),(w,panels)
   assert panels[0]['x']+panels[0]['width']<panels[1]['x'] and panels[1]['x']+panels[1]['width']<panels[2]['x']
   assert panels[1]['width']>panels[0]['width']*1.2
   for n in ['.efx1000','.rmx1000','.djs-unit','.ignite-unit']:
    assert not g.locator(n).first.is_visible(),n
   for view,selector in [('A','.deck[data-midi-scope=deckA]'),('mixer','.mixer')]:
    g.locator('.view-switch [data-view="'+view+'"]').click();g.wait_for_timeout(350)
    panel=g.locator(selector)
    outside=panel.evaluate('''r=>{const b=r.getBoundingClientRect();return [...r.querySelectorAll('button,select,input:not([type=file]),.knob-dial,.jog')].filter(n=>{const s=getComputedStyle(n),a=n.getBoundingClientRect();return s.display!=='none'&&s.visibility!=='hidden'&&a.width&&a.height&&(a.left<b.left-1||a.right>b.right+1||a.top<b.top-1||a.bottom>b.bottom+1)}).map(n=>n.getAttribute('aria-label')||n.textContent)}''')
    assert not outside,(name,w,view,'controls escape chassis',outside)
    blocked=panel.evaluate("""r=>[...r.querySelectorAll('button,select,input:not([type=file]),.knob-dial,.jog,.rotary-dial')].filter(n=>{const a=n.getBoundingClientRect();if(!a.width||!a.height||getComputedStyle(n).visibility==='hidden')return false;const top=document.elementFromPoint(a.x+a.width/2,a.y+a.height/2);return !n.contains(top)}).map(n=>n.getAttribute('aria-label')||n.textContent)""")
    assert not blocked,(name,w,view,'covered controls',blocked)
    if view=='A':
     geometry=panel.evaluate("""r=>{const b=r.getBoundingClientRect(),j=r.querySelector('.jog').getBoundingClientRect(),screen=r.querySelector('.player-screen-area').getBoundingClientRect(),rotary=r.querySelector('[data-face=browse]').getBoundingClientRect();return {jogFraction:j.width/b.width,screenFraction:screen.width/b.width,browseRight:rotary.left>screen.right}}""")
     assert geometry['jogFraction']>.60 and .65<geometry['screenFraction']<.75 and geometry['browseRight'],geometry
     slider=panel.locator('[data-face=tempo]');r=slider.bounding_box();g.mouse.move(r['x']+r['width']/2,r['y']+r['height']/2);g.mouse.down();g.mouse.move(r['x']+r['width']/2,r['y']+r['height']*.7,steps=8);g.mouse.up()
     feedback=g.evaluate("""()=>{const p=__cdj.deckPanels.get('A'),c=p.displayCtx,text=[],fill=c.fillText;c.fillText=function(s,...a){text.push(String(s));return fill.call(c,s,...a)};try{p.drawPlayerWave()}finally{c.fillText=fill}return {percent:p.deck.tempo.tempoPercent,text}}""")
     assert abs(feedback['percent'])>.5 and any(str(round(feedback['percent'],2)) in t for t in feedback['text'] if '%' in t),feedback
     panel.locator('[data-face=reset]').click();assert abs(g.evaluate('__cdj.rig.deckA.tempo.tempoPercent'))<.001
    if view=='mixer':
     assert panel.locator('.channel-strip').count()==4
     assert panel.locator('.hardware-phones .mixer-section').count()==2
     for i in range(4):
      f=panel.locator('.channel-strip input[type=range]').nth(i);f.scroll_into_view_if_needed();f.focus();g.keyboard.press('Home');g.wait_for_timeout(40)
      assert abs(g.evaluate(f'__cdj.rig.mixer.channels[{i}].fader'))<.01
      g.keyboard.press('End');g.wait_for_timeout(40)
      assert abs(g.evaluate(f'__cdj.rig.mixer.channels[{i}].fader')-1)<.01
      assert f.evaluate('n=>getComputedStyle(n).writingMode')=='vertical-lr'
     fx=panel.locator('.beat-fx-hardware').bounding_box();ch=panel.locator('.mixer-channels').bounding_box();assert fx['x']>=ch['x']+ch['width']-1
    Path(TEST_WORKSPACE).mkdir(parents=True,exist_ok=True);g.screenshot(path=str(Path(TEST_WORKSPACE)/f'hardware-{name}-{w}-{view}.png'))
   g.locator('.view-switch [data-view=all]').click();g.wait_for_timeout(250)
   assert not g.locator('.stage').evaluate("r=>r.classList.contains('classic-booth')")
   assert g.locator('.efx1000').is_visible()
   g.locator('.view-switch [data-view=booth]').click();g.wait_for_timeout(250)
   assert g.locator('.stage.classic-booth').count()==1
   assert not g.locator('.rig-playback').is_visible()
   g.locator('[data-control=arrange-gear]').click();g.get_by_role('dialog',name='Arrange DJ gear').wait_for(state='visible')
   assert g.locator('.gear-card').evaluate_all("""cards=>cards.every(card=>{const b=card.getBoundingClientRect(),r=card.querySelector('.gear-content>*').getBoundingClientRect();return r.width<=b.width+1&&r.height+44<=b.height+2})"""),'equipment must fit arrangement cards'
   g.get_by_role('button',name='CLOSE ARRANGEMENT',exact=True).click();g.wait_for_timeout(250)
   assert g.locator('.stage.classic-booth').count()==1,'closing arrangement restores photographed booth'
   assert not errors,errors
   print(name,w,h,'chassis bounds, four native vertical faders, right-side effects PASS',flush=True);c.close()
  b.close()
