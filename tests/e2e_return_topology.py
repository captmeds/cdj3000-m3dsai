"""Inactive RETURN routes must not form a zero-delay graph cycle through insert sends."""
from browser_support import CHROME, APP_URL
from playwright.sync_api import sync_playwright
with sync_playwright() as playwright:
    for name in ['chromium', 'webkit']:
        browser = playwright.chromium.launch(executable_path=CHROME) if name == 'chromium' else playwright.webkit.launch()
        page = browser.new_page()
        page.route('**/index.html', lambda route: route.fulfill(content_type='text/html', body='<title>Return routing graph and PCM</title>'))
        page.goto(APP_URL)
        rows = page.evaluate('''async()=>{
          const {AudioEngine}=await import('/src/audio/engine.js'),{SamplerChannel}=await import('/src/audio/sampler-channel.js'),{Rig}=await import('/src/core/rig.js');
          const graph=new Map(),connect=AudioNode.prototype.connect,disconnect=AudioNode.prototype.disconnect;
          AudioNode.prototype.connect=function(target,...args){if(target instanceof AudioNode){if(!graph.has(this))graph.set(this,new Set());graph.get(this).add(target);}return connect.call(this,target,...args);};
          AudioNode.prototype.disconnect=function(target,...args){if(target===undefined)graph.delete(this);else graph.get(this)?.delete(target);return disconnect.call(this,target,...args);};
          const linked=(from,to)=>!!graph.get(from)?.has(to),rows=[];
          for(const selected of ['LINE','RETURN']){
            const rig=new Rig({}),engine=new AudioEngine(rig),context=new OfflineAudioContext(2,44100,44100);engine.context=()=>context;await engine.init();
            const source=context.createGain(),sampler=new SamplerChannel(engine,source,2),channel=rig.mixer.channels[2],deck=engine.chains.get('A');
            // Change routing before the first audio quantum: a queued mute must
            // be superseded even when AudioParam.value still reports unity.
            rig.mixer.insert.sendChannel='CH3';rig.mixer.insert.engaged=false;channel.setInputSource(selected);engine.applyMixer();sampler.update();
            if(linked(deck.returnIn,deck.trim))throw Error('DIGITAL deck retains RETURN edge');
            if(linked(sampler.returnInput,sampler.trim)!==(selected==='RETURN'))throw Error('Sampler RETURN topology mismatch');
            if(linked(sampler.insertSend,engine.insertSendSum)!==(selected==='LINE'))throw Error('RETURN feedback guard or INSERT OFF send failed');
            const tone=(frequency,target)=>{const oscillator=context.createOscillator(),gain=context.createGain();oscillator.frequency.value=frequency;gain.gain.value=.04;oscillator.connect(gain).connect(target);oscillator.start();};
            tone(220,source);tone(660,engine.efxReturnBus);
            const buffer=await context.startRendering(),audio=buffer.getChannelData(0),power=hz=>{let re=0,im=0;for(let i=22050;i<44100;i++){const phase=2*Math.PI*hz*i/44100;re+=audio[i]*Math.cos(phase);im+=audio[i]*Math.sin(phase);}return 2*Math.hypot(re,im)/22050;};
            rows.push({selected,line:power(220),returned:power(660),autoOff:rig.mixer.insertAutoOff,gains:[sampler.input.gain.value,sampler.returnInput.gain.value,sampler.trim.gain.value,sampler.fader.gain.value,sampler.cross.gain.value,sampler.dry.gain.value]});sampler.dispose();
          }
          // Deck routes obey the same physical switching and feedback guard.
          const rig=new Rig({}),engine=new AudioEngine(rig),context=new OfflineAudioContext(2,128,44100);engine.context=()=>context;await engine.init();const chain=engine.chains.get('A');
          if(linked(chain.returnIn,chain.trim)||!linked(chain.insertSend,engine.insertSendSum))throw Error('DIGITAL topology or INSERT OFF send failed');
          rig.mixer.channels[0].setInputSource('RETURN');engine.applyMixer();if(!linked(chain.returnIn,chain.trim)||linked(chain.insertSend,engine.insertSendSum))throw Error('Deck RETURN feedback guard failed');
          rig.mixer.channels[0].setInputSource('DIGITAL');engine.applyMixer();if(linked(chain.returnIn,chain.trim)||!linked(chain.insertSend,engine.insertSendSum))throw Error('Deck DIGITAL restore failed');
          return rows;
        }''')
        for row in rows:
            wanted = row['line'] if row['selected'] == 'LINE' else row['returned']
            unwanted = row['returned'] if row['selected'] == 'LINE' else row['line']
            assert wanted > .005 and unwanted < .00001, (name, row)
            assert row['autoOff'] == (row['selected'] == 'RETURN'), (name, row)
        print(name, 'RETURN topology, INSERT OFF sends and isolated PCM', rows, flush=True)
        browser.close()
