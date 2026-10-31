// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Rewritten player behavior with restored, MIT-noticed historical presentation adapters.
import {el,createButton,createKnob,createRotary,createSlider,midiHandle} from './controls.js';
import {formatBpm,formatClock} from '../core/units.js';
import {AUTO_CUE_LEVELS,QUANTIZE_BEATS,PLAY_MODES,PLAYER_NUMBERS,DUPLICATION_TARGETS,MIDI_CHANNELS,AUTO_STANDBY_SETTINGS,HOT_CUE_AUTO_LOAD_SETTINGS} from '../core/deck.js';
import {HOT_CUE_COLOR_SETTINGS} from '../core/hotcues.js';
import {VINYL_SPEED_ADJUST_MODES} from '../core/transport.js';
import {BEAT_JUMP_SIZES} from '../core/beatjump.js';
import {invalidate} from './redraw.js';
import {restoreDeckFace,paintRestoredJog} from './legacy-deck-face.js';
import {paintRestoredWave} from './legacy-wave-display.js';
import {fitScale} from './fit.js';
import {paintDeckMenu} from './deck-menu-display.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const cycle=(list,v,d=1)=>list[(Math.max(0,list.indexOf(v))+d+list.length)%list.length];
const words=s=>String(s??'').replaceAll('_',' ');
export function translateScreen(text,language='en'){return String(text??'');}
export class DeckPanel {
 constructor(deck,engine,{onFocus=()=>{}}={}){
  Object.assign(this,{deck,engine,onFocus,jogAngle:0,screenStack:['WAVE'],cursor:0,utilityLevel:0,utilityCursor:[0,0,0],selectorMode:'ZOOM',zoom:1,meterMode:'PHASE',browseFontSize:'MEDIUM',historyMenu:false,historyMenuCursor:0,contextMenu:false,contextCursor:0,infoVisible:false,browseSort:'DEFAULT',recentList:false,playlistLevel:0,playlistFolder:null,filterText:'',filterEditing:false,filterTab:'BPM',alphabetMode:false,shortcutLevel:0,shortcutCursor:[0,0],slipFlashing:true,onAirDisplay:true,jogRingBrightness:2,jogRingIndicator:true,lcdBrightness:3,jogLcdBrightness:3,screenSaver:true,waveColor:'RGB',wavePosition:'CENTER',language:'en',regions:[],message:'',messageUntil:0,displayScale:1,padPressed:new Set()});
  this.root=el('section','deck');this.root.dataset.midiScope='deck'+deck.id;this.root.setAttribute('aria-label','Deck '+deck.id);this.root.addEventListener('pointerdown',()=>{this.onFocus(deck.id);this.noteInteraction();});this.build();
 }
 get screen(){return this.screenStack.at(-1)||'WAVE';}
 get deviceColor(){return this.deck.deviceColor;}
 set deviceColor(v){this.deck.setDeviceColor(v);}
 openScreen(name){
  if(this.screen===name&&name==='SHORTCUT'){this.closeScreens();return;}
  if(this.screen!==name){this.screenStack.push(name);this.cursor=0;this.touchSelected=null;this.loadConfirm=false;}
  this.contextMenu=false;this.historyMenu=false;if(name!=='HISTORY')this.recentList=false;
  if(name==='UTILITY'){this.utilityLevel=0;this.utilityCursor=[0,0,0];}
  this.syncBrowseMode();this.render();
 }
 syncBrowseMode(){const mode={'SOURCE':'SOURCE','BROWSE':'TRACKS','TRACK FILTER':'TRACKS','TAG LIST':'TAGLIST','PLAYLIST':'PLAYLIST','SEARCH':'SEARCH','HISTORY':'HISTORY'}[this.screen];if(mode)this.deck.openBrowse(mode);}

 openSearchScreen(){this.openScreen('SEARCH');this.deck.searchTracks(this.searchInput.value);this.render();this.focusSearch();}
 closeScreens(){this.screenStack=['WAVE'];this.historyMenu=false;this.contextMenu=false;this.recentList=false;this.render();}
 topLevel(){this.screenStack=['WAVE','BROWSE'];this.playlistLevel=0;this.cursor=0;this.contextMenu=false;this.historyMenu=false;this.syncBrowseMode();this.render();}
 back(){if(this.contextMenu||this.historyMenu){this.contextMenu=false;this.historyMenu=false;this.render();return;}if(this.screen==='PLAYLIST'&&this.playlistLevel){this.playlistLevel=0;this.cursor=0;}else if(this.screen==='UTILITY'&&this.utilityLevel>0)this.utilityLevel--;else if(this.historyMenu)this.historyMenu=false;else if(this.screenStack.length>1)this.screenStack.pop();this.cursor=0;this.syncBrowseMode();this.render();}
 build(){
  const d=this.deck,head=el('header','player-heading');head.append(el('strong','','m3DS ai'),el('span','','MULTI PLAYER · CDJ-3000 · '+d.id));this.root.append(head);
  const top=el('div','player-top');this.root.append(top);
  this.sourceButton=this.button(top,'SOURCE',()=>this.openScreen('SOURCE'),'source-key');
  this.browseButton=this.button(top,'BROWSE',()=>this.openScreen('BROWSE'),'screen-key');
  this.libraryButtons={};for(const name of ['PLAYLIST','TAG LIST','INFO','SHORTCUT'])this.libraryButtons[name]=this.button(top,name,()=>this.openScreen(name),'screen-key');
  this.utilityButton=this.hold(top,'MENU',()=>this.menuShortPress(),()=>this.menuHold(),'screen-key');
  this.backButton=this.hold(top,'BACK',()=>this.back(),()=>this.topLevel(),'screen-key');this.button(top,'PERFORMANCE',()=>this.openPerformance(),'screen-key');
  const screenArea=el('div','player-screen-area');this.display=el('canvas','deck-display display-canvas');this.display.width=960;this.display.height=540;this.display.setAttribute('aria-label','Deck display');this.display.tabIndex=0;this.display.addEventListener('keydown',e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();this.turnSelector(e.key==='ArrowDown'?1:-1);}else if(e.key==='Enter'){e.preventDefault();e.stopPropagation();this.selectorPress();}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.back();}});screenArea.append(this.display);this.displayCtx=this.display.getContext('2d');this.root.append(screenArea);
  this.display.addEventListener('pointerdown',e=>{const b=this.display.getBoundingClientRect(),x=(e.clientX-b.left)*960/b.width,y=(e.clientY-b.top)*540/b.height;const r=this.regions.findLast(r=>x>=r.x&&y>=r.y&&x<=r.x+r.w&&y<=r.y+r.h);if(r){e.preventDefault();this.activateRegion(r);}});
  this.searchInput=el('input','deck-search');this.searchInput.placeholder='Search music';this.searchInput.setAttribute('aria-label','Search tracks');this.searchInput.addEventListener('input',()=>this.runSearch(this.searchInput.value));screenArea.append(this.searchInput);
  this.filterInput=el('input','deck-filter');this.filterInput.setAttribute('aria-label','Track filter');this.filterInput.addEventListener('change',()=>this.runFilter(this.filterInput.value));screenArea.append(this.filterInput);
  const browse=el('div','player-browser');this.root.append(browse);this.selector=createRotary({label:'BROWSE',onTurn:n=>this.turnSelector(n),onPress:()=>this.selectorPress()});browse.append(this.selector.root);
  this.filterButton=this.hold(browse,'TRACK FILTER',()=>this.toggleTrackFilter(),()=>this.openFilterEditor());this.button(browse,'SEARCH',()=>this.openSearchScreen());this.tagButton=this.hold(browse,'TAG TRACK',()=>this.tagPress(),()=>this.tagRemove());
  const load=el('label','load-label','LOAD A TRACK');this.loadLabel=load;this.fileInput=el('input');this.fileInput.type='file';this.fileInput.accept='audio/*,.aiff,.aif,.flac,.m4a';this.fileInput.multiple=true;this.fileInput.hidden=true;load.append(this.fileInput);browse.append(load);
  const previewLabel=el('label','','Preview (s) ');this.previewPosition=el('input');this.previewPosition.type='number';this.previewPosition.min='0';this.previewPosition.step='.1';this.previewPosition.value='0';this.previewPosition.style.width='100px';this.previewPosition.setAttribute('aria-label','Touch preview position (seconds)');previewLabel.append(this.previewPosition);browse.append(previewLabel);this.touchCueButton=el('button','','HOLD TOUCH CUE');this.touchCueButton.type='button';this.touchCueButton.dataset.control='touch-cue';this.touchCueButton.setAttribute('aria-label','Hold touch cue');this.touchCueButton.setAttribute('aria-pressed','false');this.touchCueButton.style.touchAction='none';browse.append(this.touchCueButton);
  let previewHeld=false;const previewDown=()=>{if(previewHeld||!d.loaded)return;previewHeld=true;this.touchCueButton.setAttribute('aria-pressed','true');this.onTouchCue?.(Number(this.previewPosition.value)||0);};const previewUp=()=>{if(!previewHeld)return;previewHeld=false;this.touchCueButton.setAttribute('aria-pressed','false');this.onReleaseTouchCue?.();};this.touchCueButton.addEventListener('pointerdown',e=>{e.preventDefault();this.touchCueButton.focus();this.touchCueButton.setPointerCapture(e.pointerId);previewDown();});for(const type of ['pointerup','pointercancel','lostpointercapture','blur'])this.touchCueButton.addEventListener(type,previewUp);this.touchCueButton.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();previewDown();}});this.touchCueButton.addEventListener('keyup',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();previewUp();}});window.addEventListener('blur',previewUp);document.addEventListener('visibilitychange',()=>{if(document.hidden)previewUp();});
  const pads=el('div','hot-cues');this.root.append(pads);this.hotCueButtons=Array.from({length:8},(_,i)=>{const b=createButton({label:String.fromCharCode(65+i),className:'cue-pad',onDown:()=>this.hotCuePadDown(i),onUp:()=>d.hotCueUp()});pads.append(b.root);return b;});
  const looping=el('div','player-loop');this.root.append(looping);this.loopButtons={};for(const [name,fn]of [['IN',()=>d.loopIn()],['OUT',()=>d.loopOut()],['RELOOP / EXIT',()=>d.loops.active?d.exitLoop():d.reloop()],['4 BEAT',()=>d.fourBeatLoopButton()],['8 BEAT',()=>d.eightBeatLoopButton()],['1/2X',()=>d.halveLoop()],['2X',()=>d.doubleLoop()],['MEMORY',()=>d.saveMemoryCue()],['CALL −',()=>d.callMemoryCue(-1)],['CALL +',()=>d.callMemoryCue(1)]])this.loopButtons[name]=this.button(looping,name,fn);this.loopButtons['4 BEAT'].root.dataset.breakdown='deck'+d.id+'.loop';
  this.callDeleteButton=this.hold(looping,'CALL / DELETE',()=>this.callDeleteTap(),()=>{this.callDeleteHeld=true;d.beginHotCueCall();});
  const body=el('div','player-performance');this.root.append(body);const transport=el('div','player-transport');body.append(transport);this.transportButtons={};
  this.transportButtons.cue=createButton({label:'CUE',className:'transport-cue',onDown:()=>d.cueDown(),onUp:()=>d.cueUp()});transport.append(this.transportButtons.cue.root);
  this.transportButtons.play=this.button(transport,'PLAY / PAUSE',()=>this.pressPlay(),'transport-play');
  this.button(transport,'TRACK −',()=>d.trackSearch(-1));this.button(transport,'TRACK +',()=>d.trackSearch(1));
  this.button(transport,'SEARCH −',()=>d.search(-1));this.button(transport,'SEARCH +',()=>d.search(1));
  this.button(transport,'BEAT JUMP −',()=>d.beatJump(-1));this.button(transport,'BEAT JUMP +',()=>d.beatJump(1));
  this.jog=el('div','jog jog-mappable');this.jog.dataset.breakdown='deck'+d.id+'.jog';this.jog.setAttribute('role','slider');this.jog.tabIndex=0;this.jog.setAttribute('aria-label','Jog wheel');this.jogSpin=el('canvas','jog-spin');this.jogFace=el('canvas','jog-face');this.jogSpin.width=this.jogSpin.height=360;this.jogFace.width=this.jogFace.height=360;this.jog.append(this.jogSpin,this.jogFace);body.append(this.jog);this.jogCtx=this.jogFace.getContext('2d');
  let pointer=null,last=0;this.jog.addEventListener('pointerdown',e=>{e.preventDefault();this.jog.setPointerCapture(e.pointerId);pointer=e.pointerId;last=e.clientX;d.touchJog();});this.jog.addEventListener('pointermove',e=>{if(e.pointerId!==pointer)return;const dx=e.clientX-last;last=e.clientX;d.rotateJog(dx/(360*fitScale()));});const release=()=>{pointer=null;d.releaseJog();};this.jog.addEventListener('pointerup',release);this.jog.addEventListener('pointercancel',release);this.jog.addEventListener('wheel',e=>{e.preventDefault();d.rotateJog(e.deltaY/1800);},{passive:false});this.jog.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){d.rotateJog(e.key==='ArrowLeft'?-.01:.01);e.preventDefault();}});midiHandle(this.jog,{kind:'jog',label:'JOG',nudge:n=>d.rotateJog(n/100),press:()=>d.touchJog(),release:()=>d.releaseJog()});
  const pitch=el('div','player-pitch');body.append(pitch);this.syncButton=this.button(pitch,'BEAT SYNC',()=>this.onSync?.(d.id));this.masterButton=this.button(pitch,'MASTER',()=>this.onMaster?.(d.id),'master-key');this.keySyncButton=this.button(pitch,'KEY SYNC',()=>this.onKeySync?.(d.id));this.rangeButton=this.button(pitch,'TEMPO RANGE',()=>d.cycleTempoRange());this.masterTempoButton=this.button(pitch,'MASTER TEMPO',()=>d.setMasterTempo(!d.tempo.masterTempo));this.tempoResetButton=this.button(pitch,'TEMPO RESET',()=>d.tempoReset());this.tempoFader=createSlider({min:-1,max:1,value:0,start:46,travel:329,detent:0,ticks:24,legend:'TEMPO',onInput:v=>d.setTempoSlider(v)});pitch.append(this.tempoFader.root);
  const bottom=el('div','player-options');this.root.append(bottom);this.button(bottom,'QUANTIZE',()=>d.setQuantize(!d.quantize));this.button(bottom,'SLIP',()=>d.toggleSlip());this.button(bottom,'VINYL',()=>d.toggleJogMode());this.button(bottom,'REVERSE',()=>d.toggleReverse());this.button(bottom,'TIME MODE',()=>d.toggleTimeMode());this.autoCueButton=this.button(bottom,'AUTO CUE',()=>{d.toggleAutoCue();this.note('AUTO CUE '+(d.autoCue?'ON':'OFF')+' · '+d.autoCueLevel);});this.vinylKnob=createKnob({label:'VINYL SPEED',min:0,max:4,value:d.vinylSpeedAdjust||0,onInput:v=>d.setVinylSpeedAdjust(v)});this.tensionKnob=createKnob({label:'JOG ADJUST',value:d.jogTension||.5,onInput:v=>d.setJogTension(v)});bottom.append(this.vinylKnob.root,this.tensionKnob.root);this.status=el('div','player-status');this.status.setAttribute('role','status');this.root.append(this.status);
  this.root.append(el('div','hardware-model','m3DS ai · MULTI PLAYER     CDJ-3000'));
  restoreDeckFace(this);
  this.render();
 }
 button(parent,label,fn,className=''){const b=createButton({label,className,onClick:()=>{fn();this.noteInteraction();this.render();}});parent.append(b.root);return b;}
 hold(parent,label,tap,held,className=''){
  let timer=null,wasHeld=false,cancelled=false,active=false,keyHeld=null;
  const endCall=()=>{if(label==='CALL / DELETE'&&this.callDeleteHeld){this.callDeleteHeld=false;this.deck.endHotCueCall();}};
  const b=createButton({label,className,onDown:()=>{
   clearTimeout(timer);cancelled=false;active=true;wasHeld=false;
   timer=setTimeout(()=>{timer=null;wasHeld=true;held();this.render();},1000);
  },onUp:event=>{
   clearTimeout(timer);timer=null;active=false;
   if(cancelled||event?.type==='pointercancel'){endCall();return;}
   if(!wasHeld)tap();else endCall();this.render();
  }});
  const cancel=()=>{if(!active)return;cancelled=true;keyHeld=null;clearTimeout(timer);timer=null;b.root.__midi.release();endCall();};
  b.root.addEventListener('keydown',event=>{if(![' ','Enter'].includes(event.key))return;event.preventDefault();event.stopPropagation();if(!event.repeat&&!keyHeld){keyHeld=event.key;b.root.__midi.press();}});
  b.root.addEventListener('keyup',event=>{if(event.key!==keyHeld)return;event.preventDefault();event.stopPropagation();keyHeld=null;b.root.__midi.release();});
  b.root.addEventListener('blur',cancel);window.addEventListener('blur',cancel);document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
  parent.append(b.root);return b;
 }

 pressPlay(){if(!this.deck.loaded){this.onPlayEmpty?.();return;}this.deck.togglePlay();if(this.deck.playing)this.rememberTrack();}
 rememberTrack(){this.deck.recordHistory();}
 noteInteraction(){this.lastInteraction=performance.now();this.deck.noteUse();invalidate();}
 note(text){this.message=String(text);this.messageUntil=performance.now()+5000;this.status.textContent=this.message;}
 showIngest(value={}){this.note(value.message||value.name||'Reading local music…');}
 menuShortPress(){
  if(this.screen==='UTILITY'||(this.screen==='HISTORY'&&this.recentList)){this.closeScreens();return;}
  if(this.screen==='WAVE'){this.openScreen('HISTORY');this.recentList=true;return;}
  if(['SOURCE','SHORTCUT','FILTER EDIT'].includes(this.screen)){this.note('Hold MENU to open Utility');return;}
  if(this.screen==='HISTORY'){this.historyMenu=!this.historyMenu;this.historyMenuCursor=0;return;}
  this.contextMenu=!this.contextMenu;this.contextCursor=0;
 }
 menuItems(){
  if(this.historyMenu)return [{label:'DELETE',run:()=>this.deleteSelectedHistory()},{label:'ALL DELETE',run:()=>this.deleteAllHistory()}];
  if(this.screen==='TAG LIST')return [{label:'REMOVE ALL TRACKS',run:()=>this.removeAllTagged()},{label:'CREATE PLAYLIST',run:()=>{const p=this.createPlaylistFromTagList();this.note(p?'Created '+p.name:'Tag tracks first');}}];
  if(this.screen==='PLAYLIST'&&this.playlistLevel)return [{label:'MARK AS PLAYED',run:()=>{const e=this.highlightedEntry();if(e)this.deck.media.recordPlay(e.id,60);}}];
  return [{label:'SORT BY TITLE',run:()=>{this.browseSort='TITLE';this.cursor=0;}},{label:'SORT BY BPM',run:()=>{this.browseSort='BPM';this.cursor=0;}},{label:'SORT BY KEY',run:()=>{this.browseSort='KEY';this.cursor=0;}}];
 }
 chooseMenu(index){this.menuItems()[index]?.run();this.contextMenu=false;this.historyMenu=false;this.render();}
 tagPress(){const e=this.screen==='WAVE'?this.deck.loadedEntry:this.highlightedEntry();if(!e?.id)return;if(this.screen==='TAG LIST')this.deck.tagTrack(e.id);else this.deck.toggleTag(e.id);this.note(this.isTagged(e)?'Added to TAG LIST':'Removed from TAG LIST');}
 tagRemove(){if(this.screen==='TAG LIST')this.removeHighlightedTag();}
 toggleTrackFilter(){if(['TAG LIST','SEARCH'].includes(this.screen)){this.note('Track Filter is unavailable in '+this.screen);return;}this.deck.filterOn=!this.deck.filterOn;if(!['BROWSE','PLAYLIST','HISTORY','TRACK FILTER'].includes(this.screen))this.openScreen('BROWSE');this.cursor=0;this.render();}
 sourceItems(){return [{name:'LOCAL LIBRARY',detail:this.deck.media.entries.length+' tracks available in this browser',run:()=>this.openScreen('BROWSE')},{name:'LOAD LOCAL FILES',detail:'Choose audio files from this computer',run:()=>{if(this.onInsertMedia)this.onInsertMedia();else this.fileInput.click();}}];}

 menuDown(){this._menuAt=performance.now();}
 menuUp(){performance.now()-this._menuAt>=1000?this.menuHold():this.menuShortPress();}
 menuHold(){this.openScreen('UTILITY');}
 utilityButtonPress(){this.menuShortPress();}
 backButtonUp(){this.back();}
 media(){return this.deck.media;}
 browseEntries(){return this.deck.browseEntries();}
 browseIndex(){return this.cursor;}
 setBrowseCursor(n){this.cursor=clamp(n,0,Math.max(0,this.activeList().length-1));}
 runSearch(q){this.filterText=q;if(this.screen!=='SEARCH')this.openScreen('SEARCH');this.deck.searchTracks(q);this.cursor=0;this.render();}
 runFilter(q){this.filterText=q;this.openScreen('TRACK FILTER');this.render();}
 focusSearch(){this.searchInput.hidden=false;this.searchInput.focus();}
 playlists(){return this.deck.playlists;}
 currentPlaylist(){return this.deck.currentPlaylist;}
 taggedEntries(){return this.deck.taggedEntries;}
 historyEntries(){return this.deck.historyEntries;}
 isPlayed(e){return this.deck.isPlayed(e);}
 isTagged(e){return this.deck.taggedEntries.some(x=>x.id===e.id);}
 activeList(){
  if(this.screen==='SOURCE')return this.sourceItems();
  if(this.screen==='FILTER EDIT')return [];
  if(this.screen==='HISTORY')return this.historyEntries();
  if(this.screen==='TAG LIST')return this.taggedEntries();
  if(this.screen==='PLAYLIST'&&!this.playlistLevel)return this.playlists();
  const rows=this.screen==='PLAYLIST'?this.deck.filteredEntries(this.deck.playlistEntries()):this.screen==='TRACK FILTER'?this.deck.filteredEntries(this.deck.media.entries):this.browseEntries();
  if(this.browseSort==='DEFAULT')return rows||[];
  const key={TITLE:'name',BPM:'bpm',KEY:'key'}[this.browseSort];
  return [...(rows||[])].sort((a,b)=>key==='bpm'?(Number(a.bpm)||0)-(Number(b.bpm)||0):String(a[key]||'').localeCompare(String(b[key]||'')));
 }
 highlightedEntry(){return this.activeList()[this.cursor];}
 mediaHighlightedEntry(){return this.highlightedEntry();}
 loadLockOn(){return this.deck.loadLock==='LOCK';}
 setLoadLock(on){return this.deck.setLoadLock(typeof on==='boolean'?(on?'LOCK':'UNLOCK'):on);}
 loadRefused(){if(this.deck.loadLockRefuses()){this.note('LOAD LOCK: pause the deck before loading');return true;}return false;}
 async loadEntry(entry){if(!entry||this.loadRefused(entry))return false;if(this.onFileEntry){const result=await this.onFileEntry(entry);if(result!==false){this.closeScreens();this.onTrackInstalled?.();return result;}}const out=await this.deck.loadEntry(entry);this.closeScreens();return out;}
 loadListEntry(entry){return this.loadEntry(entry);}
 confirmBrowse(){if(this.screen==='FILTER EDIT')return false;if(this.screen==='SOURCE'){this.sourceItems()[this.cursor]?.run();return;}if(this.screen==='PLAYLIST'&&!this.playlistLevel){const entry=this.highlightedEntry();if(entry){this.deck.selectPlaylist(entry.id);this.playlistLevel=1;this.cursor=0;this.render();}return;}return this.loadEntry(this.highlightedEntry());}
 confirmListRow(){return this.confirmBrowse();}
 turnSelector(n){if(this.contextMenu){this.contextCursor=clamp(this.contextCursor+n,0,this.menuItems().length-1);}else if(this.historyMenu){this.historyMenuCursor=clamp(this.historyMenuCursor+n,0,this.menuItems().length-1);}else if(this.screen==='FILTER EDIT')this.filterControlCursor=clamp((this.filterControlCursor||0)+n,0,Math.max(0,this.filterControls().length-1));else if(this.screen==='UTILITY')this.turnUtility(n);else if(this.screen==='SHORTCUT')this.turnShortcut(n);else if(this.screen==='WAVE')this.setZoom(this.zoom+n);else this.setBrowseCursor(this.cursor+n);this.render();}
 moveCursor(n){this.turnSelector(n);}
 filterControls(){return this.regions.filter(r=>r.id==='menu-command');}
 selectorPress(){if(this.contextMenu||this.historyMenu){this.chooseMenu(this.historyMenu?this.historyMenuCursor:this.contextCursor);}else if(this.screen==='FILTER EDIT')this.filterControls()[this.filterControlCursor||0]?.payload();else if(this.screen==='UTILITY')this.activateUtility();else if(this.screen==='SHORTCUT')this.activateShortcut();else if(this.screen==='WAVE')this.toggleSelectorMode();else this.confirmBrowse();this.render();}
 setZoom(v){this.zoom=clamp(v,1,16);}
 toggleSelectorMode(){this.selectorMode=this.selectorMode==='ZOOM'?'BEAT JUMP':'ZOOM';}
 hotCuePadDown(i){if(this.callDeleteHeld)this.deck.clearHotCue(i);else this.deck.hotCueDown(i);this.render();}
 callDeleteTap(){this.deck.beginHotCueCall();this.deck.endHotCueCall();}
 startBeatLoop(n){this.deck.startAutoLoop(n);}
 needleTo(t){this.deck.seek(t);}
 masterTrack(){return this.getMasterDeck?.()?.track||null;}
 keyMatches(){return this.deck.keyMatches(this.masterTrack());}
 activeLoop(){return this.deck.loops.active;}
 utilityCategories(){return ['DJ SETTING','DISPLAY (LCD)','DISPLAY (INDICATOR)','PRO DJ LINK','SYSTEM'];}
 utilityItemsFor(category){
  const d=this.deck,boolean=['OFF','ON'];const item=(label,values,get,set)=>({label,values,current:String(get()),set});
  const bool=(label,key)=>item(label,boolean,()=>this[key]?'ON':'OFF',v=>this[key]=v==='ON');
  const vals=(label,key,values)=>item(label,values.map(String),()=>this[key],v=>this[key]=Number.isFinite(Number(v))?Number(v):v);
  const di=(label,values,get,set)=>item(label,values.map(String),get,set);
  return [
   [di('LOAD LOCK',['UNLOCK','LOCK'],()=>d.loadLock,v=>d.setLoadLock(v)),di('QUANTIZE BEAT VALUE',['1/8','1/4','1/2','1'],()=>({'0.125':'1/8','0.25':'1/4','0.5':'1/2','1':'1'})[d.quantizeBeats]||'1',v=>d.setQuantizeBeats(v.includes('/')?1/Number(v.split('/')[1]):Number(v))),di('BEAT JUMP BEAT VALUE',BEAT_JUMP_SIZES,()=>d.beatJumpState.beats,v=>d.setBeatJumpSize(Number(v))),di('HOT CUE AUTO LOAD',HOT_CUE_AUTO_LOAD_SETTINGS,()=>d.hotCueAutoLoad,v=>d.setHotCueAutoLoad(v)),di('HOT CUE COLOR',HOT_CUE_COLOR_SETTINGS,()=>d.cues.colorSetting||'OFF',v=>d.cues.setColorSetting?.(v)),di('AUTO CUE LEVEL',AUTO_CUE_LEVELS,()=>d.autoCueLevel,v=>d.setAutoCueLevel(v)),di('VINYL SPEED ADJUST',VINYL_SPEED_ADJUST_MODES,()=>d.playhead.vinylSpeedAdjustMode,v=>d.setVinylSpeedAdjustMode(v)),di('PLAY MODE',PLAY_MODES,()=>d.playMode,v=>d.setPlayMode(v))],
   [vals('LCD BRIGHTNESS','lcdBrightness',[1,2,3,4,5]),vals('JOG LCD BRIGHTNESS','jogLcdBrightness',[1,2,3,4,5]),di('LANGUAGE',['ENGLISH'],()=>'ENGLISH',()=>this.setLanguage('en')),di('SCREEN SAVER',[],()=>'UNAVAILABLE',()=>this.note('Hardware screen saver is unavailable; display sleep is managed by your browser and system')),di('TOUCH DISPLAY CALIBRATION',[],()=>'--',()=>this.note('Browser pointer calibration is automatic'))],
   [di('SLIP FLASHING',[],()=>'UNAVAILABLE',()=>this.note('Slip playback works; hardware Slip button flashing is unavailable in this browser')),di('ON AIR DISPLAY',[],()=>'UNAVAILABLE',()=>this.note('Hardware PRO DJ LINK On Air is unavailable; use the mixer channel and master meters')),vals('JOG RING BRIGHTNESS','jogRingBrightness',['OFF',1,2]),bool('JOG RING INDICATOR','jogRingIndicator')],
   [di('PLAYER No.',PLAYER_NUMBERS,()=>d.playerNumber,v=>d.setPlayerNumber(v)),di('DUPLICATION',[],()=>'UNAVAILABLE',()=>this.note('Hardware setting duplication is unavailable; save and load My Settings in this browser')),di('MIDI CHANNEL',MIDI_CHANNELS,()=>d.midiChannel,v=>d.setMidiChannel(Number(v))),di('LINK (BROWSER)',['OFF','TABS','MY DEVICES'],()=>this.onLinkState?.()||'OFF',v=>this.onLinkSet?.(v)),di('MIDI MAP (EXTRA)',boolean,()=>this.onMidiMapState?.()?'ON':'OFF',v=>this.onMidiMapSet?.(v==='ON'))],
   [di('AUTO STANDBY',[],()=>'UNAVAILABLE',()=>this.note('Hardware standby is unavailable; use MASTER OFF to stop browser audio')),di('OUTPUT ATT.',[],()=>'BROWSER AUDIO',()=>this.note('Use mixer channel trim and master level for browser audio')),di('HISTORY NAME',[],()=>'BROWSER HISTORY',()=>this.note('This browser keeps one track history per deck')),di('DISPLAY DEFAULTS',[],()=>'RESTORE',()=>{this.restoreUtilityDefaults();this.note('Browser display defaults restored');})]
  ][category]||[];
 }
 utilityItems(){return this.utilityItemsFor(this.utilityCursor[0]);}
 turnUtility(n){const k=this.utilityLevel;if(k===0)this.utilityCursor[0]=clamp(this.utilityCursor[0]+n,0,4);else if(k===1)this.utilityCursor[1]=clamp(this.utilityCursor[1]+n,0,this.utilityItems().length-1);else{const i=this.utilityItems()[this.utilityCursor[1]];if(i?.values.length){this.utilityCursor[2]=(this.utilityCursor[2]+n+i.values.length)%i.values.length;this.setUtilityOption(this.utilityCursor[2]);}}}
 setUtilityCategory(i){this.utilityCursor=[i,0,0];this.utilityLevel=1;}
 activateUtility(){if(this.utilityLevel===0){this.utilityLevel=1;this.utilityCursor[1]=0;}else if(this.utilityLevel===1){const item=this.utilityItems()[this.utilityCursor[1]];if(item?.values.length){this.utilityLevel=2;this.utilityCursor[2]=Math.max(0,item.values.indexOf(String(item.current)));}else item?.set?.();}else this.utilityLevel=1;}
 setUtilityOption(i){const item=this.utilityItems()[this.utilityCursor[1]];item?.set?.(item.values[i]);this.noteInteraction();}
 setLanguage(v){this.language=v;this.onLanguage?.(v);}
 restoreUtilityDefaults(){Object.assign(this,{lcdBrightness:3,jogLcdBrightness:3,slipFlashing:true,onAirDisplay:true,jogRingBrightness:2,jogRingIndicator:true,screenSaver:true});}
 displaySettings(){return Object.fromEntries(['lcdBrightness','jogLcdBrightness','slipFlashing','onAirDisplay','jogRingBrightness','jogRingIndicator','screenSaver','waveColor','wavePosition','meterMode','language'].map(k=>[k,this[k]]));}
 savedDisplaySettings(){return this.displaySettings();}
 applyDisplaySettings(v={}){for(const k of Object.keys(this.displaySettings()))if(k in v)this[k]=v[k];this.render();}
 saveMySettings(){return this.deck.saveSettings({display:this.displaySettings()});}
 loadMySettings(){const settings=this.deck.readSettings();if(!settings)return false;this.deck.loadSettings();if(settings.display)this.applyDisplaySettings(settings.display);return true;}
 shortcutItems(){return [
  {label:'WAVEFORM / PHASE METER',values:['WAVEFORM','PHASE'],current:this.meterMode,set:v=>this.meterMode=v},
  this.utilityItemsFor(0).find(i=>i.label==='HOT CUE AUTO LOAD'),
  ...this.utilityItemsFor(1).slice(0,2),
  this.utilityItemsFor(0).find(i=>i.label==='QUANTIZE BEAT VALUE'),
  this.utilityItemsFor(0).find(i=>i.label==='BEAT JUMP BEAT VALUE'),
  {label:'WAVEFORM COLOR',values:['BLUE','RGB','3 BAND'],current:this.waveColor,set:v=>this.waveColor=v},
  {label:'WAVEFORM CURRENT POSITION',values:['LEFT','CENTER'],current:this.wavePosition,set:v=>this.wavePosition=v}];}

 turnShortcut(n){this.shortcutCursor[0]=clamp(this.shortcutCursor[0]+n,0,this.shortcutItems().length-1);}
 activateShortcut(){const item=this.shortcutItems()[this.shortcutCursor[0]];item.set(cycle(item.values,item.current));}
 region(id,x,y,w,h,payload){this.regions.push({id,x,y,w,h,payload});}
 activateRegion(r){if(r.id==='menu-action'){this.chooseMenu(r.payload);return;}if(r.id==='menu-setting'){const {item,value}=r.payload;this.shortcutItems()[item].set(value);this.noteInteraction();this.render();return;}if(r.id==='menu-command'){r.payload();this.render();return;}if(r.id==='utility-column'){const {column,index}=r.payload;if(column===0)this.setUtilityCategory(index);else if(column===1){this.utilityCursor[1]=index;this.utilityLevel=1;this.activateUtility();}else{this.utilityCursor[2]=index;this.setUtilityOption(index);}this.render();return;}if(r.id==='screen'){this.openPerformance(r.payload==='KEY_SHIFT'?'KEY':'LOOP / CUE');}else if(r.id==='row'){if(r.payload.list==='UTILITY'){const n=r.payload.index;if(this.utilityLevel===0){this.setUtilityCategory(n);}else if(this.utilityLevel===1){this.utilityCursor[1]=n;this.activateUtility();}else{this.utilityCursor[2]=n;this.setUtilityOption(n);}}else{const same=this.touchSelected===this.screen+':'+r.payload.index;this.cursor=r.payload.index;this.touchSelected=this.screen+':'+this.cursor;if(same&&(this.screen==='SOURCE'||(this.screen==='PLAYLIST'&&!this.playlistLevel)))this.confirmBrowse();else this.loadConfirm=same;}}else if(r.id==='needle')this.needleTo(r.payload);this.render();}
 regionAt(x,y){return this.regions.findLast(r=>x>=r.x&&y>=r.y&&x<=r.x+r.w&&y<=r.y+r.h);}
 render(){if(!this.displayCtx)return;this.searchInput.hidden=this.screen!=='SEARCH';this.filterInput.hidden=this.screen!=='TRACK FILTER';this.searchInput.classList.toggle('shown',!this.searchInput.hidden);this.filterInput.classList.toggle('shown',!this.filterInput.hidden);this.drawDisplay();this.drawJog();this.transportButtons.play.setLed(this.deck.playing);this.autoCueButton.setLed(this.deck.autoCue);this.autoCueButton.root.setAttribute('aria-pressed',String(this.deck.autoCue));this.autoCueButton.root.title='Auto Cue '+(this.deck.autoCue?'ON':'OFF')+' · '+this.deck.autoCueLevel;this.syncButton.setLed(this.deck.syncOn);this.masterButton.setLed(this.deck.master);this.masterTempoButton.setLed(this.deck.tempo.masterTempo);for(let i=0;i<8;i++)this.hotCueButtons[i].setLed(this.deck.cues.at(i)!=null);if(this.messageUntil<performance.now())this.status.textContent=this.deck.loaded?(this.deck.track.name||'Track loaded'):'Load your own music';}
 measureLayout(){}
 drawDisplay(){this.regions=[];const label='Deck '+this.deck.id+' '+this.screen+'. '+(this.screen==='WAVE'?(this.deck.track?.name||'No track loaded'):(this.highlightedEntry()?.name||''))+' Use arrow keys and Enter to select; Escape returns.';if(this.display.getAttribute('aria-label')!==label)this.display.setAttribute('aria-label',label);if(this.screen==='WAVE'){paintRestoredWave(this);const dim=Math.max(0,(5-Number(this.lcdBrightness||3))*.08);if(dim){this.displayCtx.fillStyle=`rgba(0,0,0,${dim})`;this.displayCtx.fillRect(0,0,960,540);}return;}paintDeckMenu(this);}

 drawJog(){paintRestoredJog(this);}

 deleteSelectedHistory(){const entry=this.highlightedEntry();if(entry)this.deck.media.deleteHistory(entry.id);this.cursor=0;this.render();}
 deleteAllHistory(){this.deck.clearHistory();this.cursor=0;this.render();}
 tagHighlightedTrack(){const e=this.highlightedEntry();if(e)this.deck.tagTrack(e.id);this.render();}
 removeHighlightedTag(){const e=this.highlightedEntry();if(e)this.deck.untagTrack(e.id);this.render();}
 removeAllTagged(){this.deck.clearTagList();this.render();}
 createPlaylistFromTagList(){return this.deck.createPlaylistFromTags();}
 createPlaylistFromPanel(){return this.deck.selectCreatedPlaylist(this.deck.media.createPlaylist('PLAYLIST',this.activeList().map(e=>e.id)));}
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
 cycleLoadLock(){this.setLoadLock(!this.loadLockOn());}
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
 filterEntries(){return this.deck.filteredEntries(this.deck.media.entries);}
 setFilterConditions(v){return this.deck.setFilter(v);}
 resetFilterConditions(){this.deck.resetFilter();this.render();}
 nudgeFilterBpm(n){this.deck.nudgeFilterBpm(n);this.render();}
 setFilterRange(n){this.deck.setFilterRange(n);this.render();}
 filterFromMaster(){this.deck.filterFromMaster(this.masterTrack());this.render();}
 openFilterEditor(){if(['TAG LIST','SEARCH'].includes(this.screen)){this.note('Track Filter is unavailable in '+this.screen);return;}this.filterTab='BPM/KEY';this.filterControlCursor=0;this.openScreen('FILTER EDIT');}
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
