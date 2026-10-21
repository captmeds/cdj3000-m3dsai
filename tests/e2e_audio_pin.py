from browser_support import CHROME, TEST_WORKSPACE, APP_URL
from playwright.sync_api import sync_playwright
import fixture_tracks
URL=APP_URL
JS="""(async()=>{const c=window.__cdj, e=c.engine; let outs=[{deviceId:'spk',label:'MacBook Pro Speakers'},{deviceId:'pods',label:'AirPods Max'}]; const calls=[];
 e.listOutputDevices=async()=>outs; e.phonesOutputSupported=()=>true; e.masterOutputSupported=()=>true;
 e.setPhonesOutput=async(id)=>{e.phonesDevice=id||null; return {ok:true,deviceId:e.phonesDevice};}; e.setMasterOutput=async(id)=>{calls.push(id); e.masterDevice=id||null; return {ok:true,deviceId:e.masterDevice};};
 document.getElementById('audio-toggle').click(); await new Promise(r=>setTimeout(r,400));
 const q=k=>document.querySelector(`.audio-panel [data-k=${k}]`); const note=()=>q('note').textContent;
 q('master').value='spk'; q('master').dispatchEvent(new Event('change')); await new Promise(r=>setTimeout(r,300));
 const r={pinned:e.masterDevice, saved:JSON.parse(localStorage.getItem('cdj:audioConfig')).master};
 q('phones').value='spk'; q('phones').dispatchEvent(new Event('change')); await new Promise(r=>setTimeout(r,300)); r.sameWarn=/same device/.test(note());
 q('phones').value='pods'; q('phones').dispatchEvent(new Event('change')); await new Promise(r=>setTimeout(r,300)); r.sameWarnGone=!/same device/.test(note());
 outs=[outs[1]]; navigator.mediaDevices.dispatchEvent(new Event('devicechange')); await new Promise(r=>setTimeout(r,400)); r.unplug=[e.masterDevice, /MASTER device disconnected/.test(note())];
 outs=[{deviceId:'spk',label:'MacBook Pro Speakers'},...outs]; navigator.mediaDevices.dispatchEvent(new Event('devicechange')); await new Promise(r=>setTimeout(r,400)); r.replug=e.masterDevice; r.calls=calls; return r;})()"""
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
    pg=b.new_page(viewport={'width':1440,'height':900}); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.wait_for_timeout(1500)
    print(name, pg.evaluate(JS), errs[:2]); b.close()
