// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Self-contained local project files. This format never uploads audio.
const encode=plane=>{const bytes=new Uint8Array(plane.buffer,plane.byteOffset,plane.byteLength);let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s);};
const decode=text=>{if(typeof text!=='string')throw new Error('Invalid sample data');const binary=atob(text);if(binary.length%4)throw new Error('Invalid PCM sample');const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));const plane=new Float32Array(bytes.buffer);if(!plane.every(Number.isFinite))throw new Error('Invalid sample values');return plane;};
export function packProject(project,samples){const ids=new Set(project.tracks.map(t=>t.sample));return {format:'m3ds-sampler',version:1,project,samples:[...samples.values()].filter(s=>ids.has(s.id)&&String(s.id).startsWith('local:')).map(s=>({id:s.id,rate:s.rate,encoding:'float32le',planes:s.planes.map(encode)}))};}
export function unpackProject(data){
 if(!data||data.format!=='m3ds-sampler'||data.version!==1||!data.project||!Array.isArray(data.samples)||data.samples.length>16)throw new Error('Invalid sampler project file');
 const ids=new Set();const samples=data.samples.map(s=>{if(!s||typeof s.id!=='string'||!s.id.startsWith('local:')||ids.has(s.id)||!Number.isFinite(s.rate)||s.rate<8000||s.rate>384000||s.encoding!=='float32le'||!Array.isArray(s.planes)||s.planes.length<1||s.planes.length>2)throw new Error('Invalid project sample');ids.add(s.id);const planes=s.planes.map(decode);if(!planes[0].length||planes.some(p=>p.length!==planes[0].length))throw new Error('Invalid sample channels');return{id:s.id,rate:s.rate,planes};});
 const wanted=new Set((data.project.tracks||[]).map(t=>t.sample).filter(id=>typeof id==='string'&&id.startsWith('local:')));for(const id of wanted)if(!ids.has(id))throw new Error('Project is missing a sample');return{project:data.project,samples};
}
