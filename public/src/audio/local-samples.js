// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Audio is saved only in this browser's IndexedDB. This module has no network API.
export class LocalSamples {
 constructor(){this.db=null;}
 async open(){if(this.db)return this.db;this.db=await new Promise((resolve,reject)=>{const r=indexedDB.open('m3ds-local-sampler',1);r.onupgradeneeded=()=>r.result.createObjectStore('samples',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});return this.db;}
 async get(id){const db=await this.open();return new Promise((resolve,reject)=>{const r=db.transaction('samples').objectStore('samples').get(id);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error);});}
 /** Metadata for stored records whose id starts with `prefix` (PCM is not returned). */
 async list(prefix){const db=await this.open();return new Promise((resolve,reject)=>{const out=[];const r=db.transaction('samples').objectStore('samples').openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'));r.onsuccess=()=>{const c=r.result;if(!c)return resolve(out);const v=c.value;out.push({id:v.id,name:v.name||'',rate:v.rate,duration:v.planes?.[0]?.length&&v.rate?v.planes[0].length/v.rate:undefined,favorite:!!v.favorite,slots:v.slots,created:v.created||0});c.continue();};r.onerror=()=>reject(r.error);});}
 async delete(id){const db=await this.open();return new Promise((resolve,reject)=>{const tx=db.transaction('samples','readwrite');tx.objectStore('samples').delete(id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||new Error('Local database transaction failed'));});}
 async put(sample){const db=await this.open();return new Promise((resolve,reject)=>{const tx=db.transaction('samples','readwrite');tx.objectStore('samples').put(sample);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||new Error('Local database transaction failed'));tx.onabort=()=>reject(tx.error||new Error('Local sample save aborted'));});}
}
