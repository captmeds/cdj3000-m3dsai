from navigation_support import open_navigation
from browser_support import CHROME, TEST_WORKSPACE, APP_URL
import os, subprocess, json, base64
from playwright.sync_api import sync_playwright
import fixture_tracks
URL=APP_URL
def probe(path):
  d=float(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',path],capture_output=True,text=True).stdout.strip() or 0)
  st=subprocess.run(['ffprobe','-v','error','-show_entries','stream=codec_name,sample_rate,bits_per_sample,bit_rate','-of','json',path],capture_output=True,text=True).stdout
  vol=subprocess.run(['ffmpeg','-i',path,'-af','volumedetect','-f','null','-'],capture_output=True,text=True).stderr
  mean=[l.split(':')[1].strip() for l in vol.splitlines() if 'mean_volume' in l]
  s=json.loads(st)['streams'][0]
  return {'dur':round(d,2),'codec':s.get('codec_name'),'rate':s.get('sample_rate'),'bits':s.get('bits_per_sample'),'br':s.get('bit_rate'),'mean':mean[0] if mean else None}
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path=CHROME, args=['--autoplay-policy=no-user-gesture-required']) if name=='chromium' else p.webkit.launch()
    for fmt,sel in [('mp3',('rd-bitrate','320')),('wav',('rd-bits','24'))]:
      ctx=b.new_context(viewport={'width':1440,'height':900}, accept_downloads=True); pg=ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg)
      pg.evaluate("window.__cdj.powerOn()"); pg.wait_for_function("window.__cdj.rig.decks.every(d=>d.loaded)", timeout=60000)
      pg.mouse.click(5,500); pg.wait_for_timeout(1500); pg.evaluate("window.__cdj.rig.deck('A').play()")
      open_navigation(pg,pg.locator('#rec-toggle')).click(); pg.wait_for_selector('.rec-dialog')
      pg.locator(f'input[name=rd-format][value={fmt}]').check(); pg.locator('.'+sel[0]).select_option(sel[1])
      if fmt=='wav': pg.locator('.rd-rate').select_option('44100')
      if name=='chromium' and fmt=='wav':
        # stream-to-disk path: stand an OPFS file in for the save picker
        pg.evaluate("() => { window.showSaveFilePicker = async (o) => (await navigator.storage.getDirectory()).getFileHandle(o.suggestedName, {create:true}); }")
        open_navigation(pg,pg.locator('#rec-toggle')).click(); open_navigation(pg,pg.locator('#rec-toggle')).click(); pg.wait_for_selector('.rec-dialog')
        pg.locator('input[name=rd-format][value=wav]').check()
        pg.locator('.rd-pick').click(); pg.wait_for_timeout(300)
      where=pg.locator('.rd-where').inner_text()
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/rec-dialog-{name}-{fmt}.png')
      pg.locator('.rd-start').click(); pg.wait_for_timeout(4200)
      assert pg.locator('.workspace-recording-status').is_visible(), 'Recording remains visible with Setup closed'
      label=pg.evaluate("document.getElementById('rec-toggle').textContent")
      path=f'{TEST_WORKSPACE}/cdjw/rec-{name}.{fmt}'
      if name=='chromium' and fmt=='wav':
        pg.evaluate("window.__cdj.recordToggle()"); pg.wait_for_function("window.__cdj.mixRecorder.state==='idle'", timeout=20000)
        b64=pg.evaluate("(async()=>{const d=await navigator.storage.getDirectory(); for await (const [n,h] of d.entries()){ if(n.endsWith('.wav')){const f=await h.getFile(); const u=new Uint8Array(await f.arrayBuffer()); let s=''; for(let i=0;i<u.length;i+=32768) s+=String.fromCharCode.apply(null,u.subarray(i,i+32768)); return [n,btoa(s)];}} })()")
        open(path,'wb').write(base64.b64decode(b64[1])); fname=b64[0]+' (streamed)'
      else:
        with pg.expect_download(timeout=30000) as d: pg.evaluate("window.__cdj.recordToggle()")
        d.value.save_as(path); fname=d.value.suggested_filename
      status=pg.evaluate("document.getElementById('status').textContent")
      print(name, fmt, {'where':where[:90],'during':label,'file':fname,'size':os.path.getsize(path),'probe':probe(path),'status':status[:70],'remember':pg.evaluate("localStorage.getItem('cdj:recSetup')")}, errs[:2]); ctx.close()
    b.close()
