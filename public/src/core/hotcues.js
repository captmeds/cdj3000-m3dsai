// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Strict clean-room S4c: manufacturer cue controls plus recorded public contracts.
// Provenance and compatibility evidence: docs/rewrite-s4c.md.
export const HOT_CUE_SLOTS=8;
export const MEMORY_CUE_LIMIT=10;
export const HOT_CUE_BANK_STORE_KEY='hotCueBanks';
export const HOT_CUE_COLORS=['#f0414f','#3ee0e0','#c8ef28','#b58cf0','#4bd93a','#f5a623','#1f8fe0','#f2e03a'];
export const HOT_CUE_COLOR_SETTINGS=['OFF','ON'];
export const HOT_CUE_LIGHT={cue:'#00e07a',loop:'#ffa000'};
const loopCopy=value=>({in:value.in,out:value.out});
const copy=value=>value&&typeof value==='object'?Array.isArray(value)?value.map(copy):Object.fromEntries(Object.entries(value).map(([k,v])=>[k,copy(v)])):value;
const cue=value=>Number.isFinite(value)?value:value&&Number.isFinite(value.in)&&Number.isFinite(value.out)?loopCopy(value):null;
const cues=values=>Array.from({length:HOT_CUE_SLOTS},(_,i)=>cue(values?.[i]));
function bank(value){if(!value||typeof value.id!=='string'||!value.id||!Array.isArray(value.cues))return null;return{id:value.id,name:typeof value.name==='string'&&value.name?value.name:null,cues:cues(value.cues)};}
export function memoryBankStore(initial={}){const data=new Map(Object.entries(initial||{}));return{read:key=>data.has(key)?copy(data.get(key)):null,write:(key,value)=>{data.set(key,copy(value));return true;}};}
export class HotCueBankStore {
  constructor(store){this.store=null;this.banks=[];this.restoring=false;this.setStore(store);this.loadBanks(this.readBanks());}
  setStore(store){this.store=store&&typeof store.read==='function'&&typeof store.write==='function'?store:memoryBankStore();return this.store;}
  readBanks(){try{return this.store.read(HOT_CUE_BANK_STORE_KEY);}catch{return null;}}
  saveBanks(){if(this.restoring)return false;try{this.store.write(HOT_CUE_BANK_STORE_KEY,{banks:this.list()});return true;}catch{return false;}}
  list(){return this.banks.map(copy);}
  load(id){const item=this.banks.find(b=>b.id===id);return item?copy(item):null;}
  save(value){const item=bank(value);if(!item)return null;const at=this.banks.findIndex(b=>b.id===item.id);if(at<0)this.banks.push(item);else this.banks[at]=item;this.saveBanks();return copy(item);}
  delete(id){const at=this.banks.findIndex(b=>b.id===id);if(at<0)return null;const [item]=this.banks.splice(at,1);this.saveBanks();return copy(item);}
  applyTo(target,id){const item=this.load(id);return item&&typeof target?.applyBank==='function'?target.applyBank(item):0;}
  loadBanks(data){if(!data)return 0;this.restoring=true;try{this.banks=[];for(const item of Array.isArray(data.banks)?data.banks:[]){const next=bank(item);if(next){const at=this.banks.findIndex(b=>b.id===next.id);if(at<0)this.banks.push(next);else this.banks[at]=next;}}return this.banks.length;}finally{this.restoring=false;}}
}
export class CueBank {
  constructor(slots=HOT_CUE_SLOTS){if(typeof slots==='number'&&(!Number.isInteger(slots)||slots<0||slots>4294967295))throw new RangeError('Invalid array length');this.values=Array.from({length:typeof slots==='number'?slots:1},()=>null);this.memory=[];this.active=-1;this.colorSetting='OFF';this.callMode=false;this.bankId=null;this.bankName=null;}
  isLoop(slot){const value=this.values[slot];return value!==null&&typeof value==='object';}
  at(slot){const value=this.values[slot];return this.isLoop(slot)?value.in:value??null;}
  set(slot,value){this.values[slot]=value;this.active=slot;return value;}
  setLoop(slot,loop){return this.set(slot,loopCopy(loop));}
  recall(slot){if(this.values[slot]!==null)this.active=slot;return this.values[slot];}
  toggle(slot,seconds){if(this.values[slot]===null){this.set(slot,seconds);return{action:'set',seconds};}const value=this.recall(slot);return this.isLoop(slot)?{action:'recall-loop',loop:value}:{action:'recall',seconds:value};}
  clear(slot){const had=this.values[slot]!==null;this.values[slot]=null;if(this.active===slot)this.active=-1;return had;}
  clearAll(){this.values.fill(null);this.active=-1;this.callMode=false;this.releaseBank();this.colors=null;this.names=null;}
  clearMemory(){const n=this.memory.length;this.memory=[];return n;}
  beginCall(){this.callMode=true;return true;}
  endCall(){const active=this.callMode;this.callMode=false;return active;}
  lightFor(slot){if(this.values[slot]===null)return null;return this.isLoop(slot)?HOT_CUE_LIGHT.loop:this.colorSetting==='ON'?this.colorFor(slot):HOT_CUE_LIGHT.cue;}
  colorFor(slot){return this.colors?.[slot]||HOT_CUE_COLORS[slot];}
  nameFor(slot){return this.names?.[slot]||'';}
  setColorSetting(value){this.colorSetting=value==='ON'?'ON':'OFF';return this.colorSetting;}
  saveMemory(seconds){return this.saveEntry({at:seconds,loop:null});}
  saveMemoryLoop(loop){return loop?this.saveEntry({at:loop.in,loop:loopCopy(loop)}):false;}
  saveEntry(entry){const at=entry.at;if(this.memory.length>=MEMORY_CUE_LIMIT||this.memory.some(item=>Math.abs(item.at-at)<.001))return false;this.memory.push(copy(entry));this.memory.sort((a,b)=>a.at-b.at);return true;}
  callMemory(seconds,direction=1){const entries=direction<0?[...this.memory].reverse():this.memory;const item=entries.find(item=>direction<0?item.at<seconds-.001:item.at>seconds+.001);return item?copy(item):null;}
  deleteMemory(index){if(index<0||index>=this.memory.length)return false;this.memory.splice(index,1);return true;}
  toJSON(){return{values:this.values.map((value,i)=>this.isLoop(i)?loopCopy(value):value),memory:this.memory.map(item=>({at:item.at,loop:item.loop?loopCopy(item.loop):null})),colorSetting:this.colorSetting};}
  applyBank(value){if(!value)return 0;this.values=cues(value.cues);this.active=-1;this.bankId=value.id||null;this.bankName=value.name||null;return this.values.filter(v=>v!==null).length;}
  releaseBank(){const id=this.bankId;this.bankId=null;this.bankName=null;return id;}
  snapshot(){return this.toJSON();}
  restore(data){this.clearAll();this.clearMemory();const values=Array.isArray(data?.values)?data.values:[];this.values=Array.from({length:this.values.length},(_,i)=>cue(values[i]));for(const item of Array.isArray(data?.memory)?data.memory:[]){if(item&&Number.isFinite(item.at)){this.saveEntry({at:item.at,loop:item.loop&&Number.isFinite(item.loop.in)&&Number.isFinite(item.loop.out)?loopCopy(item.loop):null});}}return this.values.filter(v=>v!==null).length;}
}
