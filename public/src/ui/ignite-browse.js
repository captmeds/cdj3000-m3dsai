// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// SAMPLE BROWSE adaptation (manual p45-50). Manufacturer Sample Manager/USB bank formats are
// proprietary and not reproduced: banks here are original local records (assignments only;
// PCM stays in this browser's IndexedDB) and the built-in bank is generated on the device.
const el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
export const BUILT_IN_BANK=['Kick','Snare','Clap','Hat'].map((name,i)=>({name,sample:`ignite-${i}`,duration:0.5,mode:'oneshot'}));
export function igniteBrowse({ignite,audio,status,dialog,pickFile,render}){
 const store=audio.store,bankId=()=>'fx:ignite:bank:'+crypto.randomUUID();
 const apply=(slots,label)=>{const settings=ignite.settings();const next={...settings,slots:slots.map(s=>({name:s.name,sample:s.sample,duration:s.duration,mode:s.mode||'oneshot'}))};ignite.release(true);ignite.release(false);ignite.load(next);localStorage.setItem('cdj:ignite:settings',JSON.stringify(ignite.settings()));render();status(label);};
 const missing=async slots=>{for(const s of slots)if(typeof s.sample==='string'&&s.sample.startsWith('local:')&&!audio.samples.has(s.sample)){const rec=await store.get(s.sample);if(!rec)return s.name;await audio.ensure();audio.install(rec.id,rec.planes,rec.rate,'ignite');}return null;};
 const loadBank=async(bank,box)=>{const lost=await missing(bank.slots);if(lost)throw Error(`"${lost}" is not stored on this device; bank not loaded.`);apply(bank.slots,`Bank "${bank.name}" loaded.`);box?.close();};
 const list=(box,title,items,make)=>{box.append(el('h3',title));const ul=el('ul');ul.className='ignite-browse-list';if(!items.length)ul.append(el('li','None on this device.'));for(const it of items){const li=el('li');li.append(...make(it));ul.append(li);}box.append(ul);};
 const btn=(text,fn,label)=>{const b=el('button',text);b.type='button';if(label)b.setAttribute('aria-label',label);b.addEventListener('click',()=>Promise.resolve().then(fn).catch(e=>status(e.message)));return b;};
 return async function open(){
  const d=dialog('IGNITE sample browse');d.box.classList.add('ignite-browse');const banks=(await store.list('fx:ignite:bank:')).sort((a,b)=>(b.favorite-a.favorite)||a.name.localeCompare(b.name));
  const samples=(await store.list('local:')).filter(s=>s.duration>0&&s.duration<=16).sort((a,b)=>a.name.localeCompare(b.name));
  d.box.append(el('p',`Slot ${String.fromCharCode(65+ignite.selected)} selected. Bank total limit 16 s. Audio stays on this device.`));
  list(d.box,'FAVORITE BANK',banks.filter(b=>b.favorite),b=>[el('span',b.name+' '),btn('LOAD',()=>loadBank(b,d.box),'Load favorite bank '+b.name)]);
  list(d.box,'BANK SELECT',[{name:'BUILT-IN',slots:BUILT_IN_BANK,builtIn:true},...banks],b=>[el('span',b.name+(b.favorite?' ★ ':' ')),btn('LOAD',()=>b.builtIn?(apply(BUILT_IN_BANK,'Built-in bank loaded.'),d.box.close()):loadBank(b,d.box),'Load bank '+b.name),...(b.builtIn?[]:[btn(b.favorite?'UNFAVORITE':'FAVORITE',async()=>{const rec=await store.get(b.id);await store.put({...rec,favorite:!rec.favorite});d.box.close();open();},'Toggle favorite '+b.name),btn('DELETE',async()=>{if(!confirm(`Delete bank "${b.name}"? Samples stay stored.`))return;await store.delete(b.id);d.box.close();open();},'Delete bank '+b.name)])]);
  list(d.box,'TEMPORARY BANK (selected slot)',[...BUILT_IN_BANK.map(s=>({...s,builtIn:true})),...samples.map(s=>({name:s.name||'Local sample',sample:s.id,duration:s.duration}))],s=>[el('span',`${s.name} · ${s.duration.toFixed(2)} s `),btn('SET',async()=>{if(typeof s.sample==='string'&&s.sample.startsWith('local:')){const lost=await missing([s]);if(lost)throw Error('Sample is no longer stored.');}ignite.assign(ignite.selected,{sample:s.sample,name:s.name,duration:s.duration,mode:ignite.slots[ignite.selected].mode});render();status(`Slot ${String.fromCharCode(65+ignite.selected)}: ${s.name}`);d.box.close();},`Set ${s.name} on selected slot`)]);
  d.box.append(el('h3','SAVE CURRENT BANK'));const name=el('input');name.setAttribute('aria-label','Bank name');name.maxLength=60;name.value='My bank';const fav=el('input');fav.type='checkbox';fav.setAttribute('aria-label','Save as favorite');const favL=el('label','FAVORITE ');favL.append(fav);
  d.box.append(name,favL,btn('SAVE BANK',async()=>{const n=name.value.trim().slice(0,60)||'My bank';await store.put({id:bankId(),name:n,favorite:fav.checked,created:Date.now(),slots:ignite.slots.map(({name,sample,duration,mode})=>({name,sample,duration,mode}))});status(`Bank "${n}" saved on this device.`);d.box.close();open();}));
  d.box.append(el('h3','LOAD FILE'),btn('LOAD AUDIO FILE INTO SELECTED SLOT',()=>{d.box.close();pickFile('audio/*',async file=>{try{await audio.load(file,'ignite',ignite.selected);render();}catch(e){status(e.message);}});}));
  d.box.append(el('p','USB STOP and manufacturer Sample Manager banks are hardware features and are not available in a browser.'));d.finish();
 };
}
