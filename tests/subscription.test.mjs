import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { subscriptionSummary, subscriptionRoutes, subscriptionWebhook, validMembershipPrice } from '../worker/subscription.js';
const uid='usr_11111111-1111-4111-8111-111111111111';
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 for(const file of ['schema.sql','migrate-004.sql','migrate-006.sql','migrate-008.sql'])db.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 db.prepare("INSERT INTO users(id,email,full_name,pw_hash,pw_salt,pw_iter) VALUES(?,'member@example.test','Member','h','s',1)").run(uid);
 const DB={prepare(sql){return{values:[],bind(...v){this.values=v;return this},async first(){return db.prepare(sql).get(...this.values)||null},async all(){return{results:db.prepare(sql).all(...this.values)}},async run(){return{meta:{changes:Number(db.prepare(sql).run(...this.values).changes)}}}}},async batch(s){db.exec('BEGIN');try{const out=[];for(const x of s)out.push(await x.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
 return {db,env:{DB,PRODJ_STRIPE_SECRET_KEY:'test-key',PRODJ_STRIPE_WEBHOOK_SECRET:'test-signature-key',PRODJ_STRIPE_PRICE_ID:'price_monthly'},user:{id:uid,email:'member@example.test'},ctx:{waitUntil(p){p.catch(()=>{})}}};
}
const req=(path,method='GET',origin='https://prodj3000.m3dsai.com')=>new Request('https://prodj3000.m3dsai.com'+path,{method,headers:{origin}});
async function call(f,path,method='GET',origin){const r=req(path,method,origin);return subscriptionRoutes(r,f.env,f.user,new URL(r.url));}
async function signed(env,id,type='invoice.paid'){
 const body=JSON.stringify({id,type,livemode:true,data:{object:{id:type.startsWith('customer.')?'sub_member':'in_member'}}}),at=Math.floor(Date.now()/1000);
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.PRODJ_STRIPE_WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(at+'.'+body))).toString('hex');
 return new Request('https://prodj3000.m3dsai.com/api/subscription/webhook',{method:'POST',body,headers:{'stripe-signature':`t=${at},v1=${sig}`}});
}
test('renewal countdown rounds up partial days and distinguishes cancellation, expiry and payment failure',()=>{
 const at=1000000;
 assert.equal(subscriptionSummary(null,at).daysUntilRenewal,null);
 assert.equal(subscriptionSummary({status:'active',paid_until:at+86401,renews_at:at+86401},at).daysUntilRenewal,2);
 const cancelled=subscriptionSummary({status:'active',paid_until:at+86401,renews_at:at+86401,cancel_at:at+86401},at);
 assert.equal(cancelled.paid,true);assert.equal(cancelled.renewsAt,0);assert.equal(cancelled.daysRemaining,2);
 assert.equal(subscriptionSummary({status:'active',paid_until:at-1,renews_at:at-1},at).paid,false);
 assert.equal(subscriptionSummary({status:'active',paid_until:at+86401,cancel_at:at-1},at).paid,false);
 assert.equal(subscriptionSummary({status:'past_due',paid_until:at+100,renews_at:at+100},at).daysUntilRenewal,null);
 assert.equal(subscriptionSummary({status:'unpaid',paid_until:at+100},at).paid,false);
});
test('only the approved live USD 3 monthly price is accepted',()=>{
 const p={active:true,livemode:true,type:'recurring',currency:'usd',unit_amount:300,recurring:{interval:'month',interval_count:1,usage_type:'licensed'},billing_scheme:'per_unit'};
 assert.equal(validMembershipPrice(p),true);
 for(const bad of [{unit_amount:500},{currency:'aud'},{livemode:false},{recurring:{...p.recurring,interval:'year'}},{active:false}])assert.equal(validMembershipPrice({...p,...bad}),false);
});
test('subscription endpoint is account scoped, ignores forged payment success and requires same-origin POST',async t=>{
 const f=fixture(t);const r=req('/api/subscription');assert.equal((await subscriptionRoutes(r,f.env,null,new URL(r.url))).status,401);
 assert.equal((await call(f,'/api/subscription/checkout','POST','https://evil.example')).status,403);
 assert.equal((await call(f,'/api/subscription/checkout')).status,405);
 const s=await (await call(f,'/api/subscription?payment=success')).json();assert.equal(s.paid,false);assert.equal(s.daysRemaining,0);
 delete f.env.PRODJ_STRIPE_SECRET_KEY;assert.equal((await call(f,'/api/subscription/checkout','POST')).status,503);
 assert.equal(f.db.prepare('SELECT count(*) n FROM app_subscriptions').get().n,0);
});
test('verified invoice updates membership, queues CRM and handles duplicate, late and canceled events using current provider state',async t=>{
 const f=fixture(t),end=Math.floor(Date.now()/1000)+86400*20;
 f.db.prepare("INSERT INTO app_subscriptions(user_id,stripe_customer) VALUES(?,'cus_member')").run(uid);
 const sub={id:'sub_member',livemode:true,status:'active',customer:'cus_member',metadata:{app:'PRODJ3000',m3ds_user_id:uid},items:{data:[{quantity:1,price:{id:'price_monthly',active:true,livemode:true,type:'recurring',currency:'usd',unit_amount:300,billing_scheme:'per_unit',recurring:{interval:'month',interval_count:1,usage_type:'licensed'}},current_period_end:end}]},latest_invoice:'in_member',cancel_at_period_end:false};
 let requests=0;
 t.mock.method(globalThis,'fetch',async url=>{requests++;return Response.json(String(url).includes('/subscriptions/')?sub:{id:'in_member',livemode:true,status:'paid',currency:'usd',amount_paid:300,subscription:'sub_member',customer:'cus_member',lines:{data:[{price:{id:'price_monthly'},amount:300,period:{end}}]}})});
 assert.equal((await subscriptionWebhook(await signed(f.env,'evt_first'),f.env,f.ctx)).status,200);
 let a=f.db.prepare('SELECT * FROM app_subscriptions WHERE user_id=?').get(uid);assert.equal(a.paid_until,end);assert.equal(a.renews_at,end);assert.equal(a.status,'active');
 assert.equal(f.db.prepare('SELECT crm_sync_pending FROM users WHERE id=?').get(uid).crm_sync_pending,1);
 const before=requests;await subscriptionWebhook(await signed(f.env,'evt_first'),f.env,f.ctx);assert.equal(requests,before,'duplicate webhook must not call provider again');
 sub.cancel_at_period_end=true;
 await subscriptionWebhook(await signed(f.env,'evt_cancel','customer.subscription.updated'),f.env,f.ctx);
 a=f.db.prepare('SELECT * FROM app_subscriptions WHERE user_id=?').get(uid);assert.equal(a.cancel_at,end);assert.equal(subscriptionSummary(a).daysUntilRenewal,null);assert.equal(subscriptionSummary(a).paid,true);
 sub.status='canceled';
 await subscriptionWebhook(await signed(f.env,'evt_late'),f.env,f.ctx);
 a=f.db.prepare('SELECT * FROM app_subscriptions WHERE user_id=?').get(uid);assert.equal(a.status,'canceled');assert.equal(subscriptionSummary(a).paid,false,'late paid event cannot revive canceled subscription');
 assert.equal(f.db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='music_accounts'").get().n,0,'membership does not enable or require paid storage');
});
test('unsigned events and mismatched customers never grant membership',async t=>{
 const f=fixture(t);f.db.prepare("INSERT INTO app_subscriptions(user_id,stripe_customer) VALUES(?,'cus_member')").run(uid);
 const invalid=new Request('https://prodj3000.m3dsai.com/api/subscription/webhook',{method:'POST',body:'{}'});
 assert.equal((await subscriptionWebhook(invalid,f.env,f.ctx)).status,400);
 const end=Math.floor(Date.now()/1000)+10000;
 t.mock.method(globalThis,'fetch',async url=>Response.json(String(url).includes('/subscriptions/')?{id:'sub_other',livemode:true,status:'active',customer:'cus_other',metadata:{app:'PRODJ3000',m3ds_user_id:uid},items:{data:[{quantity:1,price:{id:'price_monthly',active:true,livemode:true,type:'recurring',currency:'usd',unit_amount:300,billing_scheme:'per_unit',recurring:{interval:'month',interval_count:1,usage_type:'licensed'}},current_period_end:end}]}}:{id:'in_member',subscription:'sub_other'}));
 assert.equal((await subscriptionWebhook(await signed(f.env,'evt_other'),f.env,f.ctx)).status,200);
 assert.equal(f.db.prepare('SELECT paid_until FROM app_subscriptions WHERE user_id=?').get(uid).paid_until,0);
});

test('subscription sign-in returns to membership without allowing external or looping redirects',async()=>{
 const {nextParam}=await import('../worker/auth-redirect.js');
 assert.equal(nextParam('/auth/subscription'),'/auth/subscription');assert.equal(nextParam('/auth/account'),'/auth/account');
 for(const n of ['//evil.example','/\\evil.example','/auth/login','/auth/logout','https://evil.example','/\nLocation:evil'])assert.equal(nextParam(n),'/');
});

test('paused membership blocks checkout before provider or ledger writes and reports unavailable',async t=>{
 const f=fixture(t);f.env.APP_BILLING_ENABLED='0';
 const saved=globalThis.fetch;globalThis.fetch=async()=>{throw Error('Provider must not be contacted');};
 try {
  assert.equal((await call(f,'/api/subscription/checkout','POST')).status,409);
  assert.equal((await (await call(f,'/api/subscription')).json()).checkoutAvailable,false);
  assert.equal(f.db.prepare('SELECT count(*) n FROM app_subscriptions').get().n,0);
 }finally{globalThis.fetch=saved;}
});
