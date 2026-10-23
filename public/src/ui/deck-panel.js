// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Independently implemented player surface. Hardware terms are functional labels.
import {el,createButton,createKnob,createRotary,createSlider,midiHandle} from './controls.js';
import {formatBpm,formatClock} from '../core/units.js';
import {AUTO_CUE_LEVELS,QUANTIZE_BEATS,PLAY_MODES,PLAYER_NUMBERS,DUPLICATION_TARGETS,MIDI_CHANNELS,AUTO_STANDBY_SETTINGS,HOT_CUE_AUTO_LOAD_SETTINGS} from '../core/deck.js';
import {HOT_CUE_COLOR_SETTINGS} from '../core/hotcues.js';
import {VINYL_SPEED_ADJUST_MODES} from '../core/transport.js';
import {BEAT_JUMP_SIZES} from '../core/beatjump.js';
import {invalidate} from './redraw.js';
import {arrangePlayer} from './hardware-layout.js';
import {fitScale} from './fit.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const cycle=(list,v,d=1)=>list[(Math.max(0,list.indexOf(v))+d+list.length)%list.length];
const words=s=>String(s??'').replaceAll('_',' ');
export function translateScreen(text,language='en'){return String(text??'');}
export class DeckPanel {
 constructor(deck,engine,{onFocus=()=>{}}={}){
  Object.assign(this,{deck,engine,onFocus,jogAngle:0,screenStack:['WAVE'],cursor:0,utilityLevel:0,utilityCursor:[0,0,0],selectorMode:'ZOOM',zoom:1,meterMode:'PHASE',browseFontSize:'MEDIUM',historyMenu:false,historyMenuCursor:0,playlistLevel:0,playlistFolder:null,filterText:'',filterEditing:false,filterTab:'BPM',alphabetMode:false,shortcutLevel:0,shortcutCursor:[0,0],slipFlashing:true,onAirDisplay:true,jogRingBrightness:2,jogRingIndicator:true,lcdBrightness:3,jogLcdBrightness:3,screenSaver:true,waveColor:'RGB',wavePosition:'CENTER',language:'en',regions:[],message:'',messageUntil:0,displayScale:1,padPressed:new Set()});
  this.root=el('section','deck');this.root.dataset.midiScope='deck'+deck.id;this.root.setAttribute('aria-label','Deck '+deck.id);this.root.addEventListener('pointerdown',()=>{this.onFocus(deck.id);this.noteInteraction();});this.build();
 }
 get screen(){return this.screenStack.at(-1)||'WAVE';}
 get deviceColor(){return this.deck.deviceColor;}
 set deviceColor(v){this.deck.setDeviceColor(v);}
 openScreen(name){if(this.screen!==name)this.screenStack.push(name);if(name==='UTILITY'){this.utilityLevel=0;this.utilityCursor=[0,0,0];}this.render();}
 openSearchScreen(){this.openScreen('SEARCH');this.focusSearch();}
 closeScreens(){this.screenStack=['WAVE'];this.historyMenu=false;this.render();}
 topLevel(){this.closeScreens();}
 back(){if(this.screen==='PLAYLIST'&&this.playlistLevel){this.playlistLevel=0;this.cursor=0;}else if(this.screen==='UTILITY'&&this.utilityLevel>0)this.utilityLevel--;else if(this.historyMenu)this.historyMenu=false;else if(this.screenStack.length>1)this.screenStack.pop();this.render();}
 build(){
  const d=this.deck,head=el('header','player-heading');head.append(el('strong','','m3DS ai'),el('span','','MULTI PLAYER · CDJ-3000 · '+d.id));this.root.append(head);
  const top=el('div','player-top');this.root.append(top);
  this.sourceButton=this.button(top,'SOURCE',()=>this.openScreen('SOURCE'),'source-key');
  this.browseButton=this.button(top,'BROWSE',()=>this.openScreen('BROWSE'),'screen-key');
  this.libraryButtons={};for(const name of ['PLAYLIST','TAG LIST','INFO','SHORTCUT'])this.libraryButtons[name]=this.button(top,name,()=>this.openScreen(name),'screen-key');
  this.utilityButton=this.hold(top,'MENU',()=>this.menuShortPress(),()=>this.menuHold(),'screen-key');
  this.backButton=this.button(top,'BACK',()=>this.back(),'screen-key');this.button(top,'PERFORMANCE',()=>this.openPerformance(),'screen-key');
  const screenArea=el('div','player-screen-area');this.display=el('canvas','deck-display display-canvas');this.display.width=960;this.display.height=540;this.display.setAttribute('aria-label','Deck display');screenArea.append(this.display);this.displayCtx=this.display.getContext('2d');this.root.append(screenArea);
  this.display.addEventListener('pointerdown',e=>{const b=this.display.getBoundingClientRect(),x=(e.clientX-b.left)*960/b.width,y=(e.clientY-b.top)*540/b.height;const r=this.regions.findLast(r=>x>=r.x&&y>=r.y&&x<=r.x+r.w&&y<=r.y+r.h);if(r){e.preventDefault();this.activateRegion(r);}});
  this.searchInput=el('input','deck-search');this.searchInput.placeholder='Search music';this.searchInput.setAttribute('aria-label','Search tracks');this.searchInput.addEventListener('input',()=>this.runSearch(this.searchInput.value));screenArea.append(this.searchInput);
  this.filterInput=el('input','deck-filter');this.filterInput.setAttribute('aria-label','Track filter');this.filterInput.addEventListener('change',()=>this.runFilter(this.filterInput.value));screenArea.append(this.filterInput);
  const browse=el('div','player-browser');this.root.append(browse);this.selector=createRotary({label:'BROWSE',onTurn:n=>this.turnSelector(n),onPress:()=>this.selectorPress()});browse.append(this.selector.root);
  this.button(browse,'TRACK FILTER',()=>this.openScreen('TRACK FILTER'));this.button(browse,'SEARCH',()=>this.openSearchScreen());this.button(browse,'TAG TRACK',()=>d.toggleTag());
  const load=el('label','load-label','LOAD A TRACK');this.loadLabel=load;this.fileInput=el('input');this.fileInput.type='file';this.fileInput.accept='audio/*,.aiff,.aif,.flac,.m4a';this.fileInput.multiple=true;this.fileInput.hidden=true;load.append(this.fileInput);browse.append(load);
  const previewLabel=el('label','','Preview (s) ');this.previewPosition=el('input');this.previewPosition.type='number';this.previewPosition.min='0';this.previewPosition.step='.1';this.previewPosition.value='0';this.previewPosition.style.width='100px';this.previewPosition.setAttribute('aria-label','Touch preview position (seconds)');previewLabel.append(this.previewPosition);browse.append(previewLabel);this.touchCueButton=el('button','','HOLD TOUCH CUE');this.touchCueButton.type='button';this.touchCueButton.dataset.control='touch-cue';this.touchCueButton.setAttribute('aria-label','Hold touch cue');this.touchCueButton.setAttribute('aria-pressed','false');this.touchCueButton.style.touchAction='none';browse.append(this.touchCueButton);
  let previewHeld=false;const previewDown=()=>{if(previewHeld||!d.loaded)return;previewHeld=true;this.touchCueButton.setAttribute('aria-pressed','true');this.onTouchCue?.(Number(this.previewPosition.value)||0);};const previewUp=()=>{if(!previewHeld)return;previewHeld=false;this.touchCueButton.setAttribute('aria-pressed','false');this.onReleaseTouchCue?.();};this.touchCueButton.addEventListener('pointerdown',e=>{e.preventDefault();this.touchCueButton.focus();this.touchCueButton.setPointerCapture(e.pointerId);previewDown();});for(const type of ['pointerup','pointercancel','lostpointercapture','blur'])this.touchCueButton.addEventListener(type,previewUp);this.touchCueButton.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();previewDown();}});this.touchCueButton.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();previewUp();}});window.addEventListener('blur',previewUp);document.addEventListener('visibilitychange',()=>{if(document.hidden)previewUp();});
  const pads=el('div','hot-cues');this.root.append(pads);this.hotCueButtons=Array.from({length:8},(_,i)=>{const b=createButton({label:String.fromCharCode(65+i),className:'cue-pad',onDown:()=>this.hotCuePadDown(i),onUp:()=>d.hotCueUp()});pads.append(b.root);return b;});
  const looping=el('div','player-loop');this.root.append(looping);this.loopButtons={};for(const [name,fn]of [['IN',()=>d.loopIn()],['OUT',()=>d.loopOut()],['RELOOP / EXIT',()=>d.loops.active?d.exitLoop():d.reloop()],['4 BEAT',()=>d.fourBeatLoopButton()],['8 BEAT',()=>d.eightBeatLoopButton()],['1/2X',()=>d.halveLoop()],['2X',()=>d.doubleLoop()],['MEMORY',()=>d.saveMemoryCue()],['CALL −',()=>d.callMemoryCue(-1)],['CALL +',()=>d.callMemoryCue(1)]])this.loopButtons[name]=this.button(looping,name,fn);
  this.callDeleteButton=this.hold(looping,'CALL / DELETE',()=>this.callDeleteTap(),()=>{this.callDeleteHeld=true;d.beginHotCueCall();});
  const body=el('div','player-performance');this.root.append(body);const transport=el('div','player-transport');body.append(transport);this.transportButtons={};
  this.transportButtons.cue=createButton({label:'CUE',className:'transport-cue',onDown:()=>d.cueDown(),onUp:()=>d.cueUp()});transport.append(this.transportButtons.cue.root);
  this.transportButtons.play=this.button(transport,'PLAY / PAUSE',()=>this.pressPlay(),'transport-play');
  this.button(transport,'TRACK −',()=>d.trackSearch(-1));this.button(transport,'TRACK +',()=>d.trackSearch(1));
  this.button(transport,'SEARCH −',()=>d.search(-1));this.button(transport,'SEARCH +',()=>d.search(1));
  this.button(transport,'BEAT JUMP −',()=>d.beatJump(-1));this.button(transport,'BEAT JUMP +',()=>d.beatJump(1));
  this.jog=el('div','jog jog-mappable');this.jog.setAttribute('role','slider');this.jog.tabIndex=0;this.jog.setAttribute('aria-label','Jog wheel');this.jogSpin=el('canvas','jog-spin');this.jogFace=el('canvas','jog-face');this.jogSpin.width=this.jogSpin.height=360;this.jogFace.width=this.jogFace.height=360;this.jog.append(this.jogSpin,this.jogFace);body.append(this.jog);this.jogCtx=this.jogFace.getContext('2d');
  let pointer=null,last=0;this.jog.addEventListener('pointerdown',e=>{e.preventDefault();this.jog.setPointerCapture(e.pointerId);pointer=e.pointerId;last=e.clientX;d.touchJog();});this.jog.addEventListener('pointermove',e=>{if(e.pointerId!==pointer)return;const dx=e.clientX-last;last=e.clientX;d.rotateJog(dx/(360*fitScale()));});const release=()=>{pointer=null;d.releaseJog();};this.jog.addEventListener('pointerup',release);this.jog.addEventListener('pointercancel',release);this.jog.addEventListener('wheel',e=>{e.preventDefault();d.rotateJog(e.deltaY/1800);},{passive:false});this.jog.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){d.rotateJog(e.key==='ArrowLeft'?-.01:.01);e.preventDefault();}});midiHandle(this.jog,{kind:'jog',label:'JOG',nudge:n=>d.rotateJog(n/100),press:()=>d.touchJog(),release:()=>d.releaseJog()});
  const pitch=el('div','player-pitch');body.append(pitch);this.syncButton=this.button(pitch,'BEAT SYNC',()=>this.onSync?.(d.id));this.masterButton=this.button(pitch,'MASTER',()=>this.onMaster?.(d.id),'master-key');this.keySyncButton=this.button(pitch,'KEY SYNC',()=>this.onKeySync?.(d.id));this.rangeButton=this.button(pitch,'TEMPO RANGE',()=>d.cycleTempoRange());this.masterTempoButton=this.button(pitch,'MASTER TEMPO',()=>d.setMasterTempo(!d.tempo.masterTempo));this.tempoResetButton=this.button(pitch,'TEMPO RESET',()=>d.tempoReset());this.tempoFader=createSlider({min:-1,max:1,value:0,start:14,travel:270,center:true,onInput:v=>d.setTempoSlider(v)});pitch.append(this.tempoFader.root);
  const bottom=el('div','player-options');this.root.append(bottom);this.button(bottom,'QUANTIZE',()=>d.setQuantize(!d.quantize));this.button(bottom,'SLIP',()=>d.toggleSlip());this.button(bottom,'VINYL',()=>d.toggleJogMode());this.button(bottom,'REVERSE',()=>d.toggleReverse());this.button(bottom,'TIME MODE',()=>d.toggleTimeMode());this.autoCueButton=this.button(bottom,'AUTO CUE',()=>{d.toggleAutoCue();this.note('AUTO CUE '+(d.autoCue?'ON':'OFF')+' · '+d.autoCueLevel);});this.vinylKnob=createKnob({label:'VINYL SPEED',min:0,max:4,value:d.vinylSpeedAdjust||0,onInput:v=>d.setVinylSpeedAdjust(v)});this.tensionKnob=createKnob({label:'JOG ADJUST',value:d.jogTension||.5,onInput:v=>d.setJogTension(v)});bottom.append(this.vinylKnob.root,this.tensionKnob.root);this.status=el('div','player-status');this.status.setAttribute('role','status');this.root.append(this.status);
  this.root.append(el('div','hardware-model','m3DS ai · MULTI PLAYER     CDJ-3000'));
  arrangePlayer(this);
  this.render();
 }
 button(parent,label,fn,className=''){const b=createButton({label,className,onClick:()=>{fn();this.noteInteraction();this.render();}});parent.append(b.root);return b;}
 hold(parent,label,tap,held,className=''){let timer,wasHeld;const b=createButton({label,className,onDown:()=>{wasHeld=false;timer=setTimeout(()=>{wasHeld=true;held();this.render();},1000);},onUp:()=>{clearTimeout(timer);if(!wasHeld)tap();else if(this.callDeleteHeld){this.callDeleteHeld=false;this.deck.endHotCueCall();}this.render();}});parent.append(b.root);return b;}
 pressPlay(){if(!this.deck.loaded){this.onPlayEmpty?.();return;}this.deck.togglePlay();if(this.deck.playing)this.rememberTrack();}
 rememberTrack(){this.deck.recordHistory();}
 noteInteraction(){this.lastInteraction=performance.now();this.deck.noteUse();invalidate();}
 note(text){this.message=String(text);this.messageUntil=performance.now()+5000;this.status.textContent=this.message;}
 showIngest(value={}){this.note(value.message||value.name||'Reading local music…');}
 menuShortPress(){if(this.screen==='UTILITY')this.closeScreens();else if(this.screen==='HISTORY')this.historyMenu=!this.historyMenu;else this.openScreen('HISTORY');}
 menuDown(){this._menuAt=performance.now();}
 menuUp(){performance.now()-this._menuAt>=1000?this.menuHold():this.menuShortPress();}
 menuHold(){this.openScreen('UTILITY');}
 utilityButtonPress(){this.menuShortPress();}
 backButtonUp(){this.back();}
 media(){return this.deck.media;}
 browseEntries(){return this.deck.browseEntries();}
 browseIndex(){return this.cursor;}
 setBrowseCursor(n){this.cursor=clamp(n,0,Math.max(0,this.activeList().length-1));}
 runSearch(q){this.filterText=q;this.deck.searchTracks(q);if(this.screen!=='SEARCH')this.openScreen('SEARCH');this.cursor=0;this.render();}
 runFilter(q){this.filterText=q;this.openScreen('TRACK FILTER');this.render();}
 focusSearch(){this.searchInput.hidden=false;this.searchInput.focus();}
 playlists(){return this.deck.playlists;}
 currentPlaylist(){return this.deck.currentPlaylist;}
 taggedEntries(){return this.deck.taggedEntries;}
 historyEntries(){return this.deck.historyEntries;}
 isPlayed(e){return this.deck.isPlayed(e);}
 isTagged(e){return this.deck.taggedEntries.some(x=>x.id===e.id);}
 activeList(){if(this.screen==='HISTORY')return this.historyEntries();if(this.screen==='TAG LIST')return this.taggedEntries();if(this.screen==='TRACK FILTER')return this.deck.filteredEntries();if(this.screen==='PLAYLIST')return this.playlistLevel?this.deck.playlistEntries():this.playlists();return this.browseEntries();}
 highlightedEntry(){return this.activeList()[this.cursor];}
 mediaHighlightedEntry(){return this.highlightedEntry();}
 loadLockOn(){return !!this.deck.loadLock;}
 setLoadLock(on){this.deck.setLoadLock(on);}
 loadRefused(){if(this.deck.loadLockRefuses()){this.note('LOAD LOCK: pause the deck before loading');return true;}return false;}
 async loadEntry(entry){if(!entry||this.loadRefused(entry))return false;if(this.onFileEntry){const result=await this.onFileEntry(entry);if(result!==false){this.closeScreens();this.onTrackInstalled?.();return result;}}const out=await this.deck.loadEntry(entry);this.closeScreens();return out;}
 loadListEntry(entry){return this.loadEntry(entry);}
 confirmBrowse(){if(this.screen==='PLAYLIST'&&!this.playlistLevel){const entry=this.highlightedEntry();if(entry){this.deck.selectPlaylist(entry.id);this.playlistLevel=1;this.cursor=0;this.render();}return;}return this.loadEntry(this.highlightedEntry());}
 confirmListRow(){return this.confirmBrowse();}
 turnSelector(n){if(this.historyMenu){this.historyMenuCursor=Math.max(0,Math.min(1,this.historyMenuCursor+n));}else if(this.screen==='UTILITY')this.turnUtility(n);else if(this.screen==='SHORTCUT')this.turnShortcut(n);else if(this.screen==='WAVE')this.setZoom(this.zoom+n);else this.setBrowseCursor(this.cursor+n);this.render();}
 moveCursor(n){this.turnSelector(n);}
 selectorPress(){if(this.historyMenu){if(this.historyMenuCursor===0)this.deleteSelectedHistory();else this.deleteAllHistory();this.historyMenu=false;}else if(this.screen==='UTILITY')this.activateUtility();else if(this.screen==='SHORTCUT')this.activateShortcut();else if(this.screen==='WAVE')this.toggleSelectorMode();else this.confirmBrowse();this.render();}
 setZoom(v){this.zoom=clamp(v,1,16);}
 toggleSelectorMode(){this.selectorMode=this.selectorMode==='ZOOM'?'BEAT JUMP':'ZOOM';}
 hotCuePadDown(i){if(this.callDeleteHeld)this.deck.clearHotCue(i);else this.deck.hotCueDown(i);this.render();}
 callDeleteTap(){this.deck.beginHotCueCall();this.deck.endHotCueCall();}
 startBeatLoop(n){this.deck.startAutoLoop(n);}
 needleTo(t){this.deck.seek(t);}
 masterTrack(){return this.getMasterDeck?.()?.track||null;}
 keyMatches(){return this.deck.keyMatches(this.masterTrack());}
 activeLoop(){return this.deck.loops.active;}
 utilityCategories(){return ['DJ SETTING','LCD','INDICATOR','PRO DJ LINK','SYSTEM'];}
 utilityItemsFor(category){
  const d=this.deck,boolean=['OFF','ON'];const item=(label,values,get,set)=>({label,values,current:String(get()),set});
  const bool=(label,key)=>item(label,boolean,()=>this[key]?'ON':'OFF',v=>this[key]=v==='ON');
  const vals=(label,key,values)=>item(label,values.map(String),()=>this[key],v=>this[key]=typeof this[key]==='number'?Number(v):v);
  const di=(label,values,get,set)=>item(label,values.map(String),get,set);
  return [
   [di('LOAD LOCK',['UNLOCK','LOCK'],()=>d.loadLock?'LOCK':'UNLOCK',v=>d.setLoadLock(v==='LOCK')),di('QUANTIZE BEAT VALUE',['1/8','1/4','1/2','1'],()=>({'0.125':'1/8','0.25':'1/4','0.5':'1/2','1':'1'})[d.quantizeBeats]||'1',v=>d.setQuantizeBeats(v.includes('/')?1/Number(v.split('/')[1]):Number(v))),di('BEAT JUMP BEAT VALUE',BEAT_JUMP_SIZES,()=>d.beatJumpState.beats,v=>d.setBeatJumpSize(Number(v))),di('HOT CUE AUTO LOAD',HOT_CUE_AUTO_LOAD_SETTINGS,()=>d.hotCueAutoLoad,v=>d.setHotCueAutoLoad(v)),di('HOT CUE COLOR',HOT_CUE_COLOR_SETTINGS,()=>d.cues.colorSetting||'OFF',v=>d.cues.setColorSetting?.(v)),di('AUTO CUE LEVEL',AUTO_CUE_LEVELS,()=>d.autoCueLevel,v=>d.setAutoCueLevel(v)),di('VINYL SPEED ADJUST',VINYL_SPEED_ADJUST_MODES,()=>d.playhead.vinylSpeedAdjustMode,v=>d.setVinylSpeedAdjustMode(v)),di('PLAY MODE',PLAY_MODES,()=>d.playMode,v=>d.setPlayMode(v))],
   [vals('LCD BRIGHTNESS','lcdBrightness',[1,2,3,4,5]),vals('JOG LCD BRIGHTNESS','jogLcdBrightness',[1,2,3,4,5]),di('LANGUAGE',['ENGLISH','BAHASA INDONESIA'],()=>this.language==='id'?'BAHASA INDONESIA':'ENGLISH',v=>this.setLanguage(v==='BAHASA INDONESIA'?'id':'en')),bool('SCREEN SAVER','screenSaver'),di('TOUCH DISPLAY CALIBRATION',[],()=>'--',()=>this.note('Browser pointer calibration is automatic'))],
   [bool('SLIP FLASHING','slipFlashing'),bool('ON AIR DISPLAY','onAirDisplay'),vals('JOG RING BRIGHTNESS','jogRingBrightness',['OFF',1,2]),bool('JOG RING INDICATOR','jogRingIndicator')],
   [di('PLAYER No.',PLAYER_NUMBERS,()=>d.playerNumber,v=>d.setPlayerNumber(v)),di('DUPLICATION',DUPLICATION_TARGETS,()=>d.duplication,v=>d.setDuplication(v)),di('MIDI CHANNEL',MIDI_CHANNELS,()=>d.midiChannel,v=>d.setMidiChannel(Number(v))),di('LINK (BROWSER)',['OFF','TABS','MY DEVICES'],()=>this.onLinkState?.()||'OFF',v=>this.onLinkSet?.(v)),di('MIDI MAP (EXTRA)',boolean,()=>this.onMidiMapState?.()?'ON':'OFF',v=>this.onMidiMapSet?.(v==='ON'))],
   [di('AUTO STANDBY',AUTO_STANDBY_SETTINGS,()=>d.autoStandby,v=>d.setAutoStandby(v)),di('OUTPUT ATT.',['−12dB','−9dB','−6dB','−3dB','0dB'],()=>this.outputAtt||'0dB',v=>this.outputAtt=v),di('HISTORY NAME',[],()=>'HISTORY',()=>{}),di('DEFAULT',[],()=>'RESTORE',()=>this.restoreUtilityDefaults())]
  ][category]||[];
 }
 utilityItems(){return this.utilityItemsFor(this.utilityCursor[0]);}
 turnUtility(n){const k=this.utilityLevel;if(k===0)this.utilityCursor[0]=clamp(this.utilityCursor[0]+n,0,4);else if(k===1)this.utilityCursor[1]=clamp(this.utilityCursor[1]+n,0,this.utilityItems().length-1);else{const i=this.utilityItems()[this.utilityCursor[1]];if(i?.values.length){this.utilityCursor[2]=(this.utilityCursor[2]+n+i.values.length)%i.values.length;this.setUtilityOption(this.utilityCursor[2]);}}}
 setUtilityCategory(i){this.utilityCursor=[i,0,0];this.utilityLevel=1;}
 activateUtility(){if(this.utilityLevel===0){this.utilityLevel=1;this.utilityCursor[1]=0;}else if(this.utilityLevel===1){const item=this.utilityItems()[this.utilityCursor[1]];if(item?.values.length){this.utilityLevel=2;this.utilityCursor[2]=Math.max(0,item.values.indexOf(String(item.current)));}else item?.set?.();}else this.utilityLevel=1;}
 setUtilityOption(i){const item=this.utilityItems()[this.utilityCursor[1]];item?.set?.(item.values[i]);this.noteInteraction();}
 setLanguage(v){this.language=v;this.onLanguage?.(v);}
 restoreUtilityDefaults(){Object.assign(this,{lcdBrightness:3,jogLcdBrightness:3,slipFlashing:true,onAirDisplay:true,jogRingBrightness:2,jogRingIndicator:true,screenSaver:true});}
 displaySettings(){return Object.fromEntries(['lcdBrightness','jogLcdBrightness','slipFlashing','onAirDisplay','jogRingBrightness','jogRingIndicator','screenSaver','waveColor','wavePosition','language'].map(k=>[k,this[k]]));}
 savedDisplaySettings(){return this.displaySettings();}
 applyDisplaySettings(v={}){for(const k of Object.keys(this.displaySettings()))if(k in v)this[k]=v[k];this.render();}
 saveMySettings(){this.deck.saveSettings();}
 loadMySettings(){this.deck.loadSettings();}
 shortcutItems(){return[{label:'WAVEFORM COLOR',values:['RGB','BLUE'],current:this.waveColor,set:v=>this.waveColor=v},{label:'WAVEFORM POSITION',values:['CENTER','LEFT'],current:this.wavePosition,set:v=>this.wavePosition=v}];}
 turnShortcut(n){this.shortcutCursor[0]=clamp(this.shortcutCursor[0]+n,0,this.shortcutItems().length-1);}
 activateShortcut(){const item=this.shortcutItems()[this.shortcutCursor[0]];item.set(cycle(item.values,item.current));}
 region(id,x,y,w,h,payload){this.regions.push({id,x,y,w,h,payload});}
 activateRegion(r){if(r.id==='row'){if(r.payload.list==='UTILITY'){const n=r.payload.index;if(this.utilityLevel===0){this.setUtilityCategory(n);}else if(this.utilityLevel===1){this.utilityCursor[1]=n;this.activateUtility();}else{this.utilityCursor[2]=n;this.setUtilityOption(n);}}else{this.cursor=r.payload.index;this.confirmBrowse();}}else if(r.id==='needle')this.needleTo(r.payload);this.render();}
 regionAt(x,y){return this.regions.findLast(r=>x>=r.x&&y>=r.y&&x<=r.x+r.w&&y<=r.y+r.h);}
 render(){if(!this.displayCtx)return;this.searchInput.hidden=this.screen!=='SEARCH';this.filterInput.hidden=this.screen!=='TRACK FILTER';this.drawDisplay();this.drawJog();this.transportButtons.play.setLed(this.deck.playing);this.autoCueButton.setLed(this.deck.autoCue);this.autoCueButton.root.setAttribute('aria-pressed',String(this.deck.autoCue));this.autoCueButton.root.title='Auto Cue '+(this.deck.autoCue?'ON':'OFF')+' · '+this.deck.autoCueLevel;this.syncButton.setLed(this.deck.syncOn);this.masterButton.setLed(this.deck.master);this.masterTempoButton.setLed(this.deck.tempo.masterTempo);for(let i=0;i<8;i++)this.hotCueButtons[i].setLed(this.deck.cues.at(i)!=null);if(this.messageUntil<performance.now())this.status.textContent=this.deck.loaded?(this.deck.track.name||'Track loaded'):'Load your own music';}
 measureLayout(){}
 drawDisplay(){const c=this.displayCtx,d=this.deck;this.regions=[];c.fillStyle='#091921';c.fillRect(0,0,960,540);c.font='bold 22px system-ui';c.fillStyle='#7ee8ef';c.fillText(this.screen+' · DECK '+d.id,20,34);c.font='18px system-ui';c.fillStyle='#f3f6fa';
  if(this.screen==='UTILITY'){const rows=this.utilityLevel===0?this.utilityCategories():this.utilityLevel===1?this.utilityItems().map(i=>i.label+'  '+i.current):(this.utilityItems()[this.utilityCursor[1]]?.values||[]);const cursor=this.utilityCursor[this.utilityLevel];const first=Math.max(0,Math.min(rows.length-9,cursor-4));for(let i=first;i<Math.min(rows.length,first+9);i++){const y=65+(i-first)*45;if(i===cursor){c.fillStyle='#245d73';c.fillRect(12,y-23,936,30);}c.fillStyle='#eef6fa';c.fillText(String(rows[i]),28,y);this.region('row',12,y-23,936,30,{list:'UTILITY',index:i});}return;}
  if(this.screen==='WAVE'){this.drawPlayerWave();return;}

  const list=this.activeList();if(!list.length)c.fillText(this.screen==='SOURCE'?'LOCAL FILES · load audio from your device':'No entries available',24,100);const first=Math.max(0,Math.min(list.length-9,this.cursor-4));for(let i=first;i<Math.min(list.length,first+9);i++){const y=88+(i-first)*42;if(i===this.cursor){c.fillStyle='#245d73';c.fillRect(12,y-24,936,32);}c.fillStyle='#eef6fa';c.fillText(String(list[i].name||list[i].title||'Untitled').slice(0,66),26,y);this.region('row',12,y-24,936,32,{list:this.screen,index:i});}if(this.historyMenu){c.fillStyle='#163a4b';c.fillRect(450,100,490,180);c.fillStyle='white';c.fillText('DELETE SELECTED HISTORY',470,145);c.fillText('DELETE ALL HISTORY',470,190);}
 }
 drawPlayerWave(){
  const c=this.displayCtx,d=this.deck,duration=d.trackSeconds||1;
  c.fillStyle='#060a10';c.fillRect(0,0,960,540);
  c.fillStyle='#152332';c.fillRect(0,0,960,37);c.fillStyle='#6cbcff';c.fillRect(0,0,5,37);
  c.font='bold 14px Arial';c.fillStyle='#bcc9d8';c.fillText('LOCAL AUDIO',19,24);c.fillText('PLAYER '+d.id,824,24);
  c.font='bold 21px Arial';c.fillStyle='#e5ebf4';c.fillText(String(d.track?.name||'NO TRACK').slice(0,64),23,78);
  c.font='14px Arial';c.fillStyle='#7b8b9e';c.fillText(d.loaded?'LOCAL FILE  ·  '+(d.playing?'PLAYING':'PAUSED'):'LOAD A TRACK — DRAG FILES HERE OR PRESS LOAD',23,112);
  c.strokeStyle='#1d2937';c.lineWidth=1;c.beginPath();c.moveTo(20,245);c.lineTo(940,245);c.stroke();
  const peaks=d.track?.waveform?.overview?.all||d.track?.peaks;
  if(peaks?.length){c.strokeStyle='#8babc4';c.beginPath();for(let x=0;x<920;x++){let p=peaks[Math.floor(x*peaks.length/920)];if(Array.isArray(p))p=Math.max(Math.abs(p[0]),Math.abs(p[1]));const height=clamp(Math.abs(Number(p)||0)*68,1,72);c.moveTo(x+20,245-height);c.lineTo(x+20,245+height);}c.stroke();}
  if(d.loaded){const x=20+920*clamp(d.position/duration,0,1);c.fillStyle='#e6a150';c.fillRect(x,175,2,150);}
  for(let i=0;i<8;i++){const at=d.cues.at(i);if(at!=null){const x=20+920*at/duration;c.fillStyle='#65bd9b';c.fillRect(x,320,3,15);c.font='13px Arial';c.fillText(String.fromCharCode(65+i),x+5,332);}}
  c.fillStyle='#8897aa';c.font='13px Arial';c.fillText(d.timeMode==='REMAIN'?'REMAIN':'TIME',24,367);c.fillText('TEMPO',591,367);c.fillText('BPM',811,367);
  c.fillStyle='#e1e7ef';c.font='40px monospace';c.fillText(formatClock(d.timeMode==='REMAIN'?(d.remaining||0):d.position),22,412);
  c.font='30px monospace';c.fillText((d.tempo.tempoPercent>=0?'+':'')+d.tempo.tempoPercent.toFixed(2)+'%',579,408);c.fillStyle='#e5b662';c.fillText(formatBpm(d.bpm),789,408);
  c.font='13px Arial';c.fillStyle='#71879f';c.fillText('KEY '+(d.track?.keyName||d.track?.key||'—')+'   ·   '+(d.quantize?'QUANTIZE':'FREE')+'   ·   '+(d.autoCue?'AUTO CUE':'CUE'),24,432);
  for(let n=0;n<92;n++)this.region('needle',20+n*10,185,10,180,n/92*duration);
  this.drawDetailWave();
 }
 drawDetailWave(){
  const c=this.displayCtx,d=this.deck,w=d.track?.waveform;if(!w?.detail?.all?.length)return;const duration=d.trackSeconds||1,span=Math.max(.25,(d.beatSeconds||.5)*32/this.zoom),start=Math.max(0,d.position-span/2),center=480;
  c.fillStyle='#102932';c.fillRect(20,438,920,88);
  const layers=this.waveColor==='RGB'?[['low','#397fff'],['mid','#ffaf55'],['high','#e2f3fc']]:[['all','#66baff']];
  for(const [band,color]of layers){const peaks=w.detail[band];if(!peaks?.length)continue;c.strokeStyle=color;c.beginPath();for(let x=0;x<920;x++){const seconds=start+x/920*span,index=Math.floor(seconds/duration*peaks.length),height=Math.min(40,(peaks[index]||0)*36);c.moveTo(x+20,center-height);c.lineTo(x+20,center+height);}c.stroke();}
  const beat=d.beatSeconds;if(beat>0){c.strokeStyle='#54707b';for(let at=Math.ceil((start-d.grid.offset)/beat)*beat+d.grid.offset;at<start+span;at+=beat){const x=20+(at-start)/span*920;c.beginPath();c.moveTo(x,438);c.lineTo(x,526);c.stroke();}}
  c.fillStyle='#ffbc6c';c.fillRect(20+(d.position-start)/span*920,438,2,88);
 }

 drawJog(){const c=this.jogCtx;if(!c)return;const d=this.deck;c.clearRect(0,0,360,360);c.fillStyle='#0c1017';c.beginPath();c.arc(180,180,176,0,Math.PI*2);c.fill();c.strokeStyle='#718397';c.lineWidth=13;c.beginPath();c.arc(180,180,154,0,Math.PI*2);c.stroke();c.strokeStyle='#2389e0';c.lineWidth=14;c.beginPath();c.arc(180,180,154,Math.PI*.7,Math.PI*1.35);c.stroke();c.strokeStyle='#d8dce2';c.lineWidth=3;c.beginPath();c.arc(180,180,130,0,Math.PI*2);c.stroke();c.fillStyle='#d6dde7';c.textAlign='center';c.font='bold 23px Arial';c.fillText(d.playing?'PLAY':'CUE',180,166);c.font='18px monospace';c.fillText(formatClock(d.position),180,201);c.textAlign='left';}

 deleteSelectedHistory(){const entry=this.highlightedEntry();if(entry)this.deck.media.deleteHistory(entry.id);this.cursor=0;this.render();}
 deleteAllHistory(){this.deck.clearHistory();this.cursor=0;this.render();}
 tagHighlightedTrack(){const e=this.highlightedEntry();if(e)this.deck.tagTrack(e.id);this.render();}
 removeHighlightedTag(){const e=this.highlightedEntry();if(e)this.deck.untagTrack(e.id);this.render();}
 removeAllTagged(){this.deck.clearTagList();this.render();}
 createPlaylistFromTagList(){return this.deck.createPlaylistFromTags();}
 createPlaylistFromPanel(){return this.deck.createPlaylistFromList(this.activeList());}
 setPlayerNumber(v){return this.deck.setPlayerNumber(v);}
 setDuplication(v){return this.deck.setDuplication(v);}
 setMidiChannel(v){return this.deck.setMidiChannel(v);}
 setAutoStandby(v){return this.deck.setAutoStandby(v);}
 playerNumber(){return this.deck.playerNumber;}
 duplication(){return this.deck.duplication;}
 midiChannel(){return this.deck.midiChannel;}
 autoStandby(){return this.deck.autoStandby;}
 hotCueAutoLoad(){return this.deck.hotCueAutoLoad;}
 setHotCueAutoLoad(v){return this.deck.setHotCueAutoLoad(v);}
 cycleLoadLock(){this.deck.setLoadLock(!this.deck.loadLock);}
 cycleHotCueAutoLoad(){this.deck.setHotCueAutoLoad(cycle(HOT_CUE_AUTO_LOAD_SETTINGS,this.deck.hotCueAutoLoad));}
 callMemory(n=1){return this.deck.callMemoryCue(n);}
 deleteMemory(){return this.deck.deleteMemoryCue();}
 beatJumpDown(n){return this.deck.beatJump(n);}
 beatLoopDown(n){return this.deck.slipBeatLoopDown(n);}
 releaseRegion(){this.deck.slipBeatLoopUp();this.deck.releaseTouchCue();}
 setAlphabet(on){this.alphabetMode=!!on;this.deck.setAlphabetJump(on);}
 jumpToLetter(letter){this.deck.alphabetJumpTo(letter);this.cursor=this.deck.media.cursorIn(this.activeList());this.render();}
 filterConditions(){return this.deck.filterConditions;}
 filterOn(){return this.deck.filterOn;}
 filterEntries(){return this.deck.filteredEntries();}
 setFilterConditions(v){return this.deck.setFilter(v);}
 resetFilterConditions(){this.deck.resetFilter();this.render();}
 nudgeFilterBpm(n){this.deck.nudgeFilterBpm(n);this.render();}
 setFilterRange(n){this.deck.setFilterRange(n);this.render();}
 filterFromMaster(){this.deck.filterFromMaster(this.masterTrack());this.render();}
 openFilterEditor(){this.openPerformance('BROWSE');}
 openPerformance(selected='GRID'){
  const d=this.deck,box=el('dialog','sampler-dialog player-performance-dialog');box.setAttribute('aria-label','Deck '+d.id+' performance settings');const head=el('header','player-dialog-head');head.append(el('h2','','DECK '+d.id+' · PERFORMANCE'));const close=el('button','','DONE');close.type='button';close.onclick=()=>box.close();head.append(close);box.append(head);const nav=el('nav','player-dialog-tabs'),body=el('div','player-dialog-body');box.append(nav,body);box.addEventListener('close',()=>box.remove());for(const name of ['GRID','KEY','LOOP / CUE','BROWSE','DISPLAY','INFO']){const b=el('button','',name);b.type='button';b.onclick=()=>paint(name);nav.append(b);}
  const paint=name=>{body.replaceChildren();for(const button of nav.children)button.setAttribute('aria-pressed',String(button.textContent===name));const actions=el('div','player-dialog-actions');body.append(actions);const action=(label,run)=>{const b=el('button','',label);b.type='button';b.onclick=()=>{try{run();invalidate();this.render();}catch(e){this.note(e.message);}};actions.append(b);return b;};const number=(label,value,min,max,step,run)=>{const row=el('label','',label+' '),input=el('input');input.type='number';Object.assign(input,{value:String(value??0),min:String(min),max:String(max),step:String(step)});input.setAttribute('aria-label',label);input.onchange=()=>{const v=Number(input.value);if(Number.isFinite(v)&&v>=min&&v<=max){run(v);invalidate();this.render();}};row.append(input);body.append(row);return input;};const choose=(label,values,value,run)=>{const row=el('label','',label+' '),input=el('select');input.setAttribute('aria-label',label);for(const v of values)input.append(new Option(String(v),String(v)));input.value=String(value);input.onchange=()=>{run(input.value);invalidate();this.render();};row.append(input);body.append(row);return input;};
   if(name==='GRID'){number('Grid BPM',d.grid.bpm,30,400,.01,v=>d.setGridBpm(v));number('Grid offset (seconds)',d.grid.offset,-30,30,.001,v=>d.grid.offset=v);for(const [label,fn]of [['HALF BPM',()=>d.setGridBpm(d.grid.bpm/2)],['DOUBLE BPM',()=>d.setGridBpm(d.grid.bpm*2)],['GRID −1 BEAT',()=>d.shiftGridBeats(-1)],['GRID +1 BEAT',()=>d.shiftGridBeats(1)],['GRID −1 BAR',()=>d.shiftGridBars(-1)],['GRID +1 BAR',()=>d.shiftGridBars(1)],['GRID TO CUE',()=>d.snapGridToCue()],['RESET GRID',()=>d.resetGrid()],['TAP TEMPO',()=>d.tapTempo(performance.now()/1000)]])action(label,fn);}
   else if(name==='KEY'){number('Key shift (semitones)',d.tempo.keyShift,-12,12,1,v=>d.setKeyShift(v));action('RESET KEY',()=>d.setKeyShift(0));action('KEY SYNC TO MASTER',()=>this.onKeySync?.());choose('Master tempo',['OFF','ON'],d.tempo.masterTempo?'ON':'OFF',v=>d.setMasterTempo(v==='ON'));}
   else if(name==='LOOP / CUE'){number('Position (seconds)',d.position,0,d.trackSeconds||99999,.01,v=>d.seek(v));number('Beat jump size',d.beatJumpState.beats,.5,64,.5,v=>d.setBeatJumpSize(v));choose('Auto loop (beats)',[.125,.25,.5,1,2,4,8,16,32,64],d.autoLoopBeats,v=>d.startAutoLoop(Number(v)));for(const [label,fn]of [['LOOP IN',()=>d.loopIn()],['LOOP OUT',()=>d.loopOut()],['RELOOP',()=>d.reloop()],['EXIT LOOP',()=>d.exitLoop()],['MEMORY CUE',()=>d.saveMemoryCue()],['PREVIOUS MEMORY',()=>d.callMemoryCue(-1)],['NEXT MEMORY',()=>d.callMemoryCue(1)],['DELETE MEMORY',()=>d.deleteMemoryCue()]])action(label,fn);for(let i=0;i<8;i++){const row=el('div','player-cue-editor'),label=String.fromCharCode(65+i),at=el('input');at.type='number';at.min='0';at.step='.01';at.value=d.cues.at(i)??'';at.setAttribute('aria-label','Hot cue '+label+' seconds');at.onchange=()=>{const t=Number(at.value);if(Number.isFinite(t)&&t>=0&&t<=(d.trackSeconds||0))d.cues.set(i,t);};const clear=el('button','','CLEAR '+label);clear.type='button';clear.onclick=()=>{d.clearHotCue(i);at.value='';};row.append(el('label','',label),at,clear);body.append(row);}}
   else if(name==='BROWSE'){for(const screen of ['SOURCE','BROWSE','PLAYLIST','TAG LIST','HISTORY','TRACK FILTER'])action(screen,()=>{box.close();this.openScreen(screen);});action('TAG SELECTED',()=>this.tagHighlightedTrack());action('REMOVE SELECTED TAG',()=>this.removeHighlightedTag());action('CLEAR TAG LIST',()=>this.removeAllTagged());action('PLAYLIST FROM TAGS',()=>this.createPlaylistFromTagList());action('PLAYLIST FROM LIST',()=>this.createPlaylistFromPanel());action('DELETE HISTORY',()=>this.deleteAllHistory());action('FILTER FROM MASTER',()=>this.filterFromMaster());action('RESET FILTER',()=>this.resetFilterConditions());number('Filter BPM',d.filter.bpm||120,30,400,.1,v=>d.setFilter({bpm:v}));number('Filter BPM range (%)',d.filter.range||6,0,100,1,v=>d.setFilterRange(v));const key=el('input');key.placeholder='Key, e.g. 8A';key.setAttribute('aria-label','Filter key');key.value=d.filter.key||'';key.onchange=()=>d.setFilter({key:key.value||null});body.append(key);choose('Minimum rating',[0,1,2,3,4,5],d.filter.rating||0,v=>d.setFilter({rating:Number(v)||null}));action('APPLY FILTER',()=>{d.applyFilter();box.close();this.openScreen('TRACK FILTER');});}
   else if(name==='DISPLAY'){choose('Waveform color',['RGB','BLUE'],this.waveColor,v=>this.waveColor=v);choose('Waveform position',['CENTER','LEFT'],this.wavePosition,v=>this.wavePosition=v);choose('Jog mode',['VINYL','CDJ'],d.jogMode,v=>d.setJogMode(v));choose('Direction lever',['REV','FWD','SLIP REV'],d.directionLever,v=>d.setDirectionLever(v));choose('Quantize beat',[.125,.25,.5,1],d.quantizeBeats,v=>d.setQuantizeBeats(Number(v)));action('SAVE MY SETTINGS',()=>this.saveMySettings());action('LOAD MY SETTINGS',()=>this.loadMySettings());action('INSTANT DOUBLES',()=>this.onDuplicate?.());}
   else {for(const row of d.unitInfoRows()){body.append(el('h3','',row.label),el('p','',row.value),el('p','',row.note));}}
  };paint(selected);document.body.append(box);box.showModal();close.focus();return box;
 }

}
