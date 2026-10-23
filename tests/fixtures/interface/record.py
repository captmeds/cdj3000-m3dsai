"""Record public UI contracts by executing the frozen reference, never reading its source."""
import json,os
from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');g=b.new_page();g.goto(os.environ.get('APP_URL','http://localhost:8778/index.html'));g.wait_for_function('window.__cdj?.samplerRack');g.wait_for_timeout(600)
 result=g.evaluate('''()=>{const a=__cdj;const api=o=>({fields:Object.keys(o),methods:Object.getOwnPropertyNames(Object.getPrototypeOf(o)).filter(n=>n!=='constructor')});return{app:Object.keys(a),deck:api([...a.deckPanels.values()][0]),mixer:api(a.mixerPanel),controls:[...document.querySelectorAll('[data-control]')].map(n=>({scope:n.closest('[data-midi-scope]')?.dataset.midiScope,id:n.dataset.control,label:n.getAttribute('aria-label')||n.textContent.trim()})),globals:Object.keys(window).filter(n=>n.startsWith('__')),utility:[0,1,2,3,4].map(c=>[...a.deckPanels.values()][0].utilityItemsFor(c).map(i=>({label:i.label,values:i.values,current:i.current}))),layout:[...document.querySelectorAll('[data-midi-scope]')].map(n=>({scope:n.dataset.midiScope,width:n.offsetWidth,height:n.offsetHeight})),screens:[...a.deckPanels.values()].map(p=>p.screen)}}''')
 Path(__file__).with_name('contract.json').write_text(json.dumps(result,indent=2)+'\n');b.close()
