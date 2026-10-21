// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import {packFxBank,packRmxBank,unpackFxBank,FX_BANK_FILE_LIMIT} from '../core/fx-bank.js';
const el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
export async function fxBankTools({app,ignite,audio,status,dialog,pickFile,download}){
 const pending=new Set(),dirty=new Set(),rmx=app.rmx,rawLoad=rmx.loadBank.bind(rmx);
 const track=promise=>{pending.add(promise);promise.finally(()=>pending.delete(promise)).catch(()=>{});return promise;};
 rmx.loadBank=(bank,slots,rate)=>{const count=rawLoad(bank,slots,rate);if(bank>=1&&bank<=4){dirty.add(bank);track(audio.store.put({id:'fx:rmx:bank:'+bank,slots:rmx.bankData[bank-1]})).catch(e=>status('Bank loaded for this session; local save failed: '+e.message));}return count;};
 for(let bank=1;bank<=4;bank++)try{const saved=await audio.store.get('fx:rmx:bank:'+bank);if(saved&&!dirty.has(bank)){const checked=unpackFxBank(packRmxBank(saved.slots),'rmx1000'),byId=new Map(checked.samples.map(s=>[s.id,s]));rawLoad(bank,checked.slots.map(s=>s?{name:s.name,data:byId.get(s.sample).planes[0]}:null),checked.samples[0]?.rate||48000);}}catch(e){status('Saved RMX bank could not be restored: '+e.message);}
 const report=(box,text)=>{status(text);let note=box.querySelector('.fx-bank-status');if(!note){note=el('p');note.className='fx-bank-status';note.setAttribute('role','status');box.append(note);}note.textContent=text;};
 const action=(box,text,fn)=>{const b=el('button',text);b.type='button';b.addEventListener('click',()=>Promise.resolve().then(fn).catch(e=>report(box,e.message)));box.append(b);return b;};
 const read=async(file,unit)=>{if(file.size>FX_BANK_FILE_LIMIT)throw Error('Bank file exceeds 70 MB');return unpackFxBank(JSON.parse(await file.text()),unit);};
 const addIgnite=box=>{
  box.append(el('p','Portable bank: four slots, up to 16 seconds total. Audio stays local. Import replaces all four slot assignments.'));
  action(box,'EXPORT IGNITE BANK WITH SAMPLES',async()=>{await audio.ensure();download(packFxBank('ignite',ignite.slots,audio.samples),'ignite-bank.m3bank.json');report(box,'IGNITE bank exported locally.');});
  action(box,'IMPORT IGNITE BANK',()=>pickFile('.json,.m3bank',async file=>{try{const bank=await read(file,'ignite');await audio.ensure();const ids=new Map();for(const sample of bank.samples){const id='local:'+crypto.randomUUID();await audio.store.put({...sample,id});audio.install(id,sample.planes,sample.rate,'ignite');ids.set(sample.id,id);}const settings=ignite.settings();ignite.release(true);ignite.release(false);ignite.load({...settings,slots:bank.slots.map(s=>({...s,sample:ids.get(s.sample)||s.sample}))});localStorage.setItem('cdj:ignite:settings',JSON.stringify(ignite.settings()));report(box,'IGNITE bank imported and saved on this device.');box.close();}catch(e){report(box,e.message);}}));
 };
 const openRmx=()=>{const d=dialog('RMX-1000 local banks'),label=el('label','Destination bank '),select=el('select');select.setAttribute('aria-label','Bank file destination');for(let i=1;i<=4;i++)select.append(new Option('BANK '+i,String(i)));label.append(select);d.box.append(label,el('p','Bank audio saves on this device. Import replaces the selected bank. Portable files contain only your local samples; no SD-card or remixbox format is implied.'));
  action(d.box,'EXPORT RMX BANK WITH SAMPLES',()=>{download(packRmxBank(rmx.bankData[Number(select.value)-1]),'rmx-bank-'+select.value+'.m3bank.json');report(d.box,'RMX bank exported locally.');});
  action(d.box,'IMPORT RMX BANK',()=>{const destination=Number(select.value);pickFile('.json,.m3bank',async file=>{try{const bank=await read(file,'rmx1000'),samples=new Map(bank.samples.map(s=>[s.id,s]));rmx.loadBank(destination,bank.slots.map(s=>s?{name:s.name,data:samples.get(s.sample).planes[0]}:null),bank.samples[0]?.rate||48000);await Promise.all([...pending]);report(d.box,'RMX bank '+destination+' imported and saved on this device.');d.box.close();}catch(e){report(d.box,e.message);}});});d.finish();
 };
 const target=document.querySelector('.rmx1000 .rmx-route');if(target){const button=action(target,'BANK FILES',openRmx);button.setAttribute('aria-label','RMX-1000 bank files');button.dataset.control='bank-files';}
 return{addIgnite,flush:()=>Promise.all([...pending])};
}
