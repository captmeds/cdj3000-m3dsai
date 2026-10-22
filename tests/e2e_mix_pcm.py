"""Direct native PCM recorder/worklet contract; synthetic buses, not a full-rig claim."""
from browser_support import CHROME, APP_URL
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
  context=browser.new_context(viewport={'width':900,'height':700})
  try:
   page=context.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
   page.route('**/index.html',lambda route:route.fulfill(content_type='text/html',body='<button id="record">Start native PCM capture</button>'))
   page.goto(APP_URL)
   page.evaluate('''async()=>{
    const {PcmMixRecorder,wavHeader}=await import('/src/audio/mix-pcm-recorder.js');
    const graph=new Map(),connect=AudioNode.prototype.connect,disconnect=AudioNode.prototype.disconnect;
    AudioNode.prototype.connect=function(target,...args){const result=connect.call(this,target,...args);if(target instanceof AudioNode){if(!graph.has(this))graph.set(this,new Set());graph.get(this).add(target);}return result;};
    AudioNode.prototype.disconnect=function(target,...args){const result=target===undefined?disconnect.call(this):disconnect.call(this,target,...args);if(target===undefined)graph.delete(this);else graph.get(this)?.delete(target);return result;};
    document.querySelector('#record').onclick=async()=>{try{
     const ctx=window.pcmContext=new AudioContext();await ctx.resume();
     const master=ctx.createGain(),cue=ctx.createGain(),destination=ctx.createMediaStreamDestination();master.connect(destination);
     const muted=ctx.createGain();muted.gain.value=0;cue.connect(muted).connect(ctx.destination);
     const tone=(frequency,level,target)=>{const oscillator=ctx.createOscillator(),gain=ctx.createGain();oscillator.frequency.value=frequency;gain.gain.value=level;oscillator.connect(gain).connect(target);oscillator.start();return oscillator;};
     const masterTone=tone(440,.12,master),cueTone=tone(2000,.3,cue),recorder=await PcmMixRecorder.create(ctx,destination.stream),chunks=[],events=[];
     const meter=ctx.createAnalyser();meter.fftSize=2048;recorder.node.connect(meter);
     let finish;const finished=new Promise(resolve=>finish=resolve);recorder.ondataavailable=event=>{chunks.push(event.data);events.push('data');};recorder.onstop=()=>{events.push('stop');finish();};recorder.onerror=event=>{window.pcmError=String(event.error);};
     recorder.start();const started=ctx.currentTime;
     window.pcm={ctx,recorder,meter,chunks,events,started,finished,masterTone,cueTone,destination,graph,wavHeader};
    }catch(error){window.pcmError=String(error);}};
   }''')
   # A real native user gesture owns resume; no MediaRecorder capability spoofing.
   page.locator('#record').click();page.wait_for_function('window.pcm || window.pcmError');assert not page.evaluate('window.pcmError'),(name,page.evaluate('window.pcmError'))
   page.wait_for_function('pcm.chunks.length>=1',timeout=10000);page.wait_for_timeout(275)
   result=page.evaluate('''async()=>{
    const p=pcm,silent=new Float32Array(2048);p.meter.getFloatTimeDomainData(silent);const silentRms=Math.sqrt(silent.reduce((sum,value)=>sum+value*value,0)/silent.length);
    const stoppedAt=p.ctx.currentTime;p.recorder.stop();await p.finished;
    const chunkBytes=await Promise.all(p.chunks.map(chunk=>chunk.arrayBuffer())),bytes=chunkBytes.reduce((sum,part)=>sum+part.byteLength,0),wav=new Blob([p.wavHeader(bytes,p.ctx.sampleRate),...chunkBytes],{type:'audio/wav'}),encoded=await wav.arrayBuffer(),header=new DataView(encoded);
    const decoded=await p.ctx.decodeAudioData(encoded.slice(0)),data=decoded.getChannelData(0),rate=decoded.sampleRate,begin=Math.floor(data.length/3),count=Math.min(Math.floor(rate*.4),data.length-begin);
    const amplitude=frequency=>{let re=0,im=0;for(let i=0;i<count;i++){const sample=data[begin+i]*(.5-.5*Math.cos(2*Math.PI*i/(count-1))),phase=2*Math.PI*frequency*i/rate;re+=sample*Math.cos(phase);im+=sample*Math.sin(phase);}return 4*Math.hypot(re,im)/count;};
    let stereoDifference=0;for(let i=0;i<data.length;i++)stereoDifference=Math.max(stereoDifference,Math.abs(data[i]-decoded.getChannelData(1)[i]));
    const size=p.chunks.length;await new Promise(resolve=>setTimeout(resolve,200));
    return {state:p.recorder.state,elapsed:stoppedAt-p.started,duration:decoded.duration,channels:decoded.numberOfChannels,master:amplitude(440),cue:amplitude(2000),silentRms,stereoDifference,chunkSizes:chunkBytes.map(part=>part.byteLength),rate:p.ctx.sampleRate,bytes,header:{riff:String.fromCharCode(...new Uint8Array(encoded,0,4)),dataBytes:header.getUint32(40,true),rate:header.getUint32(24,true),channels:header.getUint16(22,true),bits:header.getUint16(34,true)},events:p.events,sourceEdges:p.graph.get(p.recorder.source)?.size||0,nodeEdges:p.graph.get(p.recorder.node)?.size||0,stableChunks:p.chunks.length===size};
   }''')
   assert result['state']=='inactive' and result['stableChunks'],(name,result)
   assert result['channels']==2 and result['stereoDifference']<.0001,(name,result)
   assert .08<result['master']<.15 and result['cue']<.001,(name,result)
   assert result['silentRms']<.000001,(name,result)
   assert 1<result['duration']<5 and abs(result['duration']-result['elapsed'])<.25,(name,result)
   sizes=result['chunkSizes'];assert len(sizes)>=2 and sizes[0]==result['rate']*4 and 0<sizes[-1]<result['rate']*4,(name,result)
   assert result['header']=={'riff':'RIFF','dataBytes':result['bytes'],'rate':result['rate'],'channels':2,'bits':16},(name,result)
   assert result['events'][-1]=='stop' and result['events'].count('stop')==1 and result['events'][:-1]==['data']*len(sizes),(name,result)
   assert result['sourceEdges']==0 and result['nodeEdges']==0,(name,result)
   assert not errors,(name,errors)
   print(name,'native PCM master-only WAV / final flush / silent output / graph disposal PASS',result,flush=True)
  finally:
   try:page.evaluate('()=>{if(window.pcm){pcm.masterTone.stop();pcm.cueTone.stop();pcm.destination.stream.getTracks().forEach(track=>track.stop());}return window.pcmContext?.close();}')
   finally:context.close();browser.close()
