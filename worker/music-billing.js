// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Stripe Checkout is user-initiated; only verified paid invoices grant the 1 GB quota.
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
const now=()=>Math.floor(Date.now()/1000),encoder=new TextEncoder();
export async function readLimited(req,max=524288){const reader=req.body?.getReader();if(!reader)return '';const parts=[];let size=0;for(;;){const p=await reader.read();if(p.done)break;size+=p.value.byteLength;if(size>max){await reader.cancel();throw new Error('Request too large');}parts.push(p.value);}const all=new Uint8Array(size);let offset=0;for(const p of parts){all.set(p,offset);offset+=p.length;}return new TextDecoder().decode(all);}
export async function verifyStripeSignature(body,signature,secret,at=now()){
 if(!secret||!signature)return false;const tokens=signature.split(',').map(v=>v.trim().split('=')),time=tokens.find(v=>v[0]==='t')?.[1],sigs=tokens.filter(v=>v[0]==='v1').map(v=>v[1]);if(!/^\d+$/.test(time||'')||Math.abs(at-Number(time))>300)return false;
 const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 for(const sig of sigs){if(!/^[a-f0-9]{64}$/i.test(sig||''))continue;const bytes=Uint8Array.from(sig.match(/../g),v=>parseInt(v,16));if(await crypto.subtle.verify('HMAC',key,bytes,encoder.encode(time+'.'+body)))return true;}return false;
}
async function stripe(env,path,{method='GET',params,idempotency}={}){const headers={authorization:'Bearer '+env.STRIPE_SECRET_KEY,'stripe-version':'2025-06-30.basil'};if(params)headers['content-type']='application/x-www-form-urlencoded';if(idempotency)headers['idempotency-key']=idempotency;const res=await fetch('https://api.stripe.com/v1'+path,{method,headers,body:params?new URLSearchParams(params):undefined});const data=await res.json();if(!res.ok)throw new Error('Billing provider request failed.');return data;}
async function row(env,uid){await env.DB.prepare('INSERT INTO music_accounts(user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING').bind(uid).run();return env.DB.prepare('SELECT * FROM music_accounts WHERE user_id=?').bind(uid).first();}
const ready=env=>!!(env.STRIPE_SECRET_KEY&&env.STRIPE_WEBHOOK_SECRET&&env.STRIPE_STORAGE_PRICE_ID);
export async function billingRoutes(req,env,user,url){
 if(!['/api/music-billing/checkout','/api/music-billing/portal'].includes(url.pathname))return null;
 if(!user)return json({error:'Sign in required.'},401);if(req.method!=='POST')return json({error:'Method not allowed.'},405);if(req.headers.get('origin')!==url.origin)return json({error:'Bad origin'},403);if(!ready(env))return json({error:'Paid storage checkout is not configured yet. Your free 100 MB library is available.'},503);
 try{let a=await row(env,user.id);
  if(url.pathname.endsWith('/portal')){if(!a.stripe_customer)return json({error:'No storage subscription to manage.'},409);const session=await stripe(env,'/billing_portal/sessions',{method:'POST',params:{customer:a.stripe_customer,return_url:url.origin+'/'}});return json({url:session.url});}
  if(a.paid_until>now())return json({error:'You already have the 1 GB plan. Use Manage subscription.'},409);
  if(a.stripe_subscription){const sub=await stripe(env,'/subscriptions/'+encodeURIComponent(a.stripe_subscription));if(!['canceled','incomplete_expired'].includes(sub.status))return json({error:'A subscription already exists. Use Manage subscription.'},409);}
  if(a.checkout_session){const previous=await stripe(env,'/checkout/sessions/'+encodeURIComponent(a.checkout_session));if(previous.status==='open'&&previous.url)return json({url:previous.url});if(previous.status==='complete'&&!a.stripe_subscription)return json({error:'Your previous payment is processing. Refresh the library shortly.'},409);}
  const price=await stripe(env,'/prices/'+encodeURIComponent(env.STRIPE_STORAGE_PRICE_ID));if(price.livemode!==true||!price.active||price.currency!=='usd'||price.unit_amount!==500||price.recurring?.interval!=='month'||price.recurring.interval_count!==1||price.recurring.usage_type!=='licensed'||price.billing_scheme!=='per_unit')throw new Error('Storage price must be USD $5 per month.');
  if(!a.stripe_customer){const customer=await stripe(env,'/customers',{method:'POST',idempotency:'djpro-music-customer:'+user.id,params:{email:user.email,'metadata[m3ds_user_id]':user.id,'metadata[app]':'DJPRO3000'}});await env.DB.prepare('UPDATE music_accounts SET stripe_customer=? WHERE user_id=? AND stripe_customer IS NULL').bind(customer.id,user.id).run();a=await row(env,user.id);}
  const session=await stripe(env,'/checkout/sessions',{method:'POST',idempotency:`djpro-music-checkout:${user.id}:${a.checkout_session||'initial'}`,params:{mode:'subscription',customer:a.stripe_customer,'line_items[0][price]':env.STRIPE_STORAGE_PRICE_ID,'line_items[0][quantity]':'1',client_reference_id:user.id,'subscription_data[metadata][m3ds_user_id]':user.id,'subscription_data[metadata][app]':'DJPRO3000',success_url:url.origin+'/?music_payment=processing',cancel_url:url.origin+'/?music_payment=cancelled'}});await env.DB.prepare('UPDATE music_accounts SET checkout_session=? WHERE user_id=?').bind(session.id,user.id).run();return json({url:session.url});
 }catch{return json({error:'Billing is temporarily unavailable. No storage upgrade was applied. Please retry.'},503);}
}
export async function stripeWebhook(req,env){
 if(req.method!=='POST')return json({error:'Method not allowed'},405);if(!ready(env))return json({error:'Billing unavailable'},503);
 let body,event;try{body=await readLimited(req);if(!await verifyStripeSignature(body,req.headers.get('stripe-signature'),env.STRIPE_WEBHOOK_SECRET))return json({error:'Invalid signature'},400);event=JSON.parse(body);}catch{return json({error:'Invalid webhook'},400);}
 if(event.livemode!==true)return json({received:true});
 if(!/^evt_[a-zA-Z0-9]+$/.test(event.id||''))return json({error:'Invalid event'},400);
 if(await env.DB.prepare('SELECT id FROM music_billing_events WHERE id=?').bind(event.id).first())return json({received:true});
 try{
  const object=event.data?.object;let change=null;
  if(event.type==='invoice.paid'&&object?.id){
   // Fetch authoritative current records: forged success URLs and delayed old events cannot grant storage.
   const invoice=await stripe(env,'/invoices/'+encodeURIComponent(object.id)),subId=invoice.subscription||invoice.parent?.subscription_details?.subscription;
   if(invoice.status==='paid'&&subId){const sub=await stripe(env,'/subscriptions/'+encodeURIComponent(typeof subId==='string'?subId:subId.id)),item=sub.items?.data?.find(v=>v.price?.id===env.STRIPE_STORAGE_PRICE_ID),uid=sub.metadata?.m3ds_user_id,customer=typeof sub.customer==='string'?sub.customer:sub.customer?.id;
    const periods=(invoice.lines?.data||[]).filter(line=>(line.pricing?.price_details?.price||line.price?.id)===env.STRIPE_STORAGE_PRICE_ID&&line.amount>=0).map(line=>line.period?.end).filter(Number.isSafeInteger);const end=periods.length?Math.max(...periods):0;
    if(sub.status==='active'&&item&&Number.isSafeInteger(end)&&end>now()&&sub.metadata?.app==='DJPRO3000'&&uid){const a=await env.DB.prepare('SELECT * FROM music_accounts WHERE user_id=? AND stripe_customer=?').bind(uid,customer).first();if(a)change=env.DB.prepare('UPDATE music_accounts SET stripe_subscription=?,paid_until=MAX(paid_until,?),updated_at=? WHERE user_id=? AND stripe_customer=?').bind(sub.id,end,now(),uid,customer);}
   }
  }
  if(event.type==='checkout.session.completed'&&object?.id){const session=await stripe(env,'/checkout/sessions/'+encodeURIComponent(object.id)),subId=typeof session.subscription==='string'?session.subscription:session.subscription?.id;if(session.mode==='subscription'&&subId){const sub=await stripe(env,'/subscriptions/'+encodeURIComponent(subId)),uid=sub.metadata?.m3ds_user_id,customer=typeof sub.customer==='string'?sub.customer:sub.customer?.id;if(uid&&sub.metadata?.app==='DJPRO3000'&&sub.items?.data?.some(v=>v.price?.id===env.STRIPE_STORAGE_PRICE_ID))change=env.DB.prepare('UPDATE music_accounts SET stripe_subscription=?,updated_at=? WHERE user_id=? AND stripe_customer=?').bind(sub.id,now(),uid,customer);}}
  if(event.type==='customer.subscription.deleted'&&object?.id){const current=await stripe(env,'/subscriptions/'+encodeURIComponent(object.id));if(current.status==='canceled'){const end=current.current_period_end||current.items?.data?.[0]?.current_period_end||now();change=env.DB.prepare('UPDATE music_accounts SET paid_until=MIN(paid_until,?),updated_at=? WHERE stripe_subscription=?').bind(end,now(),current.id);}}
  const record=env.DB.prepare('INSERT INTO music_billing_events(id,event_type,processed_at) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING').bind(event.id,String(event.type||'').slice(0,120),now());await env.DB.batch(change?[change,record]:[record]);return json({received:true});
 }catch{return json({error:'Webhook processing must be retried'},503);}
}
