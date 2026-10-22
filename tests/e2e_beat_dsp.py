"""Render every Beat FX type through the exported rack API before/after rewrite."""
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
from pathlib import Path
import json,os,sys
GOLD=Path(__file__).parent/'fixtures/s5/beat-audio-golden.json'
JS="""async()=>{
 const {BeatFxRack}=await import('/src/audio/effects.js'),types=['DELAY','ECHO','PING PONG','SPIRAL','HELIX','REVERB','FLANGER','PHASER','FILTER','TRIPLET FILTER','TRANS','ROLL','TRIPLET ROLL','MOBIUS'],rows=[];
 for(const type of types)for(const mix of [0,1]){
  const rate=44100,length=rate*2,c=new OfflineAudioContext(2,length,rate),unit=new BeatFxRack(c),buffer=c.createBuffer(2,length,rate);
  for(let ch=0;ch<2;ch++){const data=buffer.getChannelData(ch);for(let i=0;i<length;i++)data[i]=i<rate*.5?.15*Math.sin(2*Math.PI*(ch?337:223)*i/rate):0;}
  const source=c.createBufferSource();source.buffer=buffer;source.connect(unit.input);unit.output.connect(c.destination);
  unit.setType(type);unit.setTiming(.125);unit.setDepth(.6);unit.setBands({low:true,mid:true,high:true});unit.setEngaged(true);unit.setMix(mix);
  await unit.ready;await new Promise(resolve=>setTimeout(resolve,80));source.start();const rendered=await c.startRendering();let energy=0,tail=0,peak=0,finite=true,stereo=0;
  const l=rendered.getChannelData(0),r=rendered.getChannelData(1);
  for(let i=0;i<length;i++){finite&&=Number.isFinite(l[i])&&Number.isFinite(r[i]);energy+=l[i]**2+r[i]**2;stereo+=(l[i]-r[i])**2;peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));if(i>rate)tail+=l[i]**2+r[i]**2;}
  rows.push({type,mix,rms:Math.sqrt(energy/(2*length)),tail:Math.sqrt(tail/(2*rate)),peak,stereo:Math.sqrt(stereo/length),finite});
 }
 return rows;
}"""
actual={}
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  browser=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch();page=browser.new_page();page.route('**/index.html',lambda r:r.fulfill(content_type='text/html',body='<title>Beat FX signal test</title>'));page.goto(APP_URL);rows=page.evaluate(JS);actual[name]=rows;browser.close()
  for row in rows:
   assert row['finite'] and row['peak']<4,(name,row)
   if row['mix']==0:assert row['rms']<1e-6,(name,'muted return',row)
   else:assert row['rms']>.0001,(name,'silent effect',row)
  print(name,'28 Beat FX rendered cases passed',flush=True)
if '--record' in sys.argv:GOLD.write_text(json.dumps(actual,indent=2)+'\n')
else:
 baseline=json.loads(GOLD.read_text())
 for name,rows in actual.items():
  assert [(r['type'],r['mix']) for r in rows]==[(r['type'],r['mix']) for r in baseline[name]]
