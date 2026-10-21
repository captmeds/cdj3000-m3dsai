from browser_support import CHROME, TEST_WORKSPACE, APP_URL
from playwright.sync_api import sync_playwright
import fixture_tracks
URL=APP_URL
JS="""(async()=>{const c=window.__cdj, e=c.engine; let outs=[{deviceId:'spk',label:'MacBook Pro Speakers'}];
 e.listOutputDevices=async()=>outs; e.phonesOutputSupported=()=>true; e.masterOutputSupported=()=>true;
 e.setPhonesOutput=async(id)=>{e.phonesDevice=id||null; return {ok:true,deviceId:e.phonesDevice};}; e.setMasterOutput=async(id)=>{e.masterDevice=id||null; return {ok:true,deviceId:e.masterDevice};};
 document.getElementById('audio-toggle').click(); await new Promise(r=>setTimeout(r,400));
 const sel=()=>[...document.querySelector('.audio-panel [data-k=phones]').options].map(o=>o.textContent);
 const r={before:sel()};
 outs=[...outs,{deviceId:'pods',label:'AirPods Max'}]; navigator.mediaDevices&&navigator.mediaDevices.dispatchEvent(new Event('devicechange')); await new Promise(r=>setTimeout(r,400));
 r.afterConnect=sel();
 const s=document.querySelector('.audio-panel [data-k=phones]'); s.value='pods'; s.dispatchEvent(new Event('change')); await new Promise(r=>setTimeout(r,400));
 r.active=e.phonesDevice; r.bt=document.querySelector('.audio-panel [data-k=bt]').textContent.slice(0,40);
 outs=[outs[0]]; navigator.mediaDevices.dispatchEvent(new Event('devicechange')); await new Promise(r=>setTimeout(r,400));
 r.afterUnplug=[e.phonesDevice, document.querySelector('.audio-panel [data-k=note]').textContent.slice(0,45)];
 outs=[...outs,{deviceId:'pods',label:'AirPods Max'}]; navigator.mediaDevices.dispatchEvent(new Event('devicechange')); await new Promise(r=>setTimeout(r,400));
 r.afterReplug=[e.phonesDevice, document.querySelector('.audio-panel [data-k=note]').textContent.slice(0,40)];
 return r;})()"""
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
    pg=b.new_page(viewport={'width':1440,'height':900}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.wait_for_timeout(1500)
    has=pg.evaluate("!!(navigator.mediaDevices)")
    print(name, pg.evaluate(JS) if has else 'no mediaDevices', errs[:2]); b.close()
