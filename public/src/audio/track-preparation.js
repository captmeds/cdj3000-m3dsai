// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
import {LocalSamples} from './local-samples.js';
export class PreparationLibrary {
 constructor(){this.store=new LocalSamples();this.records=[];this.worker=null;this.cancelled=false;this.busy=false;}
 async open(){this.records=(await this.store.get('prep:index'))?.records||[];return this.records;}
 async save(){await this.store.put({id:'prep:index',records:this.records});}
 cancel(){this.cancelled=true;this.reject?.(new Error('Analysis cancelled.'));this.worker?.terminate();this.worker=null;}
 analyse(file,onProgress){return new Promise((resolve,reject)=>{const worker=new Worker(new URL('./track-preparation-worker.js',import.meta.url),{type:'module'});this.worker=worker;this.reject=error=>{finish();reject(error);};const timer=setTimeout(()=>{finish();reject(new Error('Analysis timed out. Try a shorter MP3, WAV or FLAC.'));},90000);const finish=()=>{clearTimeout(timer);worker.terminate();if(this.worker===worker){this.worker=null;this.reject=null;}};worker.onmessage=({data})=>{if(data.error){finish();reject(new Error(data.error));}else if(data.result){finish();resolve(data.result);}else onProgress?.(data.progress);};worker.onerror=()=>{finish();reject(new Error('Could not analyse this format. Try MP3, WAV or FLAC.'));};worker.postMessage({file});});}
 async import(files,notify=()=>{}){if(this.busy)throw new Error('An import is already running.');this.busy=true;this.cancelled=false;try{for(let i=0;i<files.length;i++){if(this.cancelled)break;const file=files[i];if(!/\.(mp3|wav|flac|aif|aiff|m4a|ogg)$/i.test(file.name))throw new Error('Unsupported audio file: '+file.name);
  if(this.records.some(r=>file.cloudTrackId?r.cloudTrackId===file.cloudTrackId:!r.cloudTrackId&&r.name===file.name&&r.bytes===file.size&&r.modified===file.lastModified)){notify('Already prepared: '+file.name);continue;}
  if(this.records.reduce((n,r)=>n+r.bytes,0)+file.size>100000000)throw new Error('The preparation library caches up to 100 MB on this browser. Remove a local track to make space. Your cloud allowance is separate.');
  notify(`Analysing ${i+1}/${files.length}: ${file.name}`);const analysis=await this.analyse(file,p=>notify(`Analysing ${file.name}: ${Math.round(p*100)}%`));if(this.cancelled)break;
  const id='prep:'+crypto.randomUUID(),stem=file.name.replace(/\.[^.]+$/,''),parts=stem.split(' - '),record={id,name:file.name,title:parts.length>1?parts.slice(1).join(' - '):stem,artist:parts.length>1?parts[0]:'',bytes:file.size,modified:file.lastModified,cloudTrackId:file.cloudTrackId||null,...analysis};
  const bytes=await file.arrayBuffer();if(this.cancelled)break;
  await this.store.put({id,bytes,type:file.type});if(this.cancelled){await this.store.delete(id);break;}
  this.records.push(record);try{await this.save();}catch(e){this.records.pop();await this.store.delete(id);throw e;}
  if(this.cancelled){this.records=this.records.filter(item=>item.id!==id);try{await this.save();}finally{await this.store.delete(id);}break;}
  notify('Prepared '+file.name+(record.needsReview?' — review the results.':'.'));
 }}finally{this.busy=false;}}
 async remove(id){const before=this.records;this.records=this.records.filter(r=>r.id!==id);try{await this.save();}catch(e){this.records=before;throw e;}await this.store.delete(id);}
 async file(record){const saved=await this.store.get(record.id);if(!saved)throw new Error('Local audio is missing. Remove and import the file again.');return new File([saved.bytes],record.name,{type:saved.type||'audio/mpeg'});}
 search(query='',min='',max='',key=''){const q=query.trim().toLocaleLowerCase();return this.records.filter(r=>(!q||`${r.title} ${r.artist} ${r.name} ${r.bpm??''} ${r.key??''} ${r.keyName??''}`.toLocaleLowerCase().includes(q))&&(min===''||(r.bpm!=null&&r.bpm>=Number(min)))&&(max===''||(r.bpm!=null&&r.bpm<=Number(max)))&&(!key||r.key===key));}
}
