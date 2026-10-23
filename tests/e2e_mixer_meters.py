"""Real audio drives restored channel/master LEDs, with silent/power-off darkness."""
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
import fixture_tracks
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  b=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required','--mute-audio']) if name=='chromium' else p.webkit.launch()
  g=b.new_page(viewport={'width':1440,'height':900});errors=[];g.on('pageerror',lambda e:errors.append(str(e)));g.goto(APP_URL);g.wait_for_function('window.__cdj?.samplerRack');fixture_tracks.load(g)
  g.locator('[data-control=power-on-rig]').click()
  g.evaluate('()=>{for(const d of __cdj.rig.decks)d.play();}')
  g.wait_for_function('''()=>{const p=__cdj.mixerPanel;return __cdj.rig.decks.every(d=>p.strips[d.mixerChannel].meter.root.querySelector('.lit'))&&p.masterMeters.every(m=>m.root.querySelector('.lit'));}''')
  assert g.evaluate('__cdj.rig.mixer.channelMeters.some(v=>v>.001)&&__cdj.rig.mixer.masterMeter.left>.001')
  assert g.locator('.mixer canvas').evaluate('(n)=>{const d=n.getContext("2d").getImageData(0,0,n.width,n.height).data;return d.some((v,i)=>i%4!==3&&v>180);}')
  g.evaluate('()=>__cdj.rig.mixer.setMasterLevel(0)')
  g.wait_for_function('__cdj.mixerPanel.masterMeters.every(m=>!m.root.querySelector(".lit"))')
  assert g.evaluate('__cdj.rig.decks.every(d=>__cdj.mixerPanel.strips[d.mixerChannel].meter.root.querySelector(".lit"))')
  g.evaluate('()=>{__cdj.rig.mixer.setMasterLevel(.8);for(const d of __cdj.rig.decks)d.pause();}')
  g.wait_for_function('__cdj.mixerPanel.strips.every(s=>!s.meter.root.querySelector(".lit"))')
  g.locator('[data-control=power-off-rig]').click();g.wait_for_timeout(300)
  assert g.locator('.mixer .meter-cell.lit').count()==0
  assert not errors,errors
  print(name,'real PCM channel/stereo master/LCD/mute/pause/power-off PASS',flush=True);b.close()
