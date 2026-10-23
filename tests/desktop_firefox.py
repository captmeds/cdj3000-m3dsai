"""Native stock Firefox/WebDriver BiDi adapter for three original desktop suites.

No timing, drawing, audio or assertion substitutions. Run through run_desktop_browser.py.
"""
import ast,os,pathlib,sys,time,types,re,atexit,json
drivers=[]
@atexit.register
def cleanup():
 for d in drivers:
  try:d.quit()
  except Exception:pass
from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
repo=pathlib.Path(__file__).resolve().parents[1];sys.path.insert(0,str(repo/'tests'))
class Locator:
 def __init__(self,p,s,index=None):self.p,self.s,self.index=p,s,index
 @property
 def el(self):
  es=self.p.d.find_elements(By.CSS_SELECTOR,self.s);return es[self.index or 0]
 def locator(self,s):return Locator(self.p,self.s+' '+s)
 def nth(self,i):return Locator(self.p,self.s,i)
 def count(self):return len(self.p.d.find_elements(By.CSS_SELECTOR,self.s))
 def evaluate(self,js,arg=None):return self.p.evaluate(js,[self.el,arg],element=True)
 def scroll_into_view_if_needed(self):self.p.d.execute_script('arguments[0].scrollIntoView({block:"center",inline:"center"})',self.el)
 def focus(self):self.p.d.execute_script('arguments[0].focus()',self.el)
 def click(self):self.el.click()
 def bounding_box(self):return self.p.d.execute_script('const r=arguments[0].getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}',self.el)
class Mouse:
 def __init__(self,p):self.p=p;self.x=self.y=0
 def move(self,x,y):self.x,self.y=x,y
 def down(self):self.p.d.execute_script('window.__testPointer=[arguments[0],arguments[1]]',self.x,self.y);ActionChains(self.p.d).move_to_element_with_offset(self.p.d.find_element(By.TAG_NAME,'body'),0,0).perform();ActionChains(self.p.d).w3c_actions.pointer_action.move_to_location(self.x,self.y);a=ActionChains(self.p.d);a.w3c_actions.pointer_action.move_to_location(self.x,self.y);a.click_and_hold().perform()
 def up(self):ActionChains(self.p.d).release().perform()
class Page:
 def __init__(self,d):self.d=d;self.mouse=Mouse(self);self.keyboard=types.SimpleNamespace(press=lambda key:ActionChains(d).send_keys({'Home':Keys.HOME,'End':Keys.END}[key]).perform())
 def on(self,event,callback):
  if event=='pageerror':self.error_callback=callback
 def goto(self,url):
  self.d.get(url);self.d.execute_script("window.__desktopErrors=[];addEventListener('error',e=>__desktopErrors.push(e.message));addEventListener('unhandledrejection',e=>__desktopErrors.push(String(e.reason)))")
 def evaluate(self,js,arg=None,element=False):
  args=arg if element else [arg]
  if element:js='('+js+')(arguments[0],arguments[1])'
  elif re.match(r'^(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>',js.strip()):js='('+js+')(arguments[0])'
  if element:
   result=self.d.execute_async_script('const done=arguments[arguments.length-1];Promise.resolve().then(()=>('+js+')).then(v=>done({ok:true,value:v===undefined?null:v}),e=>done({ok:false,error:String(e)}));',*args)
  else:
   raw=self.d.script.execute('async function(arg){return JSON.stringify(await Promise.resolve('+js.replace('arguments[0]','arg')+').then(value=>({ok:true,value:value===undefined?null:value}),error=>({ok:false,error:String(error)})));}',arg)
   result=json.loads(raw['value'])
  for error in self.d.execute_script('return window.__desktopErrors?.splice(0)||[]'):
   if hasattr(self,'error_callback'):self.error_callback(error)
  if not result['ok']:raise RuntimeError(result['error'])
  return result.get('value')
 def wait_for_function(self,js,timeout=30000):
  try:return WebDriverWait(self.d,timeout/1000,poll_frequency=.02).until(lambda _:self.evaluate('Boolean('+js+')'))
  except Exception:
   print('FIREFOX_WAIT_FAILURE',js,self.d.execute_script("return {done:window.helperDone,result:window.helperResult,state:window.__cdj?.engine?.ctx?.state,time:window.__cdj?.engine?.ctx?.currentTime,errors:window.__desktopErrors,hit:document.elementFromPoint(20,20)?.outerHTML.slice(0,500)}"),flush=True);raise
 def wait_for_timeout(self,ms):time.sleep(ms/1000)
 def locator(self,s):return Locator(self,s)
 def screenshot(self,path):self.d.save_screenshot(path)
 def close(self):pass
class Browser:
 def new_context(self,**kwargs):self.context_options=kwargs;return self
 def new_page(self,viewport=None,device_scale_factor=1,**kwargs):
  if hasattr(self,'context_options'):
   viewport=self.context_options.get('viewport',viewport);device_scale_factor=self.context_options.get('device_scale_factor',device_scale_factor)
  o=Options();o.enable_bidi=True;
  if os.environ.get('FIREFOX'):o.binary_location=os.environ['FIREFOX']
  o.add_argument('-headless');o.set_preference('layout.css.devPixelsPerPx',str(device_scale_factor));o.set_preference('media.autoplay.default',0);self.d=webdriver.Firefox(options=o);print('Firefox actual version',self.d.capabilities['browserVersion'],flush=True);drivers.append(self.d);self.d.set_script_timeout(30)
  v=viewport or {'width':1440,'height':900};self.d.set_window_rect(width=v['width'],height=v['height']);diff=self.d.execute_script('return [outerWidth-innerWidth,outerHeight-innerHeight]');self.d.set_window_rect(width=v['width']+diff[0],height=v['height']+diff[1]);return Page(self.d)
 def close(self):self.d.quit()
class PW:
 def __enter__(self):self.chromium=types.SimpleNamespace(launch=lambda **kwargs:Browser());return self
 def __exit__(self,*args):pass
m=types.ModuleType('playwright.sync_api');m.sync_playwright=PW;sys.modules['playwright.sync_api']=m
class Select(ast.NodeTransformer):
 def visit_For(self,n):
  self.generic_visit(n)
  if isinstance(n.target,ast.Name) and n.target.id=='name' and isinstance(n.iter,ast.List):n.iter=ast.List(elts=[ast.Constant('chromium')],ctx=ast.Load())
  return n
p=repo/'tests'/sys.argv[1];
if p.name not in {'e2e_app_quality.py','e2e_hardware_surface.py','e2e_app_power_generation.py'}:raise SystemExit('Firefox desktop adapter supports quality, hardware and power tests only')
tree=ast.parse(p.read_text());before=[ast.dump(n) for n in ast.walk(tree) if isinstance(n,ast.Assert)];tree=ast.fix_missing_locations(Select().visit(tree));assert before==[ast.dump(n) for n in ast.walk(tree) if isinstance(n,ast.Assert)],'Desktop selection changed an assertion';print('STOCK FIREFOX via BiDi main realm; original assertions',p.name,flush=True);exec(compile(tree,str(p),'exec'),{'__name__':'__main__','__file__':str(p)})
