"""Public microphone DSP behaviour: neutral gain, EQ/low-cut, effects and reverb."""
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
from pathlib import Path
import json,os,sys
GOLD=Path(__file__).parent/'fixtures/s5/mic-audio-golden.json'
JS="""async()=>{
 const {MicChannel}=await import('/src/audio/effects.js');const rows=[];
 for(const type of [null,'ECHO','PITCH','MEGAPHONE'])for(const parameter of [0,.5,1])for(const reverb of [false,true]){
  const rate=44100,length=rate*2,c=new OfflineAudioContext(1,length,rate),m=new MicChannel(c),b=c.createBuffer(1,length,rate),input=b.getChannelData(0);
  for(let i=0;i<length;i++)input[i]=.15*Math.sin(2*Math.PI*223*i/rate)+.05*Math.sin(2*Math.PI*1103*i/rate);
  const source=c.createBufferSource();source.buffer=b;source.connect(m.mic1);m.output.connect(c.destination);
  m.setLevels({mic1:.6,mic2:0});m.setLowCut(false);m.setEq({low:0,high:0});m.setFx(type,parameter,.2);m.setReverb(reverb,parameter);
  await new Promise(resolve=>setTimeout(resolve,80));source.start();const data=(await c.startRendering()).getChannelData(0);
  let energy=0,peak=0,error=0,finite=true;
  for(let i=rate;i<length;i++){energy+=data[i]**2;peak=Math.max(peak,Math.abs(data[i]));error+=(data[i]-.6*input[i])**2;finite&&=Number.isFinite(data[i]);}
  rows.push({type,parameter,reverb,rms:Math.sqrt(energy/rate),error:Math.sqrt(error/rate),peak,finite});
 }
 return rows;
}"""
actual={}
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  browser=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  page=browser.new_page();page.route('**/index.html',lambda r:r.fulfill(content_type='text/html',body='<title>Microphone DSP test</title>'));page.goto(APP_URL);rows=page.evaluate(JS);actual[name]=rows;browser.close()
  for row in rows:assert row['finite'] and .0001<row['rms']<1 and row['peak']<3,(name,row)
  print(name,'24 microphone audio cases passed',flush=True)
if '--record' in sys.argv:GOLD.write_text(json.dumps(actual,indent=2)+'\n')
else:
 baseline=json.loads(GOLD.read_text())
 for name,rows in actual.items():
  for row,old in zip(rows,baseline[name]):
   if row['type'] is None and not row['reverb']:assert abs(row['rms']-old['rms'])<1e-5,(name,'neutral gain',row,old)
