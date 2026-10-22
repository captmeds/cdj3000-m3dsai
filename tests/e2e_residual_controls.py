"""Native slider contracts recorded before the residual replacement, no event dispatch."""
from browser_support import CHROME, APP_URL
from urllib.parse import urljoin
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    for name in ['chromium', 'webkit']:
        browser = p.chromium.launch(executable_path=CHROME) if name == 'chromium' else p.webkit.launch()
        for width, height in [(390,844),(430,932),(844,390),(820,1180),(1180,820),(1440,900)]:
            for touch in [False, True]:
                page = browser.new_page(viewport={'width':width,'height':height}, has_touch=touch)
                page.goto(urljoin(APP_URL, './residual-controls-contract'))
                page.evaluate('''async url => {
                    const C = await import(url); window.events = [];
                    window.slider = C.createSlider({axis:'y',start:10,travel:100,value:.5,detent:.5,onInput:v=>events.push(v)});
                    document.body.append(slider.root);
                    Object.assign(slider.root.style,{position:'absolute',top:'100px',left:'100px',width:'40px',height:'120px',touchAction:'none'});
                    const m=C.meterBar();m.set(.5);window.meter=[m.root.querySelectorAll('.lit').length,m.root.querySelectorAll('.hot').length];
                }''', urljoin(APP_URL, './src/ui/controls.js'))
                if touch:
                    page.touchscreen.tap(120,120)
                else:
                    page.mouse.move(120,120); page.mouse.down(); page.wait_for_timeout(120)
                    page.mouse.move(120,190,steps=5); page.wait_for_timeout(120); page.mouse.up()
                got=page.evaluate('({value:slider.value,events,cap:slider.root.querySelector(".slider-cap").style.top,meter})')
                expected={'value':.5,'events':[],'cap':'60px','meter':[6,2]} if touch else {'value':1,'events':[.64,.78,.9200000000000002,1,1],'cap':'110px','meter':[6,2]}
                assert got == expected, (name,width,height,touch,got)
                page.close()
        print(name, 'six sizes native held mouse/touch PASS')
        browser.close()
