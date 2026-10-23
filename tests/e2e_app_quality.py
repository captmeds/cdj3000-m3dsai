"""Real RAF samples feed quality; pinning levels changes actual canvas resolution and paint cadence."""
from browser_support import APP_URL,CHROME
from playwright.sync_api import sync_playwright
import base64,math,struct
rate=8000
pcm=b''.join(struct.pack('<h',int(1000*math.sin(2*math.pi*220*i/rate))) for i in range(rate*4))
wav=b'RIFF'+struct.pack('<I',36+len(pcm))+b'WAVEfmt '+struct.pack('<IHHIIHH',16,1,1,rate,rate*2,2,16)+b'data'+struct.pack('<I',len(pcm))+pcm
encoded=base64.b64encode(wav).decode()
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME,args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
  page=browser.new_page(viewport={'width':1440,'height':900},device_scale_factor=2)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(APP_URL);page.wait_for_function('window.__cdj?.samplerRack')
  page.evaluate('''()=>{window.qualitySamples=[];window.qualityPaints=[];window.qualityRaf=[];const q=__cdj.quality,p=__cdj.deckPanels.get('A'),observe=q.observe.bind(q),render=p.render.bind(p);q.observe=(now,interval,inputs)=>{qualitySamples.push({now,interval,...inputs});if(qualitySamples.length>600)qualitySamples.shift();return observe(now,interval,inputs);};p.render=(...args)=>{qualityPaints.push(performance.now());return render(...args);};const record=now=>{qualityRaf.push(now);if(qualityRaf.length>600)qualityRaf.shift();requestAnimationFrame(record);};requestAnimationFrame(record);}''')
  page.wait_for_function('qualitySamples.some(s=>!s.loaded)',timeout=5000)
  assert page.evaluate('qualitySamples.some(s=>!s.loaded)'),(name,'empty rig was reported loaded')
  page.evaluate('''async text=>{const bytes=Uint8Array.from(atob(text),x=>x.charCodeAt(0));await __cdj.loadFile('A',new File([bytes],'quality-tone.wav',{type:'audio/wav'}));}''',encoded)
  # A deliberately long chosen budget makes cadence observable even on a slow renderer.
  page.evaluate("()=>{const q=__cdj.quality;if(q.levels[3].drawInterval!==30)throw Error('quality contract changed');q.levels=q.levels.map((v,i)=>i===3?{...v,drawInterval:120}:v);}")
  measurements=[]
  for level in [0,3]:
   page.evaluate('level=>__cdj.quality.setOverride(level)',level);page.wait_for_timeout(200);page.evaluate('qualityPaints.length=0');page.wait_for_timeout(1300)
   measurements.append(page.evaluate('''()=>{const q=__cdj.quality,p=__cdj.deckPanels.get('A'),gaps=qualityPaints.slice(1).map((v,i)=>v-qualityPaints[i]).sort((a,b)=>a-b);return {count:qualityPaints.length,median:gaps[Math.floor(gaps.length/2)],ratio:q.ratio,width:p.display.width,height:p.display.height,interval:q.drawInterval,loaded:qualitySamples.slice(-30).some(s=>s.loaded),frames:__cdj.diagnostics.frameStats().frames};}'''))
  full,reduced=measurements
  print("quality diagnostics",name,page.evaluate("()=>({visibility:document.visibilityState,raf:qualityRaf.slice(-8),samples:qualitySamples.slice(-3),frames:__cdj.diagnostics.frameStats()})"),errors,flush=True)
  assert full['count']>=12 and reduced['count']>=5,(name,measurements)
  assert reduced['count']<full['count']*.85 and reduced['median']>full['median']*1.3,(name,'override did not alter real painting cadence',measurements)
  assert full['width']==round(960*full['ratio']) and reduced['width']==round(960*reduced['ratio']),(name,measurements)
  assert full['ratio']>reduced['ratio'] and full['height']>reduced['height'],(name,'override did not change canvas resolution',measurements)
  samples=page.evaluate('qualitySamples')
  assert len(samples)>30 and any(s['loaded'] for s in samples),(name,'missing loaded RAF samples')
  assert all(s['visible'] and isinstance(s['gesturing'],bool) for s in samples),(name,'missing visibility/gesture inputs')
  assert all(abs(samples[i]['interval']-(samples[i]['now']-samples[i-1]['now']))<.001 for i in range(1,len(samples))),(name,'interval did not come from consecutive RAF timestamps')
  assert page.evaluate('qualitySamples.slice(0,-1).every(s=>qualityRaf.includes(s.now))'),(name,'observations were not animation frame timestamps')
  assert reduced['frames']>30 and not errors,(name,measurements,errors)
  page.evaluate('__cdj.engine.ctx.close()');page.close();browser.close();print(name,'real RAF / loaded inputs / resolution and cadence override PASS',measurements,flush=True)
