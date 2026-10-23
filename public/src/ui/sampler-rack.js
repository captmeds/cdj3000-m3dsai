// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Independent sampler/effects integration; audio never enters cloud settings or network requests.
import {setText,setAttr} from './controls.js';
import {Djs1000} from '../core/djs1000.js';
import {RmxIgnite} from '../core/rmx-ignite.js';
import {DjsPanel} from './djs-panel.js';
import {IgnitePanel} from './ignite-panel.js';
import {SamplerRackAudio} from '../audio/sampler-rack-audio.js';
import {LocalSamples} from '../audio/local-samples.js';
import {samplerTools} from './sampler-tools.js';
import {fxBankTools} from './fx-bank-tools.js';
import {GearWorkspace} from './gear-workspace.js';
import {rigTools} from './rig-tools.js';
import {SamplerMaster} from '../core/sampler-master.js';
import {RigPatch} from '../core/rig-patch.js';
import {MidiClock} from '../core/midi-clock.js';
import {IgniteMidi} from '../core/ignite-midi.js';
import {igniteBrowse} from './ignite-browse.js';
import {IGNITE_TUNES} from '../core/rmx-ignite.js';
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
 const master=new SamplerMaster(app,djs,status);
 const tools=samplerTools(djs,audio,status);
 const banks=await fxBankTools({app,ignite,audio,status,dialog,pickFile,download});
 const browse=(unit,index)=>pickFile('audio/*',async file=>{try{await audio.load(file,unit,index());djsPanel.render();ignitePanel.render();}catch(e){status(e.message);}});
 const project=()=>{const d=dialog('Local sampler project');const name=make('input');name.value=djs.name;name.setAttribute('aria-label','Project name');name.addEventListener('change',()=>djs.name=name.value.slice(0,80));d.box.append(name);
  const save=make('button','SAVE ON THIS DEVICE');save.addEventListener('click',async()=>{try{await audio.store.put({id:'project:djs',project:djs.settings()});status('Project saved on this device.');}catch(e){status(e.message);}});d.box.append(save);
  const exp=make('button','EXPORT PROJECT WITH SAMPLES');exp.addEventListener('click',async()=>{try{await audio.ensure();download(packProject(djs.settings(),audio.samples),djs.name.replace(/[^a-z0-9_-]/gi,'_')+'.m3djs.json');}catch(e){status(e.message);}});d.box.append(exp);
  const load=make('button','IMPORT PROJECT');load.addEventListener('click',()=>pickFile('.json,.m3djs',async file=>{try{const {project,samples}=unpackProject(JSON.parse(await file.text()));const check=new Djs1000();check.load(project);await audio.ensure();for(const sample of samples){await audio.store.put(sample);audio.install(sample.id,sample.planes,sample.rate,'djs');}djs.load(project);djsPanel.render();status('Project and samples imported locally.');d.box.close();}catch(e){status(e.message);}}));d.box.append(load);d.finish();
 };
 const igniteUtility=box=>{const u=ignite.utility;box.append(make('h3','UTILITY'));
  const pick=(label,key,choices)=>{const l=make('label',label+' '),sel=make('select');sel.setAttribute('aria-label','IGNITE '+label);sel.dataset.utility=key;for(const [v,t] of choices)sel.append(new Option(t,String(v)));sel.value=String(u[key]);sel.addEventListener('change',()=>{const raw=sel.value,v=raw==='true'?true:raw==='false'?false:/^\d+$/.test(raw)?Number(raw):raw;ignite.setUtility(key,v);ignitePanel.render();});l.append(sel);box.append(l);return sel;};
  const onOff=[['false','OFF'],['true','ON']];
  pick('MIXER DELAY SYNC','mixerDelaySync',onOff);
  pick('AUTO REF. PLAYER','reference',[[0,'OFF'],...[1,2,3,4,5,6].map(n=>[n,n>2?n+' (not in this rig)':String(n)])]);
  pick('ANALOG OUT TUNE','analogTune',IGNITE_TUNES.map(t=>[t,t]));
  pick('INPUT MONO/STEREO','monoIn',[['false','STEREO'],['true','MONO']]);
  pick('OUTPUT MONO/STEREO','monoOut',[['false','STEREO'],['true','MONO']]);
  pick('BRIGHTNESS DISPLAY','display',[1,2,3,4,5,'WHITE'].map(v=>[v,String(v)]));
  pick('BRIGHTNESS INDICATOR','led',[1,2,3].map(v=>[v,String(v)]));
  pick('MIDI CH','midiChannel',Array.from({length:16},(_,i)=>[i+1,String(i+1)]));
  pick('POWER MANAGEMENT','powerManagement',onOff);
  const ports=kind=>[['','OFF'],...[...(app.efxLink?.access?.[kind]?.values()||[])].map(p=>[p.name,p.name])];
  let inSel=pick('MIDI INPUT (clock, pads, rolls)','midiIn',ports('inputs')),outSel=pick('MIDI OUTPUT (timing clock)','midiOut',ports('outputs'));
  const connect=make('button','CONNECT MIDI');connect.type='button';connect.disabled=!navigator.requestMIDIAccess;connect.addEventListener('click',async()=>{try{app.efxLink.access=await navigator.requestMIDIAccess({sysex:false});for(const [sel,kind] of [[inSel,'inputs'],[outSel,'outputs']]){sel.replaceChildren(...ports(kind).map(([v,t])=>new Option(t,v)));sel.value=ignite.utility[sel.dataset.utility];}}catch{status('MIDI permission was not granted.');}});box.append(connect);
  box.append(make('p','Browser adaptations: mono, tune and AUTO REF. apply to this effector in the mixer FX loop. MIXER DELAY SYNC and POWER MANAGEMENT are stored only; this browser measures no hardware send/return delay and MASTER OFF powers the rig down. MIDI uses an original M3DS note map (pads A–D notes 36–39, rolls notes 48–57); it is not the manufacturer MIDI message list. Select MIDI tempo to follow an external clock. VERSION: '+(document.querySelector('meta[name=app-version]')?.content||'')+'.'));
 };
 const utility=unit=>{const d=dialog(unit==='djs'?'Sampler settings':'IGNITE settings');d.box.append(make('p','Audio files stay in this browser. Save a project file to move sampler audio to another device.'));
  if(unit==='djs'){for(const[key,label]of [['track','TRACK PARAMETERS / LFO / MIDI'],['performance','PERFORMANCE EFFECTS'],['setup','TEMPO / INPUT / MIDI SETUP'],['scene','SCENE MANAGER'],['render','RENDER PATTERN WAV']]){const button=make('button',label);button.addEventListener('click',()=>{d.box.close();tools[key]();});d.box.append(button);}const record=make('button','START LIVE SAMPLE INTO SELECTED TRACK');record.addEventListener('click',()=>audio.capture().catch(e=>status(e.message)));const stop=make('button','STOP LIVE SAMPLE');stop.addEventListener('click',()=>audio.stopCapture());d.box.append(record,stop);const label=make('label','MIDI output '),select=make('select');select.setAttribute('aria-label','Sampler MIDI output');const fill=()=>{select.replaceChildren(new Option('OFF',''));for(const p of app.efxLink?.access?.outputs?.values()||[])select.append(new Option(p.name,p.name));select.value=djs.midiPort||'';};fill();select.addEventListener('change',()=>djs.midiPort=select.value);label.append(select);d.box.append(label);const connect=make('button','CONNECT MIDI');connect.disabled=!navigator.requestMIDIAccess;if(connect.disabled)d.box.append(make('p','Web MIDI is unavailable in this browser.'));connect.addEventListener('click',async()=>{try{app.efxLink.access=await navigator.requestMIDIAccess({sysex:false});fill();}catch(e){status('MIDI permission was not granted.');}});d.box.append(connect);}
  else{const previewLabel=make('label','Audition selections on headphone cue A '),preview=make('input');preview.type='checkbox';preview.checked=ignite.preview;preview.addEventListener('change',()=>ignite.preview=preview.checked);previewLabel.append(preview);d.box.append(previewLabel);const mode=make('select');mode.setAttribute('aria-label','Selected sample playback mode');mode.append(new Option('ONE SHOT','oneshot'),new Option('LOOP','loop'));mode.value=ignite.slots[ignite.selected].mode;mode.addEventListener('change',()=>ignite.assign(ignite.selected,{mode:mode.value}));d.box.append(make('p','Selected sample slot'),mode);igniteUtility(d.box);banks.addIgnite(d.box);}
  d.finish();
 };
 const djsPanel=new DjsPanel(djs,{ensure:()=>audio.ensure(),wake,browse:()=>browse('djs',()=>djs.selected),project,master:()=>master.set(!master.enabled),sync:()=>{if(master.enabled)master.set(false);djs.syncOn=!djs.syncOn;},utility:()=>utility('djs')});
 const openIgniteBrowse=igniteBrowse({ignite,audio,status,dialog,pickFile,render:()=>ignitePanel.render()});
 const ignitePanel=new IgnitePanel(ignite,{wake,browse:()=>openIgniteBrowse().catch(e=>status(e.message)),utility:()=>utility('ignite')});
 for(const panel of [djsPanel,ignitePanel]){const wakeControl=event=>{if(!event.target.closest('[data-control=power-off-rig]'))wake();};panel.root.addEventListener('pointerdown',wakeControl,true);panel.root.addEventListener('click',wakeControl,true);}
 const routing=make('div');routing.className='sampler-route';const routeText=make('span'),route=make('button','ENABLE MIXER INSERT');route.addEventListener('click',()=>app.rig.mixer.setInsert(true));routing.append(routeText,route);ignitePanel.root.append(routing);
 const djsRouting=make('div');djsRouting.className='sampler-route';const djsRouteText=make('span'),djsRoute=make('button','PATCH CH3 TO LINE');djsRoute.addEventListener('click',()=>app.rig.mixer.channels[2].setInputSource('LINE'));djsRouting.append(djsRouteText,djsRoute);djsPanel.root.append(djsRouting);
 const toolbar=make('div');toolbar.className='master-rig-controls';toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','Master rig controls');const powerState=make('span');powerState.className='master-rig-state';powerState.setAttribute('role','status');const patchViews=[powerState];
 const controls=new Map();for(const[id,label,action]of[['power-on-rig','MASTER ON',()=>patch.powerOn(audio)],['power-off-rig','MASTER OFF',()=>patch.powerOff(audio)],['connect-full-rig','CONNECT FULL RIG',()=>patch.connect(audio)],['disconnect-full-rig','DISCONNECT RIG',()=>patch.disconnect(audio)]]){const button=make('button',label);button.type='button';button.dataset.control=id;button.addEventListener('click',async()=>{try{await action();}catch(error){status(error.message);}});toolbar.append(button);controls.set(id,button);}toolbar.append(powerState);document.querySelector('footer').prepend(toolbar);
 const blockColdKeys=event=>{if(patch.poweredOff&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.target.closest?.('.master-rig-controls,.sampler-dialog,.gear-workspace-header,.gear-handle,input,textarea,select')&&!['Tab','Escape'].includes(event.key)){event.preventDefault();event.stopImmediatePropagation();}};addEventListener('keydown',blockColdKeys,true);addEventListener('keyup',blockColdKeys,true);
 const syncPower=()=>{if(document.body.classList.contains('rig-powered-off')!==patch.poweredOff)document.body.classList.toggle('rig-powered-off',patch.poweredOff);for(const[id,button]of controls){const active=id==='power-off-rig'?patch.poweredOff:id==='power-on-rig'?(!patch.poweredOff&&app.engine.ctx?.state==='running'):id==='disconnect-full-rig'?patch.disconnected:patch.isConnected();setAttr(button,'aria-pressed',!!active);}for(const root of document.querySelectorAll('.deck,.mixer,.efx1000,.rmx1000,.djs-unit,.ignite-unit'))if(root.inert!==patch.poweredOff)root.inert=patch.poweredOff;};
 const workspace=new GearWorkspace(app,toolbar);const arrange=make('button','ARRANGE GEAR');arrange.type='button';arrange.dataset.control='arrange-gear';arrange.title='Move, resize and save your DJ gear layout';arrange.addEventListener('click',()=>workspace.open());document.querySelector('.view-switch').append(arrange);
 const channel=app.rig.mixer.channels[2];if(channel.inputSource==='DIGITAL')channel.setInputSource('LINE');
 const preferences=()=>{const {slots,...fx}=ignite.settings();return{version:1,djs:{bpm:djs.bpm,quantize:djs.quantize,syncOn:djs.syncOn,midiPort:djs.midiPort||'',stripMode:djs.stripMode},ignite:fx};};
 const applyPreferences=data=>{if(!data||data.version!==1)return false;try{const s=data.djs||{};if(Number.isFinite(s.bpm))djs.setBpm(s.bpm);if('quantize'in s)djs.quantize=!!s.quantize;if('syncOn'in s)djs.syncOn=!!s.syncOn;if(typeof s.midiPort==='string')djs.midiPort=s.midiPort.slice(0,200);if(['PITCH','REPEAT'].includes(s.stripMode))djs.stripMode=s.stripMode;if(data.ignite){const local=ignite.settings();ignite.load({...local,...data.ignite,version:1,slots:local.slots});}return true;}catch{return false;}};
 const igniteMidi=new IgniteMidi(ignite,{audioNow:()=>app.engine.ctx?.currentTime||0,wake}),igniteClock=new MidiClock({getBpm:()=>ignite.bpm});let igniteOut=null;
 const igniteMidiTick=()=>{const access=app.efxLink?.access;const input=ignite.utility.midiIn?[...(access?.inputs?.values()||[])].find(p=>p.name===ignite.utility.midiIn)||null:null;igniteMidi.setInput(input);const output=ignite.utility.midiOut?[...(access?.outputs?.values()||[])].find(p=>p.name===ignite.utility.midiOut)||null:null;if(output!==igniteOut){igniteOut=output;igniteClock.setPort(output);}igniteClock.enabled=!!(output&&!patch.poweredOff&&app.engine.ctx?.state==='running');igniteClock.tick();};
 app.samplerRack={djs,ignite,igniteMidi,audio,patch,master,workspace,banks,preferences,applyPreferences,views:{djs:djsPanel.root,ignite:ignitePanel.root},panels:{djs:djsPanel,ignite:ignitePanel},status};
 await rigTools(app,app.samplerRack,toolbar);
 for(const [name,panel] of [['djs',djsPanel],['ignite',ignitePanel]])panel.root.addEventListener('click',event=>{if(event.target.closest('[data-control^="phone-"]'))requestAnimationFrame(()=>app.mobile.show(name));});
 if(window.__samplerSettingsPending){applyPreferences(window.__samplerSettingsPending);delete window.__samplerSettingsPending;}
 const centre=document.querySelector('#stage .rig-centre');centre.append(djsPanel.root,ignitePanel.root);djsPanel.root.append(note);
 const layout=()=>{const was=document.body.classList.contains('sampler-landscape'),land=innerWidth<=900&&innerHeight<=500;document.body.classList.toggle('sampler-landscape',land);document.documentElement.style.setProperty('--sampler-foot-h',`${document.querySelector('footer')?.getBoundingClientRect().height||0}px`);if(land||was)requestAnimationFrame(()=>app.mobile.show(app.mobile.current));};addEventListener('resize',layout);layout();requestAnimationFrame(()=>dispatchEvent(new Event('resize')));
 const bar=document.querySelector('.view-switch');for(const [view,label]of[['djs','PADS'],['ignite','IGNITE']]){const b=make('button',label);b.type='button';b.dataset.view=view;b.setAttribute('aria-pressed','false');b.addEventListener('click',()=>app.mobile.show(view));bar.append(b);}
 const midiClock=new MidiClock({getBpm:()=>djs.bpm});let midiPort=null,midiRunning=false;
 let lastSave=0,lastDjs='',lastIgnite='',lastSyncBpm=0;const tick=()=>{
  try{audio.update();patch.tick();igniteMidiTick();syncPower();for(const text of patchViews)setText(text,patch.describe());const output=[...(app.efxLink?.access?.outputs?.values()||[])].find(p=>p.name===djs.midiPort)||null;if(output!==midiPort){midiPort=output;midiClock.setPort(output?{name:output.name,send:(bytes,time)=>{if(bytes[0]===0xf8?!djs.midiClockOut:!djs.midiTransport)return;output.send(bytes,time);}}:null);midiRunning=false;}const shouldClock=!!(output&&djs.master&&djs.playing&&app.engine.ctx?.state==='running');midiClock.enabled=shouldClock;if(shouldClock!==midiRunning){if(shouldClock)midiClock.start();else midiClock.stop();midiRunning=shouldClock;}if(midiRunning)midiClock.tick();const ctx=app.engine.ctx;if(audio.ready&&ctx){const leader=app.rig.masterDeck;const bpm=master.enabled?djs.bpm:leader?.bpm;
    const grid=app.engine.gridState();const phase=grid.available&&leader?.playing?grid.beatPhase:undefined;djs.syncWaiting=djs.syncOn&&!Number.isFinite(phase);
    const syncPhase=djs.syncMode==='BAR'&&Number.isFinite(phase)?((Math.round(leader.beat-phase)+phase)%4+4)%4:phase;if(!master.enabled&&djs.syncOn&&djs.syncSource!=='MIDI'&&leader?.playing&&bpm&&Number.isFinite(syncPhase))djs.followClock(bpm,syncPhase,ctx.currentTime);else if(djs.syncSource!=='MIDI'||!djs.syncOn)djs.externalPhase=null;
    const samplerSend=app.rig.mixer.insert.sendChannel==='CH3';const fxBpm=samplerSend?djs.bpm:bpm,fxPhase=samplerSend&&djs.playing?((djs.clock.beatAt(ctx.currentTime)%1)+1)%1:phase;if(samplerSend){app.efx?.feedAutoBpm(djs.bpm);app.rmx?.feedAutoBpm(djs.bpm);}if(!patch.disconnected&&app.rig.mixer.insert.sendChannel!=='MASTER')ignite.feed(fxBpm,fxPhase,ctx.currentTime,app.rig.decks);djs.tick(ctx.currentTime,ctx.currentTime+0.1);ignite.tick(ctx.currentTime,ctx.currentTime+0.1);
   }
   djsPanel.render();ignitePanel.render();const m=app.rig.mixer;const inserted=typeof m.insertOn==='function'?m.insertOn():m.insertOn;const returns=m.channels.some(c=>c.inputSource==='RETURN'&&c.fader>0);
   setText(routeText,inserted||returns?'Mixer return enabled':'Sampler needs INSERT or a channel set to RETURN');if(route.hidden!==!!(inserted||returns))route.hidden=!!(inserted||returns);setText(djsRouteText,channel.inputSource==='LINE'?'Sampler → CH3 LINE':`CH3 is set to ${channel.inputSource}; choose LINE to hear pads`);if(djsRoute.hidden!==(channel.inputSource==='LINE'))djsRoute.hidden=channel.inputSource==='LINE';
   if(performance.now()-lastSave>750){lastSave=performance.now();const ds=JSON.stringify(djs.settings()),ig=JSON.stringify(ignite.settings());if(ds!==lastDjs){lastDjs=ds;audio.store.put({id:'project:djs',project:djs.settings()}).catch(e=>status('Local project save failed: '+e.message));if(ds.length<3000000)try{localStorage.setItem('cdj:djs1000:settings',ds);}catch{}}if(ig!==lastIgnite){lastIgnite=ig;try{localStorage.setItem('cdj:ignite:settings',ig);}catch(e){status('Local settings save failed: '+e.message);}}}
  }catch(e){status(e.message);}
 };
 setInterval(tick,40);tick();
}
async function boot(){for(let i=0;i<500;i++){if(window.__cdj?.mobile&&window.__cdj?.engine){await mount(window.__cdj);return;}await new Promise(r=>setTimeout(r,20));}}
boot().catch(error=>{const note=make('div','Sampler could not start: '+error.message);note.className='sampler-view-note';document.body.append(note);});
