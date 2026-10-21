// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Independent sampler/effects integration; audio never enters cloud settings or network requests.
import {Djs1000} from '../core/djs1000.js';
import {RmxIgnite} from '../core/rmx-ignite.js';
import {DjsPanel} from './djs-panel.js';
import {IgnitePanel} from './ignite-panel.js';
import {SamplerRackAudio} from '../audio/sampler-rack-audio.js';
import {LocalSamples} from '../audio/local-samples.js';
import {RigPatch} from '../core/rig-patch.js';
import {MidiClock} from '../core/midi-clock.js';
import {packProject,unpackProject} from '../core/sampler-project.js';
const make=(tag,text='')=>{const n=document.createElement(tag);n.textContent=text;return n;};
function dialog(title){const box=make('dialog');box.className='sampler-dialog';box.setAttribute('aria-label',title);box.append(make('h2',title));const done=make('button','DONE');done.type='button';done.addEventListener('click',()=>box.close());box.addEventListener('close',()=>box.remove());document.body.append(box);box.showModal();return{box,done,finish(){box.append(done);done.focus();}};}
function pickFile(accept,handler){const input=make('input');input.type='file';input.accept=accept;input.hidden=true;input.addEventListener('change',()=>{const file=input.files[0];if(file)handler(file);input.remove();},{once:true});input.addEventListener('cancel',()=>input.remove(),{once:true});document.body.append(input);input.click();}
function download(data,name){const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));const a=make('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function mount(app){
 const now=()=>app.engine.ctx?.currentTime||0,djs=new Djs1000({now}),ignite=new RmxIgnite({now});
 try{const raw=JSON.parse(localStorage.getItem('cdj:djs1000:settings')||'null');if(raw)djs.load(raw.project||raw);}catch{}
 try{const saved=await new LocalSamples().get('project:djs');if(saved?.project)djs.load(saved.project);}catch{}
 try{const raw=JSON.parse(localStorage.getItem('cdj:ignite:settings')||'null');if(raw)ignite.load(raw);}catch{}
 const note=make('div');note.className='sampler-view-note';note.setAttribute('role','status');const status=text=>note.textContent=text;
 const patch=new RigPatch(app,djs,ignite);
 const audio=new SamplerRackAudio(app,djs,ignite,status);const wake=()=>{if(!audio.promise)status('Starting audio…');audio.ensure().then(()=>{if(note.textContent==='Starting audio…')status('Audio ready');}).catch(e=>status(e.message));};
 const browse=(unit,index)=>pickFile('audio/*',async file=>{try{await audio.load(file,unit,index());djsPanel.render();ignitePanel.render();}catch(e){status(e.message);}});
 const project=()=>{const d=dialog('Local sampler project');const name=make('input');name.value=djs.name;name.setAttribute('aria-label','Project name');name.addEventListener('change',()=>djs.name=name.value.slice(0,80));d.box.append(name);
  const save=make('button','SAVE ON THIS DEVICE');save.addEventListener('click',async()=>{try{await audio.store.put({id:'project:djs',project:djs.settings()});status('Project saved on this device.');}catch(e){status(e.message);}});d.box.append(save);
  const exp=make('button','EXPORT PROJECT WITH SAMPLES');exp.addEventListener('click',async()=>{try{await audio.ensure();download(packProject(djs.settings(),audio.samples),djs.name.replace(/[^a-z0-9_-]/gi,'_')+'.m3djs.json');}catch(e){status(e.message);}});d.box.append(exp);
  const load=make('button','IMPORT PROJECT');load.addEventListener('click',()=>pickFile('.json,.m3djs',async file=>{try{const {project,samples}=unpackProject(JSON.parse(await file.text()));const check=new Djs1000();check.load(project);await audio.ensure();for(const sample of samples){await audio.store.put(sample);audio.install(sample.id,sample.planes,sample.rate,'djs');}djs.load(project);djsPanel.render();status('Project and samples imported locally.');d.box.close();}catch(e){status(e.message);}}));d.box.append(load);d.finish();
 };
 const utility=unit=>{const d=dialog(unit==='djs'?'Sampler settings':'IGNITE settings');d.box.append(make('p','Audio files stay in this browser. Save a project file to move sampler audio to another device.'));
  if(unit==='djs'){const label=make('label','MIDI output '),select=make('select');select.setAttribute('aria-label','Sampler MIDI output');const fill=()=>{select.replaceChildren(new Option('OFF',''));for(const p of app.efxLink?.access?.outputs?.values()||[])select.append(new Option(p.name,p.name));select.value=djs.midiPort||'';};fill();select.addEventListener('change',()=>djs.midiPort=select.value);label.append(select);d.box.append(label);const connect=make('button','CONNECT MIDI');connect.disabled=!navigator.requestMIDIAccess;if(connect.disabled)d.box.append(make('p','Web MIDI is unavailable in this browser.'));connect.addEventListener('click',async()=>{try{app.efxLink.access=await navigator.requestMIDIAccess({sysex:false});fill();}catch(e){status('MIDI permission was not granted.');}});d.box.append(connect);}
  else{const previewLabel=make('label','Audition selections on headphone cue A '),preview=make('input');preview.type='checkbox';preview.checked=ignite.preview;preview.addEventListener('change',()=>ignite.preview=preview.checked);previewLabel.append(preview);d.box.append(previewLabel);const mode=make('select');mode.setAttribute('aria-label','Selected sample playback mode');mode.append(new Option('ONE SHOT','oneshot'),new Option('LOOP','loop'));mode.value=ignite.slots[ignite.selected].mode;mode.addEventListener('change',()=>ignite.assign(ignite.selected,{mode:mode.value}));d.box.append(make('p','Selected sample slot'),mode);}
  d.finish();
 };
 const djsPanel=new DjsPanel(djs,{ensure:()=>audio.ensure(),wake,browse:()=>browse('djs',()=>djs.selected),project,utility:()=>utility('djs')});
 const ignitePanel=new IgnitePanel(ignite,{wake,browse:()=>browse('ignite',()=>ignite.selected),utility:()=>utility('ignite')});
 for(const panel of [djsPanel,ignitePanel]){panel.root.addEventListener('pointerdown',wake,true);panel.root.addEventListener('click',wake,true);}
 const routing=make('div');routing.className='sampler-route';const routeText=make('span'),route=make('button','ENABLE MIXER INSERT');route.addEventListener('click',()=>app.rig.mixer.setInsert(true));routing.append(routeText,route);ignitePanel.root.append(routing);
 const djsRouting=make('div');djsRouting.className='sampler-route';const djsRouteText=make('span'),djsRoute=make('button','PATCH CH3 TO LINE');djsRoute.addEventListener('click',()=>app.rig.mixer.channels[2].setInputSource('LINE'));djsRouting.append(djsRouteText,djsRoute);djsPanel.root.append(djsRouting);
 const patchViews=[];for(const panel of [djsPanel.root,ignitePanel.root,document.querySelector('.efx1000'),document.querySelector('.rmx1000')].filter(Boolean)){const row=make('div');row.className='rig-patch';const text=make('span'),connect=make('button','CONNECT FULL RIG');connect.type='button';connect.dataset.control='connect-full-rig';connect.addEventListener('click',()=>{patch.connect();wake();status('Full rig connected. Load a deck or use the sampler pads.');});const on=make('button','POWER ON FULL RIG'),off=make('button','POWER OFF');on.type=off.type='button';on.dataset.control='power-on-rig';off.dataset.control='power-off-rig';on.addEventListener('click',async()=>{try{await audio.ensure();await app.engine.ctx.resume();status('Full rig powered on.');}catch(e){status(e.message);}});off.addEventListener('click',async()=>{app.rig.stopAll();djs.stop();ignite.release(true);audio.midi?.stop();if(app.engine.ctx)await app.engine.ctx.suspend();status('Full rig powered off.');});row.append(text,on,off,connect);panel.append(row);patchViews.push(text);}
 const channel=app.rig.mixer.channels[2];if(channel.inputSource==='DIGITAL')channel.setInputSource('LINE');
 const preferences=()=>{const {slots,...fx}=ignite.settings();return{version:1,djs:{bpm:djs.bpm,quantize:djs.quantize,syncOn:djs.syncOn,midiPort:djs.midiPort||'',stripMode:djs.stripMode},ignite:fx};};
 const applyPreferences=data=>{if(!data||data.version!==1)return false;try{const s=data.djs||{};if(Number.isFinite(s.bpm))djs.setBpm(s.bpm);if('quantize'in s)djs.quantize=!!s.quantize;if('syncOn'in s)djs.syncOn=!!s.syncOn;if(typeof s.midiPort==='string')djs.midiPort=s.midiPort.slice(0,200);if(['PITCH','REPEAT'].includes(s.stripMode))djs.stripMode=s.stripMode;if(data.ignite){const local=ignite.settings();ignite.load({...local,...data.ignite,version:1,slots:local.slots});}return true;}catch{return false;}};
 app.samplerRack={djs,ignite,audio,patch,preferences,applyPreferences,views:{djs:djsPanel.root,ignite:ignitePanel.root},panels:{djs:djsPanel,ignite:ignitePanel},status};
 for(const [name,panel] of [['djs',djsPanel],['ignite',ignitePanel]])panel.root.addEventListener('click',event=>{if(event.target.closest('[data-control^="phone-"]'))requestAnimationFrame(()=>app.mobile.show(name));});
 if(window.__samplerSettingsPending){applyPreferences(window.__samplerSettingsPending);delete window.__samplerSettingsPending;}
 const stage=document.getElementById('stage');stage.append(djsPanel.root,ignitePanel.root);djsPanel.root.append(note);
 const layout=()=>{const was=document.body.classList.contains('sampler-landscape'),land=innerWidth<=900&&innerHeight<=500;document.body.classList.toggle('sampler-landscape',land);document.documentElement.style.setProperty('--sampler-foot-h',`${document.querySelector('footer')?.getBoundingClientRect().height||0}px`);if(land||was)requestAnimationFrame(()=>app.mobile.show(app.mobile.current));};addEventListener('resize',layout);layout();
 const bar=document.querySelector('.view-switch');for(const [view,label]of[['djs','PADS'],['ignite','IGNITE']]){const b=make('button',label);b.type='button';b.dataset.view=view;b.setAttribute('aria-pressed','false');b.addEventListener('click',()=>app.mobile.show(view));bar.append(b);}
 const midiClock=new MidiClock({getBpm:()=>djs.bpm});let midiPort=null,midiRunning=false;
 let lastSave=0,lastDjs='',lastIgnite='',lastSyncBpm=0;const tick=()=>{
  try{audio.update();patch.tick();for(const text of patchViews)text.textContent=patch.describe();const output=[...(app.efxLink?.access?.outputs?.values()||[])].find(p=>p.name===djs.midiPort)||null;if(output!==midiPort){midiPort=output;midiClock.setPort(output?{name:output.name,send:(bytes,time)=>output.send(bytes,time)}:null);midiRunning=false;}const shouldClock=!!(output&&djs.master&&djs.playing);midiClock.enabled=shouldClock;if(shouldClock!==midiRunning){if(shouldClock)midiClock.start();else midiClock.stop();midiRunning=shouldClock;}if(midiRunning)midiClock.tick();const ctx=app.engine.ctx;if(audio.ready&&ctx){const master=app.rig.masterDeck;const bpm=master?.bpm;
    const grid=app.engine.gridState();const phase=grid.available&&master?.playing?grid.beatPhase:undefined;djs.syncWaiting=djs.syncOn&&!Number.isFinite(phase);
    if(djs.syncOn&&djs.syncSource!=='MIDI'&&bpm)djs.followClock(bpm,phase,ctx.currentTime);if(!djs.syncOn)djs.externalPhase=null;
    const samplerSend=app.rig.mixer.insert.sendChannel==='CH3';const fxBpm=samplerSend?djs.bpm:bpm,fxPhase=samplerSend&&djs.playing?((djs.clock.beatAt(ctx.currentTime)%1)+1)%1:phase;if(samplerSend)app.efx?.feedAutoBpm(djs.bpm);ignite.feed(fxBpm,fxPhase,ctx.currentTime);djs.tick(ctx.currentTime,ctx.currentTime+0.1);ignite.tick(ctx.currentTime,ctx.currentTime+0.1);
   }
   djsPanel.render();ignitePanel.render();const m=app.rig.mixer;const inserted=typeof m.insertOn==='function'?m.insertOn():m.insertOn;const returns=m.channels.some(c=>c.inputSource==='RETURN'&&c.fader>0);
   routeText.textContent=inserted||returns?'Mixer return enabled':'Sampler needs INSERT or a channel set to RETURN';route.hidden=!!(inserted||returns);djsRouteText.textContent=channel.inputSource==='LINE'?'Sampler → CH3 LINE':`CH3 is set to ${channel.inputSource}; choose LINE to hear pads`;djsRoute.hidden=channel.inputSource==='LINE';
   if(performance.now()-lastSave>750){lastSave=performance.now();const ds=JSON.stringify(djs.settings()),ig=JSON.stringify(ignite.settings());if(ds!==lastDjs){lastDjs=ds;audio.store.put({id:'project:djs',project:djs.settings()}).catch(e=>status('Local project save failed: '+e.message));if(ds.length<3000000)try{localStorage.setItem('cdj:djs1000:settings',ds);}catch{}}if(ig!==lastIgnite){lastIgnite=ig;try{localStorage.setItem('cdj:ignite:settings',ig);}catch(e){status('Local settings save failed: '+e.message);}}}
  }catch(e){status(e.message);}
 };
 setInterval(tick,40);tick();
}
async function boot(){for(let i=0;i<500;i++){if(window.__cdj?.mobile&&window.__cdj?.engine){await mount(window.__cdj);return;}await new Promise(r=>setTimeout(r,20));}}
boot().catch(error=>{const note=make('div','Sampler could not start: '+error.message);note.className='sampler-view-note';document.body.append(note);});
