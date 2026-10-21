// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Opt-in private music library. All ownership and quotas are checked server-side.
export const FREE_BYTES=100000000,PAID_BYTES=1000000000,MAX_TRACK_BYTES=100000000;
const now=()=>Math.floor(Date.now()/1000),uuid=/^[a-f0-9-]{36}$/;
const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','content-type':'application/json; charset=utf-8'};
class UploadError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
export const cleanName=value=>String(value||'Track.mp3').replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,180);
export const isMp3Prefix=bytes=>bytes.length>=3&&((bytes[0]===0x49&&bytes[1]===0x44&&bytes[2]===0x33)||(bytes[0]===0xff&&(bytes[1]&0xe0)===0xe0&&(bytes[1]&6)!==0&&(bytes[2]&0xf0)!==0xf0));
async function account(env,uid){await env.DB.prepare('INSERT INTO music_accounts(user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING').bind(uid).run();return env.DB.prepare('SELECT * FROM music_accounts WHERE user_id=?').bind(uid).first();}
async function recoverPending(env,uid){if(!env.MUSIC)return;const old=await env.DB.prepare("SELECT id,object_key,bytes,status FROM music_tracks WHERE user_id=? AND ((status='pending' AND created_at<?) OR status='deleting') LIMIT 20").bind(uid,now()-3600).all();for(const t of old.results){try{if(t.status==='deleting'){await env.MUSIC.delete(t.object_key);await env.DB.prepare("DELETE FROM music_tracks WHERE id=? AND user_id=? AND status='deleting'").bind(t.id,uid).run();continue;}const object=await env.MUSIC.head(t.object_key);if(!object)await env.DB.prepare("DELETE FROM music_tracks WHERE id=? AND user_id=? AND status='pending'").bind(t.id,uid).run();else if(object.size===t.bytes&&object.customMetadata?.owner===uid)await env.DB.prepare("UPDATE music_tracks SET status='ready' WHERE id=? AND user_id=? AND status='pending'").bind(t.id,uid).run();}catch{}}}
export async function musicStatus(env,uid){await recoverPending(env,uid);const a=await account(env,uid),usage=await env.DB.prepare('SELECT COALESCE(SUM(bytes),0) AS used,COUNT(*) AS files FROM music_tracks WHERE user_id=?').bind(uid).first(),paid=a.paid_until>now();return{plan:paid?'1gb':'free',quotaBytes:paid?PAID_BYTES:FREE_BYTES,usedBytes:usage.used,availableBytes:Math.max(0,(paid?PAID_BYTES:FREE_BYTES)-usage.used),paidUntil:a.paid_until,price:{currency:'USD',amount:5,interval:'month'},billingReady:!!(env.STRIPE_SECRET_KEY&&env.STRIPE_WEBHOOK_SECRET&&env.STRIPE_STORAGE_PRICE_ID),storageReady:!!env.MUSIC,hasSubscription:!!a.stripe_subscription,files:usage.files};}
export function byteRange(value,size){if(!value)return undefined;const m=/^bytes=(\d*)-(\d*)$/.exec(value);if(!m||(!m[1]&&!m[2]))return null;const start=m[1]?Number(m[1]):null,end=m[2]?Number(m[2]):null;if((start!==null&&!Number.isSafeInteger(start))||(end!==null&&!Number.isSafeInteger(end)))return null;if(start===null){if(end<=0)return null;const length=Math.min(end,size);return{offset:size-length,length};}if(start>=size||start<0||(end!==null&&end<start))return null;return{offset:start,length:Math.min(end??size-1,size-1)-start+1};}
async function upload(req,env,user,url){
 if(!env.MUSIC)return json({error:'Music storage is not configured.'},503);
 const size=Number(req.headers.get('content-length'));if(!Number.isSafeInteger(size)||size<3||size>MAX_TRACK_BYTES)return json({error:'Choose an MP3 up to 100 MB; the upload must include its exact byte length.'},413);
 const name=cleanName(url.searchParams.get('name'));if(!/\.mp3$/i.test(name))return json({error:'Only MP3 files can be uploaded.'},415);
 const owner=await account(env,user.id);const id=crypto.randomUUID(),key=`users/${user.id}/${id}.mp3`,at=now();
 // One atomic conditional INSERT includes pending uploads in usage; concurrent requests cannot oversubscribe.
 const reserved=await env.DB.prepare(`INSERT INTO music_tracks(id,user_id,name,object_key,bytes,status,created_at)
 SELECT ?,?,?,?,?,'pending',? WHERE
 (SELECT COALESCE(SUM(bytes),0) FROM music_tracks WHERE user_id=?)+? <=
 (SELECT CASE WHEN paid_until>? THEN ? ELSE ? END FROM music_accounts WHERE user_id=?)
 AND (SELECT COUNT(*) FROM music_tracks WHERE user_id=?)<1000`).bind(id,user.id,name,key,size,at,user.id,size,at,PAID_BYTES,FREE_BYTES,user.id,user.id).run();
 if(!reserved.meta.changes){const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM music_tracks WHERE user_id=?').bind(user.id).first();return json({error:count.n>=1000?'Your library has reached its 1,000-file limit. Remove a track before uploading another.':owner.paid_until>at?'Not enough space in your 1 GB library. Remove a track before uploading.':'Not enough space in your free 100 MB library. Remove a track or choose the 1 GB plan when available.'},409);}
 let reader,pump,writer;
 try{
  if(!req.body)throw new UploadError('Empty upload.');reader=req.body.getReader();let first=await reader.read(),prefix=first.value;
  while(!first.done&&prefix.length<3){const part=await reader.read();if(part.done)break;const next=new Uint8Array(prefix.length+part.value.length);next.set(prefix);next.set(part.value,prefix.length);prefix=next;}
  if(!prefix||!isMp3Prefix(prefix))throw new UploadError('The file does not have an MP3 audio header.');
  const stream=new FixedLengthStream(size);writer=stream.writable.getWriter();
  pump=(async()=>{let count=prefix.length;try{if(count>size)throw new UploadError('Upload size mismatch.');await writer.write(prefix);for(;;){const part=await reader.read();if(part.done)break;count+=part.value.length;if(count>size)throw new UploadError('Upload size mismatch.');await writer.write(part.value);}if(count!==size)throw new UploadError('Incomplete upload.');await writer.close();}catch(error){await writer.abort(error).catch(()=>{});throw error;}})();
  const put=Promise.resolve().then(()=>env.MUSIC.put(key,stream.readable,{httpMetadata:{contentType:'audio/mpeg',cacheControl:'private, no-store'},customMetadata:{owner:user.id,track:id}})).catch(async error=>{await writer.abort(error).catch(()=>{});await reader.cancel().catch(()=>{});throw error;});
  const results=await Promise.allSettled([pump,put]);const failure=results.find(r=>r.status==='rejected');if(failure)throw failure.reason;
  const finished=await env.DB.prepare("UPDATE music_tracks SET status='ready' WHERE id=? AND user_id=? AND status IN ('pending','ready')").bind(id,user.id).run();if(finished.meta.changes!==1)throw new UploadError('Upload expired. Please retry.',409);
  return json({ok:true,track:{id,name,bytes:size,created_at:at}},201);
 }catch(error){await writer?.abort(error).catch(()=>{});await reader?.cancel().catch(()=>{});let cleaned=false;try{await env.MUSIC.delete(key);cleaned=true;}catch{}if(cleaned)await env.DB.prepare("DELETE FROM music_tracks WHERE id=? AND user_id=? AND status='pending'").bind(id,user.id).run();else await env.DB.prepare("INSERT INTO music_tracks(id,user_id,name,object_key,bytes,status,created_at) VALUES(?,?,?,?,?,'deleting',?) ON CONFLICT(id) DO UPDATE SET status='deleting' WHERE music_tracks.user_id=excluded.user_id").bind(id,user.id,name,key,size,now()).run();return json({error:error instanceof UploadError?error.message:'Cloud music storage is temporarily unavailable. Please retry.'},error instanceof UploadError?error.status:503);}
}
export async function musicRoutes(req,env,user,url){
 const path=url.pathname;if(!path.startsWith('/api/music'))return null;
 if(!user)return json({error:'Sign in to use your music library.'},401);
 if(!['GET','HEAD'].includes(req.method)&&req.headers.get('origin')!==url.origin)return json({error:'Bad origin'},403);
 if(path==='/api/music'&&req.method==='GET'){const status=await musicStatus(env,user.id),tracks=await env.DB.prepare("SELECT id,name,bytes,created_at FROM music_tracks WHERE user_id=? AND status='ready' ORDER BY created_at DESC,id DESC LIMIT 1000").bind(user.id).all();return json({...status,tracks:tracks.results});}
 if(path==='/api/music'&&req.method==='POST')return upload(req,env,user,url);
 const match=path.match(/^\/api\/music\/([a-f0-9-]{36})$/);if(!match||!uuid.test(match[1]))return json({error:'Not found'},404);
 const row=await env.DB.prepare('SELECT * FROM music_tracks WHERE id=? AND user_id=?').bind(match[1],user.id).first();if(!row)return json({error:'Not found'},404);
 if(req.method==='DELETE'){
  // A deleting row continues to count toward quota until its object is gone; retries remain safe.
  await env.DB.prepare("UPDATE music_tracks SET status='deleting' WHERE id=? AND user_id=?").bind(row.id,user.id).run();
  try{await env.MUSIC.delete(row.object_key);await env.DB.prepare("DELETE FROM music_tracks WHERE id=? AND user_id=? AND status='deleting'").bind(row.id,user.id).run();return json({ok:true});}catch{return json({error:'Delete did not finish. Retry to release this track\'s storage.'},503);}
 }
 if(!['GET','HEAD'].includes(req.method)||row.status!=='ready')return json({error:'Not found'},404);
 if(!env.MUSIC)return json({error:'Music storage unavailable.'},503);
 const requested=req.method==='HEAD'?undefined:byteRange(req.headers.get('range'),row.bytes);if(requested===null)return new Response(null,{status:416,headers:{'content-range':`bytes */${row.bytes}`,'cache-control':'private, no-store'}});
 const object=req.method==='HEAD'?await env.MUSIC.head(row.object_key):await env.MUSIC.get(row.object_key,requested?{range:requested}:undefined);if(!object)return json({error:'Track audio is unavailable.'},404);
 const out=new Headers({'content-type':'audio/mpeg','cache-control':'private, no-store','x-content-type-options':'nosniff','accept-ranges':'bytes','etag':object.httpEtag,'content-disposition':`inline; filename*=UTF-8''${encodeURIComponent(row.name)}`});
 const range=requested;let status=200;if(range&&range.length!==undefined){out.set('content-range',`bytes ${range.offset}-${range.offset+range.length-1}/${object.size}`);out.set('content-length',String(range.length));status=206;}else out.set('content-length',String(object.size));return new Response(req.method==='HEAD'?null:object.body,{status,headers:out});
}
