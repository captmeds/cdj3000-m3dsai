// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Audio is saved only in this browser's IndexedDB. This module has no network API.
export class LocalSamples {
 constructor(){this.db=null;}
 async open(){if(this.db)return this.db;this.db=await new Promise((resolve,reject)=>{const r=indexedDB.open('m3ds-local-sampler',1);r.onupgradeneeded=()=>r.result.createObjectStore('samples',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});return this.db;}
 async get(id){const db=await this.open();return new Promise((resolve,reject)=>{const r=db.transaction('samples').objectStore('samples').get(id);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error);});}
 async delete(id){const db=await this.open();return new Promise((resolve,reject)=>{const tx=db.transaction('samples','readwrite');tx.objectStore('samples').delete(id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||new Error('Local database transaction failed'));});}
 async put(sample){const db=await this.open();return new Promise((resolve,reject)=>{const tx=db.transaction('samples','readwrite');tx.objectStore('samples').put(sample);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||new Error('Local database transaction failed'));tx.onabort=()=>reject(tx.error||new Error('Local sample save aborted'));});}
}
