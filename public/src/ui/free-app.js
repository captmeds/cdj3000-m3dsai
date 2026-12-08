// Copyright (c) 2026 M3DS AI. All rights reserved.
import {createClassicBooth} from './classic-booth.js';
import {attachWorkspaceNavigation} from './workspace-navigation.js';
import {attachSheetFocus} from './dialog-focus.js';
// Free player has no recording, sampler, external FX, cloud or multiplayer coordinator.
import {requireBootToken} from '../core/guard.js';
import {Rig} from '../core/rig.js';
import {AudioEngine} from '../audio/engine.js';
import {DeckPanel} from './deck-panel.js';
import {MixerPanel} from './mixer-panel.js';
import {MidiSettings,MidiOut} from '../core/midi.js';
import {attachFit} from './fit.js';
import {attachMobile} from './mobile.js';
import {watchAccess} from './access-session.js';
const $=s=>document.querySelector(s);
async function start(){
 const boot=await requireBootToken();if(boot.local){const response=await fetch('/api/boot',{cache:'no-store'});if(!response.ok)throw Error('Sign in required');Object.assign(boot,await response.json());}if(!boot.access||boot.access.full){location.replace('/');return;}
 const rig=new Rig(),engine=new AudioEngine(rig),panels=new Map(),stage=$('#stage'),midiSettings=new MidiSettings();
 engine.access=boot.access;
 const app={rig,engine,access:boot.access,deckPanels:panels};let focus='A';const setFocus=id=>focus=id;
 const session=watchAccess(app,boot.access);app.session=session;
 async function powerOn(){session.assert();await engine.unlock();await engine.init();session.assert();await engine.ctx.resume();return true;}
 app.powerOn=powerOn;
 for(const deck of rig.decks){const panel=new DeckPanel(deck,engine,{onFocus:setFocus});panels.set(deck.id,panel);panel.onSync=()=>rig.toggleSync(deck.id);panel.onMaster=()=>rig.setMaster(deck.id);panel.onKeySync=()=>deck.keySyncTo(rig.masterDeck?.track);panel.getMasterDeck=()=>rig.masterDeck;panel.onPlayEmpty=()=>panel.fileInput.click();panel.onInsertMedia=()=>panel.fileInput.click();panel.fileInput.addEventListener('change',async()=>{try{const file=panel.fileInput.files[0];if(!file)return;await powerOn();await engine.loadFile(deck.id,file,{name:file.name});panel.closeScreens();}catch(e){panel.note(e.message);}});}
 const mixerPanel=new MixerPanel(rig.mixer,rig,engine,midiSettings,new MidiOut({settings:midiSettings}));app.mixerPanel=mixerPanel;engine.attachSettings(mixerPanel.settings);
 const center=document.createElement('div');center.className='rig-centre';center.append(mixerPanel.root);stage.append(panels.get('A').root,center,panels.get('B').root);
 const classic=createClassicBooth(stage);
 const parts={booth:classic.frame,A:panels.get('A').root,B:panels.get('B').root,mixer:mixerPanel.root};const fit=attachFit(stage);const viewPart=name=>parts[name]||null;
 const viewFit={...fit,showView(part){classic.setActive(part===classic.frame);if(part){const viewport=stage.closest('.rig-scroll');if(viewport){viewport.style.top='0px';viewport.style.bottom='0px';}}stage.classList.toggle('single-view',!!part&&part!==classic.frame);for(const node of [...stage.children,...center.children])node.classList.toggle('view-active',node===part||!!part&&node.contains(part));fit.showView(part);}};
 app.mobile=attachMobile({rig,deckPanels:panels,fit:viewFit,viewPart,setFocus,order:['booth','A','mixer','B']});
 for(const b of document.querySelectorAll('[data-view]')){if(!['all','booth','A','B','mixer'].includes(b.dataset.view)){b.disabled=true;b.title='Full membership required';}else b.onclick=()=>app.mobile.show(b.dataset.view);}
 // Disable every platform action; local file loading and built-in player/mixer controls remain.
 for(const b of document.querySelectorAll('.view-switch button:not([data-view]),.header-meta button,.header-meta label')){b.inert=true;if('disabled'in b)b.disabled=true;b.title='Full membership required';}
 for(const id of ['rec-toggle','mp-toggle','rbx-toggle','midimap-toggle','audio-toggle']){const b=$('#'+id);if(b){b.disabled=true;b.title='Full membership required';}}
 for(const b of document.querySelectorAll('.deck button'))if(['PERFORMANCE','PLAYLIST','SHORTCUT'].includes(b.textContent.trim())){b.disabled=true;b.title='Full membership required';}
 for(const p of panels.values()){p.onLinkSet=()=>false;p.onMidiMapSet=()=>false;p.onDuplicate=()=>false;}
 const power=document.createElement('button');power.type='button';power.textContent='MASTER ON';power.dataset.control='power-on-rig';power.onclick=()=>powerOn().catch(e=>{$('#status').textContent=e.message;});$('.view-switch').prepend(power);
 const off=document.createElement('button');off.type='button';off.textContent='MASTER OFF';off.dataset.control='power-off-rig';off.onclick=()=>{for(const d of rig.decks)d.playhead.pause();engine.ctx?.suspend();};$('.view-switch').prepend(off);
 // Block advanced mixer actions, including MIDI/link and microphone capture.
 mixerPanel.micButton.root.disabled=true; // The restored face labels this physical key ON.
 for(const b of mixerPanel.root.querySelectorAll('button'))if(['MIDI','MIDI START','MIDI STOP','LINK','EFX MIDI / FADER','MY SETTINGS FILE','MIC ON','UTILITY'].includes(b.textContent.trim()))b.disabled=true;
 await engine.init();if(engine.ctx.state==='running')await engine.ctx.suspend();window.__cdj=app;document.body.dataset.access='free';app.navigation=attachWorkspaceNavigation(app,()=>panels.get(focus)?.fileInput.click());attachSheetFocus();app.mobile.show('booth');
 let last=null;function frame(){const time=engine.ctx.currentTime,dt=engine.ctx.state==='running'&&last!==null?Math.max(0,time-last):0;last=engine.ctx.state==='running'?time:null;rig.advance(dt);engine.update(dt,time);for(const p of panels.values())p.render();mixerPanel.render();requestAnimationFrame(frame);}requestAnimationFrame(frame);
 window.addEventListener('keydown',e=>{if(e.target.closest?.('input,select,textarea,button,a[href],summary,[role=button],[role=slider],[contenteditable],dialog,[role=dialog]'))return;if(e.code==='Space'){e.preventDefault();powerOn().then(()=>rig.deck(focus).togglePlay());}});
}
start().catch(e=>{const n=$('#status');if(n)n.textContent='Unable to start: '+e.message;});
