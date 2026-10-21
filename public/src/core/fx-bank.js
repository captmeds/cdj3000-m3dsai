// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Portable original browser banks. No manufacturer library or network operation.
import {packProject,unpackProject} from './sampler-project.js';
export const FX_BANK_FILE_LIMIT=70000000;
const validSlot=s=>s&&typeof s==='object'&&typeof s.name==='string'&&s.name.length<=80&&Number.isFinite(s.duration)&&s.duration>=.001&&s.duration<=16&&['oneshot','loop'].includes(s.mode);
export function unpackFxBank(data,unit){
 if(!data||data.format!=='m3ds-fx-bank'||data.version!==1||data.unit!==unit||!['ignite','rmx1000'].includes(unit)||!Array.isArray(data.slots)||data.slots.length!==4||data.slots.some(s=>s!==null&&!validSlot(s))||!Array.isArray(data.samples)||data.samples.length>4)throw Error('Invalid '+unit+' bank file');
 if(unit==='ignite'&&data.slots.some(s=>s===null))throw Error('IGNITE requires four slots');
 if(data.slots.reduce((sum,s)=>sum+(s?.duration||0),0)>16+1e-6)throw Error('Bank exceeds 16 seconds');
 let encoded=0;for(const sample of data.samples)for(const text of sample?.planes||[]){if(typeof text!=='string')throw Error('Invalid bank audio');encoded+=text.length;if(encoded>FX_BANK_FILE_LIMIT)throw Error('Bank audio is too large');}
 const {samples}=unpackProject({format:'m3ds-sampler',version:1,project:{tracks:data.slots.filter(Boolean)},samples:data.samples});
 const byId=new Map(samples.map(s=>[s.id,s]));
 for(const slot of data.slots.filter(Boolean)){
  const sample=byId.get(slot.sample);
  if(sample){const duration=sample.planes[0].length/sample.rate;if(Math.abs(duration-slot.duration)>1/sample.rate+1e-6)throw Error('Bank sample duration mismatch');if(unit==='rmx1000'&&sample.planes.length!==1)throw Error('RMX bank requires mono samples');}
  else if(unit!=='ignite'||!(Number.isInteger(slot.sample)&&slot.sample>=0&&slot.sample<16||/^ignite-[0-3]$/.test(slot.sample)))throw Error('Bank is missing audio');
 }
 const wanted=new Set(data.slots.filter(Boolean).map(s=>s.sample));if(samples.some(s=>!wanted.has(s.id)))throw Error('Unreferenced bank audio');
 if(unit==='rmx1000'&&new Set(samples.map(s=>s.rate)).size>1)throw Error('RMX bank sample rates must match');
 return{slots:data.slots.map(s=>s?{name:s.name,sample:s.sample,duration:s.duration,mode:s.mode}:null),samples};
}
export function packFxBank(unit,slots,samples){const packed=packProject({tracks:slots.filter(Boolean)},samples);const data={format:'m3ds-fx-bank',version:1,unit,slots:slots.map(s=>s?{name:s.name,sample:s.sample,duration:s.duration,mode:s.mode}:null),samples:packed.samples};unpackFxBank(data,unit);return data;}
export function packRmxBank(slots){const samples=new Map(),bank=slots.map((s,i)=>{if(!s)return null;const id='local:rmx-slot-'+i;samples.set(id,{id,rate:s.sampleRate,planes:[s.data]});return{name:s.name,sample:id,duration:s.data.length/s.sampleRate,mode:'oneshot'};});return packFxBank('rmx1000',bank,samples);}
