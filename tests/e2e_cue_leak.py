from browser_support import CHROME, TEST_WORKSPACE, APP_URL
from playwright.sync_api import sync_playwright
import fixture_tracks
URL=APP_URL
INIT="""(()=>{const live=new Map(); window.__destEdges=live; const oc=AudioNode.prototype.connect, od=AudioNode.prototype.disconnect;
 AudioNode.prototype.connect=function(t,...a){ if(t instanceof AudioDestinationNode) live.set(this,(live.get(this)||0)+1); return oc.call(this,t,...a); };
 AudioNode.prototype.disconnect=function(t,...a){ if(t===undefined || t instanceof AudioDestinationNode) live.delete(this); return od.call(this,t,...a); };
 if (window.HTMLMediaElement) HTMLMediaElement.prototype.setSinkId=async function(){ this.__sink='fake'; };})()"""
MEASURE="""(async(v)=>{const c=window.__cdj, e=c.engine, r=c.rig, m=r.mixer; const ctx=e.ctx;
 const A=r.deck('A'), B=r.deck('B'); A.pause&&A.pause(); if(!B.playing) B.play();
 if(v.patch) r.patchDeck('B',3);
 if(v.faderStart){ m.faderStart=true; }
 const ch=m.channels[B.mixerChannel]; ch.setFader(v.fader); m.channels[A.mixerChannel].setFader(0);
 if(v.xf){ ch.setCrossfaderAssign('A'); m.setCrossfader(1); } else { ch.setCrossfaderAssign('THRU'); m.setCrossfader(0); }
 ch.setCueFor('A',true); m.setHeadphoneMix('A',0); m.setHeadphoneLevel('A',0.7); m.setMonoSplit('A',false);
 if(v.sep) await e.setPhonesOutput('fake-airpods');
 if(!B.playing) B.play();
 const an=(n)=>{const a=ctx.createAnalyser(); a.fftSize=2048; n.connect(a); return a;};
 const am=an(e.masterFormat), ap=an(e.phonesBus);
 await new Promise(x=>setTimeout(x,1200));
 const rms=(a)=>{const d=new Float32Array(a.fftSize); let s=0; for(let k=0;k<6;k++){a.getFloatTimeDomainData(d); for(const x of d) s+=x*x;} return Math.sqrt(s/(6*d.length));};
 const res={master:rms(am).toFixed(5), phones:rms(ap).toFixed(5), playing:B.playing, ch:B.mixerChannel, phonesDev:e.phonesDevice};
 const names=new Map(Object.entries(e).filter(([k,x])=>x instanceof AudioNode).map(([k,x])=>[x,k]));
 res.dest=[...window.__destEdges.keys()].map(n=>names.get(n)||n.constructor.name);
 am.disconnect(); ap.disconnect(); if(v.sep) await e.setPhonesOutput(null); if(v.patch) r.patchDeck('B',1); m.faderStart=false; return res;})"""
VARIANTS=[dict(name='fader0',fader=0),dict(name='fader0+sepdevice',fader=0,sep=True),dict(name='fader up, xf closed',fader=1,xf=True),dict(name='fader0 CH4 patch',fader=0,patch=True),dict(name='fader0 faderStart',fader=0,faderStart=True),dict(name='control: fader up',fader=1)]
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
    ctx=b.new_context(viewport={'width':1440,'height':900}); ctx.add_init_script(INIT); pg=ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.mouse.click(5,500)
    pg.evaluate("window.__cdj.powerOn()"); pg.wait_for_function("window.__cdj.rig.decks.every(d=>d.loaded)", timeout=60000); pg.wait_for_timeout(2000)
    for v in VARIANTS: print(name, v['name'], pg.evaluate(MEASURE, v))
    print('errors', errs[:3]); b.close()
