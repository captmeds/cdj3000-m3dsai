// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original movable workspace built from existing public panel elements, not their source.
const KEY='cdj:gear-layout:v1';
const limit=(n,min,max,fallback)=>Number.isFinite(Number(n))?Math.max(min,Math.min(max,Number(n))):fallback;
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
const names={deckA:'DECK A',deckB:'DECK B',mixer:'MIXER',efx:'EFX-1000',rmx:'RMX-1000',djs:'SAMPLER',ignite:'RMX-IGNITE'};
export function validateLayout(data){const next={version:1,zoom:limit(data?.zoom,.3,1.5,.7),gear:{}};for(const key of Object.keys(names)){const p=data?.gear?.[key];if(p&&typeof p==='object')next.gear[key]={x:limit(p.x,0,10000,20),y:limit(p.y,0,10000,20),width:limit(p.width,220,700,320)};}return next;}
export class GearWorkspace {
 constructor(app,toolbar){this.app=app;this.toolbar=toolbar;this.frames=[];this.z=1;this.state=validateLayout(null);try{const saved=JSON.parse(localStorage.getItem(KEY));if(saved)this.state=validateLayout(saved);else this.state.zoom=limit((innerWidth-32)/1000,.3,1,.7);}catch{}this.opened=false;}
 save(){try{localStorage.setItem(KEY,JSON.stringify(this.state));this.note.textContent='Layout saved on this device.';}catch{this.note.textContent='Layout is in this session; browser storage is unavailable.';}}
 settings(){return structuredClone(this.state);}
 load(data){this.state=validateLayout(data);if(this.opened){this.zoom.value=this.state.zoom;this.paint();}try{localStorage.setItem(KEY,JSON.stringify(this.state));}catch{}}
 open(){if(this.opened)return;this.opened=true;this.previousView=this.app.mobile.current;this.dialog=el('dialog','gear-workspace');this.dialog.setAttribute('aria-label','Arrange DJ gear');const heading=el('header','gear-workspace-header');heading.append(el('h2','','Arrange DJ gear'));
  const tools=el('div','gear-workspace-tools'),zoomLabel=el('label','','Workspace zoom ');this.zoom=el('input');this.zoom.type='range';this.zoom.min='.3';this.zoom.max='1.5';this.zoom.step='.05';this.zoom.value=this.state.zoom;this.zoom.setAttribute('aria-label','Workspace zoom');this.zoom.addEventListener('input',()=>{this.state.zoom=Number(this.zoom.value);this.paint();});this.zoom.addEventListener('change',()=>this.save());zoomLabel.append(this.zoom);tools.append(zoomLabel);
  const chooseLabel=el('label','','Gear ');this.choose=el('select');this.choose.setAttribute('aria-label','Focus gear');for(const[id,label]of Object.entries(names))this.choose.append(new Option(label,id));this.choose.addEventListener('change',()=>this.focus(this.choose.value));chooseLabel.append(this.choose);tools.append(chooseLabel);
  const sizeLabel=el('label','','Gear size ');this.size=el('input');this.size.type='range';this.size.min='220';this.size.max='700';this.size.step='20';this.size.setAttribute('aria-label','Selected gear size');this.size.addEventListener('input',()=>{const position=this.state.gear[this.choose.value];if(position){position.width=Number(this.size.value);this.paint();}});this.size.addEventListener('change',()=>this.save());sizeLabel.append(this.size);tools.append(sizeLabel);
  const reset=el('button','','RESET LAYOUT');reset.type='button';reset.addEventListener('click',()=>{this.state.gear={};this.defaults();this.paint();this.save();});const close=el('button','','CLOSE ARRANGEMENT');close.type='button';close.addEventListener('click',()=>this.dialog.close());tools.append(reset,close);heading.append(tools);this.note=el('p','gear-workspace-note','Drag a device by its name bar. Arrow keys move the focused bar; Shift moves faster.');this.note.setAttribute('role','status');heading.append(this.note);
  this.scroller=el('div','gear-workspace-scroll');this.canvas=el('div','gear-workspace-canvas');this.scroller.append(this.canvas);this.dialog.append(heading,this.scroller);document.body.append(this.dialog);
  this.toolbarHome=document.createComment('master controls');this.toolbar.replaceWith(this.toolbarHome);heading.append(this.toolbar);this.dialog.showModal();
  for(const[id,label]of Object.entries(names)){const root=document.querySelector(`[data-midi-scope="${id}"]`);if(!root)continue;const home=document.createComment('gear '+id);root.replaceWith(home);const card=el('section','gear-card'),handle=el('button','gear-handle',label+' · MOVE');card.dataset.gear=id;handle.type='button';handle.setAttribute('aria-label','Move '+label);handle.title='Drag to move; arrow keys move, Shift moves faster';const content=el('div','gear-content');content.append(root);card.append(handle,content);this.canvas.append(card);const item={id,label,root,home,card,handle,content,width:root.offsetWidth||320,height:root.offsetHeight||400};this.frames.push(item);
   handle.addEventListener('pointerdown',event=>{if(event.button!==0)return;event.preventDefault();event.stopPropagation();this.choose.value=id;this.size.value=this.state.gear[id].width;card.style.zIndex=String(++this.z);handle.focus({preventScroll:true});const start=this.state.gear[id];this.drag={id,pointer:event.pointerId,x:event.clientX,y:event.clientY,left:start.x,top:start.y,scrollX:this.scroller.scrollLeft,scrollY:this.scroller.scrollTop};handle.setPointerCapture(event.pointerId);});
   handle.addEventListener('pointermove',event=>{if(!this.drag||this.drag.pointer!==event.pointerId)return;event.preventDefault();event.stopPropagation();const p=this.state.gear[id],z=this.state.zoom;p.x=limit(this.drag.left+(event.clientX-this.drag.x+this.scroller.scrollLeft-this.drag.scrollX)/z,0,10000,0);p.y=limit(this.drag.top+(event.clientY-this.drag.y+this.scroller.scrollTop-this.drag.scrollY)/z,0,10000,0);this.paint();});
   const finish=event=>{if(this.drag?.pointer!==event.pointerId)return;this.drag=null;this.save();};handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);
   handle.addEventListener('keydown',event=>{const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];if(!delta)return;event.preventDefault();event.stopPropagation();const p=this.state.gear[id],step=event.shiftKey?40:8;p.x=limit(p.x+delta[0]*step,0,10000,0);p.y=limit(p.y+delta[1]*step,0,10000,0);this.paint();this.save();});
  }
  this.defaults();this.observer=new ResizeObserver(()=>{for(const f of this.frames){f.width=f.root.offsetWidth||f.width;f.height=f.root.offsetHeight||f.height;}this.paint();});for(const f of this.frames)this.observer.observe(f.root);this.dialog.addEventListener('close',()=>this.close(),{once:true});this.paint();close.focus();
 }
 defaults(){
  const gear=this.state.gear,gap=24,header=44/this.state.zoom;
  const frame=id=>this.frames.find(f=>f.id===id);
  let x=20;
  for(const id of ['deckA','mixer','deckB']){
   if(!frame(id))continue;
   if(!gear[id])gear[id]={x,y:20,width:300};
   x+=gear[id].width+gap;
  }
  // Only fill missing positions; opening an existing custom layout never moves it.
  let previous='mixer';
  for(const id of ['efx','rmx','djs','ignite']){
   const f=frame(id),above=frame(previous),p=gear[previous];
   if(!f||!above||!p)continue;
   if(!gear[id])gear[id]={x:Math.max(0,p.x+(p.width-300)/2),y:p.y+above.height*p.width/above.width+header+gap,width:300};
   previous=id;
  }
  this.size.value=gear[this.choose.value]?.width||320;
 }
 paint(){if(!this.opened)return;const z=this.state.zoom;let width=0,height=0;for(const f of this.frames){const p=this.state.gear[f.id];if(!p)continue;const scale=p.width/f.width*z,bodyHeight=f.height*scale;f.card.style.left=p.x*z+'px';f.card.style.top=p.y*z+'px';f.card.style.width=p.width*z+'px';f.card.style.height=bodyHeight+44+'px';f.content.style.transform=`scale(${scale})`;f.content.style.width=f.width+'px';f.content.style.height=f.height+'px';width=Math.max(width,(p.x+p.width)*z+30);height=Math.max(height,p.y*z+bodyHeight+80);}this.canvas.style.width=Math.max(width,this.scroller.clientWidth)+'px';this.canvas.style.height=Math.max(height,this.scroller.clientHeight)+'px';}
 focus(id){const f=this.frames.find(f=>f.id===id);if(!f)return;this.size.value=this.state.gear[id].width;f.card.style.zIndex=String(++this.z);f.card.scrollIntoView({block:'center',inline:'center'});f.handle.focus({preventScroll:true});}
 close(){if(!this.opened)return;this.opened=false;this.drag=null;this.observer?.disconnect();for(const f of this.frames)f.home.replaceWith(f.root);this.frames=[];this.toolbarHome.replaceWith(this.toolbar);this.dialog.remove();this.app.mobile.show(this.previousView);dispatchEvent(new Event('resize'));}
}
