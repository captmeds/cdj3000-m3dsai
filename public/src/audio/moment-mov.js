// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Original QuickTime JPEG/PCM muxer for browsers without a MediaRecorder encoder.
const text=s=>Uint8Array.from(s,c=>c.charCodeAt(0));
const bytes=(...parts)=>{const n=parts.reduce((sum,p)=>sum+p.length,0),out=new Uint8Array(n);let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;};
const u16=n=>{const b=new Uint8Array(2);new DataView(b.buffer).setUint16(0,n);return b;};
const u32=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b;};
const zero=n=>new Uint8Array(n);
const box=(type,...parts)=>{const body=bytes(...parts);return bytes(u32(body.length+8),text(type),body);};
const full=(type,flags,...parts)=>box(type,u32(flags),...parts);
const matrix=()=>bytes(u32(65536),u32(0),u32(0),u32(0),u32(65536),u32(0),u32(0),u32(0),u32(1073741824));
const table=(type,rows)=>full(type,0,u32(rows.length),...rows);
const RATE=48000,FPS=24,LIMIT=64*1048576;
function track({id,duration,video,sizes,offsets,deltas}){
 const tkhd=full('tkhd',7,zero(8),u32(id),zero(4),u32(duration),zero(8),u16(0),u16(0),u16(video?0:256),zero(2),matrix(),u32(video?720*65536:0),u32(video?1280*65536:0));
 const mdhd=full('mdhd',0,zero(8),u32(RATE),u32(duration),u16(0),u16(0));
 const hdlr=full('hdlr',0,zero(4),text(video?'vide':'soun'),zero(12),text(video?'Video\0':'Sound\0'));
 const sample=video?box('jpeg',zero(6),u16(1),zero(16),u16(720),u16(1280),u32(72*65536),u32(72*65536),zero(4),u16(1),bytes(Uint8Array.of(11),text('Motion JPEG'),zero(20)),u16(24),u16(65535)):box('sowt',zero(6),u16(1),zero(8),u16(2),u16(16),zero(4),u32(RATE*65536));
 const stsd=full('stsd',0,u32(1),sample),runs=[];for(const delta of deltas){const last=runs.at(-1);if(last?.delta===delta)last.count++;else runs.push({count:1,delta});}
 const stts=table('stts',(video?runs:[{count:duration,delta:1}]).map(r=>bytes(u32(r.count),u32(r.delta))));
 const stsc=table('stsc',[bytes(u32(1),u32(video?1:duration),u32(1))]);
 const stsz=video?full('stsz',0,u32(0),u32(sizes.length),...sizes.map(u32)):full('stsz',0,u32(4),u32(duration));
 const stco=table('stco',offsets.map(u32)),stbl=box('stbl',stsd,stts,stsc,stsz,stco);
 const header=video?full('vmhd',1,zero(8)):full('smhd',0,zero(4));
 const dinf=box('dinf',full('dref',0,u32(1),full('url ',1)));
 return box('trak',tkhd,box('mdia',mdhd,hdlr,box('minf',header,dinf,stbl)));
}
export function muxJpegMov(frames,pcm,duration){
 if(!Number.isInteger(duration)||duration<=0||pcm.byteLength!==duration*4||!frames.length)throw Error('Invalid moment video samples');
 const ftyp=box('ftyp',text('qt  '),u32(512),text('qt  ')),sizes=frames.map(f=>f.byteLength),offsets=[];let at=ftyp.length+8;
 for(const size of sizes){offsets.push(at);at+=size;}const audioOffset=at;at+=pcm.byteLength;
 if(at>LIMIT)throw Error('Export exceeded the 64 MB limit. Try a shorter trim.');
 const deltas=frames.map((_,i)=>Math.min(RATE/FPS,duration-i*RATE/FPS));if(deltas.some(n=>n<=0)||deltas.reduce((a,b)=>a+b,0)!==duration)throw Error('Invalid moment video timing');
 const mvhd=full('mvhd',0,zero(8),u32(RATE),u32(duration),u32(65536),u16(256),zero(10),matrix(),zero(24),u32(3));
 const metadata=shift=>box('moov',mvhd,track({id:1,duration,video:true,sizes,offsets:offsets.map(at=>at+shift),deltas}),track({id:2,duration,video:false,sizes:[],offsets:[audioOffset+shift],deltas:[duration]}));
 const moov=metadata(metadata(0).length); // Put indexes first so local Blob previews need no tail seek.
 const out=new Blob([ftyp,moov,u32(at-ftyp.length),text('mdat'),...frames,pcm],{type:'video/quicktime'});if(out.size>LIMIT)throw Error('Export exceeded the 64 MB limit. Try a shorter trim.');return out;
}
export function momentPcm(clip,trim){const count=Math.round((trim.to-trim.from)*RATE/clip.rate),out=new ArrayBuffer(count*4),view=new DataView(out);for(let i=0;i<count;i++){const position=Math.min(trim.to-1,trim.from+i*clip.rate/RATE),at=Math.floor(position),fraction=position-at;for(let ch=0;ch<2;ch++){const plane=clip.planes[ch],value=Math.max(-1,Math.min(1,plane[at]*(1-fraction)+plane[Math.min(trim.to-1,at+1)]*fraction));view.setInt16(i*4+ch*2,Math.round(value*(value<0?32768:32767)),true);}}return out;}
export async function exportJpegMov({clip,trim,canvas,draw,signal,onProgress}){
 const check=()=>{if(signal?.aborted)throw new DOMException('Export canceled','AbortError');if(document.hidden)throw Error('Export paused by leaving this tab. Keep it visible and try again.');};
 const pcm=momentPcm(clip,trim),duration=pcm.byteLength/4,count=Math.ceil(duration/(RATE/FPS)),frames=[];let used=pcm.byteLength;
 for(let i=0;i<count;i++){check();draw(trim.start+i/FPS);const blob=await new Promise((resolve,reject)=>{try{canvas.toBlob(value=>value?resolve(value):reject(Error('Video frame encoding failed')),'image/jpeg',.72);}catch(e){reject(e);}});check();used+=blob.size;if(used>LIMIT)throw Error('Export exceeded the 64 MB limit. Try a shorter trim.');frames.push(new Uint8Array(await blob.arrayBuffer()));onProgress((i+1)/count);await new Promise(resolve=>setTimeout(resolve,0));}
 check();return muxJpegMov(frames,pcm,duration);
}
