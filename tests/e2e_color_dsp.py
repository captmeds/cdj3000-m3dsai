"""Offline colour-FX signal checks in Chromium and WebKit. No legacy source reads."""
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
import json,os,sys
from pathlib import Path
GOLD=Path(__file__).parent/'fixtures/s5/color-bypass-golden.json'
JS="""async()=>{
 const {SoundColorFx}=await import('/src/audio/effects.js');const rows=[];
 for(const type of ['SPACE','DUB ECHO','SWEEP','NOISE','CRUSH','FILTER'])for(const value of [0,-1,1])for(const enabled of [false,true]){
  const rate=44100,length=rate*3,ctx=new OfflineAudioContext(1,length,rate),fx=new SoundColorFx(ctx);
  const buffer=ctx.createBuffer(1,length,rate),input=buffer.getChannelData(0);
  for(let i=0;i<length;i++)input[i]=.15*Math.sin(2*Math.PI*1000*i/rate)+.05*Math.sin(2*Math.PI*80*i/rate);
  const source=ctx.createBufferSource();source.buffer=buffer;source.connect(fx.input);fx.output.connect(ctx.destination);
  fx.setParameters(type,value,.5,{},enabled);await new Promise(resolve=>setTimeout(resolve,80));source.start();const result=(await ctx.startRendering()).getChannelData(0);
  let sum=0,error=0,peak=0,finite=true;for(let i=rate/2;i<length;i++){finite&&=Number.isFinite(result[i]);sum+=result[i]**2;error+=(result[i]-input[i])**2;peak=Math.max(peak,Math.abs(result[i]));}
  rows.push({type,value,enabled,rms:Math.sqrt(sum/(length-rate/2)),error:Math.sqrt(error/(length-rate/2)),peak,finite});
 }
 return rows;
}"""
allrows={}
with sync_playwright() as p:
 for name in os.environ.get('BROWSERS','chromium webkit').split():
  b=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  page=b.new_page();page.route('**/index.html',lambda route:route.fulfill(content_type='text/html',body='<!doctype html><title>Offline colour DSP test</title>'));page.goto(APP_URL);rows=page.evaluate(JS);b.close();allrows[name]=rows
  for row in rows:
   assert row['finite'] and row['peak']<3,(name,row)
   if not row['enabled'] or row['value']==0:assert row['error']<1e-5,(name,'bypass',row)
   else:
    assert row['error']>.0001,(name,'active effect unchanged',row)
    if row['type']=='FILTER':assert row['rms']<.02,(name,'filter stopband',row)
  print(name,'36 offline colour-FX signal cases passed',flush=True)
if '--record' in sys.argv:GOLD.write_text(json.dumps(allrows,indent=2)+'\n')
else:
 baseline=json.loads(GOLD.read_text())
 for name,rows in allrows.items():
  for actual,old in zip(rows,baseline[name]):
   if not actual['enabled'] or actual['value']==0:assert abs(actual['rms']-old['rms'])<1e-5,(name,actual,old)
