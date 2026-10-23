// Copyright (c) 2026 M3DS AI. All rights reserved.
export function watchAccess(app, initial, {fetchAccess=()=>fetch('/api/access',{cache:'no-store',credentials:'same-origin'}), navigate=url=>location.assign(url)}={}) {
  if (!initial) return {stop(){},assert(){return true;}};
  let access=initial, anchor=performance.now(), stopped=false, busy=false;
  const banner=document.createElement('div');banner.className='membership-status';
  banner.style.cssText='display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:6px 12px;background:#173343;color:#fff;font:12px system-ui';
  const label=document.createElement('span'),upgrade=document.createElement('a');upgrade.href='/auth/subscription';upgrade.textContent='Full access · US$3/month';upgrade.style.color='#ffbf8c';banner.append(label,upgrade);
  document.querySelector('header')?.append(banner);
  const now=()=>access.serverNow+(performance.now()-anchor)/1000;
  const remaining=()=>Math.max(0,Math.ceil((access.expiresAt||0)-now()));
  function stopAudio(){for(const d of app.rig.decks)d.playhead.pause();app.touchPreview?.stop();app.engine.pauseInputs?.();app.engine.ctx?.suspend().catch(()=>{});}
  function leave(){if(stopped)return;stopped=true;stopAudio();document.body.inert=true;navigate(access.mode==='free'?'/auth/session-expired':'/');}
  async function refresh(){if(busy||stopped)return;busy=true;try{const r=await fetchAccess();if(!r.ok){if([401,403].includes(r.status))leave();return;}const value=await r.json();if(!value?.mode||!Number.isFinite(value.serverNow))return;if(value.mode!==access.mode||!value.allowed){leave();return;}access=value;anchor=performance.now();}catch{}finally{busy=false;}}
  function tick(){if(stopped)return;const seconds=remaining();if(access.expiresAt&&seconds<=0){leave();return;}const clock=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');label.textContent=access.mode==='trial'?'CDJ + mixer trial · '+Math.ceil(seconds/3600)+' hours left':access.mode==='free'?'Free session · '+clock+' · CDJs + mixer only · Recording disabled':access.mode==='legacy'?'Existing account · Unlimited full access':'Full membership';upgrade.hidden=access.mode==='legacy'||access.mode==='paid';}
  tick();const timer=setInterval(tick,250),poll=setInterval(refresh,15000);document.addEventListener('visibilitychange',tick);window.addEventListener('focus',refresh);
  return {assert(){if(stopped||access.expiresAt&&remaining()<=0){leave();throw Error('Session ended');}return true;},stop(){clearInterval(timer);clearInterval(poll);document.removeEventListener('visibilitychange',tick);window.removeEventListener('focus',refresh);banner.remove();},get access(){return access;}};
}
