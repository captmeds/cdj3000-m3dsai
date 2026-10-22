"""Signal-based Beat FX assertions: delay, echoes, stereo, capture, bands, clock."""
from browser_support import CHROME,APP_URL
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 for name in ['chromium','webkit']:
  browser=p.chromium.launch(executable_path=CHROME) if name=='chromium' else p.webkit.launch();page=browser.new_page();page.route('**/index.html',lambda r:r.fulfill(content_type='text/html',body='<title>Beat FX measurements</title>'));page.goto(APP_URL)
  result=page.evaluate('''async()=>{
   const{BeatFxRack}=await import('/src/audio/effects.js'),rate=16000,rows={};
   async function render(type,kind='impulse',bands={low:true,mid:true,high:true}){
    const c=new OfflineAudioContext(2,rate*2,rate),u=new BeatFxRack(c),b=c.createBuffer(2,rate*2,rate),input=b.getChannelData(0);
    for(let i=0;i<input.length;i++)input[i]=kind==='impulse'?(i===1000?.5:0):.15*Math.sin(2*Math.PI*(kind==='roll'&&i>rate*.3?337:223)*i/rate);
    const source=c.createBufferSource();source.buffer=b;source.connect(u.input);u.output.connect(c.destination);u.setType(type);u.setTiming(.125);u.setDepth(type==='HELIX'?1:.6);u.setBands(bands);u.setEngaged(true);u.setMix(1);u.alignToGrid({state:'locked',bpm:120,beatPhase:0,beats:.25,gridSource:'test'});await u.ready;source.start();const out=await c.startRendering();return{left:out.getChannelData(0),right:out.getChannelData(1),input};
   }
   const power=(a,from,to)=>{let s=0;for(let i=Math.floor(from*rate);i<Math.floor(to*rate);i++)s+=a[i]**2;return Math.sqrt(s/((to-from)*rate));};
   const delay=await render('DELAY');let peak=0,at=0;for(let i=0;i<delay.left.length;i++)if(Math.abs(delay.left[i])>peak){peak=Math.abs(delay.left[i]);at=i;}
   rows.delay={seconds:at/rate,tail:power(delay.left,.5,1),peak};
   const echo=await render('ECHO');rows.echo=[.1875,.3125,.4375].map(t=>power(echo.left,t-.003,t+.01));
   const ping=await render('PING PONG');rows.ping={left:power(ping.left,.12,.14),right:power(ping.right,.18,.20),wrongLeft:power(ping.left,.18,.20),wrongRight:power(ping.right,.12,.14)};
   for(const type of ['ROLL','TRIPLET ROLL','HELIX']){const a=(await render(type,'roll')).left;let error=0,energy=0;for(let i=rate;i<2*rate;i++){error+=(a[i]-a[i-2000])**2;energy+=a[i]**2;}rows[type]={error:Math.sqrt(error/rate),rms:Math.sqrt(energy/rate)};}
   const none=await render('FILTER','tone',{low:false,mid:false,high:false});let error=0;for(let i=rate;i<2*rate;i++)error+=(none.left[i]-none.input[i])**2;rows.unselected=Math.sqrt(error/rate);
   const gate=await render('TRANS','tone');rows.trans={on:power(gate.left,.52,.54),off:power(gate.left,.59,.61)};
   return rows;
  }''')
  assert abs(result['delay']['seconds']-.1875)<.001 and result['delay']['tail']<1e-8,(name,result)
  assert result['echo'][0]>result['echo'][1]>result['echo'][2]>.0001,(name,result)
  assert result['ping']['left']>.01 and result['ping']['right']>.01 and result['ping']['wrongLeft']<1e-5 and result['ping']['wrongRight']<1e-5,(name,result)
  for fx in ['ROLL','TRIPLET ROLL','HELIX']:assert result[fx]['rms']>.01 and result[fx]['error']<1e-4,(name,fx,result)
  assert result['unselected']<1e-5,(name,result)
  assert result['trans']['on']>result['trans']['off']*5,(name,result)
  print(name,result,flush=True);browser.close()
