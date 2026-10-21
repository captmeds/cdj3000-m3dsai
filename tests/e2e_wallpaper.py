from browser_support import CHROME, TEST_WORKSPACE, APP_URL
from playwright.sync_api import sync_playwright
import fixture_tracks
URL=APP_URL
with sync_playwright() as p:
  for name in ['chromium','webkit']:
    b = p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch()
    for w,h,mob,dsf in [(1440,900,False,1),(390,844,True,2)]:
      ctx=b.new_context(viewport={'width':w,'height':h}, has_touch=mob, device_scale_factor=dsf); pg=ctx.new_page(); errs=[]; pg.on('console', lambda m: m.type=='warning' and errs.append(m.text)); pg.on('pageerror', lambda e: errs.append(str(e)))
      reqs=[]; pg.on('request', lambda r: reqs.append((r.method, r.url.split('/')[-1][:40])))
      pg.goto(URL); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.wait_for_timeout(2000)
      r={'default':[x for m,x in reqs if 'wall-' in x]}
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/wallpaper-astro-{name}-{w}.png')
      pg.locator('#help-menu-btn').click(); pg.locator('#wallpaper-btn').click(); pg.wait_for_selector('.wall-picker')
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/wallpaper-picker-{name}-{w}.png')
      pg.locator('.wp-opt[data-k=crowd]').click(); pg.wait_for_timeout(600); r['crowd']=pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--wall-img').includes('crowd')")
      pg.locator('.wp-dim').fill('0.8'); r['dim']=pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--wall-dim').trim()")
      pg.screenshot(path=f'{TEST_WORKSPACE}/cdj-mobile/wallpaper-crowd-{name}-{w}.png')
      pg.locator('.wp-opt[data-k=none]').click(); r['none']=pg.evaluate("document.documentElement.classList.contains('wallpaper-off')")
      before=len(reqs)
      with pg.expect_file_chooser() as fc: pg.locator('.wp-opt[data-k=own]').click()
      fc.value.set_files(f'{TEST_WORKSPACE}/cdjw/fixtures/own-wall.png'); pg.wait_for_timeout(1200)
      r['own']=pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--wall-img').includes('blob:')")
      r['uploadNet']=[x for x in reqs[before:] if x[0]!='GET']
      pg.reload(); pg.wait_for_function('window.__cdj && window.__cdj.rig'); fixture_tracks.load(pg); pg.wait_for_timeout(1500)
      r['ownAfterReload']=pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--wall-img').includes('blob:')")
      r['dimAfterReload']=pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--wall-dim').trim()")
      print(name,w,r,errs[:2]); ctx.close()
    b.close()
