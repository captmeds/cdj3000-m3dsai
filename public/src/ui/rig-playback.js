// Copyright (c) 2026 M3DS AI. Original persistent controls over the shared live rig.
import {setAttr,setValue,setProp} from './controls.js';
const make=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
export function createRigPlayback(app,{setFocus,fit}) {
 const root=make('section','rig-playback');root.setAttribute('aria-label','Full rig playback controls');root.dataset.bottomBar='';
 document.body.append(root);
 const releases=new Set(),decks=[];
 const cold=()=>!!app.samplerRack?.patch.poweredOff||document.body.classList.contains('rig-powered-off');
 const releaseAll=()=>{for(const end of [...releases])end();};
 const available=()=>!cold()&&!root.hidden&&!document.hidden;
 const button=(parent,label,name,action,cls='')=>{const n=make('button',cls,label);n.type='button';n.setAttribute('aria-label',name);if(action)n.addEventListener('click',()=>{if(available())action();});parent.append(n);return n;};
 for(const deck of app.rig.decks){
  const number=deck.id==='A'?1:2,group=make('div','rig-playback-deck');group.dataset.deck=deck.id;
  group.addEventListener('pointerdown',()=>setFocus(deck.id),true);group.addEventListener('focusin',()=>setFocus(deck.id));
  const title=make('span','rig-playback-title',`DECK ${number}`),track=make('span','rig-playback-track','No track');title.append(track);
  const buttons=make('div','rig-playback-buttons');group.append(title,buttons);root.append(group);
  const cue=button(buttons,'CUE',`Rig Deck ${number} cue`,null,'rig-cue');let pointer=null,key=null;
  const end=()=>{if(pointer===null&&key===null)return;pointer=null;key=null;releases.delete(end);deck.cueUp();};
  cue.addEventListener('pointerdown',event=>{if(event.button!==0||!available()||pointer!==null)return;event.preventDefault();cue.focus({preventScroll:true});pointer=event.pointerId;cue.setPointerCapture(pointer);releases.add(end);deck.cueDown();});
  for(const event of ['pointerup','pointercancel','lostpointercapture','blur'])cue.addEventListener(event,end);
  cue.addEventListener('keydown',event=>{if(![' ','Enter'].includes(event.key))return;event.preventDefault();if(!key&&!event.repeat&&available()){key=event.key;releases.add(end);deck.cueDown();}});
  cue.addEventListener('keyup',event=>{if(event.key===key){event.preventDefault();end();}});
  const play=button(buttons,'PLAY',`Rig Deck ${number} play or pause`,()=>app.deckPanels.get(deck.id).pressPlay(),'rig-play');
  const hp=button(buttons,'🎧',`Rig Deck ${number} headphone cue`,()=>{const channel=app.rig.mixer.channels[deck.mixerChannel];channel.setCue(!channel.cueA);});
  decks.push({deck,track,cue,play,hp});
 }
 const mix=make('div','rig-playback-mix'),label=make('label','','A · CROSSFADER · B'),fader=make('input');fader.type='range';fader.min='-1';fader.max='1';fader.step='.01';fader.value=app.rig.mixer.crossfader;fader.setAttribute('aria-label','Rig crossfader');
 fader.addEventListener('input',()=>{if(available())app.rig.mixer.setCrossfader(Number(fader.value));});label.append(fader);mix.append(label);
 const top=button(mix,'DECKS ↑','Back to decks and mixer');top.addEventListener('click',()=>fit.scrollToTop());root.append(mix);
 for(const type of ['keydown','keyup'])root.addEventListener(type,event=>event.stopPropagation());
 addEventListener('blur',releaseAll);document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseAll();});
 document.querySelector('.view-switch').addEventListener('click',releaseAll,true);
 for(const type of ['pointerdown','click'])document.addEventListener(type,event=>{if(event.target.closest?.('[data-control=power-off-rig]'))releaseAll();},true);
 function measure(){const footer=document.querySelector('footer')?.getBoundingClientRect();const visibleBottom=globalThis.visualViewport?visualViewport.offsetTop+visualViewport.height:innerHeight;root.style.bottom=`${Math.ceil(Math.max(footer?innerHeight-footer.top:0,innerHeight-visibleBottom))}px`;}
 const observer=new ResizeObserver(measure);observer.observe(document.querySelector('footer'));addEventListener('resize',measure);globalThis.visualViewport?.addEventListener('resize',measure);
 function render(){
  const hidden=document.body.classList.contains('performance-active')||!!document.querySelector('.gear-workspace[open]');
  if(root.hidden!==hidden){root.hidden=hidden;if(hidden)releaseAll();measure();}
  if(hidden)return;
  const off=cold();if(off)releaseAll();
  for(const{deck,track,cue,play,hp}of decks){
   const name=deck.track?.name||'No track';if(track.textContent!==name)track.textContent=name;
   const text=deck.playing?'PAUSE':'PLAY';if(play.textContent!==text)play.textContent=text;
   setAttr(play,'aria-pressed',String(deck.playing));setAttr(cue,'aria-pressed',String(deck.cueSampler));setAttr(hp,'aria-pressed',String(app.rig.mixer.channels[deck.mixerChannel].cueA));
   for(const control of [play,cue,hp])setProp(control,'disabled',off);
  }
  setProp(fader,'disabled',off);if(document.activeElement!==fader)setValue(fader,app.rig.mixer.crossfader);
 }
 new MutationObserver(()=>{render();}).observe(document.body,{attributes:true,attributeFilter:['class'],childList:true});
 fit.watchBar(root);measure();render();return{root,render,releaseAll};
}
